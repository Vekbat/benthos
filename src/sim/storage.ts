export const MAX_ORGANISMS = 4096;
export const DOMAIN = 120;
export const WATER_COLUMN = 24;
export const HZ = 30;
export const DT = 1 / HZ;
export const GENE_COUNT = 16;
export const POLICY_WEIGHTS = 10 * 6 + 6 * 5 + 5; // bias only on the outputs
export const TAU = 2 * Math.PI;

export enum Gene {
  BodyScale, AspectRatio, ArmorPlates, Camouflage, Bioluminescence,
  PropulsionPower, MouthSpec, BenthicAffinity, MetabolicRate, ThermalOptimum,
  ThermalBreadth, ReproThreshold, OffspringInvestment, DormancyCapacity, SexualAffinity,
  ChemoSensitivity
}

export enum Body { Grazer, Tube, Medusa, Stalker }

export function bodyPlan(genes: Float32Array, offset: number): Body {
  if (genes[offset + Gene.MouthSpec] > 0.6) return Body.Stalker;
  if (genes[offset + Gene.BenthicAffinity] < 0.45) return Body.Medusa;
  if (genes[offset + Gene.PropulsionPower] < 0.15 && genes[offset + Gene.ChemoSensitivity] > 0.6)
    return Body.Tube;
  return Body.Grazer;
}

// The plan names 18 traits for 16 independent loci. These two senses share
// costs with chemical sensing and mating, respectively.
export function visionRange(g: Float32Array, o: number) {
  return 0.6 * (1 - g[o + Gene.ChemoSensitivity]) + 0.4 * g[o + Gene.MouthSpec];
}
export function kinRecognition(g: Float32Array, o: number) {
  return 0.5 * (g[o + Gene.SexualAffinity] + g[o + Gene.ChemoSensitivity]);
}

export const PEDIGREE = 16;
export const ANCESTOR_WORDS = 5;
export const ACTIVATIONS = 10 + 6 + 5;
export const HISTORY = 64;

export enum Behavior { Foraging, Hunting, Fleeing, Dormant, Signaling, Filtering, Scavenging }
export enum Form { Shrimp, Tube, Medusa, Stalker, Crab }
export function morph(g: Float32Array, j: number): Form {
  const plan = bodyPlan(g,j);
  if (plan === Body.Stalker) return g[j+Gene.ArmorPlates]>0.65 ? Form.Crab : Form.Stalker;
  return plan as number;
}

const floats = () => new Float32Array(MAX_ORGANISMS);
const ids = () => new Uint32Array(MAX_ORGANISMS);

export function makeOrganisms() {
  return {
    x: floats(), y: floats(), z: floats(),
    vx: floats(), vy: floats(), vz: floats(), heading: floats(), phase: floats(),
    energy: floats(), age: ids(), dormant: new Uint8Array(MAX_ORGANISMS),
    id: ids(), cladeId: ids(), parentA: ids(), parentB: ids(), generation: ids(), birthTick: ids(),
    burn: floats(), signal: floats(), withdrawn: floats(), lastBrood: ids(), lastBite: ids(), broods: ids(),
    behavior: new Uint8Array(MAX_ORGANISMS),
    // Exact last network pass, including the signals that produced this motion.
    brain: new Float32Array(MAX_ORGANISMS * ACTIVATIONS),
    lineage: new Uint32Array(MAX_ORGANISMS * PEDIGREE * ANCESTOR_WORDS),
    samples: new Uint8Array(MAX_ORGANISMS),
    genes: new Float32Array(MAX_ORGANISMS * GENE_COUNT),
    policy: new Float32Array(MAX_ORGANISMS * POLICY_WEIGHTS),
  };
}
export type Organisms = ReturnType<typeof makeOrganisms>;

// Slots are a dense prefix. Derive strides from the allocated lengths so a
// newly added locus cannot silently be omitted from a swap or checkpoint.
export function transferSlot(a: Organisms, from: number, to: number) {
  for (const key in a) {
    const plane = a[key as keyof Organisms], stride = plane.length / MAX_ORGANISMS;
    if (from !== to) {
      if (stride === 1) plane[to] = plane[from];
      else plane.copyWithin(to*stride, from*stride, (from+1)*stride);
    }
    if (stride === 1) plane[from] = 0;
    else plane.fill(0,from*stride,(from+1)*stride);
  }
}

export interface Clade {
  id: number;
  parentId: number;
  originTick: number;
  originGeneration: number;
  founders: number;
  name: string;
  color: number;
  centroid: Float32Array;
  population: number;
  extinctTick: number;
  history: Uint16Array;
  observations: number;
}

// Linked buckets in slab coordinates. z is height above local substrate.
// Scan only the cells covered by the query, then reject by 3D distance.
export const CELL = 2;
export const CELLS = DOMAIN / CELL;
export class SpatialGrid {
  readonly heads = new Int32Array(CELLS * CELLS);
  readonly next = new Int32Array(MAX_ORGANISMS);
  constructor() { this.heads.fill(-1); }

  insert(org: Organisms, i: number) {
    const h = cell(org.x[i]) + cell(org.y[i]) * CELLS;
    this.next[i] = this.heads[h];
    this.heads[h] = i;
  }

  rebuild(org: Organisms, count: number) {
    this.heads.fill(-1);
    for (let i = 0; i < count; i++) this.insert(org, i);
  }

  nearest(org: Organisms, x: number, y: number, z: number, radius: number, exclude = -1) {
    let best = radius * radius;
    let result = -1;
    const endX = cell(x + radius), endY = cell(y + radius), startX = cell(x - radius);
    for (let cy = cell(y - radius); cy <= endY; cy++) {
      for (let cx = startX; cx <= endX; cx++) {
        for (let j = this.heads[cx + cy * CELLS]; j >= 0; j = this.next[j]) {
          if (j === exclude) continue;
          const dx = x - org.x[j], dy = y - org.y[j], dz = z - org.z[j];
          const distance = dx * dx + dy * dy + dz * dz;
          if (distance < best) {
            best = distance;
            result = j;
          }
        }
      }
    }
    return result;
  }
}

export function cell(value: number) {
  return Math.min(CELLS - 1, Math.max(0, Math.floor(value / CELL)));
}

export function clamp(v: number, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

export function smooth(lo: number, hi: number, x: number) {
  const t = clamp((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}
