import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { readVng, writeVng } from "./vng.mjs";
import {
  readPngvoxelHeader,
  readPngvoxelMetadata,
  stripPngvoxelMetadata,
  readPngvoxel,
  writePngvoxel,
} from "./pngvoxel.mjs";

function roundTrip(grid, cols) {
  const bytes = writeVng(grid);
  const png = writePngvoxel(grid, cols);
  assert.deepEqual(readVng(bytes), grid);
  assert.deepEqual(readPngvoxel(png), grid);
  assert.deepEqual(writeVng(readPngvoxel(png)), bytes);
  return png;
}
const examples = [
  "castle", "cottage", "fairy-cottage", "fairy-moon", "fairy-poppy", "glass",
  "pixie-moon", "pixie-poppy", "skeleton", "soldier", "torch", "tower", "warrior", "wizard",
];

test("all example pairs, including the partial alpha vector", () => {
  const names = readdirSync("examples").filter((n) => n.endsWith(".vng"));
  assert.deepEqual(names.sort(), examples.map((name) => name + ".vng"));
  for (const name of names) {
    const bytes = readFileSync("examples/" + name);
    const png = readFileSync("examples/" + name.replace(".vng", ".pngvoxel"));
    assert.ok(bytes.equals(writeVng(readPngvoxel(png))));
    roundTrip(readVng(new Uint8Array(bytes)));
  }
});
test("torch filenames and documented voXL boundaries", () => {
  const bytes = readFileSync("examples/torch.voxel.png");
  assert.deepEqual(bytes, readFileSync("examples/torch.pngvoxel"));
  assert.equal(bytes.readUInt32BE(33), 12);
  assert.equal(bytes.toString("ascii", 37, 41), "voXL");
  assert.equal(bytes.toString("hex", 41, 53), "010505090900020200000000");
  assert.equal(bytes.readUInt32BE(53), 0xcda09e5f);
  assert.equal(bytes.readUInt32BE(53), crc32(bytes.subarray(37, 53)));
  assert.equal(bytes.toString("ascii", 61, 65), "PLTE");
});

test("CLI accepts both suffixes, validates metadata and refuses overwrites", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pngvoxel-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const convert = (input, output) =>
    spawnSync(process.execPath, ["convert.mjs", input, output], { encoding: "utf8" });
  const expected = readFileSync("examples/torch.vng");
  for (const suffix of [".pngvoxel", ".voxel.png"]) {
    const sheet = join(dir, "test" + suffix);
    const vng = sheet + ".vng";
    const first = convert("examples/torch.vng", sheet);
    assert.equal(first.status, 0, first.stderr);
    const second = convert(sheet, vng);
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(readFileSync(vng), expected);
    assert.match(convert("examples/glass.vng", sheet).stderr, /EEXIST/);
    assert.deepEqual(writeVng(readPngvoxel(readFileSync(sheet))), new Uint8Array(expected));
  }
  const fake = join(dir, "missing.voxel.png");
  const torch = readFileSync("examples/torch.voxel.png");
  writeFileSync(fake, Buffer.concat([torch.subarray(0, 33), torch.subarray(57)]));
  assert.match(convert(fake, fake + ".vng").stderr, /Expected voXL/);
});

test("metadata export maps every voXL field, including from a 57-byte view", () => {
  for (const name of examples) {
    const bytes = readFileSync("examples/" + name + ".pngvoxel");
    const view = Buffer.concat([Buffer.of(99), bytes]).subarray(1, 58);
    const m = readPngvoxelMetadata(view);
    const payload = Buffer.from([
      m.version, m.width, m.height, m.depth, m.columns, m.flags,
      ...m.origin, ...m.reserved,
    ]);
    assert.deepEqual(payload, bytes.subarray(41, 53));
    const plain = stripPngvoxelMetadata(bytes);
    assert.deepEqual(plain, Buffer.concat([bytes.subarray(0, 33), bytes.subarray(57)]));
    assert.throws(() => readPngvoxelMetadata(plain), /Expected voXL/);
    assert.throws(() => stripPngvoxelMetadata(view));
  }
});

test("export and strip make a matching pair without overwriting files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pngvoxel-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (cmd, path) =>
    spawnSync(process.execPath, ["convert.mjs", cmd, path], { encoding: "utf8" });
  const source = readFileSync("examples/torch.pngvoxel");
  for (const [name, suffix] of [["torch.01", ".pngvoxel"], ["red torch", ".voxel.png"]]) {
    const base = join(dir, name);
    const path = base + suffix;
    writeFileSync(path, source);
    for (const [cmd, ext] of [["export", ".metadata"], ["strip", ".png"]]) {
      const result = run(cmd, path);
      assert.equal(result.status, 0, result.stderr);
      const output = base + ext;
      assert.deepEqual(readFileSync(output), readFileSync("examples/paired/torch" + ext));
      writeFileSync(output, "keep me");
      const retry = run(cmd, path);
      assert.notEqual(retry.status, 0);
      assert.match(retry.stderr, /EEXIST/);
      assert.equal(readFileSync(output, "utf8"), "keep me");
    }
    assert.deepEqual(readFileSync(path), source);
  }
  const invalid = join(dir, "broken.voxel.png");
  const corrupt = Buffer.from(source);
  corrupt[53] ^= 1;
  writeFileSync(invalid, corrupt);
  for (const cmd of ["export", "strip"]) {
    const result = run(cmd, invalid);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Bad CRC/);
  }
  assert.deepEqual(readdirSync(dir).filter(n => n.startsWith("broken")), ["broken.voxel.png"]);
});

test("published glass bytes, origin and equal RGB with distinct alpha", () => {
  const bytes = readFileSync("examples/glass.vng");
  assert.equal(
    bytes.toString("hex"),
    "564e47010202020100000220a0f08020a0f0ff0002020001010101",
  );
  const g = readVng(bytes);
  assert.deepEqual(g.origin, [1, 0, 0]);
  assert.deepEqual([...g.palette], [32, 160, 240, 128, 32, 160, 240, 255]);
  assert.deepEqual([...g.indices], [0, 2, 2, 0, 1, 1, 1, 1]);
});
test("all bit widths, unused tiles, non-byte-aligned rows and duplicate entries", () => {
  for (const [n, bits] of [
    [0, 1],
    [1, 1],
    [3, 2],
    [15, 4],
    [16, 8],
    [255, 8],
  ]) {
    const palette = new Uint8Array(n * 4).fill(1);
    const g = {
      w: 5,
      h: 3,
      d: 5,
      origin: [4, 2, 4],
      palette,
      indices: Uint8Array.from({ length: 75 }, (_, i) => n - (i % (n + 1))),
    };
    const b = roundTrip(g, 3);
    assert.equal(b[24], bits);
  }
});
test("maximum size and every nonzero alpha", () => {
  const palette = new Uint8Array(1020);
  for (let i = 1; i <= 255; i++) palette[i * 4 - 1] = i;
  const g = {
    w: 64,
    h: 64,
    d: 64,
    origin: [63, 63, 63],
    palette,
    indices: Uint8Array.from({ length: 64 ** 3 }, (_, i) => i % 256),
  };
  assert.equal(writeVng(g).length, 263175);
  roundTrip(g, 8);
});
test("reject corrupt VNG, truncated and trailing data", () => {
  const b = readFileSync("examples/glass.vng");
  for (const [pos, v] of [
    [0, 1],
    [3, 2],
    [4, 0],
    [5, 65],
    [7, 2],
    [10, 9],
    [14, 0],
    [19, 3],
  ]) {
    const bad = Buffer.from(b);
    bad[pos] = v;
    assert.throws(() => readVng(bad));
  }
  assert.throws(() => readVng(b.subarray(0, -1)));
  assert.throws(() => readVng(Buffer.concat([b, Buffer.alloc(1)])));
});
test("reject corrupt CRC, missing metadata and invalid metadata with recomputed CRC", () => {
  const b = readFileSync("examples/glass.pngvoxel");
  const bad = Buffer.from(b);
  bad[44] = 7;
  assert.throws(() => readPngvoxel(bad), /CRC/);
  assert.throws(() =>
    readPngvoxel(Buffer.concat([b.subarray(0, 33), b.subarray(57)])),
  );
  for (const [offset, v] of [
    [41, 2],
    [42, 1],
    [45, 3],
    [46, 1],
    [47, 2],
    [52, 1],
  ]) {
    const bytes = Buffer.from(b);
    bytes[offset] = v;
    bytes.writeUInt32BE(crc32(bytes.subarray(37, 53)), 53);
    assert.throws(() => readPngvoxel(bytes));
  }
});
test("metadata prefix works on typed-array slices and checks both CRCs", () => {
  const bytes = readFileSync("examples/torch.pngvoxel");
  const packed = Buffer.concat([Buffer.alloc(9), bytes]);
  const header = readPngvoxelHeader(packed.subarray(9, 66));
  assert.deepEqual(header, {
    w: 5,
    h: 5,
    d: 9,
    origin: [2, 2, 0],
    cols: 9,
    bits: 4,
  });
  assert.deepEqual(readPngvoxelHeader(bytes), header);
  assert.throws(() => readPngvoxelHeader(bytes.subarray(0, 56)));
  assert.throws(() => readPngvoxel(bytes.subarray(0, 57)));
  for (const offset of [16, 41]) {
    const bad = Buffer.from(bytes);
    bad[offset] ^= 1;
    assert.throws(() => readPngvoxelHeader(bad), /CRC/);
  }
});
function idat(payload) {
  const bytes = Buffer.alloc(payload.length + 12);
  bytes.writeUInt32BE(payload.length);
  bytes.write("IDAT", 4);
  bytes.set(payload, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}
// Replace the IDAT stream while retaining a real header, palette and IEND.
function replaceImage(src, ...pieces) {
  const start = src.indexOf("IDAT", 57) - 4;
  assert(start > 57);
  return Buffer.concat([
    src.subarray(0, start),
    ...pieces.map(idat),
    src.subarray(-12),
  ]);
}
test("all five PNG filters and multiple IDAT chunks decode the packed glass vector", () => {
  const src = readFileSync("examples/glass.pngvoxel");
  const expected = readPngvoxel(src);
  // Each 4-pixel row occupies one byte, 0x25 then 0x85, before filtering.
  for (const [filter, delta] of [0x85, 0x85, 0x60, 0x73, 0x60].entries()) {
    const stream = deflateSync(Buffer.from([filter, 0x25, filter, delta]));
    const image = replaceImage(
      src,
      stream.subarray(0, 1),
      Buffer.alloc(0),
      stream.subarray(1),
    );
    assert.deepEqual(readPngvoxel(image), expected);
  }
});
test("invalid scanlines, palette references and excess data are rejected", () => {
  const src = readFileSync("examples/glass.pngvoxel");
  for (const rows of [
    [5, 0, 0, 0],
    [0, 0xff, 0, 0],
    [0, 0, 0],
    [0, 0, 0, 0, 0],
  ]) {
    const image = replaceImage(src, deflateSync(Buffer.from(rows)));
    assert.throws(() => readPngvoxel(image));
  }
  assert.throws(() =>
    readPngvoxel(
      replaceImage(src, deflateSync(Buffer.alloc(4)), Buffer.of(46)),
    ),
  );
  assert.throws(() => readPngvoxel(Buffer.concat([src, Buffer.of(0)])));
  const g = {
    w: 1,
    h: 1,
    d: 3,
    origin: [0, 0, 0],
    palette: Uint8Array.of(0, 0, 0, 255),
    indices: Uint8Array.of(0, 0, 0),
  };
  const blank = writePngvoxel(g, 2);
  const bad = replaceImage(blank, deflateSync(Buffer.of(0, 0, 0, 0x40)));
  assert.throws(() => readPngvoxel(bad), /unused tile/);
});
