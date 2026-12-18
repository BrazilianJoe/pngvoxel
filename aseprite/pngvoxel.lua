-- PNGvoxel v1. The sprite stays open and unchanged.
local function check(ok, message)
  if not ok then error(message, 0) end
end

local function crc32(data)
  local crc = 0xffffffff
  for i = 1, #data do
    crc = crc ~ data:byte(i)
    for _ = 1, 8 do
      crc = (crc >> 1) ~ ((crc & 1) == 1 and 0xedb88320 or 0)
    end
  end
  return crc ~ 0xffffffff
end

local function chunk(kind, data)
  return string.pack(">I4", #data) .. kind .. data ..
    string.pack(">I4", crc32(kind .. data))
end

local function geometry(sprite, d)
  check(sprite.colorMode == ColorMode.INDEXED, "Use an indexed sprite.")
  check(sprite.transparentColor == 0, "Set the transparent palette index to 0 (air).")
  for _, n in ipairs{d.w, d.h, d.depth} do
    check(math.tointeger(n) ~= nil and n >= 1 and n <= 64,
      "Slice width, height and depth must each be integers from 1 to 64.")
  end
  local cols = sprite.width // d.w
  check(cols >= 1 and cols <= d.depth and cols * d.w == sprite.width and
    sprite.height == ((d.depth + cols - 1) // cols) * d.h,
    "The sheet must fit whole slices, left to right, with no extra rows.")
  for _, pair in ipairs{{d.x,d.w},{d.y,d.h},{d.z,d.depth}} do
    local n = pair[1]
    check(math.tointeger(n) ~= nil and n >= 0 and n < pair[2],
      "Origin coordinates must be whole numbers inside the brick. Start at 0.")
  end
  return cols
end

-- Use Aseprite's PNG compressor. Keep the IDAT stream and replace ancillary
-- chunks with the v1 profile. Rebuild the palette in original slot order.
local function encodedPNG(image, palette)
  local name = app.fs.joinPath(app.fs.tempPath, "pngvoxel-" ..
    tostring(os.time()) .. "-" .. tostring(math.random(1000000000)) .. ".png")
  check(not app.fs.isFile(name), "Temporary file already exists. Try again.")
  local ok, result = pcall(function()
    check(image:saveAs{filename=name, palette=palette}, "PNG encoding failed.")
    local f = assert(io.open(name, "rb"))
    local data = f:read("a")
    f:close()
    return data
  end)
  if app.fs.isFile(name) then os.remove(name) end
  check(ok, result)
  return result
end

local function framePalette(sprite, frame)
  local palette = sprite.palettes[1]
  for i = 1, #sprite.palettes do
    local p = sprite.palettes[i]
    if p.frame.frameNumber <= frame then palette = p end
  end
  check(#palette >= 1 and #palette <= 256, "Use a palette with at most 256 entries.")
  return palette
end

local function exportSheet(sprite, frame, d)
  local cols = geometry(sprite, d)
  local target = d.path
  check(target:match("%.voxel%.png$") or target:match("%.pngvoxel$"),
    "Choose a filename ending in .voxel.png or .pngvoxel.")
  check(not app.fs.isFile(target), "Choose a new filename. The destination already exists.")
  local palette = framePalette(sprite, frame)
  local rgb, alpha = {string.char(0,0,0)}, {string.char(0)}
  for i = 1, #palette - 1 do
    local c = palette:getColor(i)
    check(c.alpha > 0, "Only slot 0 can be fully transparent. Check slot " .. i .. ".")
    rgb[i+1] = string.char(c.red,c.green,c.blue)
    alpha[i+1] = string.char(c.alpha)
  end
  while alpha[#alpha] == string.char(255) do table.remove(alpha) end
  local image = Image(sprite.spec)
  image:drawSprite(sprite, frame)
  for pixel in image:pixels() do
    local k = pixel()
    check(k < #palette, "Pixel references a missing palette entry.")
    if k ~= 0 and (pixel.y // d.h) * cols + pixel.x // d.w >= d.depth then
      error("Unused tiles at the end of the last row must be transparent.", 0)
    end
  end
  local png = encodedPNG(image, palette)
  check(png:byte(26) == 3 and png:byte(29) == 0 and #palette <= 1 << png:byte(25),
    "Aseprite did not produce a compatible indexed sheet.")
  local fields = string.char(1,d.w,d.h,d.depth,cols,0,d.x,d.y,d.z,0,0,0)
  local parts = {png:sub(1,33), chunk("voXL", fields),
                 chunk("PLTE", table.concat(rgb)), chunk("tRNS", table.concat(alpha))}
  local pos = 34
  while pos <= #png do
    local len, kind = string.unpack(">I4c4", png, pos)
    local stop = pos + 11 + len
    check(stop <= #png, "Incomplete PNG from Aseprite.")
    if kind == "IDAT" then parts[#parts+1] = png:sub(pos,stop) end
    pos = stop + 1
  end
  check(#parts > 4, "Missing image data.")
  parts[#parts+1] = chunk("IEND", "")
  check(not app.fs.isFile(target), "Destination already exists.")
  local f = assert(io.open(target,"wb"))
  local saved, err = f:write(table.concat(parts))
  local closed, closeErr = f:close()
  check(saved and closed, err or closeErr or "Could not write the file.")
end

local function defaults(s)
  local file = s.filename
  if file:match("%.voxel%.png$") or file:match("%.pngvoxel$") then
    local f = io.open(file, "rb")
    if f then
      local bytes = f:read(57)
      f:close()
      if bytes and #bytes == 57 and bytes:sub(38,41) == "voXL" and
        bytes:byte(42) == 1 and crc32(bytes:sub(38,53)) == string.unpack(">I4",bytes,54) then
        return {w=bytes:byte(43), h=bytes:byte(44), depth=bytes:byte(45),
          x=bytes:byte(48), y=bytes:byte(49), z=bytes:byte(50)}
      end
    end
  end
  local g = s.gridBounds
  local function initial(n, step)
    if step > 0 and step <= 64 and n % step == 0 then return step end
    return math.min(64,n)
  end
  local w,h = initial(s.width,g.width), initial(s.height,g.height)
  return {w=w, h=h, depth=math.min(64,(s.width//w)*(s.height//h)), x=w//2, y=h//2, z=0}
end

-- Preview reads the same indexed composite as export. Cache it between camera moves.
local function snapshot(sprite, frame, d)
  local cols = geometry(sprite, d)
  local img = Image(sprite.spec)
  img:drawSprite(sprite, frame)
  local sheet = img.bytes
  local rows = {}
  for z = 0, d.depth-1 do
    local offset = (z//cols)*d.h*img.width + (z%cols)*d.w
    for y = 0, d.h-1 do
      local start = offset + y*img.width
      rows[#rows+1] = sheet:sub(start+1, start+d.w)
    end
  end
  local palette = framePalette(sprite, frame)
  local colors = {}
  for k = 1, #palette-1 do
    local c = palette:getColor(k)
    local faces = {}
    for axis, light in ipairs{0.69, 0.92, 1.1, 0.54} do
      local function lit(v) return math.min(255, math.floor(v*light+0.5)) end
      local r,g,b = lit(c.red),lit(c.green),lit(c.blue)
      faces[axis] = {r,g,b,c.alpha/255,string.char(r,g,b,255)}
    end
    colors[k] = faces
  end
  return {w=d.w,h=d.h,depth=d.depth,grid=table.concat(rows),colors=colors,
          x=d.x,y=d.y,z=d.z}
end

local function clamp(v, low, high)
  return math.max(low,math.min(high,v))
end

-- Orthographic grid traversal. Start at the box entry point, step across
-- the nearest cell boundary and stop at the first opaque cell.
local function render(model, camera, width, height)
  local w,h,d = model.w,model.h,model.depth
  local grid, colors = model.grid,model.colors
  local sin,cos = math.sin,math.cos
  local a,p = math.rad(camera.yaw),math.rad(camera.pitch)
  local ca,sa,cp,sp = cos(a),sin(a),cos(p),sin(p)
  local function axis(dir,n)
    if math.abs(dir)<1e-9 then dir=1e-9 end
    local sign=dir>0 and 1 or -1
    return dir,sign,math.abs(1/dir),sign>0 and 0 or n,sign>0 and n or -1
  end
  local dx,sx,tx,bx,endX = axis(-sa*cp,w)
  local dy,sy,ty,by,endY = axis(-ca*cp,h)
  local dz,sz,tz,bz,endZ = axis(-sp,d)
  local sideZ = sz<0 and 3 or 4
  local scale = camera.zoom*0.90*math.min(
    width/(math.abs(ca)*w+math.abs(sa)*h),
    height/(math.abs(sp*sa)*w+math.abs(sp*ca)*h+cp*d))
  local floor, max, min, byte = math.floor,math.max,math.min,string.byte
  local halfW,halfH,halfD = w/2,h/2,d/2
  local plane = w*h
  local function trace(u,v,background,br,bg,bb)
    local x0 = halfW + u*ca + v*sp*sa
    local y0 = halfH - u*sa + v*sp*ca
    local z0 = halfD - v*cp
    local ex,ey,ez = (bx-x0)/dx,(by-y0)/dy,(bz-z0)/dz
    local entry = max(ex,ey,ez)
    if entry>=min(ex+w*tx,ey+h*ty,ez+d*tz) then return background end
    local face = entry==ez and sideZ or (entry==ex and 1 or 2)
    local x = min(w-1,max(0,floor(x0+dx*(entry+1e-7))))
    local y = min(h-1,max(0,floor(y0+dy*(entry+1e-7))))
    local z = min(d-1,max(0,floor(z0+dz*(entry+1e-7))))
    local nx = (x+(sx>0 and 1 or 0)-x0)/dx
    local ny = (y+(sy>0 and 1 or 0)-y0)/dy
    local nz = (z+(sz>0 and 1 or 0)-z0)/dz
    local r,g,b,remain = 0,0,0,1
    while x~=endX and y~=endY and z~=endZ do
      local k = byte(grid,1+x+y*w+z*plane)
      if k~=0 and colors[k] then
        local shade = colors[k][face]
        if remain==1 and shade[4]==1 then return shade[5] end
        local amount = remain*shade[4]
        r,g,b = r+amount*shade[1],g+amount*shade[2],b+amount*shade[3]
        remain = remain-amount
        if remain<0.001 then break end
      end
      local nextT = min(nx,ny,nz)
      -- Cross tied boundaries together at a shared corner or edge.
      if nx<=nextT+1e-8 then x,nx,face=x+sx,nx+tx,1 end
      if ny<=nextT+1e-8 then y,ny,face=y+sy,ny+ty,2 end
      if nz<=nextT+1e-8 then z,nz,face=z+sz,nz+tz,sideZ end
    end
    if remain==1 then return background end
    return string.char(floor(r+remain*br+0.5),floor(g+remain*bg+0.5),
                       floor(b+remain*bb+0.5),255)
  end
  local rows,line = {},{}
  for y=1,height do
    local v = (y-0.5-height/2)/scale
    local t = floor(14*y/height)
    local br,bg,bb = 21+t,27+t,39+t
    local background=string.char(br,bg,bb,255)
    for x=1,width do
      line[x]=trace((x-0.5-width/2)/scale,v,background,br,bg,bb)
    end
    rows[y]=table.concat(line)
  end
  local output=Image(width,height,ColorMode.RGB)
  output.bytes=table.concat(rows)
  if camera.pivot then
    local x,y,z = model.x+0.5-halfW, model.y+0.5-halfH, model.z+0.5-halfD
    local px = floor(width/2+scale*(x*ca-y*sa))
    local py = floor(height/2+scale*((x*sa+y*ca)*sp-z*cp))
    local function dot(u,v,color)
      if u>=0 and v>=0 and u<width and v<height then output:drawPixel(u,v,color) end
    end
    local mint = app.pixelColor.rgba(94,255,213,255)
    local ink = app.pixelColor.rgba(12,21,38,255)
    for i=-5,5 do
      for j=-1,1 do
        dot(px+i,py+j,ink)
        dot(px+j,py+i,ink)
      end
    end
    for i=-4,4 do
      dot(px+i,py,mint)
      dot(px,py+i,mint)
    end
  end
  return output
end

local function dialog(s, settings)
  local d = settings or defaults(s)
  local stem = s.filename:match("^(.*)%.voxel%.png$") or s.filename:gsub("%.[^./\\]+$", "")
  if stem == "" then stem = "model" end
  local target = stem .. ".voxel.png"
  if app.fs.isFile(target) then target = stem .. "-export.voxel.png" end
  local dlg = Dialog{title="Export PNGvoxel"}
  dlg:label{text=string.format("%d × %d sheet  ·  current frame  ·  visible layers",s.width,s.height)}
  dlg:separator{text="Slices   ·   left to right, then down"}
  local function field(key,label)
    dlg:number{id=key, label=label, text=tostring(d[key]), decimals=0}
  end
  field("w","Width")
  field("h","Height")
  field("depth","Depth")
  dlg:separator{text="Origin   ·   first cell is 0, 0, 0"}
  field("x","X")
  field("y","Y")
  field("z","Z")
  dlg:file{id="path", label="New file", title="Export PNGvoxel",save=true,
           filename=target,entry=true,filetypes={"png","pngvoxel"}}
  dlg:button{text="Export",focus=true,onclick=function()
    local ok, err = pcall(exportSheet,s,app.frame.frameNumber,dlg.data)
    if ok then
      dlg:close()
    else
      app.alert(tostring(err))
    end
  end}
  dlg:button{text="Cancel",onclick=function() dlg:close() end}
  return dlg
end

local preview
local function openPreview(s)
  if preview then preview:close() end
  local values = defaults(s)
  local model, bitmap, timer, change, site, dragging
  local dirty, redraw, closed = true, true, false
  local camera = {yaw=32, pitch=23, zoom=1}
  local width,height = 232,190
  local dlg
  local function cleanup()
    if closed then return end
    closed = true
    if timer then timer:stop() end
    if change then pcall(function() s.events:off(change) end) end
    if site then app.events:off(site) end
    if preview == dlg then preview = nil end
    bitmap,model = nil,nil
  end
  local function refresh()
    dirty,redraw = true,true
  end
  local function update()
    if closed then return end
    if app.sprite ~= s then dlg:close(); return end
    if not redraw then return end
    redraw = false
    if dirty then
      dirty = false
      local data = dlg.data
      local ok, result = pcall(snapshot,s,app.frame.frameNumber,data)
      if ok then
        model = result
        dlg:modify{id="status",text=string.format("%d × %d × %d    /    %d columns",
          data.w,data.h,data.depth,s.width//data.w)}
      else
        model = nil
        dlg:modify{id="status",text="Check size, origin and indexed mode"}
      end
    end
    if model then
      camera.pivot = dlg.data.pivot
      local factor = dragging and 2 or 1
      bitmap = render(model, camera, width//factor, height//factor)
    else
      bitmap = nil
    end
    dlg:repaint()
  end
  local function reset()
    camera = {yaw=32,pitch=23,zoom=1}
    redraw = true
  end
  dlg = Dialog{title="PNGvoxel Preview",onclose=cleanup}
  preview = dlg
  dlg:canvas{
    id="model", width=width, height=height, hexpand=false, vexpand=false,
    onpaint=function(ev)
      local gc = ev.context
      if bitmap then
        gc:drawImage(bitmap,0,0,bitmap.width,bitmap.height,0,0,width,height)
      else
        gc.color=Color{r=24,g=31,b=45}
        gc:fillRect(Rectangle(0,0,width,height))
        gc.color=Color{r=213,g=223,b=234}
        gc:fillText("Set the slice dimensions below.",12,height//2)
      end
    end,
    onmousedown=function(ev)
      dragging={x=ev.x,y=ev.y,yaw=camera.yaw,pitch=camera.pitch}
    end,
    onmousemove=function(ev)
      if not dragging then return end
      camera.yaw=(dragging.yaw+(ev.x-dragging.x)*1.2)%360
      camera.pitch=clamp(dragging.pitch+(ev.y-dragging.y)*0.8,-89,89)
      redraw = true
    end,
    onmouseup=function() dragging=nil; redraw=true end,
    onwheel=function(ev)
      camera.zoom=clamp(camera.zoom*1.15^(-ev.deltaY),0.35,5)
      redraw=true
    end,
    ondblclick=reset
  }
  dlg:label{id="status",text="Preparing preview..."}
  dlg:newrow()
  dlg:label{text="Drag to orbit    /    Wheel to zoom"}
  dlg:separator{text="Slice size and origin"}
  local function triple(label,keys)
    dlg:newrow()
    for i,key in ipairs(keys) do
      dlg:number{id=key,label=i==1 and label or nil,decimals=0,
        text=tostring(values[key]),onchange=refresh}
    end
  end
  triple("W / H / D",{"w","h","depth"})
  triple("X / Y / Z",{"x","y","z"})
  dlg:newrow()
  dlg:check{id="pivot",text="Mark origin",selected=false,onclick=function() redraw=true end}
  dlg:newrow()
  dlg:button{text="Reset",onclick=reset}
  dlg:button{text="Refresh",onclick=refresh}
  dlg:button{text="Export...",onclick=function()
    if app.sprite == s then dialog(s,dlg.data):show() end
  end}
  dlg:button{text="Close",onclick=function() dlg:close() end}
  change=s.events:on("change",refresh)
  site=app.events:on("sitechange",refresh)
  timer=Timer{interval=0.05,ontick=update}
  dlg:show{wait=false}
  if not closed then
    update()
    timer:start()
  end
end

function init(plugin)
  plugin:newCommand{
    id="PreviewPNGvoxel", title="PNGvoxel Preview...", group="view_new",
    onenabled=function() return app.sprite ~= nil end,
    onclick=function() openPreview(app.sprite) end
  }
  plugin:newCommand{
    id="ExportPNGvoxel", title="Export PNGvoxel...", group="file_export_1",
    onenabled=function() return app.sprite ~= nil end,
    onclick=function()
      local s = app.sprite
      if s.colorMode ~= ColorMode.INDEXED then
        app.alert("PNGvoxel needs an indexed sprite. Use Sprite > Color Mode > Indexed on a copy.")
        return
      end
      dialog(s):show()
    end
  }
end

function exit(plugin)
  if preview then preview:close() end
end

return { exportSheet=exportSheet, defaults=defaults, snapshot=snapshot, render=render }
