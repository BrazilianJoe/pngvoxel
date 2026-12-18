import { readFileSync, writeFileSync } from "node:fs";
import { readPngvoxel, writePngvoxel } from "./pngvoxel.mjs";
import { readVng, writeVng } from "./vng.mjs";
const [, , input, output] = process.argv;
let bytes;
if (input?.endsWith(".pngvoxel") && output?.endsWith(".vng"))
  bytes = writeVng(readPngvoxel(readFileSync(input)));
else if (input?.endsWith(".vng") && output?.endsWith(".pngvoxel"))
  bytes = writePngvoxel(readVng(readFileSync(input)));
else
  throw Error("Use node convert.mjs model.pngvoxel model.vng or the reverse");
writeFileSync(output, bytes, { flag: "wx" });
console.log(output, bytes.length, "bytes");
