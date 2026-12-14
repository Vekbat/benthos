import { noise, riftHeight, seamX } from './geology';
import { random } from './random';
import { quantize, type Ledger } from './energy';
import type { World } from './world';
import { clamp, DOMAIN, HZ, smooth } from './storage';

export const GRID = 128;
export enum Edit { Relief=1, Current=2, Metals=4 }
export type Fall={x:number; y:number; angle:number; start:number; remaining:number};
export const VENT_SITES = 8;
export const SEAM = 4;
export type VentPhase = 'erupting' | 'mature' | 'waning' | 'dormant';

export interface Vent {
  kind: 'chimney' | 'fissure';
  phase: VentPhase;
  x: number;
  y: number;
  radius: number;
  height: number;
  intensity: number;
  age: number;
  maxLifespan: number;
  growth: number;
}

export function riftVents(): Vent[] {
  // Ages and lifetimes in ticks. A dormant tower remains in the geological record.
  const vents: Vent[] = [];
  function chimney(x: number, y: number, radius: number, height: number, age: number) {
    const v: Vent = { x, y, radius, height, kind: 'chimney', phase: 'mature',
      age: 2 * age, maxLifespan: HZ * 240, intensity: 1, growth:1 };
    updatePhase(v);
    vents.push(v);
  }
  chimney(57, 60, 3.25, 27.6, 830);
  chimney(42, 58, 2.12, 17.2, 1790);
  chimney(75, 58, 2.49, 22.6, 2410);
  chimney(81, 107, 3.4, 18.5, 3900);
  vents.push({ x: seamX(11), y: 11, radius: 2.1, height: 0, kind: 'fissure',
    phase: 'erupting', intensity: 0, age: 2 * 87, maxLifespan: HZ * 280, growth:1 });
  updatePhase(vents[4]);
  // Blind cracks on the fault are buried below the bed until they break
  // through. Their cones accrete after eruption and remain as fossil spires.
  for (const [x,y,radius,height] of [[91,39,2.14,16.8],[29,75,2.35,19.2],[53,89,2.71,21.3]]) {
    vents.push({kind:'chimney',phase:'dormant',x,y,radius,height,
      age:0,maxLifespan:HZ*240,growth:0,intensity:0});
  }
  return vents;
}

export function updatePhase(v: Vent) {
  const t = v.age / v.maxLifespan;
  if (t >= 1) {
    v.phase = 'dormant';
    v.intensity = 0;
  } else if (t >= 0.75) {
    v.phase = 'waning';
    v.intensity = 1 - smooth(0.75, 1.0, t);
  } else if (t < 0.04) {
    v.phase = 'erupting';
    v.intensity = 0.44 + 0.56 * smooth(0, 0.04, t);
  } else {
    v.phase = 'mature';
    v.intensity = 1;
  }
}

export function cycleVents(w: World) {
  for (let k=0;k<w.vents.length;k++) {
    const v = w.vents[k];
    if (v.phase === 'dormant') continue;
    v.age++;
    updatePhase(v);
    if (v.growth<1) v.growth = smooth(0,HZ*17,v.age);
    if (!v.intensity) w.ledger.collapses++;
  }
  if (w.tick < w.nextEruption) return;
  const n = w.vents.length;
  // A stress front reaches buried seams first. Subsequent ruptures reuse
  // cooled conduits, with the release interval and lifetime drawn at rupture.
  let site = w.vents.findIndex(v=>!v.growth && v.phase==='dormant');
  if (site<0) {
    const start = Math.floor(n*random(w.rng));
    for (let k=0;k<n;k++) {
      const i = (start+k)%n;
      if (w.vents[i].phase==='dormant') { site = i; break; }
    }
  }
  if (site>=0) {
    const v = w.vents[site];
    v.age = 0;
    v.maxLifespan = Math.round(HZ*(215+random(w.rng)*67)*(w.preset==='shifting' ? 0.19 : 1));
    updatePhase(v);
    w.ledger.eruptions++;
  }
  w.nextEruption += Math.round(HZ*(50+random(w.rng)*22)*(w.preset==='shifting' ? 0.19 : 1));
}

export function makeFields(size: number) {
  const field = () => new Float32Array(size * size);
  return {
    height: field(), temperature: field(), sulfide: field(),
    matBiomass: field(), flowX: field(), flowY: field(), detritus: new Float64Array(size * size),
    relief:field(), metals:field()
  };
}
export type Fields = ReturnType<typeof makeFields>;

export function sample(field: Float32Array | Float64Array, x: number, y: number, size = GRID) {
  const gx = clamp(x / DOMAIN) * (size - 1), gy = clamp(y / DOMAIN) * (size - 1);
  const ix = Math.min(size - 2, gx | 0), iy = Math.min(size - 2, gy | 0);
  const i = iy * size + ix, ax = gx - ix, ay = gy - iy;
  return (field[i] * (1 - ax) + field[i+1] * ax) * (1 - ay)
    + (field[i+size] * (1 - ax) + field[i+size+1] * ax) * ay;
}

// Geothermal source strength at the bed. The chemical tail drifts down-current.
function deposit(vents: Vent[], target: Float32Array, n: number) {
  target.fill(0);
  const res = (n - 1) / DOMAIN;
  for (let k = 0; k < vents.length; k++) {
    const v = vents[k];
    if (v.phase === 'dormant') continue;
    const fissure = v.kind === 'fissure';
    const scale = fissure ? 1 / 35 : 1 / (v.radius * 52);
    const i0 = Math.max(0, Math.floor((v.x - 44) * res)), i1 = Math.min(n - 1, Math.ceil((v.x + 44) * res));
    const j0 = Math.max(0, Math.floor((v.y - 44) * res)), j1 = Math.min(n - 1, Math.ceil((v.y + 44) * res));
    for (let j = j0; j <= j1; j++) {
      const dy = j / res - v.y;
      const cx = fissure ? v.x + 0.6 * dy : v.x;
      for (let i = i0; i <= i1; i++) {
        const dx = i / res - cx;
        const d2 = dx * dx + dy * dy * (fissure ? 0.42 : 0.8);
        // The southern apron's outflow follows a permeable terrace into
        // the near-right gardens. Its heat supply follows the source vent.
        const outflow = !fissure && dx > 0 && dy < 0
          ? 0.29 * Math.exp(-((dx-21)**2+(dy+15)**2)/314) * smooth(0,12,dx-dy) : 0;
        target[j * n + i] += v.intensity * (Math.exp(-d2 * scale) * 0.64 + Math.exp(-d2 * scale * 6) * 0.85 + outflow);
      }
    }
  }
}

export function seedFields(f: Fields, vents: Vent[], n: number) {
  deposit(vents, f.sulfide, n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = i * DOMAIN / (n - 1), y = j * DOMAIN / (n - 1), k = j * n + i;
      f.height[k] = riftHeight(x, y);
      const s = f.sulfide[k];
      f.temperature[k] = 2 + 56 * s;
      f.flowX[k] = 0.17 + 0.34 * (noise(x * 0.037, y * 0.037) - 0.5);
      f.flowY[k] = -0.085 + 0.33 * (noise(6+x * 0.045, y * 0.055) - 0.5);
      const patches = noise(0.145*x, 0.145*y) * 0.67 + noise(0.066*x, 0.066*y) * 0.33;
      const suitability = smooth(0.035, 0.27, s) * (1 - smooth(0.9, 1.42, s));
      f.matBiomass[k] = quantize(Math.min(1,suitability * (0.34 + patches * 0.69)));
    }
  }
}

// Transport planes can be regenerated entirely from the environmental state.
export function scratchFields(size: number) {
  const field = () => new Float32Array(size * size);
  return { heat:field(), sulfide:field(), source:field(), last:new Float64Array(VENT_SITES*4).fill(-1),
    obstacles:new Uint16Array((size+1)**2),indexed:false };
}

export function transport(f: Fields, scratch: ReturnType<typeof scratchFields>, vents: Vent[], n: number,
                          ledger: Ledger, cellStock: number, edits=0) {
  const { heat, sulfide, source } = scratch;
  // A steady smoker needs no redundant exponentials between age transitions.
  let changed = false;
  for (let i=0;i<vents.length;i++) {
    const v = vents[i], k = i*4, last = scratch.last;
    if (last[k]!==v.intensity || last[k+1]!==v.x || last[k+2]!==v.y || last[k+3]!==v.radius) {
      changed = true;
      last[k] = v.intensity; last[k+1] = v.x; last[k+2] = v.y; last[k+3] = v.radius;
    }
  }
  if (changed) deposit(vents,source,n);
  const s = f.sulfide, t = f.temperature, m = f.matBiomass;
  const scale = 4 / HZ * (n - 1) / DOMAIN;
  const snow = quantize(0.000018*cellStock);
  let heatLost = 0, energyIn = 0, recycled = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = i + j * n;
      const l = i > 0 ? a - 1 : a, r = i < n-1 ? a + 1 : a;
      const b = j > 0 ? a - n : a, u = j < n-1 ? a + n : a;
      const dx = f.flowX[a] * scale, dy = f.flowY[a] * scale;
      const ix = dx >= 0 ? l : r, iy = dy >= 0 ? b : u;
      const ax = Math.abs(dx), ay = Math.abs(dy);
      heat[a] = t[a] + (t[ix]-t[a])*ax + (t[iy]-t[a])*ay
        + (t[l]+t[r]+t[b]+t[u]-4*t[a]) * 0.03 + (2+56*source[a]-t[a]) * 0.06;
      sulfide[a] = s[a] + (s[ix]-s[a])*ax + (s[iy]-s[a])*ay
        + (s[l]+s[r]+s[b]+s[u]-4*s[a]) * 0.025 + (source[a]-s[a]) * 0.045;
      if (edits & Edit.Metals) f.metals[a]*=0.9986;
      if (edits & Edit.Relief && f.relief[a]<-3) {
        // Convective exchange with the abyss chills the floor of a new
        // trench. Do not turn the sediment or living mat into a heat sink.
        const cold=clamp((-f.relief[a]-3)/7)*0.21;
        heat[a]+=(2-heat[a])*cold;
        sulfide[a]*=1-cold;
      }
      // Temperature and dissolved sulfide are concentrations. Only conversion
      // to fixed microbial carbon admits geothermal energy to the food web.
      const suitability = smooth(0.024,0.23,s[a]) * (1-smooth(54,84,t[a]));
      const mat = m[a];
      const senescent = quantize(mat*(0.00019+(1-suitability)*0.008));
      const sediment = f.detritus[a] + snow + senescent*cellStock;
      const respiration = quantize(sediment*0.0046);
      const recycledMat = quantize((sediment-respiration)*0.009*(1-mat)/cellStock);
      const growth = Math.min(1-mat,quantize(0.019*suitability*(0.19+mat)*(1-mat)));
      const recovered = Math.min(1-mat-growth, recycledMat);
      m[a] = mat - senescent + growth + recovered;
      f.detritus[a] = sediment-respiration-recovered*cellStock;
      energyIn += growth*cellStock;
      heatLost += respiration;
      recycled += recovered*cellStock;
    }
  }
  ledger.snow += snow*n*n;
  // A small fraction of primary production enters the well-mixed suspended
  // microbial pool, accessible to pelagic filter feeders above the bottom.
  const suspended = quantize(0.0051*energyIn);
  const decay = quantize(ledger.seston*0.011);
  ledger.seston += suspended-decay;
  ledger.geothermal += energyIn+suspended;
  heatLost += decay;
  ledger.recycled += recycled;
  ledger.dissipated += heatLost;
  t.set(heat);
  s.set(sulfide);
}

// Integral image of potentially blocking relief. A vision disc with no
// edited cells in its enclosing box cannot cross a barrier. Include both
// neighbors of every bilinear sample, even at the slab edge.
export function nearBarrier(w:World,x:number,y:number,r:number) {
  const n=w.size,stride=n+1,a=w.scratch.obstacles,scale=(n-1)/DOMAIN;
  if (!w.scratch.indexed) {
    for (let j=0;j<n;j++) {
      let row=0;
      for (let i=0;i<n;i++) {
        if (Math.abs(w.fields.relief[i+j*n])>1) row++;
        a[(j+1)*stride+i+1]=row+a[j*stride+i+1];
      }
    }
    w.scratch.indexed=true;
  }
  const x0=Math.max(0,Math.floor((x-r)*scale)),x1=Math.min(n,Math.floor((x+r)*scale)+2);
  const y0=Math.max(0,Math.floor((y-r)*scale))*stride,y1=Math.min(n,Math.floor((y+r)*scale)+2)*stride;
  return a[y1+x1]-a[y0+x1]-a[y1+x0]+a[y0+x0]>0;
}

// A transect of the displacement plane blocks sideways approaches as well
// as head-on climbs. The same rule applies to mating and larval settlement.
export function separated(w:World,x:number,y:number,u:number,v:number) {
  if (!(w.edits & Edit.Relief)) return false;
  const dx=u-x,dy=v-y, f=w.fields.relief;
  const count=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))));
  let a=sample(f,x,y,w.size);
  for (let i=1;i<=count;i++) {
    const b=sample(f,x+dx*i/count,y+dy*i/count,w.size);
    if (Math.abs(b-a)>2.05 || (Math.abs(a)<5)!==(Math.abs(b)<5)) return true;
    a=b;
  }
  return false;
}
