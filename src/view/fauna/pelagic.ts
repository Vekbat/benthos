import { TAU } from '../../sim/storage';
import { Anatomy, bilateral, type Detail, type Node } from './anatomy';

export function stalker(lod: Detail) {
  const m = new Anatomy();
  const n = [8,13,20][lod];
  m.profile(0,n,[
    [-7.57,0,0.1,0.003,0.005],[-7.3,0,0.08,0.027,0.094],[-6.6,0,0.02,0.048,0.154],
    [-6.1,0,0,0.074,0.183],[-5.5,0,-0.02,0.085,0.21],[-4.9,0,-0.014,0.109,0.24],
    [-4.3,0,-0.013,0.128,0.27],[-3.7,0,0,0.166,0.3],[-3.1,0,0.01,0.19,0.33],
    [-2.53,0,0.02,0.221,0.35],[-1.95,0,0.031,0.27,0.391],[-1.36,0,0.04,0.322,0.427],
    [-0.75,0,0.028,0.373,0.493],[-0.19,0,0.029,0.408,0.563],[0.5,0,0.021,0.468,0.609],
    [1.09,0,0.004,0.503,0.657],[1.74,0,-0.008,0.559,0.701],[2.49,0,-0.035,0.658,0.764],
    [3.17,0,-0.047,0.727,0.781],[3.78,0,-0.06,0.72,0.698],[4.28,0,-0.11,0.607,0.532],
    [4.78,0,-0.217,0.43,0.312],[5.06,0,-0.294,0.253,0.178],[5.21,0,-0.317,0.04,0.018],
  ]);
  for (const s of bilateral) {
    const rows: [number,number,number,number,number,number][] = [];
    for (let i=0; i<=30;i++) {
      const t = i/30, x = -7.56+t*9.5;
      const z = (0.047+0.59*t)*s;
      const h = Math.pow(Math.sin(t*Math.PI),0.53)*(0.298+0.123*Math.cos(7*t))*(s === 1 ? 1 : 0.67);
      rows.push([x,0,z*0.81,x-0.12,0,z+h*s]);
    }
    m.ribbon(1,rows);
    m.limb(2,n,[[2.79,0.49*s,-0.16,0.16],[2.41,0.946*s,-0.241,0.381],
      [1.79,1.39*s,-0.37,0.29],[1.37,1.55*s,-0.242,0.006]],s,0.24);
    m.limb(3,6,[[4.11,s*0.565,-0.24,0.018],[4.52,s*0.552,-0.353,0.025],
      [4.85,s*0.398,-0.411,0.018],[5.19,0,-0.382,0.004]]);
    if (lod) {
      for (let i=0; i<4; i++) {
        const x = 3.17-i*0.133, y = s*(0.756-i*0.012);
        m.limb(3,4,[[x,y*0.84,0.41,0.021],[x-0.165,y,0.005,0.045],[x-0.096,y*0.925,-0.36,0.008]]);
      }
    }
  }
  m.profile(4,n,[[3.78,0,-0.39,0.49,0.32],[4.35,0,-0.427,0.54,0.25],
    [4.77,0,-0.496,0.398,0.128],[5.095,0,-0.479,0.092,0.036]]);
  return m.geometry();
}

export function medusa(lod: Detail) {
  const m = new Anatomy();
  const n = [28,48,76][lod];
  // The folded margin and inner subumbrella are separate from the exumbrella.
  const hood: [number,number,number,number,number][] = [
    [0,0,-0.13,1.714,1.714],[0,0,-0.232,1.841,1.841],[0,0,-0.268,1.956,1.956],
  ];
  const core: typeof hood = [];
  const steps = [9,17,28][lod];
  for (let i=0;i<=steps;i++) {
    const a = Math.PI*0.5*i/steps, r = Math.max(0.005,2.026*Math.cos(a));
    hood.push([0,0,-0.226 + 1.807*Math.sin(a),r,r]);
    core.push([0,0,-0.223 + 1.49*Math.sin(a),r*0.716,r*0.716]);
  }
  m.profile(0,n,hood,true);
  m.profile(1,n,core,true);
  // Four open radial canals follow the bell all the way to its margin.
  if (lod) {
    for (let arm=0;arm<4;arm++) {
      const a = arm*TAU/4;
      const nodes: Node[] = [];
      for (let j=0;j<=22;j++) {
        const t = j/22;
        const d = 0.17+1.65*Math.sin(1.49*t);
        const b = a+0.22+0.25*t+0.041*Math.sin(8.2*t+arm);
        const h = 1.225*Math.cos(t*1.51)-0.198;
        nodes.push([Math.cos(b)*d,Math.sin(b)*d,h,0.027+0.029*Math.sin(t*3.09)]);
      }
      m.limb(4,7,nodes,arm,0.65);
    }
  }
  const strands = [14,19,28][lod];
  for (let k=0; k<strands; k++) {
    const a = TAU*k/strands;
    const oral = k % 5 === 0;
    const radius = oral ? 0.59 : 1.815;
    const width = (oral ? 0.052 : 0.018) * (lod === 0 ? 2.72 : lod === 1 ? 1.47 : 1);
    const length = (oral ? 2.4 : 3.9) + 4.4 * (0.5+0.5*Math.sin(k*4.86));
    const nodes: Node[] = [], count = [14,25,48][lod];
    for (let j=0; j<=count; j++) {
      const t = j/count;
      const r = radius * (1.-0.63*t) + 0.086*Math.sin(t*13+a);
      const theta = a + t*0.39 + (oral ? 0.22*Math.sin(t*26) : 0);
      nodes.push([Math.cos(theta)*r,Math.sin(theta)*r,-0.136-t*length,
        width*(1.-(lod===0 ? 0.72 : 0.92)*t)*(oral ? 0.92+0.28*Math.sin(53*t) : 1.)]);
    }
    m.limb(oral ? 3 : 2, lod === 2 ? 5 : 3,nodes,k,oral ? 0.57 : 1);
  }
  return m.geometry();
}
