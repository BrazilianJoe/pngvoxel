import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { readPngvoxel } from './pngvoxel.mjs';
import { chunk } from './skills/pngvoxel-authoring/scripts/preview.mjs';
import { decodeSheet } from './skills/pngvoxel-authoring/scripts/sheet-png.mjs';

const tool = 'skills/pngvoxel-authoring/scripts/author.mjs';
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'six-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name) => join(dir, name);
  function run(cmd, input, output, args = [], error) {
    const r = spawnSync(process.execPath, [tool, cmd, input, file(output), ...args], {
      encoding: 'utf8',
      env: { ...process.env, PNGVOXEL_ROOT: process.cwd() },
    });
    if (error) {
      assert.equal(r.status, 1);
      assert.match(r.stderr, error);
      return;
    }
    assert.equal(r.status, 0, r.stderr);
    return r;
  }
  return { file, run };
}

for (const name of ['castle', 'cottage', 'skeleton', 'tower', 'glass']) {
  test(name + ' • recover six indexed renders without reading source geometry', (t) => {
    const { file, run } = setup(t);
    const original = 'examples/' + name + '.pngvoxel';
    const source = readPngvoxel(readFileSync(original));
    const { w, h, d, origin } = source;
    run('sheet', original, 'six.png');
    const result = run('extract', file('six.png'), 'plan.json', [
      '--size',
      [w, h, d].join(','),
      '--origin',
      origin.join(','),
    ]);
    assert.equal(JSON.parse(result.stdout).scale, 4);
    run('build', file('plan.json'), 'out');
    const model = file('out/model.pngvoxel');
    const actual = readPngvoxel(readFileSync(model));
    assert.deepEqual(actual.origin, origin);
    assert.deepEqual(actual.palette, source.palette);
    run('sheet', model, 'again.png');
    assert.deepEqual(readFileSync(file('again.png')), readFileSync(file('six.png')));
    let missing = 0,
      extra = 0,
      changed = 0;
    source.indices.forEach((v, k) => {
      const got = actual.indices[k];
      if (v && !got) missing++;
      if (!v && got) extra++;
      if (v && got && v !== got) changed++;
    });
    assert.equal(missing, 0);
    // Hidden geometry is ambiguous. Compare two fills over identical occupied cells.
    const plan = JSON.parse(readFileSync(file('plan.json')));
    plan.fill = 1;
    writeFileSync(file('flat.json'), JSON.stringify(plan));
    run('build', file('flat.json'), 'flat');
    const flat = readPngvoxel(readFileSync(file('flat/model.pngvoxel')));
    const baseline = source.indices.reduce(
      (n, v, k) => n + Number(v !== 0 && v !== flat.indices[k]),
      0,
    );
    if (name === 'glass') assert.deepEqual(actual.indices, source.indices);
    else assert.ok(changed < baseline);
    t.diagnostic(JSON.stringify({ w, h, d, missing, extra, baseline, changed }));
  });
}

// Render a panel grid independently of the sheet exporter. Exercise real
// RGB/RGBA row filters, alpha, a color key, offsets and alternate layouts.
function png(w, h, type, bits, raw, extra = []) {
  const ih = Buffer.alloc(13);
  ih.writeUInt32BE(w);
  ih.writeUInt32BE(h, 4);
  ih[8] = bits;
  ih[9] = type;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ih),
    ...extra,
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function lantern(alpha, shaded = false) {
  const source = JSON.parse(readFileSync('skills/pngvoxel-authoring/assets/lantern.json'));
  const scale = 3,
    width = 120,
    height = 180,
    channels = alpha ? 4 : 3,
    stride = width * channels + 1;
  const rows = Buffer.alloc(stride * height);
  const order = ['top', 'front', 'back', 'right', 'bottom', 'left'];
  const slots = ['ff00ff00', ...source.colors].map((c) => Buffer.from(c, 'hex'));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const name = order[2 * Math.floor(y / 60) + Math.floor(x / 60)];
      const u = Math.floor(((x % 60) - 5) / scale),
        v = Math.floor(((y % 60) - 7) / scale);
      const slot = source.views[name][v]?.[u];
      const color =
        shaded && name === 'right' && slot === '3' ? slots[2] : (slots[Number(slot)] ?? slots[0]);
      color.copy(rows, y * stride + 1 + x * channels, 0, channels);
    }
  for (let y = height - 1; y >= 0; y--) {
    const filter = y % 5;
    rows[y * stride] = filter;
    for (let x = stride - 1; x > 0; x--) {
      const k = y * stride + x;
      const a = x > channels ? rows[k - channels] : 0,
        b = y ? rows[k - stride] : 0,
        c = y && x > channels ? rows[k - stride - channels] : 0;
      const p = a + b - c;
      const best = [a, b, c].reduce((l, r) => (Math.abs(p - l) <= Math.abs(p - r) ? l : r));
      rows[k] -= [0, a, b, Math.floor((a + b) / 2), best][filter];
    }
  }
  return png(width, height, alpha ? 6 : 2, 8, rows);
}
const layout = ['--columns', '2', '--order', 'top,front,back,right,bottom,left'];
for (const alpha of [false, true])
  test(alpha ? 'RGBA • retain partial glass' : 'RGB • infer solid matte', (t) => {
    const { file, run } = setup(t);
    writeFileSync(file('in.png'), lantern(alpha));
    const { stdout } = run('extract', file('in.png'), 'plan.json', layout);
    assert.equal(JSON.parse(stdout).scale, 3);
    const plan = JSON.parse(readFileSync(file('plan.json')));
    assert.deepEqual([plan.w, plan.h, plan.d], [9, 7, 15]);
    assert.equal(plan.colors[plan.views.front[8][2] - 1], alpha ? 'ffac4090' : 'ffac40ff');
    assert.equal(plan.views.front[1][4], 0);
    run('build', file('plan.json'), 'out');
    run('extract', file('in.png'), 'plan.json', layout, /EEXIST/);
    run('extract', file('in.png'), 'bad.json', [...layout, '--scale', '2'], /scale/);
    run('extract', file('in.png'), 'bad.json', ['--order', 'top,top'], /names/);
    run('extract', file('in.png'), 'bad.json', [...layout, '--origin', '9,0,0'], /origin/);
    assert(!existsSync(file('bad.json')));
  });
test('shading conflicts require explicit permission to relax paint', (t) => {
  const { file, run } = setup(t);
  writeFileSync(file('in.png'), lantern(true, true));
  run('extract', file('in.png'), 'strict.json', layout, /missing/);
  assert(!existsSync(file('strict.json')));
  const r = run('extract', file('in.png'), 'plan.json', [...layout, '--shaded']);
  assert.match(r.stderr, /[1-9]\d* paint samples relaxed/);
  run('build', file('plan.json'), 'out');
});
test('diagnostic matte warning and all six views', (t) => {
  const { run } = setup(t);
  const r = run('extract', 'assets/lantern-views.png', 'plan.json');
  assert.match(r.stderr, /Blended alpha/);
  assert.deepEqual(JSON.parse(r.stdout).size, [9, 7, 15]);
});
test('packed indices, grayscale, color keys, CRC, size and exact inflation bounds', () => {
  const raw = Buffer.from([0, 0x1b]);
  const pal = chunk('PLTE', Buffer.alloc(12));
  const bytes = png(4, 1, 3, 2, raw, [pal, chunk('tRNS', Buffer.from([0, 127]))]);
  const indexed = decodeSheet(bytes);
  assert.deepEqual(indexed.palette, [0, 127, 255, 255]);
  assert.deepEqual([...indexed.pixels], [0, 1, 2, 3]);
  const gray = decodeSheet(png(4, 1, 0, 2, raw, [chunk('tRNS', Buffer.from([0, 1]))]));
  assert.deepEqual([...gray.pixels], [255, 0x55555500, 0xaaaaaaff, 0xffffffff]);
  assert.equal(decodeSheet(png(1, 1, 4, 8, Buffer.from([0, 10, 20]))).pixels[0], 0x0a0a0a14);
  bytes[30] ^= 1;
  assert.throws(() => decodeSheet(bytes), /CRC/);
  assert.throws(() => decodeSheet(png(8192, 8192, 6, 8, raw)), /bounds/);
  assert.throws(
    () => decodeSheet(png(4, 1, 3, 2, raw, [chunk('PLTE', Buffer.alloc(6))])),
    /palette/,
  );
  assert.throws(() => decodeSheet(png(1, 1, 0, 8, Buffer.alloc(3))), /larger|length|size/i);
  assert.throws(() => decodeSheet(png(1, 1, 0, 8, Buffer.from([5, 0]))), /filter/);
});

test('auto crop, explicit background, and one-cell blank margins', (t) => {
  const { file, run } = setup(t);
  run('sheet', 'examples/cottage.pngvoxel', 'p.png', ['--scale', '3']);
  const { stdout } = run('extract', file('p.png'), 'p.json', ['--background', 'transparent']);
  assert.deepEqual(JSON.parse(stdout).size, [42, 41, 40]);
  run('extract', file('p.png'), 'full.json', ['--size', '43,43,40', '--scale', '3']);
  const full = JSON.parse(readFileSync(file('full.json')));
  assert.equal(full.views.front[0].length, 43);
  run('extract', file('p.png'), 'bad.json', ['--size', '41,41,40'], /shared dimensions/);
  run('extract', file('p.png'), 'bad.json', ['--columns', '4'], /equal panels/);
  run('sheet', 'examples/cottage.pngvoxel', 'bad.png', ['--scale', '0'], /scale/);
  writeFileSync(file('key.png'), lantern(false));
  run('extract', file('key.png'), 'key.json', [...layout, '--background', 'ff00ff']);
  run('extract', file('key.png'), 'bad.json', [...layout, '--background', 'pink'], /background/);
});
