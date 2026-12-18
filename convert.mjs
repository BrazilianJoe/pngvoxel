import { closeSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import {
  readPngvoxel,
  readPngvoxelMetadata,
  stripPngvoxelMetadata,
  writePngvoxel,
} from "./pngvoxel.mjs";
import { readVng, writeVng } from "./vng.mjs";

const suffix = /\.(?:pngvoxel|voxel\.png)$/;
const usage = [
  "Usage (either .pngvoxel or .voxel.png works)",
  "  node convert.mjs export model.voxel.png",
  "  node convert.mjs strip model.voxel.png",
  "  node convert.mjs model.voxel.png model.vng",
  "  node convert.mjs model.vng model.voxel.png",
].join("\n");

function readPrefix(path) {
  const fd = openSync(path, "r");
  try {
    const prefix = Buffer.alloc(57);
    let offset = 0;
    while (offset < prefix.length) {
      const n = readSync(fd, prefix, offset, prefix.length - offset, null);
      if (!n) throw Error("Truncated PNGvoxel header");
      offset += n;
    }
    return prefix;
  } finally {
    closeSync(fd);
  }
}

function convert(first, second) {
  if (first === "export" || first === "strip") {
    if (!suffix.test(second)) throw Error(usage);
    if (first === "export") {
      const text = JSON.stringify(readPngvoxelMetadata(readPrefix(second)), null, 2) + "\n";
      return [second.replace(suffix, ".metadata"), Buffer.from(text, "utf8")];
    }
    return [second.replace(suffix, ".png"), stripPngvoxelMetadata(readFileSync(second))];
  }
  if (suffix.test(first) && second.endsWith(".vng"))
    return [second, writeVng(readPngvoxel(readFileSync(first)))];
  if (first.endsWith(".vng") && suffix.test(second))
    return [second, writePngvoxel(readVng(readFileSync(first)))];
  throw Error(usage);
}

try {
  if (process.argv.length !== 4) throw Error(usage);
  const [output, bytes] = convert(process.argv[2], process.argv[3]);
  writeFileSync(output, bytes, { flag: "wx" });
  console.log(output, bytes.length, "bytes");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
