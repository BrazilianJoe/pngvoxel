import { crc32, deflateSync, inflateSync } from "node:zlib";
import { checkShape, validate } from "./vng.mjs";

const signature = Buffer.from("89504e470d0a1a0a", "hex");
function chunk(type, data) {
  const bytes = Buffer.alloc(12 + data.length);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4, 4, "ascii");
  bytes.set(data, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

function paeth(a, b, c) {
  const p = a + b - c,
    x = Math.abs(p - a),
    y = Math.abs(p - b),
    z = Math.abs(p - c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}

function chunkAt(b, start, expectedType) {
  if (start + 12 > b.length) throw Error("Truncated PNG chunk");
  // A different chunk may extend beyond the 57-byte prefix.
  const type = b.toString("latin1", start + 4, start + 8);
  if (expectedType && type !== expectedType)
    throw Error("Expected " + expectedType + " chunk at byte " + start);
  const size = b.readUInt32BE(start);
  const end = start + 8 + size;
  if (size > 0x7fffffff || end + 4 > b.length)
    throw Error("Invalid PNG length");
  if (crc32(b.subarray(start + 4, end)) !== b.readUInt32BE(end))
    throw Error("Bad CRC");
  return {
    type,
    data: b.subarray(start + 8, end),
    next: end + 4,
  };
}
// Only the signature, IHDR and voXL are checked here. The palette and pixels
// are intentionally untouched so callers can inspect a 57-byte prefix.
export function readPngvoxelHeader(input) {
  if (!(input instanceof Uint8Array)) throw TypeError("Expected Uint8Array");
  const b = Buffer.from(
    input.buffer,
    input.byteOffset,
    Math.min(57, input.byteLength),
  );
  if (!signature.equals(b.subarray(0, 8))) throw Error("Expected PNG");
  const { data: ih, next } = chunkAt(b, 8, "IHDR");
  if (
    ih.length !== 13 ||
    ih[9] !== 3 ||
    ih[10] ||
    ih[11] ||
    ih[12] ||
    ![1, 2, 4, 8].includes(ih[8])
  )
    throw Error("Invalid indexed PNG profile");
  const { data: meta } = chunkAt(b, next, "voXL");
  if (
    meta.length !== 12 ||
    meta[0] !== 1 ||
    meta[5] ||
    meta[9] ||
    meta[10] ||
    meta[11]
  )
    throw Error("Invalid voXL version or reserved fields");
  const [, w, h, d, cols, , x, y, z] = meta,
    origin = [x, y, z];
  checkShape(w, h, d, origin);
  const { W, H } = layout({ w, h, d }, cols, ih[8]);
  if (ih.readUInt32BE(0) !== W || ih.readUInt32BE(4) !== H)
    throw Error("Wrong atlas size");
  return { w, h, d, origin, cols, bits: ih[8] };
}

// Return only the voXL fields. Like readPngvoxelHeader, this needs 57 bytes.
export function readPngvoxelMetadata(input) {
  const { w, h, d, cols, origin } = readPngvoxelHeader(input);
  return {
    version: input[41],
    width: w,
    height: h,
    depth: d,
    columns: cols,
    flags: input[46],
    origin,
    reserved: Array.from(input.subarray(50, 53)),
  };
}

// PNGvoxel v1 fixes voXL immediately after IHDR, at offsets 33 through 56.
export function stripPngvoxelMetadata(input) {
  readPngvoxel(input);
  return Buffer.concat([input.subarray(0, 33), input.subarray(57)]);
}

function layout({ w, h, d }, cols, bits) {
  if (!Number.isInteger(cols) || cols < 1 || cols > d)
    throw Error("Invalid columns");
  const W = w * cols,
    H = h * Math.ceil(d / cols),
    stride = 1 + Math.ceil((W * bits) / 8);
  return { W, H, stride };
}
export function readPngvoxel(input) {
  const { w, h, d, origin, cols, bits } = readPngvoxelHeader(input);
  const b = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const { data: plte, next } = chunkAt(b, 57, "PLTE");
  const { data: trns, next: offset } = chunkAt(b, next, "tRNS");
  if (
    plte.length < 3 ||
    plte.length > 3 * 2 ** bits ||
    plte.length % 3 ||
    plte[0] ||
    plte[1] ||
    plte[2] ||
    trns[0] !== 0 ||
    trns.length > plte.length / 3 ||
    trns.subarray(1).some((a) => a === 0)
  )
    throw Error("Invalid air or palette");
  const palette = new Uint8Array((plte.length / 3 - 1) * 4);
  for (let i = 1; i < plte.length / 3; i++) {
    palette.set(plte.subarray(3 * i, 3 * i + 3), 4 * (i - 1));
    palette[4 * i - 1] = trns[i] ?? 255;
  }

  const grid = { w, h, d, origin, palette };
  const { W, H, stride } = layout(grid, cols, bits);
  const parts = [];
  let part = chunkAt(b, offset, "IDAT");
  while (part.type === "IDAT") {
    if (part.data.length) parts.push(part.data);
    part = chunkAt(b, part.next);
  }
  if (part.type !== "IEND" || part.data.length || part.next !== b.length)
    throw Error("Expected final empty IEND");
  const data = Buffer.concat(parts);
  const { buffer: rows, engine } = inflateSync(data, {
    info: true,
    maxOutputLength: stride * H,
  });
  if (rows.length !== stride * H || engine.bytesWritten !== data.length)
    throw Error("Wrong image stream length");
  const indices = new Uint8Array(w * h * d);
  for (let v = 0; v < H; v++) {
    const start = v * stride,
      filter = rows[start];
    if (filter > 4) throw Error("Unknown PNG filter");
    for (let k = 1; k < stride; k++) {
      const i = start + k;
      const a = k > 1 ? rows[i - 1] : 0,
        b = v ? rows[i - stride] : 0,
        c = v && k > 1 ? rows[i - stride - 1] : 0;
      rows[i] +=
        filter === 0
          ? 0
          : filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? (a + b) >> 1
                : paeth(a, b, c);
    }
    for (let u = 0; u < W; u++) {
      const bit = u * bits;
      const i =
        (rows[start + 1 + (bit >> 3)] >> (8 - bits - (bit & 7))) &
        ((1 << bits) - 1);
      const z = Math.floor(v / h) * cols + Math.floor(u / w);
      if (z < d) indices[(z * h + (v % h)) * w + (u % w)] = i;
      else if (i) throw Error("Nonempty unused tile");
    }
  }
  grid.indices = indices;
  validate(grid);
  return grid;
}

export function writePngvoxel(grid, cols = Math.ceil(Math.sqrt(grid.d))) {
  validate(grid);
  const { w, h, d, origin, palette, indices } = grid;
  const bits = [1, 2, 4, 8].find((b) => palette.length / 4 < 2 ** b);
  const { W, H, stride } = layout(grid, cols, bits);
  const ih = Buffer.alloc(13);
  ih.writeUInt32BE(W);
  ih.writeUInt32BE(H, 4);
  ih[8] = bits;
  ih[9] = 3;
  const rows = Buffer.alloc(stride * H);
  for (let z = 0; z < d; z++)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const bit = ((z % cols) * w + x) * bits;
        const start = (Math.floor(z / cols) * h + y) * stride + 1;
        rows[start + (bit >> 3)] |=
          indices[(z * h + y) * w + x] << (8 - bits - (bit & 7));
      }
  const plte = Buffer.alloc(3 + (3 * palette.length) / 4),
    alpha = [0];
  for (let i = 0; i < palette.length; i += 4) {
    plte.set(palette.subarray(i, i + 3), 3 + (3 * i) / 4);
    alpha.push(palette[i + 3]);
  }
  while (alpha.at(-1) === 255) alpha.pop();
  return Buffer.concat([
    signature,
    chunk("IHDR", ih),
    chunk(
      "voXL",
      Buffer.from([
        1,
        w,
        h,
        d,
        cols,
        0,
        origin[0],
        origin[1],
        origin[2],
        0,
        0,
        0,
      ]),
    ),
    chunk("PLTE", plte),
    chunk("tRNS", Buffer.from(alpha)),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
