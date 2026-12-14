import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listen } from '../src/audio/hydrophone';
import { MAX_VIEW_TICK, readConfig } from '../src/config';
import { readView, viewLink } from '../src/share';
import { applyCommand, type Command } from '../src/sim/sandbox';
import { census } from '../src/sim/journal';
import { pack } from '../src/sim/snapshot';
import { createWorld } from '../src/sim/world';

const here='https://example.invalid/dive/?awaySeconds=123456&old=1#old';
const deep={preset:'deep',tick:103054,seed:42} as const;
const pose={x:75.3,y:46.09,z:5.64,pitch:0.252,yaw:-1.79,logSpan:Math.log(15.45)};
const frame={pose,path:false,tilt:0.087};
const shot={cam:'closeup-rov',lens:'migration',frame,exposure:deep.tick-470} as const;

test('a share captures the exact camera, Deep History absolute tick and selected organism, excluding the old query',()=>{
  const url=new URL(viewLink(here,deep,{...shot,changes:[],specimen:117,following:false}));
  assert.equal(url.pathname,'/dive/');
  assert.equal(url.hash,'');
  assert.equal(url.searchParams.has('awaySeconds'),false);
  assert.deepEqual(readConfig(url.search),{preset:'deep',seed:42,ticks:103054,cam:'closeup-rov',lens:'migration',paused:true});
  assert.deepEqual(readView(url),{ticks:103054,frame,changes:[],specimen:117,following:false,exposure:shot.exposure});
  assert.equal(readView(new URL(here)),undefined);
  assert.equal(readConfig('?ticks=103054').ticks,0,'Legacy synchronous input is still bounded');
});

test('ordered same-tick edits including full-precision brush segments round-trip only up to the cursor',()=>{
  const commands:Command[]=[
    {kind:'vent',x:7.1,y:29.4},{kind:'whale',x:36,y:48},
    {kind:'current',x:22,y:6,to:{x:15.289019824,y:Math.PI}},
    {kind:'mineral',x:6.308517568665555,y:48,to:{x:6.985548813,y:36.107}},
    {kind:'sculpt',mode:'raise',x:36,y:27,to:{x:120,y:72}},
    {kind:'sculpt',mode:'carve',x:1,y:0,to:{x:48,y:72}},
    {kind:'release',ids:[27,1267,17],x:2,y:31},
  ];
  const changes=[{tick:0,commands:commands.slice(0,1)},{tick:0,commands:commands.slice(1)},{tick:1,commands}];
  const w=createWorld(0),other=createWorld(0);
  const url=new URL(viewLink(here,w,{cam:'overview',lens:'clades',changes,clade:3}));
  assert.ok(url.hash.startsWith('#0!vent'));
  const restored=readView(url)!;
  assert.equal(restored.clade,3);
  assert.equal(readConfig(url.search).seed,0);
  assert.deepEqual(restored.changes,changes.slice(0,2));
  for (const c of commands) applyCommand(w,c);
  for (const edit of restored.changes) for (const c of edit.commands) applyCommand(other,c);
  assert.deepEqual(pack(other),pack(w));
});

test('unbounded work, truncated fragments, invalid doses, invalid angles and unordered edits fail closed',()=>{
  const view={...shot,changes:[{tick:0,commands:[{kind:'whale' as const,x:34,y:12}]}]};
  const make=()=>new URL(viewLink(here,deep,view));
  assert.throws(()=>viewLink(here,{...deep,tick:MAX_VIEW_TICK+1},view));
  assert.throws(()=>viewLink(here,deep,{...view,changes:new Array(129).fill(view.changes[0])}));
  const bad=make();
  bad.hash='';
  assert.throws(()=>readView(bad));
  for (const fragment of ['0!whale,NaN,4','0!current,5,6,7','0!release,3,7,1,1','0!vent,121,0',
    '8!vent,2,3;7!vent,4,5','0!anything,3,7','103055!vent,6,4','0!raise,1,2,3,Infinity']) {
    const url=make();
    url.hash=fragment;
    url.searchParams.set('edits',String(fragment.length));
    assert.throws(()=>readView(url));
  }
  for (const [key,value] of [['ticks','99999999999'],['ticks','-1'],['pose','1,2,3,0,4,3,0,0'],
    ['pose','1,2,3,0.45,NaN,3,0,0'],['pose','1,2,3,1,5,-100,0,0'],['since','0']]) {
    const url=make();
    url.searchParams.set(key,value);
    assert.throws(()=>readView(url));
  }
});

test('hydrophone resolves live biomass, hydrothermal proximity, camera bearing and dormant sites without mutating the world',()=>{
  const w=createWorld(42);
  const before=pack(w);
  const overview=listen(w,{...pose,x:60,y:60,logSpan:Math.log(122)});
  const mid=listen(w,{...pose,x:59,y:53,logSpan:Math.log(64)});
  const rov=listen(w,pose);
  const cold=listen(w,{...pose,x:5,y:114});
  assert.ok(overview.plume<mid.plume && mid.plume<rov.plume && cold.plume<0.01);
  assert.ok(rov.life>0.8 && overview.life===0 && mid.life===0 && rov.shimmer>0);
  assert.ok(Math.abs(rov.pan+listen(w,{...pose,yaw:pose.yaw+Math.PI}).pan)<1e-8);
  assert.equal(rov.active,4);
  assert.equal(rov.biomass,census(w).biomass);
  assert.deepEqual(pack(w),before);
  applyCommand(w,{kind:'vent',x:75,y:58});
  const cool=listen(w,pose);
  assert.ok(cool.active===3 && cool.plume<rov.plume && cool.swell<rov.swell);
  w.organisms.dormant.fill(1);
  const still=listen(w,pose);
  assert.ok(still.biomass===0 && still.life===0 && still.root<cool.root && still.swell<cool.swell);
});
