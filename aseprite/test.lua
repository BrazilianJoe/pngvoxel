-- Run from the repository root in Aseprite batch mode. See aseprite/README.md.
local mod = dofile("aseprite/pngvoxel.lua")
local out = assert(app.params["out"], "Provide a fresh output directory")
local commands = {}
init({newCommand=function(_,spec) commands[spec.id]=spec.group end})
assert(commands.ExportPNGvoxel=="file_export_1")
assert(commands.PreviewPNGvoxel=="view_new")

local function read(path)
  local file = assert(io.open(path,"rb"))
  local data = file:read("a")
  file:close()
  return data
end

for _, item in ipairs{
  {"torch",5,5,9,2,2,0},
  {"glass",2,2,2,1,0,0},
  {"cottage",43,43,40,21,21,0},
  {"castle",52,61,54,26,26,0},
  {"tower",28,38,64,15,15,0},
  {"soldier",49,38,63,22,23,0},
  {"skeleton",53,32,58,34,18,0},
  {"warrior",54,42,62,27,26,0},
  {"wizard",45,34,63,24,19,0},
  {"fairy-poppy",41,22,44,20,10,0},
  {"fairy-moon",51,21,48,25,10,0},
  {"pixie-poppy",15,9,15,7,3,0},
  {"pixie-moon",15,7,15,7,3,0},
  {"fairy-cottage",61,41,40,30,20,0}
} do
  local name,w,h,depth,x,y,z = table.unpack(item)
  local path = app.fs.joinPath(out, name..".voxel.png")
  assert(not app.fs.isFile(path))
  local src = read("examples/"..name..".pngvoxel")
  local f = assert(io.open(path,"wb"))
  assert(f:write(src))
  f:close()
  local sprite = assert(app.open(path))
  local d = mod.defaults(sprite)
  assert(d.w==w and d.h==h and d.depth==depth)
  assert(d.x==x and d.y==y and d.z==z)
  d.path = app.fs.joinPath(out, name.."-export.voxel.png")
  local model = mod.snapshot(sprite,1,d)
  local reference = read("examples/"..name..".vng")
  assert(model.grid == reference:sub(12+4*reference:byte(11)))
  assert(#model.grid == w*h*depth)
  local base = mod.render(model,{yaw=32,pitch=23,zoom=1},160,128)
  local other = mod.render(model,{yaw=60,pitch=-20,zoom=1},160,128)
  local marked = mod.render(model,{yaw=32,pitch=23,zoom=1,pivot=true},160,128)
  assert(base.bytes ~= other.bytes and base.bytes ~= marked.bytes)
  assert(base:saveAs(app.fs.joinPath(out,name.."-preview.png")))
  d.x=w
  assert(not pcall(mod.snapshot,sprite,1,d))
  assert(not pcall(mod.exportSheet,sprite,1,d))
  d.x=x+0.0
  mod.exportSheet(sprite,1,d)
  local data = read(d.path)
  assert(data:sub(42,53)==src:sub(42,53))
  assert(not pcall(mod.exportSheet,sprite,1,d))
  assert(read(d.path)==data)
  assert(read(path)==src)
  sprite:close()
  print(name.." passed")
end
