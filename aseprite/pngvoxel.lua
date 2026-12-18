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

local function exportSheet(sprite, frame, d)
  local cols = geometry(sprite, d)
  local target = d.path
  check(target:match("%.voxel%.png$") or target:match("%.pngvoxel$"),
    "Choose a filename ending in .voxel.png or .pngvoxel.")
  check(not app.fs.isFile(target), "Choose a new filename. The destination already exists.")
  local palette = sprite.palettes[1]
  for i = 1, #sprite.palettes do
    local p = sprite.palettes[i]
    if p.frame.frameNumber <= frame then palette = p end
  end
  check(#palette >= 1 and #palette <= 256, "Use a palette with at most 256 entries.")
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

local function dialog(s)
  local d = defaults(s)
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

function init(plugin)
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

function exit(plugin) end

return { exportSheet=exportSheet, defaults=defaults }
