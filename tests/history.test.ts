import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MemoryArchive } from '../src/history/archive';
import { Timelines } from '../src/history/timelines';
import { WINDOW } from '../src/history/recent';
import { createWorld, step } from '../src/sim/world';
import { pack } from '../src/sim/snapshot';

const digest=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
function run(t:Timelines,n:number) {
  for (let i=0;i<n;i++) { step(t.world); t.record(); }
}

test('a live minute covers every tick, exact 600-tick replay and forked futures preserve A',async()=>{
  const w=createWorld(42,3000);
  const vault=new MemoryArchive();
  const t=new Timelines(w,vault);
  run(t,1357);
  const at=digest(pack(w));
  run(t,600);
  const tip=digest(pack(w));
  const log=structuredClone(t.current);
  const original=await Promise.all(log.epochs.map(async e=>digest((await vault.read(e.key))!)));
  assert.ok(log.epochs.some(e=>e.tick===1050 && e.events.some(n=>n.kind==='eruption')));
  const {first,bytes}=t.recent.stats;
  console.log('RAM ring',t.recent.stats,'live',w.count,'tick',w.tick,'digest',tip);
  assert.ok(w.tick-first>=WINDOW && bytes<120*1024*1024);
  const start=w.tick;
  for (let tick=start;tick>=start-WINDOW;tick--) {
    const preview=t.preview(tick)!;
    assert.ok(preview && preview.tick<=tick && tick-preview.tick<3);
    assert.ok(preview.count>2500);
  }
  assert.equal(digest(pack(w)),tip,'Preview may never alter the running state');
  await t.seek(start-600);
  assert.equal(digest(pack(w)),at);
  run(t,600);
  assert.equal(digest(pack(w)),tip);
  assert.deepEqual(t.current,log);
  await t.seek(1357);
  const branch=t.fork();
  assert.equal(branch.id,'B');
  assert.equal(branch.forkTick,1357);
  assert.equal(digest(pack(w)),at);
  // An independent experiment suppresses the next natural rupture.
  w.nextEruption+=3000;
  t.mark([{kind:'intervention',text:'Delay rupture'}]);
  run(t,652);
  const b=digest(pack(w));
  await t.switchTo('A');
  assert.equal(digest(pack(w)),tip);
  assert.deepEqual(t.current,log);
  assert.deepEqual(await Promise.all(log.epochs.map(async e=>digest((await vault.read(e.key))!))),original);
  await t.switchTo('B');
  assert.equal(digest(pack(w)),b);
  await t.seek(1050);
  assert.equal(w.vents[5].phase,'erupting');
  for (let i=0;i<4;i++) t.fork();
  assert.throws(()=>t.fork(),/six timelines/);
  await assert.rejects(t.seek(-1),RangeError);
  assert.deepEqual(t.book.branches[0],log);
});

test('a late read cannot replace a more recent seek, even at a shared fork tick',async()=>{
  const w=createWorld(5,50), store=new MemoryArchive();
  const t=new Timelines(w,store);
  run(t,185);
  const old=t.seek(32);
  const fresh=t.seek(72);
  assert.ok(await fresh);
  assert.equal(await old,false);
  assert.equal(w.tick,72);
  t.fork();
  await t.switchTo('A');
  assert.equal(w.tick,185);
  await t.switchTo('B');
  assert.equal(w.tick,72);
});

test('each event tick is an exact keyframe, simultaneous notes share one snapshot',async()=>{
  const w=createWorld(42,128), vault=new MemoryArchive(), t=new Timelines(w,vault);
  w.nextEruption=1;
  w.vents[2].age=w.vents[2].maxLifespan-1;
  run(t,1);
  const e=t.current.epochs.at(-1)!;
  assert.deepEqual(e.events.map(n=>n.kind),['collapse','eruption']);
  assert.deepEqual(await vault.read(e.key),pack(w));
  w.generation=10;
  run(t,1);
  assert.equal(t.current.epochs.at(-1)!.events[0].kind,'generation');
  w.vents[1].age=w.vents[1].maxLifespan-1;
  run(t,1);
  assert.equal(t.current.epochs.at(-1)!.events.length,1,'An old dormant spire did not collapse again');
});
