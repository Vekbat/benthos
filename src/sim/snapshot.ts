import { presets } from '../config';
import { MAX_FALLS } from './sandbox';
import { Edit, type VentPhase, VENT_SITES } from './fields';
import { makeLedger } from './energy';
import { GENE_COUNT, HISTORY, MAX_ORGANISMS } from './storage';
import { physiology } from './policy';
import { emptyWorld, type World } from './world';

// BTHS v3. Little-endian words, double precision physical and accounting
// records, all active SoA slices and every field plane. Clade names are ASCII.
const MAGIC = 0x53485442;
const VERSION = 3;
const ledgerKeys = Object.keys(makeLedger()) as (keyof World['ledger'])[];
const HEADER = 60 + ledgerKeys.length*8 + 12;
const V2_HEADER=HEADER-20;
const FALL_BYTES=36;
const VENT_BYTES = 60;
const CLADE_BYTES = 10*4 + GENE_COUNT*4 + HISTORY*2;
const phases: VentPhase[] = ['erupting', 'mature', 'waning', 'dormant'];

function arrays(w: World, copy?: (a: ArrayBufferView, bytes: number) => void) {
  let length = 0;
  for (const plane of Object.values(w.organisms)) {
    const bytes = w.count*(plane.byteLength/MAX_ORGANISMS);
    copy?.(plane,bytes);
    length += bytes;
  }
  for (const plane of Object.values(w.fields)) {
    if (plane===w.fields.relief && !(w.edits & Edit.Relief)) continue;
    if (plane===w.fields.metals && !(w.edits & Edit.Metals)) continue;
    copy?.(plane,plane.byteLength);
    length += plane.byteLength;
  }
  return length;
}

export function pack(w: World): Uint8Array {
  const total = HEADER + FALL_BYTES*w.falls.length + VENT_BYTES*w.vents.length + arrays(w)
    + w.clades.reduce((sum,c)=>sum+CLADE_BYTES+c.name.length,0);
  const data = new Uint8Array(total);
  const view = new DataView(data.buffer);
  let p = 0;
  function uint(v: number) { view.setUint32(p, v, true); p += 4; }
  function double(v: number) { view.setFloat64(p, v, true); p += 8; }
  function copy(a: ArrayBufferView, n: number) {
    data.set(new Uint8Array(a.buffer,a.byteOffset,n),p);
    p += n;
  }
  uint(MAGIC); uint(VERSION); uint(w.seed); uint(w.count); uint(w.size); uint(w.tick);
  uint(w.generation); uint(w.nextId); uint(w.vents.length); uint(w.clades.length); uint(w.nextEruption);
  for (const word of w.rng) uint(word);
  for (const key of ledgerKeys) double(w.ledger[key]);
  uint(presets.indexOf(w.preset)); uint(w.edits); uint(w.falls.length);
  for (const f of w.falls) {
    double(f.x); double(f.y); double(f.angle); uint(f.start); double(f.remaining);
  }
  for (const v of w.vents) {
    uint(phases.indexOf(v.phase) | (v.kind === 'fissure' ? 4 : 0));
    uint(v.age); uint(v.maxLifespan);
    double(v.x); double(v.y); double(v.radius); double(v.height); double(v.intensity); double(v.growth);
  }
  for (const c of w.clades) {
    uint(c.id); uint(c.parentId); uint(c.originTick); uint(c.originGeneration); uint(c.founders);
    uint(c.color); uint(c.population); uint(c.extinctTick); uint(c.observations); uint(c.name.length);
    for (let j=0;j<c.name.length;j++) data[p++] = c.name.charCodeAt(j);
    copy(c.centroid,c.centroid.byteLength);
    copy(c.history,c.history.byteLength);
  }
  arrays(w,copy);
  if (p!==total) throw Error('Invalid checkpoint layout');
  return data;
}

export function snapshotTick(data: Uint8Array) {
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength);
  if (data.length<V2_HEADER || v.getUint32(0,true)!==MAGIC || ![2,VERSION].includes(v.getUint32(4,true)))
    throw Error('Unknown Benthos snapshot');
  return v.getUint32(20,true);
}

export function unpack(input: Uint8Array | ArrayBuffer): World {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  let p = 0;
  function uint() { const v = view.getUint32(p,true); p += 4; return v; }
  function double() { const v = view.getFloat64(p,true); p += 8; return v; }
  function copy(a: ArrayBufferView, n: number) {
    new Uint8Array(a.buffer,a.byteOffset,n).set(data.subarray(p,p+n));
    p += n;
  }
  snapshotTick(data);
  p=4;
  const version=uint();
  const w = emptyWorld(uint(),uint(),uint());
  w.tick = uint(); w.generation = uint(); w.nextId = uint();
  const vents = uint(), clades = uint();
  w.nextEruption = uint();
  for (let i=0;i<w.rng.length;i++) w.rng[i] = uint();
  for (const key of ledgerKeys) if (version===VERSION || key!=='whale') w.ledger[key] = double();
  if (version===VERSION) {
    w.preset=presets[uint()];
    w.edits=uint();
    const falls=uint();
    if (!w.preset || w.edits>7 || falls>MAX_FALLS) throw Error('Invalid experimental fields');
    for (let i=0;i<falls;i++) {
      const x=double(),y=double(),angle=double(),start=uint(),remaining=double();
      if (!Number.isFinite(x+y+angle+remaining) || start>w.tick || remaining<0) throw Error('Invalid whale-fall');
      w.falls.push({x,y,angle,start,remaining});
    }
  }
  const end = data.length-arrays(w);
  if (vents!==VENT_SITES || p+VENT_BYTES*vents+clades*CLADE_BYTES>end)
    throw Error('Invalid snapshot length');
  for (let i=0;i<vents;i++) {
    const flags = uint();
    w.vents.push({phase:phases[flags&3],kind:flags&4 ? 'fissure' : 'chimney',
      age:uint(),maxLifespan:uint(),x:double(),y:double(),radius:double(),height:double(),intensity:double(),growth:double()});
  }
  for (let i=0;i<clades;i++) {
    const id = uint(), parentId = uint(), originTick = uint(), originGeneration = uint(), founders = uint();
    const color = uint(), population = uint(), extinctTick = uint(), observations = uint(), length = uint();
    if (id!==i+1 || parentId>=id || length>128 || p+length>end) throw Error('Invalid clade record');
    const name = String.fromCharCode(...data.subarray(p,p+length));
    p += length;
    if (!/^[A-Z][a-z]+ [a-z]+$/.test(name)) throw Error('Invalid clade name');
    const centroid = new Float32Array(GENE_COUNT), history = new Uint16Array(HISTORY);
    copy(centroid,centroid.byteLength);
    copy(history,history.byteLength);
    w.clades.push({id,parentId,originTick,originGeneration,founders,color,population,extinctTick,
      observations,name,centroid,history});
  }
  if (p!==end) throw Error('Invalid snapshot length');
  arrays(w,copy);
  for (let i=0;i<w.count;i++) physiology(w,i);
  w.spatial.rebuild(w.organisms,w.count);
  return w;
}
