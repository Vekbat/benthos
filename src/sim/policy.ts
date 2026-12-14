import type { World } from './world';
import { random } from './random';
import { Edit, nearBarrier, sample, separated } from './fields';
import { seamWidth, seamX } from './geology';
import { quantize } from './energy';
import { ACTIVATIONS, cell, CELLS, clamp, DOMAIN, Form, Gene, GENE_COUNT, HZ,
  kinRecognition, MAX_ORGANISMS, morph, POLICY_WEIGHTS, visionRange, type Organisms } from './storage';

export enum Input { Food, Across, Comfort, Thermal, Prey, Danger, Kin, Barrier, Reserve, Signal }
export enum Motor { Turn=16, Thrust, Feed, Light, Rest }

// Hidden units start with appetitive, aversive, pursuit, escape, shoaling and
// interoceptive circuits. Every edge and output bias
// varies at founding and is subsequently inherited.
const inherited = [
  0,1.86,0,0,0,0,0.22,0,0,0.09,
  0.48,0,0.66,0.87,0,0,0,-1.32,0,0,
  0,0,0,0,1.84,0,0,0,0,0.08,
  0,0,0,0,0,1.96,0,0,0,0,
  0.32,0,0,0,0,0,0.34,0,0,0.81,
  0.17,0,0.97,0,0,0,0,0,1.13,0,
  1.12,0,1.92,-1.52,0,0,
  0,-0.32,0,0,0.18,-0.4,
  0,0.59,0,0,0.23,-0.71,
  0,0.12,0,0,0.79,0.78,
  0,-0.26,0,0,-0.37,-1.38,
  0,0.86,1.18,-0.42,-0.54,
];
export function founderPolicy(w: World, i: number) {
  const a = w.organisms;
  for (let k=0;k<POLICY_WEIGHTS;k++) {
    const jitter = k===90 ? 0.021 : 0.117;
    a.policy[i*POLICY_WEIGHTS+k] = inherited[k]+(random(w.rng)*2-1)*jitter;
  }
}

// Neural state is committed before feeding, mortality and dense-slot swaps.
// Six rows of ten, five rows of six, five biases. All motor and hidden signals are
// evaluated every tick, including while resting, so recovery is perceptual.
export function evaluate(a: Organisms, i: number) {
  const v = a.brain, start = i*ACTIVATIONS, weights = a.policy;
  let j = i*POLICY_WEIGHTS;
  for (let row=0;row<6;row++) {
    v[start+10+row] = Math.tanh(
      weights[j]*v[start] + weights[j+1]*v[start+1] + weights[j+2]*v[start+2] +
      weights[j+3]*v[start+3] + weights[j+4]*v[start+4] + weights[j+5]*v[start+5] +
      weights[j+6]*v[start+6] + weights[j+7]*v[start+7] + weights[j+8]*v[start+8] + weights[j+9]*v[start+9]);
    j += 10;
  }
  for (let row=0;row<5;row++) {
    v[start+16+row] = Math.tanh(weights[i*POLICY_WEIGHTS+90+row] +
      weights[j]*v[start+10] + weights[j+1]*v[start+11] + weights[j+2]*v[start+12] +
      weights[j+3]*v[start+13] + weights[j+4]*v[start+14] + weights[j+5]*v[start+15]);
    j += 6;
  }
}

export function makeSenses() {
  const plane = () => new Float32Array(MAX_ORGANISMS);
  return {
    // These planes are pure functions of identity and the inherited genome.
    form:new Uint8Array(MAX_ORGANISMS), radius:plane(), capacity:plane(), vision:plane(), kin:plane(),
    optimum:plane(), tolerance:plane(), cost:plane(), speed:plane(), plant:plane(), meat:plane(),
    mature:plane(), lifespan:plane(), threshold:plane(), investment:plane(),
    // Per-tick transient observations, independent of simulation ordering.
    prey:new Int32Array(MAX_ORGANISMS), mate:new Int32Array(MAX_ORGANISMS),
    neighbor:plane(), repelX:plane(), repelY:plane(), threat:plane(), temperature:plane(),
    field:new Uint16Array(MAX_ORGANISMS), ux:plane(), uy:plane(),
    centroid:new Float32Array(GENE_COUNT), members:new Uint16Array(MAX_ORGANISMS),
  };
}

export function physiology(w: World, i: number) {
  const s = w.senses, a = w.organisms, g = a.genes, j = i*GENE_COUNT;
  const type = s.form[i] = morph(g,j);
  const tube = type===Form.Tube, jelly = type===Form.Medusa, hunter = type===Form.Stalker;
  const size = g[j+Gene.BodyScale], power = g[j+Gene.PropulsionPower], armor = g[j+Gene.ArmorPlates];
  const diet = g[j+Gene.MouthSpec], rate = g[j+Gene.MetabolicRate], shield = g[j+Gene.Camouflage];
  const mass = (0.74+0.57*size)**2.2;
  const hard = 1+armor*0.31;
  s.radius[i] = tube ? 0.164+size*0.19 : jelly ? 0.65+size*1.85 :
    hunter ? 0.87+size*1.25 : type===Form.Crab ? 0.43+size*0.93 : 0.226+size**1.49*1.36;
  s.vision[i] = (tube ? 1.24 : hunter ? 4.94 : 2.23) + (tube ? 1.48 : hunter ? 6.5 : 3.36)*visionRange(g,j);
  s.kin[i] = kinRecognition(g,j);
  s.capacity[i] = quantize(mass*(hunter ? 1.95 : type===Form.Crab ? 1.31 : jelly ? 1.22 : 1));
  s.optimum[i] = 3+51*g[j+Gene.ThermalOptimum];
  s.tolerance[i] = 7.5+38*g[j+Gene.ThermalBreadth];
  s.cost[i] = (0.0105+0.018*rate+0.004*power+0.0065*shield+0.0052*g[j+Gene.ThermalBreadth])
    * (0.4+0.6*mass) * hard * (tube ? 0.51 : jelly ? 0.53 : hunter ? 1.31 : type===Form.Crab ? 1.07 : 1)/HZ;
  s.speed[i] = tube ? 0 : (0.08+power)*(hunter ? 3.72 : jelly ? 1.45 : 2.16) / ((0.86+0.16*mass)*hard);
  s.plant[i] = (1-diet)**1.6;
  s.meat[i] = diet**1.6;
  s.threshold[i] = 0.63+0.33*g[j+Gene.ReproThreshold];
  s.investment[i] = 0.24+0.41*g[j+Gene.OffspringInvestment];
  // Long-lived drifters mature slowly. Juveniles may feed immediately.
  s.mature[i] = Math.round(HZ*(4.6+5.6*size+3.8*g[j+Gene.OffspringInvestment]+(tube ? 5 : hunter || jelly ? 11 : 0)));
  const span = tube ? 108 : hunter || jelly ? 155 : type===Form.Crab ? 83 : 60;
  s.lifespan[i] = Math.round(HZ*span*(0.83+0.36*((a.id[i]*0.754877666)%1))*(1.11-0.25*rate));
}

export function prohibited(w: World, x: number, y: number, r: number, pelagic = false) {
  if (x<1 || y<1 || x>DOMAIN-1 || y>DOMAIN-1) return true;
  if (!pelagic && (w.preset==='rift' || w.preset==='deep' || w.vents[4].intensity) && y<26.5 && Math.abs(x-seamX(y))<1.52*seamWidth(y)+1.35+r) return true;
  for (let k=0;k<w.vents.length;k++) {
    const v = w.vents[k];
    if (v.kind==='fissure' || (!v.growth && !v.intensity)) continue;
    const dx = x-v.x;
    if (dx<-13 || dx>13) continue;
    const dy = y-v.y;
    const exclusion = v.radius*(0.67+1.85*v.growth) + r;
    if (dx*dx+dy*dy < exclusion*exclusion) return true;
  }
  return false;
}

export function fieldCell(x: number, y: number, n: number) {
  const res = (n-1)/DOMAIN;
  return Math.round(x*res)+n*Math.round(y*res);
}

// Vertical mixing cools the water above the vent apron. The pressure of the
// bottom current drops off rapidly outside the benthic boundary layer.
export function localTemperature(w: World, i: number) {
  const a = w.organisms;
  return 2+(sample(w.fields.temperature,a.x[i],a.y[i],w.size)-2)/(1+0.092*a.z[i]);
}

function bearing(cross: number, dot: number, d2: number, limit: number) {
  const sin = cross/Math.sqrt(0.018+d2);
  const signed = dot>=0 ? sin : (sin>=0 ? 1 : -1)*(1.39-0.39*Math.abs(sin));
  return signed*(1-0.86*d2/limit);
}

export function sense(w: World, i: number) {
  const a = w.organisms, g = a.genes, j = i*GENE_COUNT, s = w.senses;
  const type = s.form[i], predatory = type>=Form.Stalker, tube = type===Form.Tube;
  const x = a.x[i], y = a.y[i], z = a.z[i], r = s.vision[i], r2 = r*r;
  const vx = s.ux[i], vy = s.uy[i];
  const f = w.fields, n = w.size, field = s.field[i] = fieldCell(x,y,n);
  const brain = a.brain, q = i*ACTIVATIONS;
  const temp = s.temperature[i] = 2+(f.temperature[field]-2)/(1+0.092*z);
  const optimum = s.optimum[i], tolerance = s.tolerance[i];
  const hunger = a.energy[i]/s.capacity[i];
  brain[q+Input.Comfort] = clamp(1-Math.abs(temp-optimum)/tolerance,-1,1);
  brain[q+Input.Reserve] = 2*hunger-1;
  if (tube) {
    brain[q+Input.Food] = f.matBiomass[field];
    // Sessile filaments only span the cells directly around the holdfast.
    const l = field-1, r = field+1, u = Math.min(n*n-1,field+n), b = Math.max(0,field-n);
    brain[q+Input.Across] = (f.matBiomass[u]-f.matBiomass[b])*vx-(f.matBiomass[r]-f.matBiomass[l])*vy;
    brain[q+Input.Thermal] = ((f.temperature[u]-f.temperature[b])*vy+(f.temperature[r]-f.temperature[l])*vx)/tolerance;
    brain[q+Input.Barrier] = clamp(Math.abs(f.height[u]-f.height[b])*0.24);
  } else {
    const chemo = g[j+Gene.ChemoSensitivity];
    const look = 1.72+chemo*3.54;
    const cx = x+vx*look, cy = y+vy*look;
    const lr = look*0.75, lx = cx-vy*lr, ly = cy+vx*lr, rx = cx+vy*lr, ry = cy-vx*lr;
    const sl = sample(f.sulfide,lx,ly,n), sr = sample(f.sulfide,rx,ry,n);
    const left = sample(f.matBiomass,lx,ly,n), right = sample(f.matBiomass,rx,ry,n);
    const ahead = sample(f.temperature,cx,cy,n);
    const gradient = (left-right)*0.47 + (sl-sr)*(temp>optimum+0.46*tolerance ? -1.5 : 1.03);
    let rot = predatory ? sample(f.detritus,lx,ly,n)-sample(f.detritus,rx,ry,n) : 0;
    if (predatory && w.falls.length) {
      for (const fall of w.falls) {
        const u=fall.x-x,v=fall.y-y;
        rot+=Math.min(1,fall.remaining/45)*(vx*v-vy*u)*10/(16+u*u+v*v);
      }
    }
    brain[q+Input.Food] = clamp(0.38*(left+right)+0.22*(sl+sr));
    brain[q+Input.Across] = clamp((gradient*(predatory ? 0.2 : 1)+rot)*chemo*2.6,-1,1);
    brain[q+Input.Thermal] = clamp((Math.abs(temp-optimum)-Math.abs(2+(ahead-2)/(1+0.092*z)-optimum))/tolerance,-1,1);
    const rise = sample(f.height,x+vx*1.38,y+vy*1.38,n)-f.height[field];
    brain[q+Input.Barrier] = clamp((Math.abs(rise)-0.81)/2.8)*g[j+Gene.BenthicAffinity];
  }

  const grid = w.spatial, minX = cell(x-r), maxX = cell(x+r), maxY = cell(y+r);
  const barrier=(w.edits & Edit.Relief) && !z && nearBarrier(w,x,y,r);
  let danger = 0, target = 0, closest = r2, risk = r2, kin = 0, signal = 0, near = 0;
  let fx = 0, fy = 0, mate = -1, mateDist = r2, prey = -1;
  for (let row=cell(y-r);row<=maxY;row++) {
    for (let col=minX;col<=maxX;col++) {
      for (let m=grid.heads[row*CELLS+col];m>=0;m=grid.next[m]) {
        if (m===i) continue;
        const dx = a.x[m]-x, dy = a.y[m]-y, dz = a.z[m]-z;
        const d2 = dx*dx+dy*dy+dz*dz*0.64;
        if (d2>=r2) continue;
        const form = s.form[m], same = form===type;
        if (barrier && !a.z[m] && separated(w,x,y,a.x[m],a.y[m])) continue;
        const cross = vx*dy-vy*dx;
        const close = 1-d2/r2;
        const lit = a.signal[m];
        signal += lit*close;
        if (same) {
          near += close;
          if (!tube) kin += close*(s.uy[m]*vx-s.ux[m]*vy+0.21*cross);
          if (d2<mateDist && a.cladeId[i]===a.cladeId[m] && a.age[m]>=s.mature[m] && !a.dormant[m]) {
            mate = m; mateDist = d2;
          }
        }
        if (!tube) {
          const separation = (s.radius[i]+s.radius[m])*(form===Form.Tube ? 1.12 : 1.06);
          if (d2<separation*separation) {
            const dist = Math.sqrt(d2+0.0001);
            const push = (separation-dist)/(separation*dist)*(form===Form.Tube ? 1.5 : 1);
            fx -= dx*push; fy -= dy*push;
          }
        }
        if (same || predatory===(form>=Form.Stalker)) continue;
        const visibility = 1-0.68*g[m*GENE_COUNT+Gene.Camouflage]+lit*0.42;
        if (d2>r2*visibility) continue;
        const dot = vx*dx+vy*dy;
        if (predatory && form<Form.Stalker && d2<closest) {
          closest = d2;
          prey = m;
          target = bearing(cross,dot,d2,r2);
        } else if (!predatory && form>=Form.Stalker && d2<risk) {
          risk = d2;
          danger = bearing(cross,dot,d2,r2);
        }
      }
    }
  }
  brain[q+Input.Prey] = target;
  brain[q+Input.Danger] = danger;
  brain[q+Input.Kin] = clamp(s.kin[i]*(tube ? near*0.23 : kin/(1+0.43*near)),-1,1);
  brain[q+Input.Signal] = clamp(signal);
  s.prey[i] = prey; s.mate[i] = mate; s.neighbor[i] = near;
  s.threat[i] = 1-risk/r2;
  s.repelX[i] = fx; s.repelY[i] = fy;
  evaluate(a,i);
}
