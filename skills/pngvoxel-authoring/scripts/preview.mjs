// Diagnostic renders only. Color blending here never enters the indexed model.
import { crc32, deflateSync } from 'node:zlib';

export function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length);
  out.write(type, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}

function canvas(w, h, palette) {
  const stride = 1 + w * 3;
  const data = Buffer.alloc(stride * h);
  const put = (x, y, slot, light = 1) => {
    const offset = y * stride + 1 + x * 3,
      i = 4 * (slot - 1);
    const a = slot > 0 ? palette[i + 3] / 255 : 1;
    for (let c = 0; c < 3; c++) {
      const value = slot === -1 ? 180 : slot > 0 ? palette[i + c] : [22, 29, 44][c];
      data[offset + c] = Math.round(value * light * a + data[offset + c] * (1 - a));
    }
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, 0);
  return {
    put,
    encode() {
      const header = Buffer.alloc(13);
      header.writeUInt32BE(w);
      header.writeUInt32BE(h, 4);
      header[8] = 8;
      header[9] = 2;
      return Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(data)),
        chunk('IEND', Buffer.alloc(0)),
      ]);
    },
  };
}

export function contactSheet({ w, h, d, palette }, plates) {
  const size = Math.max(w, h, d),
    s = Math.min(24, Math.floor(288 / size)),
    tile = (size + 2) * s;
  const img = canvas(tile * 3, tile * 2, palette);
  plates.forEach((rows, i) => {
    const x0 = tile * (i % 3) + Math.floor((tile - s * rows[0].length) / 2);
    const y0 = tile * Math.floor(i / 3) + Math.floor((tile - s * rows.length) / 2);
    rows.forEach((row, v) =>
      row.forEach((slot, u) => {
        for (let y = 0; y < s; y++)
          for (let x = 0; x < s; x++)
            img.put(x0 + u * s + x, y0 + v * s + y, slot, slot ? 1 : (u + v) % 2 ? 1.38 : 1.18);
      }),
    );
  });
  return img.encode();
}

export function turntable({ w, h, d, palette, indices }) {
  const s = Math.max(1, Math.min(10, Math.floor(380 / Math.max(2 * (w + h), w + h + 2 * d))));
  const width = (w + h) * 2 * s + 24,
    height = (w + h + 2 * d) * s + 24;
  const img = canvas(width * 2, height * 2, palette);
  for (let i = 0; i < 4; i++) {
    const a = i % 2 ? h : w,
      b = i % 2 ? w : h;
    for (let z = 0; z < d; z++)
      for (let y = 0; y < b; y++)
        for (let x = 0; x < a; x++) {
          const [u, v] = [
            [x, y],
            [y, h - 1 - x],
            [w - 1 - x, h - 1 - y],
            [w - 1 - y, x],
          ][i];
          const slot = indices[(z * h + v) * w + u];
          if (!slot) continue;
          const cx = 12 + (i % 2) * width + 2 * s * (x - y + b);
          const cy = 12 + Math.floor(i / 2) * height + s * (x + y + 2 * (d - z - 1));
          for (let dx = -2 * s; dx < 2 * s; dx++) {
            const inset = Math.floor(Math.abs(dx + 0.5) / 2);
            for (let t = inset; t < 2 * s - inset; t++) img.put(cx + dx, cy + t, slot);
            for (let t = 2 * s - inset; t < 4 * s - inset; t++)
              img.put(cx + dx, cy + t, slot, dx < 0 ? 0.81 : 0.62);
          }
        }
  }
  return img.encode();
}
