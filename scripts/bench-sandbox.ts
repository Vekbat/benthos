// Replicable action timings and paired ecological responses to the same
// brush strokes. No renderer or disk latency is included in these samples.
import assert from 'node:assert/strict';
import { MemoryArchive } from '../src/history/archive';
import { Timelines } from '../src/history/timelines';
import { balance } from '../src/sim/energy';
import { sample } from '../src/sim/fields';
import { applyCommand, collect, type Command } from '../src/sim/sandbox';
import { pack, unpack } from '../src/sim/snapshot';
import { Form } from '../src/sim/storage';
import { createWorld, step } from '../src/sim/world';

const origin=createWorld(42),bytes=pack(origin);
const commands:Command[]=[
  {kind:'vent',x:66,y:28},
  {kind:'sculpt',x:96,y:35,to:{x:101,y:65},mode:'raise'},
  {kind:'whale',x:80,y:34},
  {kind:'current',x:21,y:58,to:{x:98,y:58}},
  {kind:'mineral',x:21,y:58,to:{x:98,y:58}},
  {kind:'release',ids:collect(origin,{x:92,y:50}),x:26,y:34},
];
for (const command of commands) {
  const times:number[]=[];
  let length=0;
  for (let k=0;k<55;k++) {
    const t=new Timelines(unpack(bytes),new MemoryArchive());
    const start=performance.now();
    t.intervene(command);
    if (k>=5) times.push(performance.now()-start);
    assert.equal(t.current.changes.length,1);
    assert.equal(t.current.epochs.length,2);
    assert.equal(balance(t.world),0);
    length=(await t.archive.read('A/1'))!.byteLength;
  }
  times.sort((a,b)=>a-b);
  console.log('Command and event keyframe, 2500 live, ms',command.kind,
    {median:+times[24].toFixed(3),p95:+times[47].toFixed(3),bytes:length});
}

function response(treatment:'east'|'west'|'metals'|'unpainted') {
  const w=createWorld(42,1250),a=w.organisms;
  if (treatment==='east' || treatment==='west') {
    const east=treatment==='east';
    applyCommand(w,{kind:'current',x:east?21:98,y:58,to:{x:east?98:21,y:58}});
  }
  if (treatment==='metals') applyCommand(w,{kind:'mineral',x:21,y:58,to:{x:98,y:58}});
  let dx=0,settlers=0,births=0;
  for (let t=0;t<560;t++) {
    step(w);
    for (let i=0;i<w.count;i++) {
      if (a.birthTick[i]!==w.tick) continue;
      births++;
      const parent=a.id.indexOf(a.parentA[i]);
      if (parent<0 || parent>=w.count || Math.abs(a.y[parent]-58)>5 || a.x[parent]<22 || a.x[parent]>97) continue;
      if (w.senses.form[parent]===Form.Tube || w.senses.form[parent]===Form.Medusa) {
        dx+=a.x[i]-a.x[parent];
        settlers++;
      }
    }
  }
  const saltations=w.ledger.saltations;
  const result={west:sample(w.fields.sulfide,49,60),east:sample(w.fields.sulfide,65,60),
    births,saltations,settlers,dx:dx/settlers,balance:balance(w)};
  console.log('Paired field trial',treatment,result);
  assert.equal(result.balance,0);
  assert.ok(settlers>=30);
  return result;
}

const east=response('east'),west=response('west'),metals=response('metals'),control=response('unpainted');
assert.ok(east.east>west.east && west.west>east.west,'H₂S advection must reverse with the current');
assert.ok(east.dx>2 && west.dx< -2,'Settlement measured relative to the parent must shift downstream');
assert.ok(metals.saltations/metals.births>1.25*control.saltations/control.births);
