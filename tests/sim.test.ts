import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { readConfig } from '../src/config';
import { advance, createWorld, step, type World } from '../src/sim/world';
import { pack, unpack } from '../src/sim/snapshot';
import { bodyPlan, DOMAIN, Form, GENE_COUNT, MAX_ORGANISMS, makeOrganisms, POLICY_WEIGHTS, SpatialGrid, WATER_COLUMN } from '../src/sim/storage';
import { seamX, seamWidth } from '../src/sim/geology';
import { nextUint, seedState } from '../src/sim/random';
import { sample, updatePhase } from '../src/sim/fields';

function identical(a: World, b: World) {
  assert.deepStrictEqual(a.rng, b.rng);
  assert.deepStrictEqual(a.vents, b.vents);
  assert.deepStrictEqual(a.clades, b.clades);
  for (const group of ['organisms', 'fields'] as const) {
    for (const [name, plane] of Object.entries(a[group])) {
      const other = (b[group] as Record<string, ArrayBufferView>)[name];
      assert.ok(Buffer.from(plane.buffer).equals(Buffer.from(other.buffer)), 'mismatch in ' + group + '.' + name);
    }
  }
  assert.ok(Buffer.from(pack(a)).equals(pack(b)), 'serialized states differ');
}

test('headless simulation is isolated from rendering, wall time and ambient randomness', () => {
  for (const name of readdirSync('src/sim')) {
    const src = readFileSync('src/sim/' + name, 'utf8');
    assert.doesNotMatch(src, /Math\.random|\b(window|document|canvas|Date|performance|three)\b/i);
  }
});
test('xoshiro128** known first outputs and seed zero', () => {
  const s = new Uint32Array([1,2,3,4]);
  assert.deepStrictEqual([nextUint(s), nextUint(s), nextUint(s)], [11520, 0, 5927040]);
  assert.notDeepStrictEqual(seedState(0), new Uint32Array(4));
});
test('two independent 600-tick expeditions are byte-identical', () => {
  const a = createWorld(42), b = createWorld(42);
  const start = pack(a), initial = a.organisms.y.slice(), mats = a.fields.matBiomass.slice();
  advance(a, 600);
  for (let i = 0; i < 150; i++) advance(b, 4);
  assert.notDeepStrictEqual(a.fields.matBiomass, mats);
  assert.ok(!Buffer.from(start).equals(pack(a)));
  assert.ok(initial.some((y,i) => y - a.organisms.y[i] > 12));
  identical(a,b);
});
test('a checkpoint between field passes resumes exactly for another 600 ticks', () => {
  const a = advance(createWorld(91340, 3000), 137);
  const bytes = pack(a), view = new Uint8Array(bytes.length + 32);
  view.set(bytes, 13);
  const b = unpack(view.subarray(13, 13 + bytes.length));
  identical(a, b);
  view.fill(0);
  for (let t = 1; t <= 600; t++) {
    step(a); step(b);
    if (t % 100 === 0) identical(a,b);
  }
  assert.equal(unpack(bytes.buffer as ArrayBuffer).tick, 137);
});
test('reject unknown or truncated checkpoints, impossible counts and non-integral ticks', () => {
  const w = createWorld(7, 3, 96);
  const bytes = pack(w);
  assert.throws(() => unpack(bytes.subarray(0, 19)));
  assert.throws(() => unpack(bytes.subarray(0, -1)));
  w.clades[0].name = 'Corrupted <name>';
  assert.throws(() => unpack(pack(w)),/Invalid clade name/);
  bytes[0] = 0;
  assert.throws(() => unpack(bytes));
  assert.throws(() => createWorld(5, MAX_ORGANISMS+1));
  assert.throws(() => advance(w, 0.5));
  identical(createWorld(0, 0), unpack(pack(createWorld(0, 0))));
});
test('4096 founders fit the slab, retain distinct morphologies and bounded finite fields', () => {
  const w = advance(createWorld(0, MAX_ORGANISMS), 150);
  const a = w.organisms;
  assert.equal(a.policy.length, MAX_ORGANISMS * 95);
  assert.equal(POLICY_WEIGHTS, 95);
  assert.equal(GENE_COUNT, 16);
  assert.ok(a.genes.every(v => v >= 0 && v <= 1));
  const seen = new Set();
  for (let i = 0; i < w.count; i++) {
    seen.add(bodyPlan(a.genes, i * GENE_COUNT));
    assert.ok(a.x[i] >= 0 && a.x[i] <= DOMAIN && a.y[i] >= 0 && a.y[i] <= DOMAIN);
    assert.ok(a.z[i] >= 0 && a.z[i] <= WATER_COLUMN);
  }
  assert.equal(seen.size, 4);
  for (const field of Object.values(w.fields)) assert.ok(field.every(Number.isFinite));
  assert.ok(w.fields.matBiomass.every(v => v >= 0 && v <= 1));
  assert.equal(w.vents.filter(v => v.phase === 'mature').length, 3);
  assert.equal(w.vents[3].intensity, 0);
  assert.equal(w.vents[4].phase, 'erupting');
  assert.ok(sample(w.fields.temperature, w.vents[0].x, w.vents[0].y) > 55);
  assert.ok(sample(w.fields.temperature, 0, 0) < 3);
});
test('vent lifecycle and continuous interpolation across borders', () => {
  const v = createWorld(11, 0).vents[0];
  for (const [progress, phase] of [[0, 'erupting'], [0.41, 'mature'], [0.89, 'waning'], [1, 'dormant']] as const) {
    v.age = v.maxLifespan * progress;
    updatePhase(v);
    assert.equal(v.phase, phase);
  }
  const f = new Float32Array([0,1,2,3]);
  assert.equal(sample(f, 60, 60, 2), 1.5);
  assert.equal(sample(f, -1, 124, 2), 2);
});
test('grid covers edges, adjacent cells, vertical separation and self exclusion', () => {
  const a = makeOrganisms();
  a.x.set([0, 1.9, 2.1, 120, 120]);
  a.y.set([0, 0, 0, 120, 120]);
  a.z.set([0, 3, 3, 0, 24]);
  const grid = new SpatialGrid();
  grid.rebuild(a, 5);
  assert.equal(grid.nearest(a, 0, 0, 0, 3), 0);
  assert.equal(grid.nearest(a, 1.9, 0, 3, 0.3, 1), 2);
  assert.equal(grid.nearest(a, 120, 120, 24, 3), 4);
  assert.equal(grid.nearest(a, 120, 120, 12, 2), -1);
});
test('reproducible URL preserves zero and rejects unknown or unbounded values', () => {
  assert.deepEqual(readConfig('?preset=rift&seed=0&ticks=600&cam=mid-ridge&lens=optical'),
    { preset: 'rift', seed: 0, ticks: 600, paused: true, cam: 'mid-ridge', lens: 'optical' });
  assert.equal(readConfig('?ticks=9000000000000').ticks, 0);
  assert.equal(readConfig('?cam=what').cam, 'overview');
  assert.equal(readConfig('').paused, false);
});

test('free benthic travelers cross the ridge both ways without teleporting or entering the hot seam', () => {
  const w = createWorld(42), a = w.organisms;
  const x = new Float32Array(100000), y = new Float32Array(100000);
  let north = 0, south = 0, crossings = 0, samples = 0;
  for (let t=0;t<=4200;t++) {
    if (t) step(w);
    let present = 0;
    for (let i=0;i<w.count;i++) {
      const id = a.id[i], type = w.senses.form[i];
      if (type!==Form.Shrimp && type!==Form.Crab) continue;
      if (a.age[i]) {
        const dx = a.x[i]-x[id], dy = a.y[i]-y[id];
        assert.ok(dx*dx+dy*dy<0.21**2, 'Teleport at tick '+t);
        if (t>1800 && y[id]<32 && a.y[i]>=32) north++;
        if (t>1800 && y[id]>=32 && a.y[i]<32) south++;
      }
      if (a.y[i]<25) assert.ok(Math.abs(a.x[i]-seamX(a.y[i]))>seamWidth(a.y[i])+0.49,'Scalding cleft');
      if (a.y[i]>22 && a.y[i]<42) present++;
      x[id]=a.x[i]; y[id]=a.y[i];
    }
    if (t%600===0) { crossings+=present; samples++; assert.ok(present>20); }
  }
  assert.ok(north>0 && south>0 && crossings/samples>45);
});
