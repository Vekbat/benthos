import { ANCESTOR_WORDS, Form, Gene, GENE_COUNT, HISTORY, morph, PEDIGREE,
  type Clade, type Organisms } from './storage';
import type { World } from './world';

const STRIDE = PEDIGREE * ANCESTOR_WORDS;
const traits = [Gene.BodyScale, Gene.AspectRatio, Gene.ArmorPlates, Gene.MouthSpec,
  Gene.PropulsionPower, Gene.BenthicAffinity, Gene.ChemoSensitivity, Gene.Bioluminescence];

// The founding specimen has a permanent slot. The last eight checkpoints
// rotate every generation. Older ancestors compete for seven sampled slots
// by the number of factors of two in their generation (logarithmic thinning).
export function inheritPedigree(a: Organisms, child: number, parent: number) {
  const src = STRIDE*parent, dst = STRIDE*child;
  a.lineage.copyWithin(dst,src,src+STRIDE);
  const gen = a.generation[parent];
  let count = a.samples[parent];
  const slot = gen === 0 ? 0 : 1+((gen-1)&7);
  const j = dst+slot*ANCESTOR_WORDS;
  if (gen>8) {
    const old = a.lineage[j+1];
    let sample = 9;
    while (sample<15 && !(old & (1<<(sample-9)))) sample++;
    const retained = dst+sample*ANCESTOR_WORDS;
    if (!a.lineage[retained]) count++;
    a.lineage.copyWithin(retained,j,j+ANCESTOR_WORDS);
  } else count++;
  a.samples[child] = count;
  a.lineage[j] = a.id[parent];
  a.lineage[j+1] = gen;
  a.lineage[j+2] = a.cladeId[parent];
  for (let i=0;i<2;i++) {
    let packed = 0;
    for (let b=0;b<4;b++) {
      const value = a.genes[parent*GENE_COUNT+traits[4*i+b]];
      packed |= Math.round(value*255) << (8*b);
    }
    a.lineage[j+3+i] = packed;
  }
}

// Materialize only on request by a reader, never during a simulation step.
export function ancestors(a: Organisms, i: number) {
  const list = [];
  for (let slot=0;slot<PEDIGREE;slot++) {
    const k = i*STRIDE+slot*ANCESTOR_WORDS;
    if (!a.lineage[k]) continue;
    const genes = new Float32Array(GENE_COUNT);
    for (let t=0;t<traits.length;t++) genes[traits[t]] =
      ((a.lineage[k+3+(t>>2)] >>> ((t&3)*8)) & 255)/255;
    list.push({id:a.lineage[k],generation:a.lineage[k+1],cladeId:a.lineage[k+2],genes});
  }
  return list.sort((a,b)=>a.generation-b.generation);
}

// Founder body sizes have a deliberately broad distribution. Give more
// weight to the loci defining habitat, feeding and reproductive isolation.
const weights = [0.14,0.48,1.4,0.66,0.8,1.4,1.8,1.7,0.88,1.5,1.15,0.65,0.88,0.83,0.75,1.0];
export function distance(g: Float32Array, i: number, h: Float32Array, j: number) {
  let d = 0;
  for (let k=0;k<GENE_COUNT;k++) {
    const delta = g[i+k]-h[j+k];
    d += weights[k]*delta*delta;
  }
  return d/GENE_COUNT;
}

const genera = ['Rimicaris','Riftia','Umbraculum','Abyssoraptor','Bathynomus'];
const founders = ['aurea','rubra','cyanis','pallida','scuta'];
const swatches = [0xe9b46d,0xdc7475,0x78cadd,0xc7aedc,0x91b6a2,0xe39163,0x84a8da,0xb9cd7e,
  0x6cbaa9,0xd691ab,0xdfcf96,0x8292ce,0xd3a189,0xc09ad1,0x7ac3cb,0xb4caca];
// Increasing and decreasing drift, in locus order. A radiation first uses
// synonyms for the strongest inherited change, then secondary traits. Name
// selection must never consume a word from the ecological random stream.
const lexicon = [
  ['magna ingens robusta ampla','minuta exigua parva pusilla'],
  ['gracilis longa filiformis angusta','lata brevis rotunda compacta'],
  ['loricata scabra cristata spinosa','mollis tenera laevis nuda'],
  ['occulta umbrosa obscurata furtiva','alba pallens eburnea candida'],
  ['lucens nitens fulgens stellata','opaca atra fusca caeca'],
  ['velox vagans celeris agilis','lenta sedens immota fixa'],
  ['rapax ferox dentata mordax','mitis placida inermis pacifica'],
  ['profunda rupestris saxatilis demersa','natans fluitans pelagica volans'],
  ['vivida ardens activa vorax','quieta tacita languida iners'],
  ['fervida calida ignea torrida','frigida gelida glacialis nivalis'],
  ['errans peregrina varia migrans','tenuis delicata fragilis stricta'],
  ['tarda serotina matura longaeva','prima praecox celerata verna'],
  ['materna nutrita gravida plena','fecunda prolifica fertilis fissa'],
  ['somnolenta sopita latens dormiens','vigilis perennis excita hilaris'],
  ['socia gregaria coniuncta gemina','solitaria unica remota discreta'],
  ['sulfurea sensibilis acuta sagax','obscura obtusa simplex hebes'],
].map(pair=>pair.map(terms=>terms.split(' ')));
const prefixes=['sub','neo','para','peri','paleo','infra','hypo','bathy','micro','alto','abyssi'];

function binomial(w: World, centroid: Float32Array, parent: number) {
  if (!parent) return genera[w.clades.length]+' '+founders[w.clades.length];
  const prev=w.clades[parent-1].centroid, genus=genera[morph(centroid,0)]+' ';
  const used=new Set(w.clades.map(c=>c.name));
  const ranked=weights.map((weight,i)=>({i,drift:weight*Math.abs(centroid[i]-prev[i])}))
    .sort((a,b)=>b.drift-a.drift);
  const words=ranked.flatMap(({i})=>lexicon[i][centroid[i]>prev[i] ? 0 : 1]);
  for (let n=0;;n++) {
    let prefix='';
    for (let cursor=n;cursor;cursor=Math.floor((cursor-1)/prefixes.length))
      prefix+=prefixes[(cursor-1)%prefixes.length];
    for (const word of words) {
      const name=genus+prefix+word;
      if (!used.has(name)) return name;
    }
  }
}

function swatch(id: number) {
  if (id<=swatches.length) return swatches[id-1];
  // Interleave the hues of sister branches after the founder palette.
  const hue = id*2.39996323;
  const value = 160+16*Math.cos(1.7*id);
  const r = Math.round(value+55*Math.cos(hue));
  const g = Math.round(value+47*Math.cos(hue-2.0944));
  const b = Math.round(value+57*Math.cos(hue+2.0944));
  return (r<<16)|(g<<8)|b;
}

function register(w: World, parentId: number, originGeneration: number, centroid: Float32Array, founders: number) {
  const id = w.clades.length+1;
  let color = swatch(id);
  if (parentId && color===w.clades[parentId-1].color) color = swatches[(id+4)%swatches.length];
  const c: Clade = {
    id, parentId, originTick:w.tick, originGeneration, founders, centroid, color,
    name:binomial(w,centroid,parentId), population:founders, extinctTick:0,
    history:new Uint16Array(HISTORY), observations:0,
  };
  w.clades.push(c);
  return c;
}

export function foundClades(w: World) {
  const a = w.organisms;
  const roots=w.preset==='genesis' ? 1 : Form.Crab+1;
  for (let id=1;id<=roots;id++) {
    const center = new Float32Array(GENE_COUNT);
    let size = 0;
    for (let i=0;i<w.count;i++) {
      if (a.cladeId[i]!==id) continue;
      for (let k=0;k<GENE_COUNT;k++) center[k]+=a.genes[i*GENE_COUNT+k];
      size++;
    }
    if (size) for (let j=0;j<GENE_COUNT;j++) center[j]/=size;
    const c = register(w,0,0,center,size);
    c.history[c.observations++] = size;
  }
}

export const CLADE_INTERVAL = 150;
export const MIN_SPLIT = 16;
export const SPLIT_DIVERGENCE = 0.096;

// Compare a reproductively successful outlier to its natal centroid. Members
// must themselves be divergent descendants, genetically close to one another,
// and the group mean must also clear the split threshold. No timed splits.
export function survey(w: World) {
  const a = w.organisms, g = a.genes, count = w.clades.length;
  const { members, centroid } = w.senses;
  for (let k=0;k<count;k++) {
    const c = w.clades[k];
    if (c.extinctTick) continue;
    if (c.population>=2*MIN_SPLIT) {
      let founder = -1, best = SPLIT_DIVERGENCE**2;
      for (let i=0;i<w.count;i++) {
        if (a.cladeId[i]!==c.id || !a.generation[i] || !a.broods[i]) continue;
        const d = distance(g,i*GENE_COUNT,c.centroid,0);
        if (d>best) { best=d; founder=i; }
      }
      if (founder>=0) {
        const index = founder*GENE_COUNT;
        const type = morph(g,index);
        let n = 0, origin = Infinity, breeders = 0;
        centroid.fill(0);
        for (let i=0;i<w.count;i++) {
          if (a.cladeId[i]!==c.id || !a.generation[i]) continue;
          const j = i*GENE_COUNT;
          if (morph(g,j)!==type || distance(g,j,g,index)>0.132**2 ||
              distance(g,j,c.centroid,0)<SPLIT_DIVERGENCE**2) continue;
          members[n++] = i;
          if (a.broods[i]) breeders++;
          origin = Math.min(origin,a.generation[i]);
          for (let b=0;b<GENE_COUNT;b++) centroid[b] += g[j+b];
        }
        if (n>=MIN_SPLIT && c.population-n>=MIN_SPLIT && breeders>=2) {
          for (let b=0;b<GENE_COUNT;b++) centroid[b]/=n;
          if (distance(centroid,0,c.centroid,0)>=SPLIT_DIVERGENCE**2) {
            const daughter = register(w,c.id,origin,centroid.slice(),n);
            for (let s=0;s<n;s++) a.cladeId[members[s]]=daughter.id;
            c.population -= n;
            w.ledger.splits++;
          }
        }
      }
    }
  }
  for (let i=0;i<w.clades.length;i++) {
    const c = w.clades[i];
    if (!c.extinctTick) c.history[(c.observations++)%HISTORY] = c.population;
  }
}

export function lostMember(w: World, id: number) {
  const c = w.clades[id-1];
  if (--c.population===0) {
    c.extinctTick = w.tick;
    c.history[(c.observations++)%HISTORY] = 0;
  }
}
