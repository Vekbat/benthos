import { MAX_VIEW_TICK, type Lens, type Viewpoint } from './config';
import type { Branch } from './history/timelines';
import type { Command } from './sim/sandbox';
import type { World } from './sim/world';
import type { CameraFrame } from './view/camera';

type Changes=Branch['changes'];
export interface SharedView {
  ticks:number;
  changes:Changes;
  frame?:CameraFrame;
  specimen?:number;
  following?:boolean;
  clade?:number;
  panel?:'sandbox'|'cladogram'|'timelines';
  exposure?:number;
}

// The fragment stays out of HTTP requests. Replay only the active ancestry
// through the cursor. A brush is one epoch, even with many segments.
const MAX_FRAGMENT=32_768;
const MAX_STROKES=128;
const MAX_COMMANDS=1024;
const invalid='Incomplete view link · Opened the starting expedition';
function check(ok:boolean):asserts ok {
  if (!ok) throw Error(invalid);
}

function encode(c:Command) {
  const at=[c.x,c.y];
  if (c.kind==='release') return ['release',...at,...c.ids].join(',');
  if ('to' in c) return [c.kind==='sculpt' ? c.mode : c.kind,...at,c.to.x,c.to.y].join(',');
  return [c.kind,...at].join(',');
}

function decode(part:string):Command {
  const [kind,...args]=part.split(',');
  const [x,y,...extra]=args.map(Number);
  check(args.length>=2 && args.every(s=>s!=='' && Number.isFinite(+s)) && x>=0 && x<=120 && y>=0 && y<=120);
  if (kind==='release') {
    check(extra.length>0 && extra.length<=12 && new Set(extra).size===extra.length &&
      extra.every(id=>Number.isSafeInteger(id) && id>0 && id<=0xffffffff));
    return {kind,x,y,ids:extra};
  }
  if (kind==='vent' || kind==='whale') {
    check(!extra.length);
    return {kind,x,y};
  }
  check(extra.length===2 && extra.every(n=>n>=0 && n<=120));
  const to={x:extra[0],y:extra[1]};
  if (kind==='raise' || kind==='carve') return {kind:'sculpt',x,y,to,mode:kind};
  check(kind==='mineral' || kind==='current');
  return {kind,x,y,to};
}

function encodeChanges(changes:Changes,tick:number) {
  let fragment='',count=0,strokes=0;
  for (const change of changes) {
    if (change.tick>tick) break;
    count+=change.commands.length;
    if (++strokes>MAX_STROKES || count>MAX_COMMANDS) throw Error('Too many edits for a link · Rewind to an earlier view');
    fragment+=(fragment ? ';' : '')+[change.tick,...change.commands.map(encode)].join('!');
    if (fragment.length>MAX_FRAGMENT) throw Error('Edits exceed the link limit · Rewind to an earlier view');
  }
  return fragment;
}

function decodeChanges(fragment:string,tick:number) {
  let previous=0,count=0;
  const strokes=fragment.split(';');
  check(strokes.length<=MAX_STROKES);
  return strokes.map(stroke=>{
    const [time,...parts]=stroke.split('!');
    count+=parts.length;
    check(parts.length>0 && count<=MAX_COMMANDS && /^\d+$/.test(time) && +time>=previous && +time<=tick);
    previous=+time;
    return {tick:previous,commands:parts.map(decode)};
  });
}

export function viewLink(href:string,w:Pick<World,'preset'|'seed'|'tick'>,
                         view:Omit<SharedView,'ticks'> & {lens:Lens; cam:Viewpoint}) {
  if (w.tick>MAX_VIEW_TICK) throw Error('This expedition exceeds the replay limit · Rewind to an earlier view');
  const url=new URL(href);
  // Whitelist reproducible settings. Never copy debug flags, elapsed time,
  // storage keys, other branches or an old share fragment into a new link.
  url.search='';
  url.hash='';
  const q=url.searchParams;
  q.set('preset',w.preset);
  q.set('seed',String(w.seed));
  q.set('lens',view.lens);
  q.set('cam',view.cam);
  q.set('ticks',String(w.tick));
  q.set('view','1');
  if (view.frame) {
    const {pose:p,path,tilt}=view.frame;
    q.set('pose',[p.x,p.y,p.z,p.pitch,p.yaw,p.logSpan,+path,tilt].join(','));
  }
  if (view.specimen) {
    q.set('specimen',String(view.specimen));
    if (!view.following) q.set('follow','0');
  } else if (view.clade) q.set('clade',String(view.clade));
  else if (view.panel) q.set('panel',view.panel);
  if (view.lens==='migration' && view.exposure!==undefined) q.set('since',String(view.exposure));
  const fragment=encodeChanges(view.changes,w.tick);
  if (fragment) {
    q.set('edits',String(fragment.length));
    url.hash=fragment;
  }
  return url.href;
}

export function readView(url:URL):SharedView|undefined {
  const q=url.searchParams;
  if (!q.has('view')) return;
  const time=q.get('ticks')??'';
  check(q.get('view')==='1' && /^\d+$/.test(time) && +time<=MAX_VIEW_TICK);
  const ticks=+time;
  const fragment=url.hash.slice(1);
  check(fragment.length<=MAX_FRAGMENT && Number(q.get('edits'))===fragment.length);
  const changes=fragment ? decodeChanges(fragment,ticks) : [];
  const result:SharedView={ticks,changes};
  if (q.has('pose')) {
    const parts=q.get('pose')!.split(',');
    const [x,y,z,pitch,yaw,logSpan,path,tilt]=parts.map(Number);
    check(parts.length===8 && parts.every(s=>!!s && Number.isFinite(+s)) &&
      x>=0 && x<=120 && y>=0 && y<=120 && z>=-18 && z<=64 && pitch>0 && pitch<Math.PI/2 &&
      Math.abs(yaw)<1e5 && logSpan>=Math.log(3.5) && logSpan<=Math.log(158) &&
      (path===0 || path===1) && Math.abs(tilt)<1e5);
    result.frame={pose:{x,y,z,pitch,yaw,logSpan},path:!!path,tilt};
  }
  for (const key of ['specimen','clade'] as const) {
    const id=Number(q.get(key));
    if (Number.isSafeInteger(id) && id>0 && id<=0xffffffff) result[key]=id;
  }
  if (result.specimen) result.following=q.get('follow')!=='0';
  const panel=q.get('panel');
  if (panel==='sandbox' || panel==='timelines' || panel==='cladogram') result.panel=panel;
  if (q.has('since')) {
    const since=Number(q.get('since'));
    check(Number.isInteger(since) && since>=Math.max(0,ticks-480) && since<=ticks);
    result.exposure=since;
  }
  return result;
}
