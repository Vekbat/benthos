import { TAU } from '../../sim/storage';
import { Anatomy, bilateral, type Detail, type Node } from './anatomy';

export function shrimp(lod: Detail) {
  const m = new Anatomy(), sides = [5,8,14][lod];
  // Abdomen, arched cephalothorax and rostrum.
  m.profile(0,sides,[
    [-1.08,0,0.19,0.008,0.014],[-0.89,0,0.23,0.076,0.066],[-0.55,0,0.318,0.133,0.134],
    [-0.23,0,0.362,0.18,0.147],[0.17,0,0.36,0.206,0.179],[0.44,0,0.364,0.201,0.182],
    [0.673,0,0.342,0.139,0.133],[0.79,0,0.36,0.072,0.071],[1.09,0,0.414,0.004,0.005],
  ]);
  if (lod > 0) {
    // Overlapping tergites with deep joints. The rear plates diminish into the telson.
    for (let j = 0; j<7; j++) {
      const t = j/6, x = 0.19-0.163*j, y = 0.216-0.1*t*t, z = 0.37-0.103*t*t;
      m.profile(1,sides,[
        [x-0.156,0,z-0.012,0.67*y,0.57*y],[x-0.117,0,z+0.018,1.01*y,0.89*y],
        [x-0.076,0,z+0.03,1.047*y,0.942*y],
        [x+0.038,0,z+0.011,1.012*y,0.874*y],[x+0.057,0,z-0.007,0.64*y,0.56*y],
      ],false,j);
    }
  }
  for (const s of bilateral) {
    const n = lod === 0 ? 4 : 6;
    for (let j=0; j<n; j++) {
      const t = j/(n-1), x = 0.48-0.97*t, f = 0.28-0.51*t;
      const knee = (0.328+0.097*Math.sin(t*Math.PI))*s;
      if (lod === 0) {
        m.ribbon(2,[
          [x-0.047,s*0.1,0.26,x+0.037,s*0.1,0.26],
          [x+f-0.052,knee,0.31,x+f+0.033,knee,0.31],
          [x+f*1.35-0.008,knee*1.37,0,x+f*1.35+0.01,knee*1.37,0]
        ],s*(j+1));
      } else {
        m.limb(2,lod === 2 ? 6 : 3,[
          [x,0.102*s,0.26,0.047],[x+f*0.36,knee*0.7,0.198,0.041],
          [x+f,knee,0.309,0.032],[x+f*1.24,knee*1.27,0.17,0.021],
          [x+f*1.29,knee*1.37,0.044,0.015],[x+f*1.47,knee*1.46,-0.011,0.004],
        ],s*(j+1));
      }
    }
    m.profile(3,5,[
      [-1.29,s*0.174,0.185,0.007,0.002],[-1.16,s*0.122,0.178,0.093,0.024],
      [-0.925,s*0.029,0.212,0.045,0.04],
    ]);
    const nFeel = lod === 2 ? 3 : 1;
    for (let j=0; j<nFeel; j++) {
      const nodes: Node[] = [], n = [3,6,13][lod];
      for (let k=0; k<=n; k++) {
        const t = k/n;
        nodes.push([0.57+t*(1.41-j*0.33),s*(0.09+t*(0.22+j*0.13)+t*t*0.37),
          0.34+(0.35-0.13*j)*Math.sin(t*2.83)+t*(0.11-j*0.17),
          (lod === 0 ? 0.031 : 0.016)*(1-0.83*t)]);
      }
      m.limb(4,lod === 2 ? 5 : 3,nodes,s*(j+1));
    }
    if (lod) {
      m.limb(5,5,[[0.576,s*0.11,0.4,0.031],[0.639,s*0.146,0.425,0.044],[0.685,s*0.136,0.424,0.004]]);
      m.limb(2,4,[[0.62,s*0.085,0.29,0.04],[0.86,s*0.148,0.2,0.036],[0.97,s*0.11,0.1,0.004]],s*7);
    }
    if (lod === 2) {
      m.limb(6,6,[[0.22,s*0.135,0.496,0.016],[0.418,s*0.112,0.52,0.013],
        [0.619,0.071*s,0.451,0.011],[0.934,0.029*s,0.447,0.002]]);
      for (let i=0; i<5; i++) {
        const x = -0.12-0.157*i;
        m.limb(3,5,[[x,0.08*s,0.28,0.052],[x-0.093,0.12*s,0.149,0.036],[x-0.21,0.16*s,0.115,0.003]]);
      }
    }
  }
  return m.geometry();
}

export function crab(lod: Detail) {
  const m = new Anatomy();
  const n = [6,10,18][lod];
  m.profile(0,n,[
    [-0.79,0,0.31,0.11,0.031],[-0.48,0,0.41,0.47,0.212],
    [-0.11,0,0.432,0.674,0.301],[0.33,0,0.45,0.652,0.31],
    [0.56,0,0.418,0.406,0.195],[0.67,0,0.39,0.18,0.067],
  ]);
  for (const s of bilateral) {
    for (let j=0; j<4; j++) {
      const x = 0.41-0.29*j, f = 0.27-0.32*j;
      const d = (1.14+0.18*Math.sin(j))*s;
      m.limb(2,lod === 2 ? 7 : 3,[
        [x,s*0.29,0.299,0.122],[x+f*0.48,s*0.72,0.389,0.105],
        [x+f,d*0.81,0.59,0.084],[x+f*1.17,d,0.277,0.049],[x+f*1.19,d*1.06,-0.016,0.006],
      ],s*(j+1));
    }
    const ns = lod === 2 ? 9 : 4;
    m.limb(1,ns,[[0.28,s*0.34,0.32,0.12],[0.71,s*0.81,0.43,0.14],[1.03,s*0.61,0.51,0.187],
      [1.28,s*0.55,0.53,0.1],[1.53,s*0.24,0.46,0.012]],s);
    m.limb(1,ns,[[1.02,s*0.59,0.47,0.107],[1.16,s*0.34,0.45,0.071],[1.37,s*0.24,0.48,0.005]],s);
    if (lod) {
      for (let j=0; j<5; j++) {
        const x = 0.37-j*0.198;
        m.limb(3,5,[[x,0.4*s,0.55,0.088],[x-0.075,0.57*s,0.68,0.056],[x-0.177,0.72*s,0.765,0.002]]);
      }
      m.limb(4,4,[[0.54,s*0.11,0.43,0.023],[0.88,s*0.17,0.61,0.014],[1.24,s*0.19,0.67,0.003]]);
    }
  }
  return m.geometry();
}

export function tube(lod: Detail) {
  const m = new Anatomy(), n = [4,7,12][lod];
  const radius = 0.154;
  if (lod === 2) {
    const rings: [number,number,number,number,number][] = [];
    for (let j=0; j<=31; j++) {
      const t = j/31;
      const w = radius*(1.045-0.14*Math.sin(t*2.86)+0.041*Math.sin(33*t)+0.67*(1-t)**9);
      rings.push([0,0,-0.57+3.96*t,w,w*0.961]);
    }
    rings.push([0,0,3.44,0.163,0.151],[0,0,3.484,0.158,0.149],[0,0,3.55,0.173,0.156],
      [0,0,3.616,0.153,0.148],[0,0,3.676,0.132,0.128],[0,0,3.651,0.119,0.109],[0,0,3.48,0.101,0.094]);
    m.profile(0,n,rings,true);
  } else {
    m.profile(0,n,[
      [0,0,-0.54,radius*1.71,radius*1.61],[0,0,0.6,radius,radius],
      [0,0,2.1,radius*0.95,radius*0.95],[0,0,3.38,radius,radius],
      [0,0,3.54,radius*1.08,radius*1.08],[0,0,3.66,radius*0.76,radius*0.76],
    ],true);
  }
  const width = lod === 0 ? 0.213 : 0.142;
  m.profile(1,n,[
    [0,0,3.43,0.108,0.113],[0,0,3.84,width*0.87,width*0.82],[0,0,4.3,width,width],
    [0,0,4.69,width*0.64,width*0.57],[0,0,4.93,0.062,0.051],[0,0,5,0.001,0.001],
  ],true);
  if (lod) {
    const lobes = lod === 2 ? 14 : 6;
    for (let k=0;k<lobes;k++) {
      const theta = TAU*k/lobes;
      const radius = 0.169 + 0.067*Math.sin(k*48.5);
      const h = 4.7 + 0.36*Math.cos(k*2.6);
      const branch = (t: number, flank: number, radiusOffset: number): Node => {
        const phi = theta + 0.38*t + 0.055*Math.sin(t*7.4+k);
        const x = Math.cos(phi), y = Math.sin(phi);
        const r = 0.076 + radius*Math.pow(Math.sin(t*2.47),0.83) + radiusOffset;
        const z = 3.51 + t*(h-3.51);
        return [x*r - y*flank,y*r + x*flank,z,0.057*(1-Math.pow(t,3))+0.004];
      };
      const steps = lod === 2 ? 10 : 4;
      const rachis: Node[] = [];
      for (let j=0;j<=steps;j++) rachis.push(branch(j/steps,0,0));
      m.limb(2,lod === 2 ? 5 : 3,rachis,k,0.73);
      if (lod === 2) {
        // Paired, swept pinnae along each respiratory filament.
        for (const s of bilateral) {
          for (let i=0;i<14;i++) {
            const t = 0.046+i*0.065;
            const reach = Math.pow(Math.sin(t*Math.PI),0.67);
            const a = branch(t,0,0.013), b = branch(t+0.022,0,0.026);
            const c = branch(t+0.085,0.081*s*reach,0.053*reach);
            const d = branch(t+0.139,0.121*s*reach,0.064*reach);
            m.ribbon(3,[[a[0],a[1],a[2],b[0],b[1],b[2]],
              [c[0],c[1],c[2],c[0],c[1],c[2]+0.023],[d[0],d[1],d[2],d[0],d[1],d[2]+0.003]],k);
          }
        }
      }
    }
  }
  return m.geometry();
}
