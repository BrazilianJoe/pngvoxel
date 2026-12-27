import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readPngvoxel, writePngvoxel } from './pngvoxel.mjs';
import { writeVng, readVng } from './vng.mjs';

const base = 'skills/pngvoxel-authoring/';
const plan = (name) => JSON.parse(readFileSync(base + 'assets/' + name + '.json'));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pngvoxel-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name) => join(dir, name);
  function run(command, source, target, failure) {
    writeFileSync(file('plan.json'), JSON.stringify(source));
    const result = spawnSync(
      process.execPath,
      [base + 'scripts/author.mjs', command, file('plan.json'), file(target)],
      { encoding: 'utf8', env: { ...process.env, PNGVOXEL_ROOT: process.cwd() } },
    );
    if (failure) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, failure);
    } else assert.equal(result.status, 0, result.stderr);
  }
  return { file, run, read: (name) => readFileSync(file(name)) };
}

for (const [name, count] of [
  ['arch', 466],
  ['lantern', 363],
  ['robot', 527],
]) {
  test(name + ' • six drawings, bottom-up layers, reference codec and VNG', (t) => {
    const { run, read, file } = fixture(t),
      source = plan(name);
    run('views', source, 'six.png');
    run('build', source, 'out');
    run('check', source, 'out/model.pngvoxel');
    const bytes = read('out/model.pngvoxel');
    const model = readPngvoxel(bytes);
    const at = (x, y, z) => model.indices[(z * model.h + y) * model.w + x];
    assert.deepEqual(read('six.png'), read('out/references.png'));
    assert.deepEqual(model.origin, source.origin);
    assert.equal(Buffer.from(model.palette).toString('hex'), source.colors.join(''));
    assert.equal(model.indices.filter(Boolean).length, count);
    const layers = JSON.parse(read('out/layers.json'));
    assert.equal(layers.length, source.d);
    assert.deepEqual(layers.flat(2), [...model.indices]);
    const vng = writeVng(model);
    assert.deepEqual(writePngvoxel(readVng(vng), source.columns), bytes);
    assert.deepEqual(writeVng(readPngvoxel(writePngvoxel(model, 1))), vng);
    if (name === 'arch') {
      for (let y = 0; y < 5; y++) for (let z = 0; z < 9; z++) assert.equal(at(7, y, z), 0);
      assert.equal(at(7, 4, 11), 5);
      assert.equal(at(7, 0, 11), 2);
      assert.equal(at(2, 2, 12), 6);
    }
    if (name === 'robot') {
      assert.equal(at(8, 3, 15), 6);
      assert.equal(at(4, 3, 15), 0);
      assert.equal(at(4, 6, 11), 4);
      assert.equal(at(6, 3, 0), 0);
    }
    if (name === 'lantern') {
      assert.equal(at(2, 2, 5), 0);
      assert.equal(at(4, 3, 6), 7);
      assert.equal(model.palette[23], 144);
      model.indices[(5 * 7 + 2) * 9 + 2] = 1;
      writeFileSync(file('bad.pngvoxel'), writePngvoxel(model));
      run('check', source, 'bad.pngvoxel', /indices mismatch/);
    }
    run('build', source, 'out', /EEXIST/);
    assert.deepEqual(read('out/model.pngvoxel'), bytes);
  });
}

test('reject a mismatched silhouette, accidental infill, and two materials on one cell', (t) => {
  const { file, run } = fixture(t);
  const b = plan('robot');
  b.views.top[0] = '..?????????..';
  b.views.bottom[6] = b.views.top[0];
  run('build', b, 'out', /top missing=9/);
  const a = plan('arch');
  a.edits.push([5, 1, 8, 9, 3, 8, 2]);
  run('build', a, 'out', /front missing=0 extra=5/);
  const l = plan('lantern');
  l.views.back[0] = '..31113..';
  run('build', l, 'out', /Conflicting paint/);
  assert(!existsSync(file('out')));
});

test('six different face centers, handedness, full palette, duplicate colors and nonzero pivot', (t) => {
  const { run, read } = fixture(t);
  const views = Object.fromEntries(
    ['front', 'right', 'back', 'left', 'top', 'bottom'].map((name, i) => [
      name,
      ['???', '?' + (i + 1) + '?', '???'],
    ]),
  );
  views.right[1] = '78?';
  views.left[1] = '9A?';
  views.bottom[0] = '?B?';
  const source = {
    w: 3,
    h: 3,
    d: 3,
    origin: [2, 0, 1],
    colors: Array(255).fill('fabcdeff'),
    views,
    fill: 255,
  };
  run('build', source, 'out');
  const layers = JSON.parse(read('out/layers.json'));
  assert.deepEqual(layers[1], [
    [9, 3, 255],
    [10, 255, 8],
    [255, 1, 7],
  ]);
  assert.equal(layers[0][1][1], 6);
  assert.equal(layers[0][2][1], 11);
  assert.equal(layers[2][1][1], 5);
});

test('validate limits and masks before writing', (t) => {
  const { run } = fixture(t);
  for (const [patch, pattern] of [
    [{ origin: [0, 0, 13] }, /origin/],
    [{ columns: 0 }, /columns/],
    [{ d: 65 }, /dimensions/],
    [{ fill: 0 }, /fill/],
    [{ colors: ['33445500'] }, /RRGGBBAA/],
    [{ edits: [[0, 0, 0, 15, 4, 1, 1]] }, /box/],
  ])
    run('build', { ...plan('arch'), ...patch }, 'out', pattern);
  const bad = plan('arch');
  bad.views.top[0] = 'x'.repeat(15);
  run('build', bad, 'out', /Unknown slot/);
  bad.views.top[0] = '?';
  run('build', bad, 'out', /needs 15 pixels/);
  delete bad.views.top;
  run('build', bad, 'out', /top needs 5 rows/);
});
