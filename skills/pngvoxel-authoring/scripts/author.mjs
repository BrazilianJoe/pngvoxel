import { parseArgs } from 'node:util';
import { extract } from './extract.mjs';
import { encodeSheet } from './sheet-png.mjs';
import { statSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deepStrictEqual } from 'node:assert';
import { contactSheet, turntable } from './preview.mjs';

// Use the published reference codec, including when this skill is installed separately.
const checkout = fileURLToPath(new URL('../../../', import.meta.url));
const root = process.env.PNGVOXEL_ROOT || checkout;
const moduleAt = (name) => pathToFileURL(join(root, name)).href;
const { readPngvoxel, writePngvoxel, readPngvoxelMetadata } = await import(
  moduleAt('pngvoxel.mjs')
);
const { checkShape } = await import(moduleAt('vng.mjs'));

const names = ['front', 'right', 'back', 'left', 'top', 'bottom'];
const symbols = '.123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const sizes = ({ w, h, d }) => [
  [w, d],
  [h, d],
  [w, d],
  [h, d],
  [w, h],
  [w, h],
];

function parse(source) {
  const {
    w,
    h,
    d,
    origin,
    colors,
    views,
    fill = 1,
    columns = Math.ceil(Math.sqrt(d)),
    edits = [],
  } = source;
  checkShape(w, h, d, origin);
  if (!Array.isArray(origin) || !Number.isInteger(columns) || columns < 1 || columns > d)
    throw Error('Invalid origin or columns');
  if (
    !Array.isArray(colors) ||
    !colors.length ||
    colors.length > 255 ||
    colors.some((c) => typeof c !== 'string' || !/^[\da-f]{8}$/i.test(c) || c.endsWith('00'))
  )
    throw Error('Expected 1..255 RRGGBBAA colors with nonzero alpha');
  const slot = (i) => Number.isInteger(i) && i >= 0 && i <= colors.length;
  if (fill !== 'nearest' && (!slot(fill) || !fill)) throw Error('Invalid solid fill');
  const grid = { w, h, d, origin, palette: Buffer.from(colors.join(''), 'hex') };
  const plates = names.map((name, i) => {
    const rows = views?.[name],
      [width, height] = sizes(grid)[i];
    if (!Array.isArray(rows) || rows.length !== height)
      throw Error(name + ' needs ' + height + ' rows');
    return rows.map((row, v) => {
      if (!(Array.isArray(row) || typeof row === 'string') || row.length !== width)
        throw Error(name + ' row ' + v + ' needs ' + width + ' pixels');
      return Array.from(row, (token, u) => {
        if (token === '?') return -1; // solid, unconstrained material
        const value = typeof token === 'string' ? symbols.indexOf(token) : token;
        if (!slot(value)) throw Error('Unknown slot at ' + name + ' ' + u + ',' + v);
        return value;
      });
    });
  });
  if (!Array.isArray(edits)) throw Error('Expected an array of edits');
  for (const edit of edits) {
    if (
      !Array.isArray(edit) ||
      edit.length !== 7 ||
      !slot(edit[6]) ||
      ![w, h, d].every(
        (n, i) =>
          Number.isInteger(edit[i]) &&
          Number.isInteger(edit[i + 3]) &&
          edit[i] >= 0 &&
          edit[i] <= edit[i + 3] &&
          edit[i + 3] < n,
      )
    )
      throw Error('Invalid inclusive edit box');
  }
  return { grid, plates, columns, fill, edits };
}

// Independent camera walks for checking the serialized volume, nearest cell first.
function project({ w, h, d, indices }) {
  const rays = [
    (u, v, t) => [u, h - 1 - t, d - 1 - v],
    (u, v, t) => [w - 1 - t, h - 1 - u, d - 1 - v],
    (u, v, t) => [w - 1 - u, t, d - 1 - v],
    (u, v, t) => [t, u, d - 1 - v],
    (u, v, t) => [u, v, d - 1 - t],
    (u, v, t) => [u, h - 1 - v, t],
  ];
  return sizes({ w, h, d }).map(([width, height], i) =>
    Array.from({ length: height }, (_, v) =>
      Array.from({ length: width }, (_, u) => {
        for (let t = 0; t < [h, w, h, w, d, d][i]; t++) {
          const [x, y, z] = rays[i](u, v, t);
          const value = indices[(z * h + y) * w + x];
          if (value) return value;
        }
        return 0;
      }),
    ),
  );
}

function carve({ grid, plates, edits, fill }, cuts, hits) {
  const { w, h, d } = grid;
  const [front, right, back, left, top, bottom] = plates;
  const cells = new Uint8Array(w * h * d);
  const index = (x, y, z) => (z * h + y) * w + x;
  const each = (fn) => {
    for (let z = 0; z < d; z++)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fn(x, y, z, index(x, y, z));
  };
  each((x, y, z, k) => {
    const v = d - 1 - z;
    if (
      front[v][x] &&
      back[v][w - 1 - x] &&
      right[v][h - 1 - y] &&
      left[v][y] &&
      top[y][x] &&
      bottom[h - 1 - y][x]
    )
      cells[k] = fill === 'nearest' ? 1 : fill;
  });
  const hull = cells.reduce((n, c) => n + Number(!!c), 0);
  for (const [x0, y0, z0, x1, y1, z1, value] of edits)
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++) cells.fill(value, index(x0, y, z), index(x1, y, z) + 1);

  // Only visible cells inherit paint. A hole can reveal a deeper surface.
  const painted = new Uint8Array(cells.length);
  const seen = plates.map((p) => new Uint8Array(p.length * p[0].length));
  function paint(i, u, v, k) {
    const pixel = v * plates[i][0].length + u;
    if (seen[i][pixel]) return;
    seen[i][pixel] = 1;
    const value = plates[i][v][u];
    if (value <= 0) return;
    if (hits) {
      if (!hits.has(k)) hits.set(k, []);
      hits.get(k).push({ i, u, v, value });
      return;
    }
    if (painted[k] && painted[k] !== value) {
      if (cuts) {
        cuts.add(k);
        return;
      }
      throw Error(
        'Conflicting paint at XYZ ' +
          [k % w, Math.floor(k / w) % h, Math.floor(k / (w * h))] +
          ' from ' +
          names[i] +
          ' pixel ' +
          [u, v] +
          '. Align references or mark an unspecified material with ?',
      );
    }
    painted[k] = value;
  }
  each((x, y, z, k) => {
    if (cells[k]) {
      paint(2, w - 1 - x, d - 1 - z, k);
      paint(3, y, d - 1 - z, k);
      paint(5, x, h - 1 - y, k);
    }
    const r = cells.length - 1 - k;
    if (cells[r]) {
      paint(0, w - 1 - x, z, r);
      paint(1, y, z, r);
      paint(4, w - 1 - x, h - 1 - y, r);
    }
  });
  // Grow color from visible faces through solid neighbors only. Frozen RGB
  // samples and cavities stay intact. An isolated unseen solid falls back to 1.
  if (fill === 'nearest' && !hits && !cuts?.size) {
    const queue = new Uint32Array(cells.length);
    let end = 0;
    for (let k = 0; k < cells.length; k++) if (painted[k]) queue[end++] = k;
    function visit(k, value) {
      if (cells[k] && !painted[k]) {
        painted[k] = value;
        queue[end++] = k;
      }
    }
    for (let head = 0; head < end; head++) {
      const k = queue[head],
        x = k % w,
        y = Math.floor(k / w) % h,
        value = painted[k];
      if (x) visit(k - 1, value);
      if (x + 1 < w) visit(k + 1, value);
      if (y) visit(k - w, value);
      if (y + 1 < h) visit(k + w, value);
      if (k >= w * h) visit(k - w * h, value);
      if (k + w * h < cells.length) visit(k + w * h, value);
    }
  }
  for (let k = 0; k < cells.length; k++) if (painted[k]) cells[k] = painted[k];
  return { hull, indices: cells };
}

function check(plan, bytes) {
  const actual = readPngvoxel(bytes);
  const { indices, hull } = carve(plan);
  const views = project(actual);
  const problems = [];
  for (const [i, plate] of plan.plates.entries()) {
    let missing = 0,
      extra = 0,
      paint = 0,
      first;
    plate.forEach((row, v) =>
      row.forEach((want, u) => {
        const got = views[i][v]?.[u];
        if (want === got || (want === -1 && got > 0)) return;
        if (!want) extra++;
        else if (!got) missing++;
        else paint++;
        first ??= [u, v];
      }),
    );
    if (first)
      problems.push(
        names[i] +
          ' missing=' +
          missing +
          ' extra=' +
          extra +
          ' paint=' +
          paint +
          ' first=' +
          first,
      );
  }
  if (problems.length) throw Error(problems.join('\n'));
  const count = indices.reduce((n, c) => n + Number(!!c), 0);
  if (!count) throw Error('Empty model');
  for (const [key, value] of Object.entries({ ...plan.grid, indices })) {
    if (ArrayBuffer.isView(value)) {
      if (!Buffer.from(value).equals(Buffer.from(actual[key])))
        throw Error('Decoded ' + key + ' mismatch');
    } else deepStrictEqual(actual[key], value, key + ' mismatch');
  }
  return {
    actual,
    views,
    report: { hull, occupied: count, matched: names, metadata: readPngvoxelMetadata(bytes) },
  };
}

// When two facing rays need different colors at the same first hit, that
// voxel must be air in any exact solution. Remove it and expose the next hits.
function recover(source, shaded) {
  const plan = parse(source),
    { w, h } = source;
  if (shaded) {
    // Explicit fallback for different face lighting. Keep the full silhouette
    // hull and relax only the lower-priority paint samples on shared cells.
    const hits = new Map();
    carve(plan, null, hits);
    const rank = [0, 2, 4, 3, 1, 5];
    let relaxed = 0;
    for (const samples of hits.values()) {
      const first = samples.reduce((a, b) => (rank[a.i] < rank[b.i] ? a : b));
      for (const { i, u, v, value } of samples)
        if (value !== first.value) {
          source.views[names[i]][v][u] = '?';
          plan.plates[i][v][u] = -1;
          relaxed++;
        }
    }
    console.error('Shaded mode: ' + relaxed + ' paint samples relaxed to solid masks');
  }
  for (let pass = 0; pass < 192; pass++) {
    const cuts = new Set();
    const { indices } = carve(plan, cuts);
    if (!cuts.size) {
      check(plan, writePngvoxel({ ...plan.grid, indices }, plan.columns));
      return;
    }
    let last;
    for (const k of [...cuts].sort((a, b) => a - b)) {
      const x = k % w,
        y = Math.floor(k / w) % h,
        z = Math.floor(k / (w * h));
      if (last && last[3] + 1 === x && last[1] === y && last[2] === z) last[3] = x;
      else {
        last = [x, y, z, x, y, z, 0];
        source.edits.push(last);
      }
    }
  }
  throw Error('Excessive conflicting paint. Use matching unlit colors.');
}

function main([command, input, target, ...extra]) {
  if (command === 'extract' || command === 'sheet') {
    if (!input || !target) throw Error('Expected input PNG and new output path');
    const keys =
      command === 'sheet'
        ? ['scale']
        : ['scale', 'size', 'origin', 'background', 'order', 'columns', 'shaded'];
    const { values } = parseArgs({
      args: extra,
      options: Object.fromEntries(
        keys.map((k) => [k, { type: k === 'shaded' ? 'boolean' : 'string' }]),
      ),
    });
    if (statSync(input).size > 32 * 1024 * 1024) throw Error('Input exceeds 32 MiB');
    const data = readFileSync(input);
    if (command === 'sheet') {
      const model = readPngvoxel(data),
        scale = Number(values.scale ?? 4);
      if (!Number.isInteger(scale) || scale < 1 || scale > 64) throw Error('Invalid scale');
      writeFileSync(target, encodeSheet(model, project(model), scale), { flag: 'wx' });
      return;
    }
    const { source, scale, preview, background } = extract(data, names, values);
    if (preview)
      console.error(
        'Diagnostic preview detected. Blended alpha and original slots cannot be recovered.',
      );
    recover(source, values.shaded);
    writeFileSync(
      target,
      JSON.stringify(source, null, 2).replace(
        /\[\s+([0-9"?,\s]+)\s+\]/g,
        (_, row) => '[' + row.trim().replace(/\s+/g, ' ') + ']',
      ) + '\n',
      { flag: 'wx' },
    );
    console.log(
      JSON.stringify({
        scale,
        background,
        size: [source.w, source.h, source.d],
        origin: source.origin,
        colors: source.colors.length,
        cuts: source.edits.length,
      }),
    );
    return;
  }
  if (!['views', 'build', 'check'].includes(command) || !input || !target || extra.length)
    throw Error(
      'Usage: node author.mjs sheet model.pngvoxel six.png | extract six.png plan.json | views plan.json refs.png | build plan.json NEW_DIR | check plan.json model.pngvoxel',
    );
  const plan = parse(JSON.parse(readFileSync(input, 'utf8')));
  const save = (path, data) => writeFileSync(path, data, { flag: 'wx' });
  if (command === 'views') return save(target, contactSheet(plan.grid, plan.plates));
  if (command === 'check')
    return console.log(JSON.stringify(check(plan, readFileSync(target)).report));
  const bytes = writePngvoxel({ ...plan.grid, indices: carve(plan).indices }, plan.columns);
  const { actual, views, report } = check(plan, bytes);
  const { w, h, d, indices } = actual;
  const layers = Array.from({ length: d }, (_, z) =>
    Array.from({ length: h }, (_, y) => {
      const start = (z * h + y) * w;
      return Array.from(indices.subarray(start, start + w));
    }),
  );
  const outputs = {
    'model.pngvoxel': bytes,
    'layers.json': JSON.stringify(layers),
    'references.png': contactSheet(plan.grid, plan.plates),
    'projections.png': contactSheet(actual, views),
    'angles.png': turntable(actual),
    'report.json': JSON.stringify(report, null, 2) + '\n',
  };
  mkdirSync(resolve(target));
  for (const [name, data] of Object.entries(outputs)) save(join(target, name), data);
  console.log(JSON.stringify(report));
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
