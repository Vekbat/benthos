import { readConfig, type Preset, type Viewpoint } from './config';
import { step } from './sim/world';
import { pack, unpack } from './sim/snapshot';
import { HZ } from './sim/storage';
import type { Command } from './sim/sandbox';
import { openDatabase } from './history/archive';
import { Expeditions, type Start } from './history/persistence';
import { ReturnJourney } from './history/return';
import { ReplayEngine } from './history/replay';
import { prefixEnd, retrace } from './history/shared';
import { readView, type SharedView } from './share';
import { CADENCE } from './view/migration';
import { Observatory } from './view/observatory';
import { Hud, message, storageNotice, toast } from './ui/hud';

const config=readConfig(location.search);
const query=new URLSearchParams(location.search);
// An explicit tick is a reproducible, isolated view. It never replaces the
// user's saved experiment in the normal preset/seed slot.
const temporary=query.has('ticks') || query.has('view');
let shared:SharedView|undefined;
try { shared=readView(new URL(location.href)); }
catch (error) {
  config.ticks=0;
  config.paused=true;
  toast((error as Error).message);
}
const replay=new ReplayEngine();
const runReplay=(bytes:Uint8Array,n:number)=>replay.run(bytes,n);
const storage=new Expeditions(await openDatabase().catch(()=>undefined),storageNotice,runReplay);
const initial=await storage.open(config.preset,config.seed,temporary,shared && prefixEnd(shared)).catch(async error=>{
  shared=undefined;
  config.ticks=0;
  message((error as Error).message);
  return storage.open('rift',config.seed,true);
});
const world=initial.world;
let history=storage.mount(initial,world);
const canvas = document.querySelector('canvas')!;
if (!canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'})) {
  document.getElementById('hud')!.hidden = true;
  message('Benthos needs WebGL 2. Open this page in a browser with hardware acceleration enabled.');
  throw new Error('No WebGL 2 context');
}
const view = new Observatory(canvas,world,config.cam);
view.lens=config.lens;
function simulate(ticks: number, interpolated=false) {
  if (!Number.isSafeInteger(ticks) || ticks<0) throw RangeError('Expected non-negative integer ticks');
  for (let i=0;i<ticks;i++) {
    if (interpolated && i===ticks-1) view.school.remember(world);
    step(world);
    if (history.record()) {
      view.edited(true);
      view.migration.reset();
    }
    if (world.tick%CADENCE===0) view.migration.expose(world);
  }
}
view.migration.expose(world);
if (shared) {
  try { await retrace(shared,history,view,simulate); }
  catch (error) {
    shared=undefined;
    history=storage.mount(await storage.open(config.preset,config.seed,true),world);
    view.restored();
    toast((error as Error).name==='AbortError' ? 'Replay stopped' : 'Could not restore this view · Opened the starting expedition');
  }
} else simulate(config.ticks);
let fraction = 0, last = 0, dirty = true, lost = false;
let frames = 0;
function redraw() { dirty = true; }
function restored() {
  view.restored();
  fraction=last=0;
  hud.invalidate();
  redraw();
}
const paused=(start:Start)=>config.paused || view.camera.reduced.matches || start.paused===true;
const hud = new Hud(world,view,redraw,paused(initial),{
  history:()=>history, restored, cancel:()=>{ history.cancel(); replay.cancel(); },
  next:()=>{ hud.pause(true); simulate(1); fraction=0; hud.refresh(); },
  choose:preset=>void choose(preset),save:()=>void journey.save(),
  advance:()=>void journey.enter(0,undefined,10),proceed:()=>journey.proceed(),
  dismiss:scrub=>journey.dismiss(scrub),
});
const journey=new ReturnJourney(()=>history,storage,hud,restored);
if (shared) hud.restoreView(shared);
function secondsSince(at?:number) { return at ? Math.max(0,Math.floor((Date.now()-at)/1000)) : 0; }

async function choose(preset:Preset) {
  if (hud.locked || world.preset===preset) return;
  view.camera.cancel();
  hud.reset();
  const playing=!hud.paused;
  hud.lock(true);
  hud.pause(true);
  try {
    const [next]=await Promise.all([storage.open(preset,config.seed,temporary),storage.save(history,!playing)]);
    history=storage.mount(next,world);
    config.preset=world.preset;
    const url=new URL(location.href);
    url.search='';
    url.hash='';
    url.searchParams.set('preset',world.preset);
    url.searchParams.set('seed',String(config.seed));
    if (temporary) url.searchParams.set('ticks','0');
    else if (config.paused) url.searchParams.set('paused','');
    window.history.replaceState(null,'',url);
    hud.scenario();
    hud.lens('optical');
    view.camera.go('overview',true);
    restored();
    hud.lock(false);
    hud.pause(paused(next));
    await journey.enter(secondsSince(next.lastActiveAt),next.report);
    void journey.save();
  } catch (error) {
    hud.lock(false);
    hud.pause(!playing);
    message((error as Error).message);
  }
}

let reduced=view.camera.reduced.matches;
function loop(now: number) {
  requestAnimationFrame(loop);
  if (document.hidden || lost) return;
  // Use the same media-query sample as the camera. A change event alone
  // can miss the transition while Chromium is painting an active flight.
  const reduce=view.camera.reduced.matches;
  if (reduce && !reduced) hud.pause(true);
  reduced=reduce;
  const elapsed = last ? Math.min(0.1,(now-last)*0.001) : 0;
  last = now;
  if (!hud.paused) {
    fraction += elapsed*HZ*hud.rate;
    const n = Math.floor(fraction);
    // Limit work per frame at fast-forward rates on slower devices.
    // Each step still represents exactly 1/30 s and executes every policy.
    if (n>0) simulate(Math.min(n,12),true);
    fraction -= n;
  }
  view.follow();
  const moving = view.camera.update(elapsed);
  hud.sound.update(world,view.camera.pose,hud.paused,hud.tape.busy || hud.tape.dragging);
  if (!hud.paused || moving || dirty) {
    dirty = false;
    const preview=hud.tape.preview();
    view.draw(hud.paused ? -1 : fraction,preview,hud.tape.scanning);
    hud.update(false,preview);
    frames++;
  }
}
window.addEventListener('resize', () => { view.resize(); hud.layout(); redraw(); });
canvas.addEventListener('webglcontextlost', () => { lost = true; message('Restoring the observatory…'); });
canvas.addEventListener('webglcontextrestored', () => { lost = false; last = 0; redraw(); message(''); });
let hiddenAt=0;
function leave() {
  if (hiddenAt) return;
  hiddenAt=Date.now();
  hud.sound.background(true);
  last=0;
  view.camera.cancel();
  journey.stop();
  void journey.save(hiddenAt);
}
function back() {
  if (!hiddenAt || document.hidden) return;
  const elapsed=secondsSince(hiddenAt);
  hiddenAt=last=0;
  hud.sound.background(false);
  if (elapsed>=60) void journey.enter(elapsed,journey.report);
  redraw();
}
document.addEventListener('visibilitychange',()=>document.hidden ? leave() : back());
window.addEventListener('pagehide',event=>{
  leave();
  if (!event.persisted) {
    hud.sound.close();
    storage.releaseTemporary();
  }
});
window.addEventListener('pageshow',back);
window.setInterval(()=>{ if (!document.hidden && !hiddenAt && !hud.tape.busy) void journey.save(); },15000);

const debug = {
  config, world,
  get audio() { return hud.sound.status; },
  link() { return hud.link(); },
  get history() { return history; },
  get seeking() { return hud.tape.busy; },
  get previewTick() { return hud.tape.target; },
  seek(tick:number) { return hud.tape.seek(tick); },
  fork() { hud.tape.fork(); return history.current.id; },
  switchTo(id:string) { return hud.tape.seek(undefined,id); },
  get paused() { return hud.paused; }, get frames() { return frames; },
  get hud() { return hud.visible; }, get rate() { return hud.rate; },
  get lens() { return view.lens; }, get highlight() { return view.highlight; },
  get selected() { return view.selected; }, get following() { return view.following; },
  get trails() { return view.migration.geometry.instanceCount; },
  get report() { return journey.report; },
  get returning() { return journey.running; },
  get tool() { return hud.instruments.tool; },
  get held() { return hud.instruments.held; },
  get namespace() { return storage.namespace; },
  save() { return journey.save(); },
  simulateAway(seconds:number) { return journey.enter(seconds); },
  preset(name:Preset) { return choose(name); },
  intervene(c:Command) {
    if (hud.locked || hud.tape.busy || hud.tape.dragging || hud.instruments.busy) return false;
    return hud.instruments.apply(c);
  },
  projectBed(x:number,y:number,z?:number) { return view.projectBed(x,y,z); },
  height(x:number,y:number) { return view.bed.at(x,y); },
  ground(x:number,y:number,vent=false) { return view.ground(x,y,vent); },
  project(id: number) { return view.project(id); },
  inspect(id: number, instant=false) { return hud.inspect(id,instant); },
  get camera() { return {...view.camera.pose}; },
  get stats() {
    const batches = view.school.batches;
    return {...view.renderer.info.render, resources:{...view.renderer.info.memory,programs:view.renderer.info.programs?.length}, organisms:batches.reduce((n,b)=>n+b.count,0),
      pointers:view.camera.pointers.size, plumeStride:1+view.uniforms.uScan.value, lost};
  },
  step(ticks = 1) {
    if (hud.locked || hud.instruments.busy) throw Error('Finish the current instrument first');
    hud.pause(true); simulate(ticks); fraction = 0; hud.refresh();
  },
  snapshot() { return pack(world); },
  restore(bytes: Uint8Array | ArrayBuffer) {
    const state = unpack(bytes);
    if (state.size !== world.size) throw Error('Incompatible seafloor grid');
    journey.stop();
    journey.dismiss(false);
    hud.reset();
    hud.pause(true);
    history=storage.mount({world:state,namespace:crypto.getRandomValues(new Uint32Array(4)).join('-'),
      canonical:false,temporary:true},world);
    hud.scenario();
    restored();
  },
  look(cam: Viewpoint) { view.camera.go(cam,true); redraw(); },
  frame(x:number,y:number,z:number,span:number,pitch:number,yaw:number) {
    view.camera.focus(x,y,z,span,pitch,yaw*Math.PI/180,true);
    view.camera.unlock();
    redraw();
  },
};
declare global { interface Window { __BENTHOS__: typeof debug } }
window.__BENTHOS__ = debug;
requestAnimationFrame(loop);
const elapsed=query.has('awaySeconds') ? Number(query.get('awaySeconds')) : secondsSince(initial.lastActiveAt);
void journey.enter(Number.isFinite(elapsed) && elapsed>0 ? elapsed : 0,initial.report)
  .then(()=>journey.save()).catch(error=>message(error.message));
