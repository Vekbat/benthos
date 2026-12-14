import type { Preset } from '../config';
import { decayFalls } from './sandbox';
import { type Fall, GRID, makeFields, riftVents, scratchFields, seedFields, transport, cycleVents, type Vent } from './fields';
import { makeLedger, stock, quantize, measureFlux } from './energy';
import { live } from './ecology';
import { CLADE_INTERVAL, foundClades, survey } from './lineage';
import { founderPolicy, makeSenses, physiology, prohibited } from './policy';
import { seedState, random } from './random';
import { Body, clamp, type Clade, DOMAIN, Gene, GENE_COUNT, MAX_ORGANISMS, makeOrganisms,
  SpatialGrid, TAU } from './storage';

export function emptyWorld(seed: number, count: number, size: number) {
  if (count < 0 || count > MAX_ORGANISMS || !Number.isInteger(count)) throw RangeError('Invalid population');
  if (size !== 96 && size !== 128) throw RangeError('Invalid field resolution');
  return {
    seed: seed >>> 0, rng: seedState(seed), count, tick: 0, generation: 0, nextId: count + 1,
    preset:'rift' as Preset, edits:0, falls:[] as Fall[],
    size, cellStock:size===128 ? 1 : 2, nextEruption:1050, senses:makeSenses(), ledger:makeLedger(),
    organisms: makeOrganisms(), fields: makeFields(size), vents: [] as Vent[], clades: [] as Clade[],
    scratch: scratchFields(size), spatial: new SpatialGrid()
  };
}
export type World = ReturnType<typeof emptyWorld>;

export function createWorld(seed = 42, count = 2500, size = GRID): World {
  const w = emptyWorld(seed, count, size);
  w.vents = riftVents();
  seedFields(w.fields, w.vents, size);
  populate(w);
  foundClades(w);
  w.ledger.initial = stock(w);
  return w;
}

// Founder traits. Only phenotype thresholds, never clade numbers, choose a body.
const bases = [
  [0.38, 0.66, 0.32, 0.26, 0.33, 0.55, 0.13, 0.96, 0.58, 0.48, 0.65, 0.60, 0.30, 0.41, 0.47, 0.68],
  [0.49, 0.89, 0.26, 0.31, 0.13, 0.04, 0.04, 0.99, 0.29, 0.69, 0.36, 0.65, 0.44, 0.77, 0.36, 0.96],
  [0.55, 0.42, 0.02, 0.43, 0.87, 0.26, 0.21, 0.15, 0.37, 0.53, 0.46, 0.61, 0.37, 0.28, 0.60, 0.72],
  [0.81, 0.91, 0.18, 0.48, 0.33, 0.83, 0.89, 0.31, 0.75, 0.23, 0.64, 0.75, 0.70, 0.35, 0.68, 0.29],
  [0.58, 0.20, 0.85, 0.58, 0.11, 0.38, 0.72, 0.99, 0.38, 0.60, 0.49, 0.62, 0.60, 0.56, 0.54, 0.62],
];

// Peripheral gardens, then dense satellite colonies on the warm aprons.
const gardens = [
  [85, 54, 4.7], [92, 50, 4.4], [103, 32, 4.4], [61, 43, 3.1], [75, 71, 5.3],
  [60, 76, 5.4], [50, 69, 4.8], [28, 58, 5.6], [35, 44, 4.8], [43, 72, 4.2],
  [32, 68, 3.2], [76, 65, 3.5], [82, 57, 3.1], [48, 41, 3.9], [40, 49, 3.9],
  [64, 68, 3.5], [54, 52, 2.9], [88, 65, 3.4], [72, 76, 3.7], [34, 54, 2.9],
  [112, 35, 5.1], [98, 42, 3.2], [109, 53, 4.1], [104, 46, 3.4], [95, 26, 3.1],
  [95, 62, 3.6], [24, 47, 3.4], [71, 47, 2.9], [53, 76, 3.5], [42, 66, 3.9],
];
const jellyShoals = [
  [18, 43, 19.45], [24, 55, 22.86], [62, 94, 18.46], [68, 82, 13.8], [72, 50, 6.1],
  [56, 79, 11], [34, 78, 13], [80, 72, 10], [57, 86, 6], [15, 60, 11],
];
const patrols = [[15, 12], [109, 99], [101, 111], [15, 76], [44, 100], [108, 21], [22, 36], [49, 85]];

function laneX(y: number) {
  return 43 + (y-14) * 0.41 + 2.3 * Math.sin((y-18) * 0.19);
}

function populate(w: World) {
  const a = w.organisms, rng = w.rng, g = a.genes;
  const rand = () => random(rng);
  const nJellies = Math.round(0.004 * w.count), nEels = Math.round(0.0024 * w.count);
  const nTubes = Math.round(0.59 * w.count), nCrabs = Math.round(0.043 * w.count);
  for (let i = 0; i < w.count; i++) {
    const tubeStart = nEels+nJellies, crabStart = tubeStart+nTubes;
    const clan = i < nEels ? Body.Stalker : i < tubeStart ? Body.Medusa
      : i < crabStart ? Body.Tube : i < crabStart+nCrabs ? 4 : Body.Grazer;
    const k = i - (clan === Body.Stalker ? 0 : clan === Body.Medusa ? nEels : clan === Body.Tube ? tubeStart : crabStart);
    const j = i * GENE_COUNT;
    for (let b = 0; b < GENE_COUNT; b++) {
      g[j+b] = clamp(bases[clan][b] + (rand()+rand()-1) * (b === Gene.PropulsionPower ? 0.09 : 0.16));
    }
    founderPolicy(w,i);
    a.id[i] = i+1;
    a.cladeId[i] = clan+1;

    const fill = 0.53 + 0.46 * rand();
    a.phase[i] = rand() * TAU;
    a.heading[i] = rand() * TAU - Math.PI;
    let x = 0, y = 0, z = 0;
    const near = rand();
    const garden = gardens[k % gardens.length];
    const migrant = clan === Body.Grazer && near < 0.135;
    const size = rand()**2.6;
    let spacing = 0.6;
    for (let t = 0; t < 60; t++) {
      const direction = rand() * TAU, r = Math.sqrt(rand());
      const dx = Math.cos(direction)*r, dy = Math.sin(direction)*r;
      if (clan === Body.Tube) {
        x = garden[0] + dx * garden[2];
        y = garden[1] + dy * garden[2] * 0.82;
        g[j] = clamp((k < 210 ? 0.49 : 0.035) + 0.47 * size + (1 - r) * 0.19);
        spacing = 0.43 + g[j]*0.33;
      } else if (clan === Body.Medusa) {
        const at = jellyShoals[k % jellyShoals.length];
        x = at[0] + dx * (k < 9 ? 0.65 : 11);
        y = at[1] + dy * (k < 9 ? 0.65 : 11);
        z = clamp(at[2] + (rand()-0.5) * (k < 9 ? 1 : 9), 4, 23.4);
        g[j] = k < 5 ? (k === 4 ? 0.62 : 0.79 + size * 0.18) : 0.17 + 0.39 * size;
        spacing = 4.5;
      } else if (clan === Body.Stalker) {
        const at = patrols[k % patrols.length];
        x = at[0] + dx*7; y = at[1] + dy*7;
        z = 2.8 + 3.8 * rand();
        a.heading[i] = (k % 2 === 0 ? 0.24 : -2.57) + dy*0.48;
        g[j] = k < 2 ? 0.97 : 0.17 + 0.4 * size;
        spacing = 8;
      } else if (migrant) {
        y = 14 + rand() * 35;
        x = laneX(y) + (rand()+rand()-1)*6.5;
        a.heading[i] = -1.97 + dx*0.29;
        g[j] = 0.32 + 0.59 * size;
        spacing = 0.94+g[j]*1.23;
      } else {
        if (near > 0.75) {
          x = 3 + 114 * rand(); y = 3 + 114 * rand();
        } else if (near > 0.66) {
          y = 74 + 32 * rand();
          x = 32 + 0.46 * y + dx * 6;
          a.heading[i] = 1.13+0.36*dx;
        } else {
          const v = w.vents[i % 3];
          x = v.x + dx * 26;
          y = v.y + dy * 24;
        }
        g[j] = (near > 0.66 ? 0.24 : 0.048) + size * (clan === 4 ? 0.72 : 0.63);
        if (y < 20 && x > 38 && x < 114) g[j] = 0.51 + size*0.43;
        spacing = 0.69 + g[j] * (clan === 4 ? 1.74 : 1.3);
      }
      if (!prohibited(w,x,y,spacing*0.72,z>0) && w.spatial.nearest(a, x, y, z, spacing * (t < 40 ? 1 : 0.7)) < 0) break;
    }
    // After the last spacing attempt, reject any buried founder even in
    // unusually crowded gardens. This repair never consumes random words.
    if (prohibited(w,x,y,spacing*0.72,z>0)) {
      for (let j=1; j<45; j++) {
        const tx = x + Math.cos(i+j*2.4)*0.34*j, ty = y + Math.sin(i+j*2.4)*0.34*j;
        if (!prohibited(w,tx,ty,spacing*0.72,z>0)) { x = tx; y = ty; break; }
      }
    }
    if (clan === Body.Tube && x>87 && y<57) {
      g[j] = clamp(g[j]*1.26+0.062);
    }
    if (clan === Body.Medusa && k<2) a.heading[i] = 0.84-0.9*k;
    if (clan === Body.Medusa && k===4) a.heading[i] = 1.63;
    if (clan === Body.Grazer && y<19 && x>55) g[j] = clamp(g[j]+0.17);
    if (migrant) {
      g[j] = clamp(g[j]*0.91+(i%5===0 ? 0.39 : -0.077));
    }
    physiology(w,i);
    a.energy[i] = quantize(w.senses.capacity[i]*fill);
    a.x[i] = clamp(x,1,DOMAIN-1);
    a.y[i] = clamp(y,1,DOMAIN-1);
    a.z[i] = clan===Body.Medusa ? Math.max(z,7.3+3*g[j]) : z;
    w.spatial.insert(a, i);
  }
}

export function step(w: World) {
  w.tick++;
  cycleVents(w);
  if (w.tick % 4 === 0) {
    if (w.falls.length) decayFalls(w);
    transport(w.fields,w.scratch,w.vents,w.size,w.ledger,w.cellStock,w.edits);
  }
  live(w);
  if (w.tick % CLADE_INTERVAL === 0) survey(w);
  measureFlux(w.ledger,w.tick);
}

export function advance(w: World, ticks: number) {
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw RangeError('Expected non-negative integer ticks');
  for (let k = 0; k < ticks; k++) step(w);
  return w;
}
