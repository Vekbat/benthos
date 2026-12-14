import type { Preset } from '../config';
import { stock, quantize } from './energy';
import { seedFields, updatePhase, Edit } from './fields';
import { noise } from './geology';
import { foundClades } from './lineage';
import { physiology, prohibited } from './policy';
import { random } from './random';
import { unpack } from './snapshot';
import { clamp, DOMAIN, Form, GENE_COUNT, HZ, smooth, TAU } from './storage';
import { createWorld, type World } from './world';

function genesis(w:World) {
  for (let i=0;i<w.vents.length;i++) {
    const vent=w.vents[i];
    vent.growth=i===0 ? 0.46 : 0;
    vent.age=i===0 ? 240 : vent.maxLifespan;
    updatePhase(vent);
  }
  w.nextEruption=HZ*176;
  // A single mobile founding phenotype. Its inherited variation straddles
  // several ecological gradients without imposing any guild quotas.
  const base=[0.39,0.64,0.34,0.33,0.44,0.27,0.32,0.60,0.48,0.52,0.6,0.55,0.37,0.41,0.5,0.78];
  const a=w.organisms;
  for (let i=0;i<w.count;i++) {
    a.cladeId[i]=1;
    for (let j=0;j<GENE_COUNT;j++) a.genes[i*GENE_COUNT+j]=base[j]+0.118*(random(w.rng)+random(w.rng)-1);
    physiology(w,i);
    a.energy[i]=quantize(w.senses.capacity[i]*(0.58+0.39*random(w.rng)));
    a.z[i]=0;
  }
}

function ridges(w:World) {
  const positions=[[27,52],[34,76],[89,46],[93,72]];
  for (let i=0;i<positions.length;i++) {
    const v=w.vents[i];
    [v.x,v.y]=positions[i];
    v.age=HZ*(18+i*32);
    updatePhase(v);
  }
  const seam=w.vents[4];
  seam.age=seam.maxLifespan;
  updatePhase(seam);
  const f=w.fields;
  for (let j=0;j<w.size;j++) for (let i=0;i<w.size;i++) {
    const x=i*DOMAIN/(w.size-1), y=j*DOMAIN/(w.size-1), k=i+j*w.size;
    const d=Math.abs(x-60-4*Math.sin(y*0.072)-3*(noise(y*0.21,8)-0.5));
    const gap=1-smooth(4.6,9.4,d), ridge=2.8*(1-smooth(9.4,18,d));
    const depth=clamp(f.height[k]+ridge-gap*(16.5+2*noise(x*0.13,y*0.13)),-12.2,20);
    f.relief[k]=depth-f.height[k];
    f.height[k]=depth;
  }
  w.edits|=Edit.Relief;
}

function settle(w:World,sites:number) {
  const a=w.organisms;
  w.spatial.heads.fill(-1);
  for (let i=0;i<w.count;i++) {
    const v=w.vents[i%sites],type=w.senses.form[i],r=w.senses.radius[i];
    const pelagic=type===Form.Medusa || type===Form.Stalker;
    let x=0, y=0;
    for (let attempt=0;attempt<48;attempt++) {
      const angle=random(w.rng)*TAU;
      const distance=v.radius*2.75+(type===Form.Tube ? 13 : 18)*Math.sqrt(random(w.rng));
      x=clamp(v.x+distance*Math.cos(angle),1,119);
      y=clamp(v.y+distance*Math.sin(angle),1,119);
      if (prohibited(w,x,y,r,pelagic)) continue;
      if (w.spatial.nearest(a,x,y,a.z[i],1.6*r)<0 || attempt>=40) break;
    }
    a.x[i]=x;
    a.y[i]=y;
    w.spatial.insert(a,i);
  }
}

export function starter(preset:Preset,seed=42,deep?:Uint8Array):World {
  if (preset==='deep') {
    if (!deep) throw Error('Missing Deep History checkpoint');
    const w=unpack(deep);
    if (w.generation<100 || !w.clades.some(c=>c.extinctTick)) throw Error('Incomplete Deep History checkpoint');
    w.preset='deep';
    return w;
  }
  const w=createWorld(seed,preset==='genesis' ? 468 : 2500);
  w.preset=preset;
  if (preset==='rift') return w;
  if (preset==='shifting') {
    for (const v of w.vents) {
      v.age=Math.round(v.age*0.19);
      v.maxLifespan=Math.round(v.maxLifespan*0.19);
      if (v.phase!=='dormant') updatePhase(v);
    }
    w.nextEruption=HZ*6;
    return w;
  }
  if (preset==='genesis') genesis(w);
  else ridges(w);
  const f=w.fields;
  const relief=f.relief;
  // Re-seed chemistry from the new mouths, with the same fine lithology.
  seedFields(f,w.vents,w.size);
  if (preset==='ridges') for (let k=0;k<relief.length;k++) {
    f.height[k]+=relief[k];
    if (relief[k]<-5) {
      f.temperature[k]=2;
      f.sulfide[k]=f.matBiomass[k]=0;
    }
  }
  settle(w,preset==='genesis' ? 1 : 4);
  w.clades=[];
  foundClades(w);
  w.ledger.initial=stock(w);
  return w;
}
