import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { balance, stock } from '../src/sim/energy';
import { ancestors, distance, MIN_SPLIT, SPLIT_DIVERGENCE } from '../src/sim/lineage';
import { pack, unpack } from '../src/sim/snapshot';
import { Form, GENE_COUNT, HZ, MAX_ORGANISMS, PEDIGREE, WATER_COLUMN } from '../src/sim/storage';
import { advance, createWorld, step, type World } from '../src/sim/world';

function equals(a: World, b: World) {
  assert.ok(Buffer.from(pack(a)).equals(pack(b)), 'Replay diverged at tick '+a.tick);
}

function verify(w: World) {
  const a = w.organisms, s = w.senses, n = w.count;
  assert.equal(balance(w),0,'Conservation failure at tick '+w.tick);
  assert.ok(n>0 && n<=MAX_ORGANISMS);
  assert.equal(w.nextId-1-w.ledger.deaths,n);
  assert.ok(Object.values(w.ledger).every(Number.isFinite));
  for (const vent of w.vents) {
    assert.ok([vent.age,vent.maxLifespan,vent.x,vent.y,vent.radius,vent.height,vent.intensity,vent.growth].every(Number.isFinite));
    assert.ok(vent.intensity>=0 && vent.intensity<=1 && vent.growth>=0 && vent.growth<=1);
  }
  for (const plane of [...Object.values(w.scratch),...Object.values(s)]) {
    if (!(plane instanceof Float32Array || plane instanceof Float64Array)) continue;
    for (let i=0;i<plane.length;i++) if (!Number.isFinite(plane[i])) assert.fail('Invalid transient field at tick '+w.tick);
  }
  for (const plane of Object.values(a)) {
    if (!(plane instanceof Float32Array)) continue;
    const end = n*plane.length/MAX_ORGANISMS;
    for (let i=0;i<end;i++) if (!Number.isFinite(plane[i])) assert.fail('Invalid organism, tick '+w.tick);
  }
  for (const plane of Object.values(w.fields)) {
    for (let i=0;i<plane.length;i++) {
      const v = plane[i];
      if (!Number.isFinite(v) || (plane===w.fields.detritus && v<0) ||
          (plane===w.fields.matBiomass && (v<0 || v>1))) assert.fail('Invalid substrate at '+i);
    }
  }
  const pop = [0,0,0,0,0], membership = new Uint16Array(w.clades.length);
  for (let i=0;i<n;i++) {
    if (a.energy[i]<=0 || a.energy[i]>s.capacity[i] || a.z[i]<0 || a.z[i]>WATER_COLUMN ||
        a.age[i]+a.birthTick[i]!==w.tick) assert.fail('Invalid life history at tick '+w.tick);
    pop[s.form[i]]++;
    membership[a.cladeId[i]-1]++;
  }
  for (const c of w.clades) {
    assert.ok(c.centroid.every(Number.isFinite));
    assert.equal(membership[c.id-1],c.population);
    assert.equal(c.population===0,c.extinctTick>0);
  }
  return pop;
}

function mobile(w: World, i: number) {
  return w.senses.form[i]===Form.Shrimp || w.senses.form[i]===Form.Crab;
}

test('matched tagged migrants move toward a fresh eruption as the eastern tower wanes', () => {
  const treatment = createWorld(42);
  advance(treatment,treatment.nextEruption-1);
  const control = unpack(pack(treatment));
  control.nextEruption += HZ*100;
  const v = treatment.vents[5], old = treatment.vents[2];
  assert.equal(old.phase,'waning');
  assert.equal(v.phase,'dormant');
  function tagged(w: World) {
    const a = w.organisms, result = new Map<number,number>();
    for (let i=0;i<w.count;i++) if (mobile(w,i))
      result.set(a.id[i],Math.hypot(a.x[i]-v.x,a.y[i]-v.y));
    return result;
  }
  const prior = tagged(treatment);
  const elapsed = HZ*46;
  advance(treatment,elapsed);
  advance(control,elapsed);
  assert.equal(old.phase,'dormant');
  assert.equal(v.phase,'mature');
  assert.equal(control.vents[5].intensity,0);
  const after = tagged(treatment), off = tagged(control);
  let tracked = 0, approach = 0, baseline = 0;
  // Count only the same pre-existing individuals that survived in BOTH
  // branches. Recruitment at the new chimney cannot mimic this statistic.
  for (const [id,d] of prior) {
    if (d<=9 || d>=34 || !after.has(id) || !off.has(id)) continue;
    approach += d-after.get(id)!;
    baseline += d-off.get(id)!;
    tracked++;
  }
  const near = (m: Map<number,number>)=>[...m.values()].filter(d=>d<15).length;
  console.log({tracked,approach:approach/tracked,control:baseline/tracked,
    within15:near(after),controlWithin15:near(off)});
  assert.ok(tracked>=50 && approach>0 && (approach-baseline)/tracked>0.5);
  assert.ok(near(after)>near(off)*1.1);
  assert.equal(balance(treatment),0); assert.equal(balance(control),0);
});

// Require several complete swings above a prominence threshold, not just
// a single change in abundance at founding, or noise of one birth/death.
function swings(series: number[], fraction: number) {
  const threshold = Math.max(3,series.reduce((sum,x)=>sum+x,0)/series.length*fraction);
  let extreme = series[0], growing = true, reversals = 0;
  for (const x of series) {
    if (growing ? x>extreme : x<extreme) extreme = x;
    if (Math.abs(x-extreme)>=threshold) { growing=!growing; extreme=x; reversals++; }
  }
  return Math.floor(reversals/2);
}

test('500 inherited generations on The Rift conserve energy, coexist, diverge and replay exactly', () => {
  const w = createWorld(42,2500,128);
  const reference = JSON.parse(readFileSync('src/assets/series.json','utf8'));
  const hash = () => createHash('sha256').update(pack(w)).digest('hex');
  assert.equal(hash(),reference.origin);
  let cores = 0;
  const predators: number[] = [], prey: number[] = [];
  let next = 50, checkpoints = 0;
  let replay: World|undefined = createWorld(42,2500,128);
  let compareAt = 600, lo=Infinity, hi=0, lastGen=0;
  let latest = verify(w);
  // No injected births, shortened lifetimes or artificial generation clock.
  while (w.generation<500) {
    step(w);
    const core = reference.cores[cores];
    if (core?.tick===w.tick) {
      assert.equal(w.generation,core.generation);
      assert.equal(hash(),core.hash,'History asset diverged at tick '+w.tick);
      cores++;
    }
    if (replay) {
      step(replay);
      if (w.tick===compareAt) { equals(w,replay); replay=undefined; checkpoints++; }
    }
    if (w.tick%150===0) {
      latest = verify(w);
      lo = Math.min(lo,w.count); hi = Math.max(hi,w.count);
      predators.push(latest[Form.Stalker]+latest[Form.Crab]);
      prey.push(latest[Form.Shrimp]+latest[Form.Tube]);
      if (w.generation>lastGen) { lastGen=w.generation; }
      assert.ok(w.tick<1_200_000,'Generation stagnation');
    }
    if (w.generation>=next) {
      latest = verify(w);
      console.log('Generation',w.generation,'tick',w.tick,'forms',latest,'living clades',
        w.clades.filter(c=>c.population>0).length,'balance',balance(w));
      if (next<500) {
        replay = unpack(pack(w)); equals(w,replay);
        compareAt = w.tick+600;
      }
      next+=50;
    }
  }
  latest = verify(w);
  assert.ok(lastGen>=498);
  assert.ok(checkpoints>=10);
  assert.equal(cores,reference.cores.length);
  const living = w.clades.filter(c=>c.population);
  const splits = living.filter(c=>c.parentId);
  assert.ok(splits.length>=3,'Requires surviving daughter clades');
  assert.ok(w.clades.some(c=>c.extinctTick && !c.population));
  assert.equal(new Set(w.clades.map(c=>c.name)).size,w.clades.length);
  for (const c of w.clades) {
    assert.match(c.name,/^[A-Z][a-z]+ [a-z]+$/);
    assert.ok(c.observations>0);
    if (!c.parentId) continue;
    const parent = w.clades[c.parentId-1];
    assert.ok(c.founders>=MIN_SPLIT && c.originGeneration>0 && c.originTick>parent.originTick);
    assert.ok(distance(c.centroid,0,parent.centroid,0)>=SPLIT_DIVERGENCE**2);
  }
  const a = w.organisms, i = a.generation.indexOf(500);
  assert.ok(i>=0 && i<w.count);
  const pedigree = ancestors(a,i);
  assert.equal(pedigree.length,PEDIGREE);
  assert.equal(pedigree[0].generation,0);
  assert.equal(pedigree.at(-1)!.id,a.parentA[i]);
  assert.equal(pedigree.at(-1)!.generation,499);
  for (let k=1;k<pedigree.length;k++) assert.ok(pedigree[k].generation>pedigree[k-1].generation);
  assert.ok(a.genes.slice(i*GENE_COUNT,(i+1)*GENE_COUNT).every(v=>v>=0 && v<=1));
  const l = w.ledger;
  assert.ok(l.geothermal>l.snow && l.snow>0 && l.recycled>0 && l.scavenged>0);
  assert.ok(l.sexual>0 && l.asexual>0 && l.saltations>0 && l.eruptions>1 && l.collapses>1);
  assert.ok(l.strikes>=l.kills && l.kills>100 && l.hunted>0);
  const huntingCycles = swings(predators,0.14), preyCycles = swings(prey,0.065);
  assert.ok(huntingCycles>=4 && preyCycles>=4);
  assert.ok(Math.min(...predators)>0 && Math.min(...prey)>0);
  assert.ok(latest[Form.Stalker]+latest[Form.Crab]>0 && latest[Form.Tube]+latest[Form.Shrimp]>0);
  console.log({tick:w.tick,generation:w.generation,total:w.count,lo,hi,forms:latest,stock:stock(w),
    living:living.length,daughters:splits.length,fossils:w.clades.length-living.length,
    sexual:l.sexual,asexual:l.asexual,eruptions:l.eruptions,collapses:l.collapses,
    kills:l.kills,huntingCycles,preyCycles,balance:balance(w),checkpoints,cores,
    predatorRange:[Math.min(...predators),Math.max(...predators)],preyRange:[Math.min(...prey),Math.max(...prey)],
    sha256:createHash('sha256').update(pack(w)).digest('hex')});
  assert.equal(hash(),'c3f63c2797db74951fc1245a78ea312a09ead8d255a994a1a352b29dca7f24ec',
    'The verified generation-500 endpoint changed');
  const final = unpack(pack(w));
  advance(w,600); advance(final,600); equals(w,final);
  assert.equal(balance(final),0);
});
