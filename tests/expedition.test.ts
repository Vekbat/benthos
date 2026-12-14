import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { MemoryArchive } from '../src/history/archive';
import { Timelines } from '../src/history/timelines';
import { balance } from '../src/sim/energy';
import { departure, expedition, extend, finished, summarize } from '../src/sim/expedition';
import { nearBarrier, sample, separated } from '../src/sim/fields';
import { census, dominant } from '../src/sim/journal';
import { starter } from '../src/sim/presets';
import { applyCommand, collect, MAX_FALLS } from '../src/sim/sandbox';
import { pack, unpack } from '../src/sim/snapshot';
import { Form } from '../src/sim/storage';
import { advance, createWorld, step, type World } from '../src/sim/world';

const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
function run(t:Timelines,n:number) {
  while (n--) { step(t.world); t.record(); }
}

test('a segmented stroke seals once and missing later edits on the same tick replay from their recorded order',async()=>{
  const w=createWorld(6,150),vault=new MemoryArchive(),t=new Timelines(w,vault);
  run(t,25);
  const x=51;
  for (let i=0;i<8;i++) t.intervene({kind:'sculpt',x,y:15*i,to:{x,y:15*i+15},mode:'raise'},true);
  assert.equal(t.painting,true);
  assert.equal(t.current.epochs.length,1);
  t.seal();
  assert.equal(t.current.changes.length,1);
  assert.equal(t.current.changes[0].commands.length,8);
  t.intervene({kind:'whale',x:86,y:44});
  t.intervene({kind:'vent',x:65,y:33});
  t.intervene({kind:'vent',x:57,y:60});
  const after=hash(pack(w));
  assert.equal(t.current.epochs.filter(e=>e.tick===25).length,4);
  assert.equal(hash((await vault.read('A/4'))!),after);
  run(t,10);
  const end=hash(pack(w));
  const recovered=new Timelines(w,{
    write(){},async flush(){},
    async read(key){ if (key==='A/0' || key==='A/1') return vault.read(key); },
  },undefined,structuredClone(t.book));
  await recovered.seek(25);
  assert.equal(hash(pack(w)),after);
  await recovered.seek(35);
  assert.equal(hash(pack(w)),end);
  assert.equal(balance(w),0);
});

test('an edited away interval keeps an exact departure, natural events and a replayable endpoint',async()=>{
  const w=createWorld(31,320),t=new Timelines(w,new MemoryArchive());
  w.nextEruption=68;
  w.vents[2].age=w.vents[2].maxLifespan-115;
  t.intervene({kind:'whale',x:50,y:21});
  t.intervene({kind:'mineral',x:47,y:58,to:{x:58,y:42}});
  t.mark([{kind:'departure',text:'Left the observatory'}]);
  const report=departure(w,60),start=pack(w),control=advance(unpack(start),270);
  let batches=0;
  while (!finished(w,report.remaining)) {
    const tick=w.tick,copy=unpack(pack(w));
    const result=expedition(copy,report.remaining,()=>copy.tick>=tick+61);
    t.absorb(result,tick);
    batches++;
    assert.throws(()=>t.absorb(result,tick),/timeline has moved/);
    report.shifts+=result.shifts.length;
    report.remaining=result.remaining;
  }
  assert.equal(batches,5);
  t.mark([{kind:'return',text:'Expedition survey'}]);
  const stats=summarize(w,report);
  assert.equal(stats.eruptions,1);
  assert.equal(stats.collapses,1);
  assert.equal(stats.ticks,270);
  assert.equal(stats.complete,true);
  assert.equal(hash(pack(w)),hash(pack(control)));
  const index=structuredClone(t.current);
  for (const tick of [0,68,79,115,143,269,270]) {
    await t.seek(tick);
    assert.equal(hash(pack(w)),hash(pack(advance(unpack(start),tick))));
    assert.equal(balance(w),0);
  }
  assert.deepEqual(t.current,index);
});

test('a second absence carries forward only unfinished work and keeps the first departure',()=>{
  const w=createWorld(41,120),report=departure(w,60),origin=pack(w);
  const first=expedition(w,report.remaining,()=>w.tick>=53);
  report.remaining=first.remaining;
  extend(w,report,60);
  assert.equal(report.remaining.tail,487);
  report.remaining=expedition(w,report.remaining,()=>false).remaining;
  assert.equal(w.tick,540);
  extend(w,report,75);
  assert.equal(report.remaining.tail,337);
  report.remaining=expedition(w,report.remaining,()=>false).remaining;
  assert.equal(report.seconds,195);
  assert.equal(summarize(w,report).ticks,877);
  assert.equal(hash(pack(w)),hash(pack(advance(unpack(origin),877))));
});

test('tagged benthic families cross a flat transect but neither a sculpted wall nor a trench',()=>{
  const x=55;
  for (const mode of ['flat','raise','carve'] as const) {
    const w=createWorld(42,750),a=w.organisms;
    if (mode!=='flat') applyCommand(w,{kind:'sculpt',x,y:0,to:{x,y:120},mode});
    const side=new Map<number,number>(),crossed=new Set<number>();
    let recruited=0;
    for (let j=0;j<=650;j++) {
      for (let i=0;i<w.count;i++) {
        const id=a.id[i],bank=Math.sign(a.x[i]-x);
        if (a.z[i]) continue;
        // Track only families founded outside the entire brush radius.
        // A newly settled larva inherits the origin bank of its parent.
        if (!j && Math.abs(a.x[i]-x)>4.8) side.set(id,bank);
        else if (!side.has(id) && side.has(a.parentA[i])) {
          side.set(id,side.get(a.parentA[i])!);
          recruited++;
        }
        if (side.has(id) && side.get(id)!==bank) crossed.add(id);
      }
      if (j<650) step(w);
    }
    console.log('Tagged benthos',mode,{tracked:side.size,recruited,crossings:crossed.size});
    assert.ok(recruited>400);
    if (mode==='flat') assert.ok(crossed.size>15);
    else assert.equal(crossed.size,0);
    assert.equal(balance(w),0);
  }
});

test('a whale-fall attracts a measurable multi-generation scavenger bloom',()=>{
  const w=createWorld(42),control=unpack(pack(w));
  const crabs=(s:World)=>{
    let n=0;
    for (let i=0;i<s.count;i++) if (s.senses.form[i]===Form.Crab &&
        Math.hypot(s.organisms.x[i]-80,s.organisms.y[i]-34)<11) n++;
    return n;
  };
  applyCommand(w,{kind:'whale',x:80,y:34});
  advance(w,1200);
  advance(control,1200);
  console.log('Whale-fall at G'+w.generation,{crabs:crabs(w),control:crabs(control)});
  assert.ok(w.generation>=3 && crabs(w)>2*crabs(control));
  assert.ok(w.ledger.scavenged>control.ledger.scavenged);
  assert.equal(balance(w),0);
  assert.equal(balance(control),0);
});

test('the relief index conservatively covers every blocked crossing and invalidates after sculpting',()=>{
  const w=starter('ridges');
  assert.equal(nearBarrier(w,13,45,5),false);
  applyCommand(w,{kind:'sculpt',mode:'raise',x:12,y:0,to:{x:12,y:120}});
  assert.equal(nearBarrier(w,13,45,5),true);
  for (let y=0;y<=120;y+=3.75) for (let x=0;x<=115;x+=0.63) {
    if (separated(w,x,y,x+4.3,y+1)) assert.ok(nearBarrier(w,x,y,4.5));
  }
  const field=w.fields.relief;
  assert.ok(sample(field,12,51)>10);
  assert.ok(separated(w,4,50,21,50));
  applyCommand(w,{kind:'sculpt',mode:'carve',x:12,y:0,to:{x:12,y:120}});
  assert.ok(!separated(w,4,50,21,50),'Crossing is possible once the ridge is cut down');
});

test('a current in an empty corner does not reroll a distant colony or change its settlement',()=>{
  const original=createWorld(42,384),painted=unpack(pack(original));
  applyCommand(painted,{kind:'current',x:0,y:119,to:{x:5,y:119}});
  advance(original,300);
  advance(painted,300);
  assert.ok(original.nextId>385);
  for (const name of ['x','y','z','age','id','genes'] as const)
    assert.deepEqual(painted.organisms[name],original.organisms[name]);
  assert.equal(balance(painted),0);
});

test('reserve limits, malformed strokes and an empty collector do not fork a rewound world',async()=>{
  const w=createWorld(4,50),t=new Timelines(w,new MemoryArchive());
  for(let i=0;i<MAX_FALLS;i++) t.intervene({kind:'whale',x:12+7*i,y:34});
  assert.equal(balance(w),0);
  run(t,4);
  await t.seek(0);
  assert.throws(()=>t.intervene({kind:'whale',x:55,y:58}),/capacity/);
  assert.throws(()=>t.intervene({kind:'current',x:36,y:33,to:{x:NaN,y:6}}),/seafloor/);
  assert.throws(()=>t.intervene({kind:'release',x:29,y:30,ids:[12345]}),/No space/);
  assert.throws(()=>t.intervene({kind:'release',x:29,y:30,ids:[1,1]}),/cohort/);
  assert.equal(t.book.branches.length,1);
  assert.equal(collect(w,{x:0,y:0}).length,0);
  assert.equal(balance(w),0);
});

test('v2 M4 snapshots load without phantom relief, metal deposits or organic stock',()=>{
  const w=advance(createWorld(13,27),8),bytes=pack(w);
  const header=60+(Object.keys(w.ledger).length-1)*8;
  const old=Buffer.concat([bytes.subarray(0,header),bytes.subarray(header+20)]);
  old.writeUInt32LE(2,4);
  const restored=unpack(old);
  assert.equal(restored.ledger.whale,0);
  assert.equal(hash(pack(restored)),hash(bytes));
  assert.equal(balance(restored),0);
});

test('every compressed checkpoint agrees with its recorded surveys, energy ledger, fossils and event totals',()=>{
  const series=JSON.parse(readFileSync('src/assets/series.json','utf8')) as {
    origin:string;
    cores:{generation:number;tick:number;hash:string}[];
    samples:ReturnType<typeof census>[];
    events:{tick:number;events:{kind:string}[]}[];
    leaders:{tick:number;id:number}[];
  };
  assert.equal(hash(pack(createWorld(42))),series.origin);
  for (const g of [10,120,240]) assert.ok(series.cores.some(c=>c.generation===g));
  const from=createWorld(42);
  for (const core of series.cores) {
    const raw=gunzipSync(readFileSync('src/assets/history-'+core.generation+'.bths.gz'));
    const w:World=unpack(raw);
    assert.equal(hash(raw),core.hash);
    assert.equal(hash(pack(w)),core.hash);
    assert.equal(w.tick,core.tick);
    assert.equal(w.generation,core.generation);
    assert.equal(balance(w),0);
    assert.deepEqual(census(w),series.samples.find(sample=>sample.tick===w.tick));
    assert.equal(dominant(w),series.leaders.filter(l=>l.tick<=w.tick).at(-1)!.id);
    const events=series.events.filter(e=>e.tick<=w.tick).flatMap(e=>e.events);
    const s=summarize(w,departure(from,w.generation*180));
    for (const [kind,count] of Object.entries({eruption:s.eruptions,collapse:s.collapses,split:s.splits,extinction:s.extinctions}))
      assert.equal(events.filter(event=>event.kind===kind).length,count,kind+' G'+w.generation);
    assert.ok(s.complete);
  }
});
