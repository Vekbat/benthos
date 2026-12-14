import * as THREE from 'three';
import { hash } from '../sim/geology';
import { clamp, smooth } from '../sim/storage';

// Periodic noise. Baked once so even the macro lens can afford triplanar
// microrelief without evaluating a fractal at every fragment.
function tile(x: number, y: number, n: number) {
  const i = Math.floor(x), j = Math.floor(y), m = n - 1;
  const fx = x-i, fy = y-j;
  const u = fx*fx*(3-2*fx), v = fy*fy*(3-2*fy);
  return (hash(i&m,j&m)*(1-u) + hash((i+1)&m,j&m)*u)*(1-v)
    + (hash(i&m,(j+1)&m)*(1-u) + hash((i+1)&m,(j+1)&m)*u)*v;
}

export function lithology() {
  const n = 512, pixels = new Uint8Array(n*n*4);
  const heights = new Float32Array(n*n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j*n + i;
      let x = i/n, y = j/n;
      const a = tile(x*8+3.5, y*8, 8), b = tile(x*8, y*8+7, 8);
      x += 0.05*a + tile(x*32,y*32,32)*0.009;
      y += 0.05*b + tile(y*32,x*32,32)*0.009;
      const v = tile(x*16,y*16,16);
      const fine = tile(x*64,y*64,64);
      const grit = hash(i, j);
      const vein = Math.abs(tile(x*32,y*32,32) - 0.48);
      const h = 0.22*a + 0.41*v + 0.21*fine + 0.23*tile(x*128,y*128,128)
        + 0.13*tile(x*256,y*256,256) + 0.15*grit - 0.15 * (1-smooth(0,0.077,vein));
      heights[k] = h;
      pixels[k*4] = 255*clamp((h-0.57)*1.37+0.5);
      pixels[k*4+3] = 255*clamp(0.5*b + 0.32*fine + 0.18*grit);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j*n+i;
      const dx = heights[j*n + ((i+1)&511)] - heights[j*n + ((i-1)&511)];
      const dy = heights[((j+1)&511)*n+i] - heights[((j-1)&511)*n+i];
      pixels[k*4+1] = 255*clamp(0.5 - dx*1.85);
      pixels[k*4+2] = 255*clamp(0.5 - dy*1.85);
    }
  }
  const map = new THREE.DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function densityVolume() {
  const n = 64;
  // The blue channel stores soft cellular billows on an eight-cell torus.
  // The other channels carry independent, freely advected turbulence.
  const data = new Uint8Array(n*n*n*4);
  const centers = new Float32Array(8*8*8*4);
  for (let k=0;k<512;k++) {
    for (let c=0;c<3;c++) centers[k*4+c] = 0.13+0.74*hash(k,378+c);
    centers[k*4+3] = 0.69+0.54*hash(k,39);
  }
  for (let k = 0; k < n*n*n; k++) {
    data[k*4] = 255 * hash(k, 99);
    data[k*4+1] = 255 * hash(k, 157);
    const x = (k&63)/8, y = ((k>>6)&63)/8, z = (k>>12)/8;
    let nearest = 3;
    for (let c=(z|0)-1;c<=(z|0)+1;c++) {
      for (let b=(y|0)-1;b<=(y|0)+1;b++) {
        for (let a=(x|0)-1;a<=(x|0)+1;a++) {
          const slot = ((a&7)+(b&7)*8+(c&7)*64)*4;
          const dx = a+centers[slot]-x, dy = b+centers[slot+1]-y, dz = c+centers[slot+2]-z;
          nearest = Math.min(nearest,(dx*dx+dy*dy+dz*dz)*centers[slot+3]);
        }
      }
    }
    data[k*4+2] = 255*clamp(0.97-Math.sqrt(nearest));
    data[k*4+3] = 255*hash(k,89);
  }
  const map = new THREE.Data3DTexture(data, n, n, n);
  map.format = THREE.RGBAFormat;
  map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
