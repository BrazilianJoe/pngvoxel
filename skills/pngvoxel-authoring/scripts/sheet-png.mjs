// Ordinary pixel-art PNGs have a different contract from PNGvoxel bricks.
// Preserve palette indices and straight alpha. No browser canvas conversion.
import { crc32, inflateSync, deflateSync } from 'node:zlib';
import { chunk } from './preview.mjs';

const signature = Buffer.from('89504e470d0a1a0a', 'hex');
function paeth(a, b, c) {
  const x = Math.abs(b - c),
    y = Math.abs(a - c),
    z = Math.abs(a + b - 2 * c);
  return x <= y && x <= z ? a : y <= z ? b : c;
}

export function decodeSheet(bytes) {
  if (!bytes.subarray(0, 8).equals(signature)) throw Error('Expected PNG signature');
  let pos = 8;
  function next() {
    if (pos + 12 > bytes.length) throw Error('Truncated PNG');
    const n = bytes.readUInt32BE(pos),
      end = pos + 8 + n;
    if (end + 4 > bytes.length || crc32(bytes.subarray(pos + 4, end)) !== bytes.readUInt32BE(end))
      throw Error('PNG length or CRC mismatch');
    const tag = bytes.toString('latin1', pos + 4, pos + 8),
      data = bytes.subarray(pos + 8, end);
    pos = end + 4;
    return { tag, data };
  }
  const header = next(),
    ih = header.data;
  if (header.tag !== 'IHDR' || ih.length !== 13) throw Error('Invalid IHDR');
  const w = ih.readUInt32BE(),
    h = ih.readUInt32BE(4),
    bits = ih[8],
    type = ih[9];
  if (!w || !h || w > 8192 || h > 8192 || w * h > 16777216)
    throw Error('Sheet exceeds image bounds');
  const channels = [1, 0, 3, 1, 2, 0, 4][type];
  if (
    !channels ||
    (bits !== 8 && !([0, 3].includes(type) && [1, 2, 4].includes(bits))) ||
    ih[10] ||
    ih[11] ||
    ih[12]
  )
    throw Error('Use non-interlaced RGB, RGBA, gray or indexed PNG up to 8 bits');
  let plte,
    alpha,
    ended = false;
  const parts = [];
  for (;;) {
    const { tag, data } = next();
    if (tag === 'IEND') {
      if (data.length || pos !== bytes.length || !parts.length) throw Error('Invalid PNG end');
      break;
    }
    if (tag === 'IDAT') {
      if (ended || (type === 3 && !plte)) throw Error('Invalid IDAT order');
      if (parts.length >= 65536) throw Error('Too many IDAT chunks');
      parts.push(data);
      continue;
    }
    if (parts.length) ended = true;
    if (tag === 'PLTE') {
      if (
        plte ||
        alpha ||
        ended ||
        type === 0 ||
        type === 4 ||
        !data.length ||
        data.length % 3 ||
        data.length > 3 * (type === 3 ? 2 ** bits : 256)
      )
        throw Error('Invalid PLTE');
      plte = data;
    } else if (tag === 'tRNS') {
      if (
        alpha ||
        ended ||
        !(type === 3
          ? plte && data.length > 0 && data.length <= plte.length / 3
          : type === 0
            ? data.length === 2
            : type === 2 && data.length === 6)
      )
        throw Error('Invalid tRNS');
      alpha = data;
    } else if (tag === 'acTL' || tag === 'voXL' || !/^[a-z][a-zA-Z][A-Z][a-zA-Z]$/.test(tag)) {
      throw Error('Unsupported sheet chunk ' + tag);
    }
  }
  const stride = 1 + Math.ceil((w * bits * channels) / 8),
    size = stride * h,
    stream = Buffer.concat(parts);
  const { buffer: rows, engine } = inflateSync(stream, { info: true, maxOutputLength: size });
  if (rows.length !== size || engine.bytesWritten !== stream.length)
    throw Error('Invalid image stream');
  for (let y = 0; y < h; y++) {
    const start = y * stride,
      filter = rows[start];
    if (filter > 4) throw Error('Invalid filter');
    for (let x = 1; x < stride; x++) {
      const i = start + x;
      const a = x > channels ? rows[i - channels] : 0,
        b = y ? rows[i - stride] : 0;
      const c = y && x > channels ? rows[i - stride - channels] : 0;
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
  }
  const palette = [];
  if (type === 3)
    for (let i = 0; i < plte.length; i += 3)
      palette.push(plte.readUIntBE(i, 3) * 256 + (alpha?.[i / 3] ?? 255));
  const pixels = new Uint32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * stride + 1 + Math.floor((x * bits * channels) / 8),
        p = y * w + x;
      if (type === 3 || type === 0) {
        const limit = (1 << bits) - 1,
          v = (rows[i] >> (8 - bits - ((x * bits) % 8))) & limit;
        if (type === 3 && v >= palette.length) throw Error('Undefined PNG palette index');
        pixels[p] =
          type === 3 ? v : v * (255 / limit) * 0x1010100 + (v === alpha?.readUInt16BE(0) ? 0 : 255);
      } else if (type === 4) pixels[p] = rows[i] * 0x1010100 + rows[i + 1];
      else if (type === 6) pixels[p] = rows.readUInt32BE(i);
      else {
        const clear =
          alpha &&
          rows[i] === alpha.readUInt16BE(0) &&
          rows[i + 1] === alpha.readUInt16BE(2) &&
          rows[i + 2] === alpha.readUInt16BE(4);
        pixels[p] = rows.readUIntBE(i, 3) * 256 + (clear ? 0 : 255);
      }
    }
  return { w, h, pixels, palette };
}

// A clean 3 by 2 source sheet with no metadata, checkerboard, lighting or text.
export function encodeSheet({ w, h, d, palette }, plates, scale) {
  const tile = (Math.max(w, h, d) + 2) * scale,
    width = tile * 3,
    height = tile * 2;
  if (width * height > 16777216) throw Error('Reduce sheet scale');
  const ih = Buffer.alloc(13);
  ih.writeUInt32BE(width);
  ih.writeUInt32BE(height, 4);
  ih[8] = 8;
  ih[9] = 3;
  const rgb = Buffer.alloc(3 * (1 + palette.length / 4)),
    alpha = Buffer.alloc(1 + palette.length / 4);
  for (let i = 1; i < alpha.length; i++) {
    rgb.set(palette.subarray(4 * i - 4, 4 * i - 1), 3 * i);
    alpha[i] = palette[4 * i - 1];
  }
  const data = Buffer.alloc((width + 1) * height);
  plates.forEach((rows, i) => {
    const x = tile * (i % 3) + Math.floor((tile - rows[0].length * scale) / 2);
    const y = tile * Math.floor(i / 3) + Math.floor((tile - rows.length * scale) / 2);
    rows.forEach((row, v) =>
      row.forEach((value, u) => {
        for (let j = 0; j < scale; j++) {
          const start = (width + 1) * (y + v * scale + j) + 1 + x + u * scale;
          data.fill(value, start, start + scale);
        }
      }),
    );
  });
  return Buffer.concat([
    signature,
    chunk('IHDR', ih),
    chunk('PLTE', rgb),
    chunk('tRNS', alpha),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
