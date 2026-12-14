import type { Vent } from '../sim/fields';
import { hash, noise, seamWidth, seamX } from '../sim/geology';
import { random, seedState } from '../sim/random';
import { smooth, TAU } from '../sim/storage';
import type { World } from '../sim/world';
import type { Bed } from './bed';
import { Loft } from './mesh';

export interface Mouth { x: number; y: number; z: number; r: number; site: number; vent: Vent }
interface Outcrop {
  x: number; y: number; z: number; radius: number; height: number;
  driftX: number; driftY: number; salt: number; cold: boolean;
}

function shaft(mesh: Loft, p: Outcrop, primary: boolean) {
  const { x, y, z, radius, height, driftX, driftY, cold, salt } = p;
  const sides = primary ? 84 : 16, levels = primary ? 126 : 20;
  const base = mesh.count;
  const upper = primary ? 6 : 1;
  for (let j = 0; j <= levels+upper; j++) {
    const inside = Math.max(j-levels, 0)/upper;
    const t = Math.min(1,j/levels);
    const cx = x + driftX*t + Math.sin(t*7+salt)*radius*0.12*t;
    const cy = y + driftY*t + Math.cos(t*8+salt*2)*radius*0.12*t;
    const mantle = primary ? 0.91 + 1.56*(1-t)**3 + (1-t)*0.38 : 0.12 + 1.4*(1-t)**0.77;
    const crack = noise(salt, t*15);
    for (let i = 0; i < sides; i++) {
      const a = TAU*i/sides, dx = Math.cos(a), dy = Math.sin(a);
      const spine = noise(dx*3.4+salt+t*0.88,dy*3.4+salt+t*0.63);
      const coarse = noise(salt+dx*2.3 + t*5.4, dy*2.3 - t*7.1);
      const cavity = noise(dx*7 + salt + t*14.6, dy*7 + t*18.1);
      const rough = hash(i,j+Math.floor(salt*100));
      const crown = smooth(0.75, 1, t);
      const rim = (spine-0.56)*0.88 + (coarse-0.5)*0.9 + (cavity-0.5)*0.49 + 0.18*rough;
      const shelf = smooth(0.60, 0.79, crack*0.41 + coarse*0.59);
      const fold = Math.abs(Math.sin(27*t+coarse*1.15+salt));
      const flange = (1-smooth(0.12,0.46,fold))*smooth(0.38,0.75,spine+0.19*coarse);
      const distortion = 0.43*(spine-0.5) + 0.29*(coarse-0.5) + 0.16*(cavity-0.5)
        + 0.14*(crack-0.5) + 0.18*shelf + 0.22*flange + (rough-0.5)*0.069;
      const outer = radius*mantle*(1 + distortion);
      const r = outer * (1 - (primary ? 0.46 : 1) * smooth(0,0.33,inside)) * (1-smooth(0.85,1,inside));
      const top = crown * rim * radius * (cold ? 1.63 : 0.53);
      const dz = (t * (height+3) - 3) + top + radius * (cavity-0.55)*0.22
        - inside*inside*radius*(cold ? 2.7 : 1.4);
      const ao = (0.74 + 0.24*spine + 0.18*cavity - 0.32*inside) * (0.74 + shelf*0.25 + 0.12*crack);
      // Activity is a live shader uniform, including for reawakened spires.
      const fire = inside*0.83 + (primary ? smooth(0.981,1,t)*0.092 : 0);
      mesh.vertex(cx + dx*r,cy + dy*r,z + dz,ao,fire,t,cold ? -1 : 1);
    }
    if (j > 0) mesh.join(base + (j-1)*sides, sides);
  }
}

function talus(mesh: Loft, x: number, y: number, z: number, r: number, h: number, salt: number, quality: number) {
  const start = mesh.count;
  const top = 0.32 + 0.57 * hash(salt,11);
  const sy = 0.51 + hash(salt,19)*0.53;
  const tilt = (hash(salt, 4)-0.5)*0.87;
  const sides = quality > 0 ? 9 : 6;
  const rings = quality > 0 ? 4 : 2;
  for (let j = 0; j <= rings; j++) {
    const t = j/rings;
    const width = j === rings ? 0 : j === rings-1 ? top : 1;
    for (let i = 0; i < sides; i++) {
      const a = TAU*i/sides + salt*3.44 + 0.14*hash(i,salt);
      const rough = hash(i,j+salt);
      const radius = r * width * (0.64+0.38*hash(salt,i)+0.24*rough);
      const dx = Math.cos(a)*radius, dy = Math.sin(a)*radius;
      const dz = (j === 0 ? -0.77 : j === rings ? 0.91 : t*0.78+0.12+0.28*rough)*h;
      mesh.vertex(x+dx+tilt*t*r,y+dy*sy,z+dz+dx*tilt*0.6, 0.48+0.5*t+rough*0.13,0,t,0);
    }
    if (j > 0) mesh.join(start+(j-1)*sides,sides);
  }
}

export function geology(w: World, bed: Bed) {
  const rng = seedState(941);
  const rnd = () => random(rng);
  const towers = [], stones = new Loft();
  const mouths: Mouth[] = [];
  for (let site=0;site<w.vents.length;site++) {
    const v = w.vents[site];
    if (v.kind !== 'chimney') continue;
    const {x,y,radius,height} = v;
    const cold = site===3;
    const cone = new Loft(), toe = site>4 ? new Loft() : stones;
    const z = bed.at(x,y), salt = 61 * rnd();
    const driftX = (rnd()-0.64)*radius, driftY = rnd()*radius*0.6;
    shaft(cone, {x,y,z,radius,height,driftX,driftY,salt,cold},true);
    mouths.push({x:x+driftX,y:y+driftY,z:z+height,r:radius,site,vent:v});
    // Secondary spurs accrete at the foot and along the upper flanks.
    for (let i = 0; i < 30; i++) {
      const a = TAU*(i+0.41*rnd())/30;
      const dx = Math.cos(a), dy = Math.sin(a);
      const d = radius*(0.84+1.98*rnd());
      const spireHeight = height*(0.81-0.225*d/radius)*(0.68+0.5*rnd());
      const width = radius*(0.18+0.46*rnd());
      shaft(cone, {x:x+d*dx,y:y+d*dy,z, radius:width, height:spireHeight,
        driftX: driftX*0.48-dx*width*0.55, driftY: driftY*0.48-dy*width*0.55, salt:rnd()*80,cold},false);
    }
    if (cold) {
      shaft(cone, {x:x+7.4,y:y+3,z,radius:2.6,height:10.4,driftX:-0.4,driftY:0.6,salt:17,cold},false);
    }
    // Scalloped ledges grow from the wall of the shaft itself. Keep the
    // fractured talus below the roots where it can meet the ground.
    for (let i = 0; i < 74; i++) {
      const a = TAU*rnd(), d = radius*(2.2+1.55*rnd());
      const px = x + d*Math.cos(a), py = y + d*Math.sin(a);
      const r = radius*(0.05+0.44*rnd()**3);
      talus(toe,px,py,bed.at(px,py)-0.043,r,r*(0.31+rnd()*0.58),i*37+7,1);
    }
    for (let j=3;j<cone.detail.length;j+=4) cone.detail[j] = site;
    towers.push({site,z,cone:cone.geometry(),talus:toe===stones ? undefined : toe.geometry()});
  }
  // Scree gathers in small clusters, leaving uninterrupted planes of basalt.
  for (let i = 0; i < 405; i++) {
    const x = 2+rnd()*116, y = 2+rnd()*116;
    const low = noise(x*0.048,y*0.048);
    const r = 0.26 + (0.95+low)*rnd()**2 * (y > 80 || x < 15 ? 1.55 : 0.76);
    for (let j = 0; j < 8; j++) {
      const px = x + (rnd()-0.5)*r*3.4, py = y + (rnd()-0.5)*r*3.4;
      if (px < 0.9 || py < 0.9 || px > 119.1 || py > 119.1 || Math.abs(px-seamX(py)) < seamWidth(py)) continue;
      const radius = r * (j > 0 ? 0.11+0.45*rnd()**3 : 1);
      talus(stones,px,py,bed.at(px,py)-0.035,radius,radius*(0.33+rnd()*0.87),i*8+j,radius>0.4 ? 1 : 0);
    }
  }
  return { towers, stones: stones.geometry(), mouths };
}
