import { decodeSheet } from './sheet-png.mjs';

const hex = (n) => n.toString(16).padStart(8, '0');
function triple(text) {
  if (!/^\d+,\d+,\d+$/.test(text)) throw Error('Expected three comma-separated integers');
  return text.split(',').map(Number);
}
function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

export function extract(bytes, names, options) {
  const { w: width, h: height, pixels, palette } = decodeSheet(bytes);
  const order = options.order?.split(',') ?? names;
  if (order.length !== 6 || !names.every((name) => order.includes(name)))
    throw Error('Expected all six view names once');
  const columns = Number(options.columns ?? 3);
  if (![1, 2, 3, 6].includes(columns) || width % columns || height % (6 / columns))
    throw Error('Sheet must divide exactly into six equal panels');
  const tw = width / columns,
    th = height / (6 / columns);
  const rgba = (value) => (palette.length ? palette[value] : value);
  const background = options.background ?? 'auto';
  const corners = [pixels[0], pixels[width - 1], pixels[pixels.length - width], pixels.at(-1)].map(
    rgba,
  );
  let key;
  if (background === 'auto') {
    if (!pixels.some((p) => (rgba(p) & 255) === 0)) {
      if (!corners.every((c) => c === corners[0]))
        throw Error('Specify --background RRGGBB or transparent');
      key = corners[0];
    }
  } else if (background !== 'transparent') {
    if (!/^[a-fA-F0-9]{6}$/.test(background)) throw Error('Invalid background');
    key = parseInt(background + 'ff', 16);
  }
  // Diagnostic previews use this exact matte, checker and unspecified paint.
  const preview =
    background === 'auto' &&
    key === 0x161d2cff &&
    pixels.some((p) => rgba(p) === 0x1a2234ff) &&
    pixels.some((p) => rgba(p) === 0x1e283dff);
  const air = (c) => !(c & 255) || c === key || (preview && (c === 0x1a2234ff || c === 0x1e283dff));
  const colors = [],
    slots = new Map();
  function slot(p) {
    const c = rgba(p);
    if (air(c)) return 0;
    if (preview && c === 0xb4b4b4ff) return '?';
    if (!slots.has(p)) {
      if (colors.length >= 255)
        throw Error('More than 255 solid colors. Use flat, unlit pixel art.');
      slots.set(p, colors.push(hex(c)));
    }
    return slots.get(p);
  }
  // Keep duplicate and unused non-air indexed entries in file order.
  palette.forEach((_, i) => slot(i));
  const panels = {};
  let pitch = 0;
  for (const [i, name] of order.entries()) {
    const offset = (i % columns) * tw + Math.floor(i / columns) * th * width;
    let x0 = tw,
      y0 = th,
      x1 = -1,
      y1 = -1;
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        if (air(rgba(pixels[offset + y * width + x]))) continue;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    if (x1 < 0) throw Error('Empty panel ' + name);
    const w = x1 - x0 + 1,
      h = y1 - y0 + 1;
    panels[name] = { offset, x0, y0, w, h };
    pitch = gcd(gcd(pitch, w), h);
    // Ignore arbitrary padding, but require a shared nearest-neighbor pitch.
    for (let y = 0; y < h && pitch > 1; y++)
      for (let x = 0; x < w && pitch > 1; x++) {
        const p = offset + (y + y0) * width + x + x0;
        if (x % pitch && slot(pixels[p]) !== slot(pixels[p - 1])) pitch = gcd(pitch, x);
        if (y % pitch && slot(pixels[p]) !== slot(pixels[p - width])) pitch = gcd(pitch, y);
      }
  }
  const scale = Number(options.scale ?? pitch);
  if (!Number.isInteger(scale) || scale < 1 || pitch % scale)
    throw Error('Inconsistent scale or nonuniform pixel blocks');
  const { front, right } = panels;
  const [w, h, d] = options.size
    ? triple(options.size)
    : [front.w / scale, right.w / scale, front.h / scale];
  if (![w, h, d].every((n) => n >= 1 && n <= 64))
    throw Error('Expected 1..64 cells per axis. Check scale and antialiasing.');
  const origin = options.origin
    ? triple(options.origin)
    : [Math.floor(w / 2), Math.floor(h / 2), 0];
  const views = {};
  for (const [i, name] of names.entries()) {
    const p = panels[name],
      u = i === 1 || i === 3 ? h : w,
      v = i < 4 ? d : h;
    const x0 = options.size ? Math.floor((tw - u * scale) / 2) : p.x0;
    const y0 = options.size ? Math.floor((th - v * scale) / 2) : p.y0;
    if (
      x0 < 0 ||
      y0 < 0 ||
      p.x0 < x0 ||
      p.y0 < y0 ||
      p.x0 + p.w > x0 + u * scale ||
      p.y0 + p.h > y0 + v * scale ||
      (!options.size && (u * scale !== p.w || v * scale !== p.h)) ||
      (p.x0 - x0) % scale ||
      (p.y0 - y0) % scale
    )
      throw Error(name + ' does not fit the shared dimensions. Check order, crop and scale.');
    views[name] = Array.from({ length: v }, (_, y) =>
      Array.from({ length: u }, (_, x) =>
        slot(pixels[p.offset + (y0 + y * scale) * width + x0 + x * scale]),
      ),
    );
  }
  if (!colors.length) throw Error('No specified material');
  return {
    source: { w, h, d, origin, colors, views, fill: 'nearest', edits: [] },
    scale,
    preview,
    background: key === undefined ? 'transparent' : hex(key),
  };
}
