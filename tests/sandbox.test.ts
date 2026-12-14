import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readConfig } from '../src/config';
import { MemoryArchive } from '../src/history/archive';
import { Timelines } from '../src/history/timelines';
import { Edit, sample, separated } from '../src/sim/fields';
import { balance } from '../src/sim/energy';
import { awayGoal, expedition, finished } from '../src/sim/expedition';
import { starter } from '../src/sim/presets';
import { applyCommand, collect, type Command, FALL_LIFE } from '../src/sim/sandbox';
import { pack, unpack } from '../src/sim/snapshot';
import { createWorld, advance, step } from '../src/sim/world';

const hash=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const commands:Command[]=[
  {kind:'vent',x:57,y:60}, {kind:'vent',x:72,y:26}, {kind:'whale',x:92,y:64},
  {kind:'sculpt',x:30,y:0,to:{x:30,y:120},mode:'raise'},
  {kind:'sculpt',x:50,y:0,to:{x:50,y:120},mode:'carve'},
  {kind:'current',x:28,y:56,to:{x:72,y:56}},{kind:'mineral',x:53,y:55,to:{x:70,y:55}},
];

test('seven instruments share one replayable world with physical isolation, cooling and conserved mass',()=>{
  const w=starter('rift');
  const ids=collect(w,{x:92,y:50});
  assert.equal(ids.length,12);
  const unedited=pack(w);
  for (const c of commands) applyCommand(w,c);
  assert.equal(w.vents[0].phase,'dormant');
  assert.equal(w.vents[5].phase,'erupting');
  assert.equal(w.vents[5].x,72);
  assert.equal(w.edits,Edit.Metals|Edit.Current|Edit.Relief);
  for (let y=0;y<=120;y+=0.5) {
    assert.ok(separated(w,22,y,36,y));
    assert.ok(separated(w,44,y,57,y));
  }
  assert.ok(!separated(w,38,55,41,57));
  assert.ok(sample(w.fields.temperature,50,57)<3);
  assert.ok(sample(w.fields.flowX,56,56)>2.5);
  assert.ok(sample(w.fields.metals,56,55)>0.99);
  assert.equal(w.ledger.whale,1152);
  assert.equal(balance(w),0);
  applyCommand(w,{kind:'release',x:86,y:24,ids});
  const a=w.organisms;
  assert.ok(ids.every(id=>Math.abs(a.y[a.id.indexOf(id)]-24)<9));
  const bytes=pack(w),copy=unpack(bytes);
  assert.equal(hash(pack(copy)),hash(bytes));
  advance(w,600);
  advance(copy,600);
  assert.equal(hash(pack(copy)),hash(pack(w)));
  assert.equal(balance(w),0);
  assert.ok(w.falls[0].remaining>0 && w.falls[0].remaining<copy.ledger.whale*0.75);
  assert.ok(sample(w.fields.metals,56,55)<0.98);
  assert.ok(w.vents[5].growth===1);
  const normal=advance(unpack(unedited),600);
  assert.notEqual(sample(normal.fields.sulfide,58,56),sample(w.fields.sulfide,58,56));
  const empty=createWorld(123,0);
  applyCommand(empty,{kind:'whale',x:0,y:1});
  advance(empty,FALL_LIFE+4);
  assert.equal(empty.falls.length,0);
  assert.equal(balance(empty),0);
});

test('rewound interventions auto-fork, replay at the original tick and preserve parent epochs',async()=>{
  const w=createWorld(42,150), vault=new MemoryArchive(), t=new Timelines(w,vault);
  const run=(n:number)=>{ while (n--) { step(w); t.record(); } };
  run(90);
  const A=hash(pack(w)),book=structuredClone(t.book);
  await t.seek(22);
  assert.throws(()=>t.intervene({kind:'vent',x:-10,y:6}),RangeError);
  assert.equal(t.current.id,'A');
  for (const c of commands) t.intervene(c);
  const b=hash(pack(w));
  assert.equal(t.current.id,'B');
  assert.equal(t.current.forkTick,22);
  assert.equal(t.current.changes.length,commands.length);
  run(42);
  const head=hash(pack(w));
  await t.seek(21);
  run(1);
  assert.equal(hash(pack(w)),b);
  run(42);
  assert.equal(hash(pack(w)),head);
  await t.switchTo('A');
  assert.equal(hash(pack(w)),A);
  assert.deepEqual(t.current,book.branches[0]);
  await t.switchTo('B');
  assert.equal(hash(pack(w)),head);
  assert.equal(balance(w),0);
  const recovered=new Timelines(w,{...vault,write(){},async flush(){},async read(k){
    if (k==='A/0' || k.endsWith('/head')) return vault.read(k);
  }});
  const restored=new Timelines(w,recovered.archive,undefined,structuredClone(t.book));
  await restored.seek(29);
  const expected=unpack((await vault.read('B/'+(t.current.epochs.length-1)))!);
  assert.equal(hash(pack(w)),hash(pack(advance(expected,7))));
});

test('five curated starting conditions are concrete, including a genuine G120 fossil archive',()=>{
  assert.equal(readConfig('?preset=invalid').preset,'rift');
  const r=starter('rift');
  assert.equal(hash(pack(r)),hash(pack(createWorld(42))));
  const genesis=starter('genesis');
  assert.equal(genesis.vents.filter(v=>v.intensity).length,1);
  assert.equal(genesis.clades.length,1);
  advance(genesis,3800);
  assert.ok(genesis.clades.length>1);
  const ridges=starter('ridges');
  for (let y=0;y<120;y+=3) assert.ok(separated(ridges,40,y,84,y));
  assert.ok(sample(ridges.fields.temperature,60,60)<3);
  const shifting=advance(starter('shifting'),660);
  assert.ok(shifting.ledger.eruptions>=2 && shifting.ledger.collapses>=1);
  const data=gunzipSync(readFileSync('src/assets/history-120.bths.gz'));
  const deep=starter('deep',42,data);
  assert.equal(deep.generation,120);
  assert.equal(deep.tick,103054);
  assert.ok(deep.clades.filter(c=>c.extinctTick).length>=200);
  assert.ok(deep.clades.filter(c=>c.population).length>=30);
  for (const w of [r,genesis,ridges,shifting,deep]) {
    assert.equal(balance(w),0);
    assert.equal(hash(pack(unpack(pack(w)))),hash(pack(w)));
  }
});

test('worker batches resume exactly across deadlines with precise events and a truthful elapsed goal',()=>{
  const w=createWorld(7,150);
  assert.deepEqual(awayGoal(w,21600),{generation:120,tail:0});
  assert.deepEqual(awayGoal(w,43200),{generation:240,tail:0});
  w.nextEruption=37;
  w.vents[1].age=w.vents[1].maxLifespan-99;
  const control=advance(unpack(pack(w)),270);
  const first=expedition(w,awayGoal(w,60),()=>w.tick===80);
  assert.equal(first.epochs[0].events[0].kind,'eruption');
  assert.equal(first.epochs[0].tick,37);
  assert.equal(first.remaining.tail,190);
  const copy=unpack(first.state);
  const second=expedition(copy,first.remaining,()=>false);
  assert.equal(second.epochs[0].events[0].kind,'collapse');
  assert.equal(unpack(second.epochs[0].bytes!).tick,99);
  assert.ok(finished(copy,second.remaining));
  assert.equal(hash(second.state),hash(pack(control)));
  assert.equal(balance(copy),0);
});
