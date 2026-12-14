import { Edit, type Fall, updatePhase } from './fields';
import { quantize } from './energy';
import { fieldCell, prohibited } from './policy';
import { clamp, DOMAIN, Form, HZ, smooth, TAU } from './storage';
import type { World } from './world';
import type { EventNote } from './journal';

export interface Point { x:number; y:number }
export type Command =
  | (Point & {kind:'vent'|'whale'})
  | (Point & {kind:'sculpt'; to:Point; mode:'raise'|'carve'})
  | (Point & {kind:'current'; to:Point})
  | (Point & {kind:'mineral'; to:Point})
  | (Point & {kind:'release'; ids:number[]});
export type Tool='inspect'|'vent'|'sculpt'|'whale'|'current'|'mineral'|'collector';
export const radius={inspect:0,vent:3.5,whale:6.5,sculpt:4.8,current:8.5,mineral:6.2,collector:9};
export const MAX_FALLS=12;
export const FALL_LIFE=HZ*210;
const MASS=1152;
const valid=(p:Point)=>p.x>=0 && p.x<=DOMAIN && p.y>=0 && p.y<=DOMAIN;
export const isSwimming=(form:Form)=>form===Form.Medusa || form===Form.Stalker;

export function collect(w:World,p:Point) {
  const members=[] as {id:number; distance:number}[],a=w.organisms;
  for (let i=0;i<w.count;i++) {
    const d=(a.x[i]-p.x)**2+(a.y[i]-p.y)**2;
    if (d<=radius.collector**2) members.push({id:a.id[i],distance:d});
  }
  return members.sort((a,b)=>a.distance-b.distance || a.id-b.id).slice(0,12).map(m=>m.id);
}

function relocate(w:World,p:Point,ids:number[]) {
  const a=w.organisms;
  let moved=0;
  for (const id of ids) {
    const i=a.id.indexOf(id);
    if (i<0 || i>=w.count) continue;
    for (let attempt=0;attempt<80;attempt++) {
      const angle=(id+attempt)*2.39996323, distance=0.97*Math.sqrt(attempt);
      const x=p.x+Math.cos(angle)*distance,y=p.y+Math.sin(angle)*distance;
      if (prohibited(w,x,y,w.senses.radius[i],isSwimming(w.senses.form[i])) ||
          w.spatial.nearest(a,x,y,a.z[i],w.senses.radius[i]*1.35,i)>=0) continue;
      a.x[i]=x; a.y[i]=y;
      a.vx[i]=a.vy[i]=0;
      w.spatial.rebuild(a,w.count);
      moved++;
      break;
    }
  }
  return moved;
}

// Keep unconsumed organic stock in the carcass. A quantized share enters
// the ordinary detritus plane at each transport pass, never twice.
function shed(w:World,fall:Fall,amount:number) {
  const n=w.size, res=(n-1)/DOMAIN, co=Math.cos(fall.angle), si=Math.sin(fall.angle);
  const center=fieldCell(fall.x,fall.y,n);
  const scale=amount/(res*res*47);
  const x0=Math.max(0,Math.floor((fall.x-12)*res)), x1=Math.min(n-1,(fall.x+12)*res);
  const y0=Math.max(0,Math.floor((fall.y-12)*res)), y1=Math.min(n-1,(fall.y+12)*res);
  const before=fall.remaining;
  for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
    const dx=i/res-fall.x,dy=j/res-fall.y;
    const r=(dx*co+dy*si)**2/33+(dy*co-dx*si)**2/6.4;
    const mass=Math.min(fall.remaining,quantize(scale*Math.exp(-r)));
    w.fields.detritus[i+j*n]+=mass;
    fall.remaining-=mass;
  }
  const extra=Math.min(fall.remaining,Math.max(0,amount-(before-fall.remaining)));
  w.fields.detritus[center]+=extra;
  fall.remaining-=extra;
}
export function decayFalls(w:World) {
  for (let i=w.falls.length-1;i>=0;i--) {
    const f=w.falls[i],age=w.tick-f.start;
    if (f.remaining) shed(w,f,age>=HZ*159 ? f.remaining : quantize(f.remaining*0.0022+0.107));
    if (age>=FALL_LIFE) w.falls.splice(i,1);
  }
}

export function ventAt(w:World,p:Point) {
  let index=-1, best=Infinity;
  for (let i=0;i<w.vents.length;i++) {
    const v=w.vents[i];
    if (!v.growth && !v.intensity) continue;
    const distance=(p.x-v.x)**2+(p.y-v.y)**2;
    if (distance<best && distance<(v.radius*1.68+1.4)**2) { best=distance; index=i; }
  }
  return index;
}
function openSite(w:World,p:Point) {
  const existing=ventAt(w,p);
  if (existing>=0) return existing;
  let i=w.vents.findIndex((v,k)=>k>=5 && !v.growth && !v.intensity);
  if (i<0) i=w.vents.findIndex((v,k)=>k>=5 && v.phase==='dormant');
  return i;
}

export function validate(w:World,c:Command) {
  if (!valid(c) || ('to' in c && !valid(c.to))) return 'Choose a spot on the seafloor';
  if (c.kind==='vent' && openSite(w,c)<0) return 'No free conduit. Choke a young chimney first.';
  if (c.kind==='whale' && w.falls.length>=MAX_FALLS) return 'The seafloor is at capacity for whale-falls';
  if (c.kind==='release' && (!c.ids.length || c.ids.length>12 || new Set(c.ids).size!==c.ids.length ||
    c.ids.some(id=>!Number.isInteger(id) || id<=0))) return 'Choose a cohort of up to 12 animals';
  return '';
}

function brush(w:World,c:Extract<Command,{to:Point}>) {
  const n=w.size, res=(n-1)/DOMAIN, f=w.fields, r=radius[c.kind];
  const dx=c.to.x-c.x, dy=c.to.y-c.y, length2=dx*dx+dy*dy;
  const x0=Math.max(0,Math.floor((Math.min(c.x,c.to.x)-r)*res)),x1=Math.min(n-1,(Math.max(c.x,c.to.x)+r)*res);
  const y0=Math.max(0,Math.floor((Math.min(c.y,c.to.y)-r)*res)),y1=Math.min(n-1,(Math.max(c.y,c.to.y)+r)*res);
  for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
    const x=i/res,y=j/res,k=i+j*n;
    const t=length2 ? clamp(((x-c.x)*dx+(y-c.y)*dy)/length2) : 0;
    const d=Math.hypot(x-c.x-t*dx,y-c.y-t*dy)/r;
    if (d>=1) continue;
    const weight=1-smooth(0.14,1,d);
    if (c.kind==='sculpt') {
      // One stroke has a bounded profile regardless of device event rate.
      const old=f.relief[k], sign=c.mode==='raise' ? 1 : -1;
      const level=sign*(sign>0 ? 11.6 : 10.5)*weight;
      const next=sign*old<0 ? old*(1-weight) :
        sign>0 ? Math.max(old,level) : Math.min(old,level);
      const base=f.height[k]-old;
      f.relief[k]=Math.max(-12.2-base,next);
      f.height[k]=base+f.relief[k];
      if (f.relief[k]<-3) f.temperature[k]=Math.min(f.temperature[k],2+2*(1-weight));
    } else if (c.kind==='current') {
      const speed=length2 ? 2.6/Math.sqrt(length2) : 0;
      f.flowX[k]+=(speed*dx-f.flowX[k])*weight;
      f.flowY[k]+=(speed*dy-f.flowY[k])*weight;
    } else f.metals[k]=Math.max(f.metals[k],weight);
  }
  w.edits|=c.kind==='sculpt' ? Edit.Relief : c.kind==='current' ? Edit.Current : Edit.Metals;
  if (c.kind==='sculpt') w.scratch.indexed=false;
}

// All changes use slab coordinates and stable IDs. The same function runs
// for a gesture, history playback and a restored headless experiment.
export function applyCommand(w:World,c:Command):EventNote[] {
  const reason=validate(w,c);
  if (reason) throw RangeError(reason);
  const note=(text:string):EventNote=>({kind:'intervention',text});
  switch (c.kind) {
    case 'vent': {
      const i=openSite(w,c), v=w.vents[i];
      if (v.phase!=='dormant') {
        v.age=v.maxLifespan;
        updatePhase(v);
        w.ledger.collapses++;
        return [note('Vent '+(i+1)+' choked'),{kind:'collapse',text:'Vent collapse'}];
      }
      if (ventAt(w,c)<0) {
        v.x=clamp(c.x,4,116); v.y=clamp(c.y,4,116); v.growth=0;
      }
      v.age=0;
      v.maxLifespan=HZ*(w.preset==='shifting' ? 47 : 240);
      updatePhase(v);
      w.ledger.eruptions++;
      return [note('Fissure opened'),{kind:'eruption',text:'Vent '+(i+1)+' erupted'}];
    }
    case 'whale': {
      const f={x:clamp(c.x,8,112),y:clamp(c.y,8,112),angle:TAU*((0.13+c.x*0.003+c.y*0.001)%1),
        remaining:MASS,start:w.tick};
      w.falls.push(f);
      w.ledger.whale+=MASS;
      shed(w,f,0.25*MASS);
      return [note('Whale-fall · 1,152 E')];
    }
    case 'release': {
      const n=relocate(w,c,c.ids);
      if (!n) throw RangeError('No space for the cohort here');
      return [note('ROV released '+n+' animals')];
    }
    default:
      brush(w,c);
      return [note(c.kind==='current' ? 'Current redirected' : c.kind==='mineral' ? 'Mineral plume added' :
        c.mode==='raise' ? 'Basalt ridge raised' : 'Trench carved')];
  }
}
