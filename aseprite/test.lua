-- Run from the repository root in Aseprite batch mode. See aseprite/README.md.
local mod = dofile("aseprite/pngvoxel.lua")
local out = assert(app.params["out"], "Provide a fresh output directory")
local command
init({newCommand=function(_,spec) command=spec end})
assert(command.id=="ExportPNGvoxel" and command.group=="file_export_1")

local function read(path)
  local file = assert(io.open(path,"rb"))
  local data = file:read("a")
  file:close()
  return data
end

for _, item in ipairs{{"torch",5,5,9,2,2,0},{"glass",2,2,2,1,0,0},{"cottage",43,43,40,21,21,0}} do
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
  d.x=w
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
