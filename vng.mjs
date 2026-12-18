// Browser and Node. Palette holds RGBA entries for slots 1..N. Slot 0 is implicit.
export function checkShape(w, h, d, origin) {
  const dims = [w, h, d];
  if (!dims.every((v) => Number.isInteger(v) && v >= 1 && v <= 64))
    throw Error("Invalid dimensions");
  if (
    origin?.length !== 3 ||
    !dims.every(
      (n, i) => Number.isInteger(origin[i]) && origin[i] >= 0 && origin[i] < n,
    )
  )
    throw Error("Invalid origin");
}

export function validate({ w, h, d, origin, palette, indices }) {
  checkShape(w, h, d, origin);
  if (
    !(palette instanceof Uint8Array) ||
    palette.length % 4 ||
    palette.length > 1020
  )
    throw Error("Invalid RGBA palette");
  if (!(indices instanceof Uint8Array) || indices.length !== w * h * d)
    throw Error("Invalid grid size");
  const n = palette.length / 4;
  for (let i = 3; i < palette.length; i += 4)
    if (palette[i] === 0) throw Error("Only air may be fully transparent");
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] > n) throw Error("Undefined palette slot");
  }
}

export function readVng(bytes) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 11 ||
    bytes[0] !== 86 ||
    bytes[1] !== 78 ||
    bytes[2] !== 71
  )
    throw Error("Expected VNG");
  if (bytes[3] !== 1) throw Error("Unsupported VNG version");
  const [, , , , w, h, d, x, y, z, n] = bytes;
  const start = 11 + 4 * n;
  if (bytes.length !== start + w * h * d) throw Error("Invalid VNG length");
  const grid = {
    w,
    h,
    d,
    origin: [x, y, z],
    palette: bytes.subarray(11, start),
    indices: bytes.subarray(start),
  };
  validate(grid);
  return grid;
}

export function writeVng(grid) {
  validate(grid);
  const { w, h, d, origin, palette, indices } = grid;
  const bytes = new Uint8Array(11 + palette.length + indices.length);
  bytes.set([86, 78, 71, 1, w, h, d, origin[0], origin[1], origin[2], palette.length / 4]);
  bytes.set(palette, 11);
  bytes.set(indices, 11 + palette.length);
  return bytes;
}
