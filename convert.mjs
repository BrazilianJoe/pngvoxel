import { readFileSync, writeFileSync } from "node:fs";
import { readPngvoxel, writePngvoxel } from "./pngvoxel.mjs";
import { readVng, writeVng } from "./vng.mjs";
const [, , input, output] = process.argv;
const isPngvoxel = (path) =>
  path?.endsWith(".pngvoxel") || path?.endsWith(".voxel.png");
let bytes;
if (isPngvoxel(input) && output?.endsWith(".vng"))
  bytes = writeVng(readPngvoxel(readFileSync(input)));
else if (input?.endsWith(".vng") && isPngvoxel(output))
  bytes = writePngvoxel(readVng(readFileSync(input)));
else
  throw Error("Use node convert.mjs model.pngvoxel model.vng or the reverse. Both .pngvoxel and .voxel.png are supported.");
writeFileSync(output, bytes, { flag: "wx" });
console.log(output, bytes.length, "bytes");
