import * as THREE from 'three';
import { DOMAIN } from '../sim/storage';
import type { World } from '../sim/world';

const SIDE = 96;
// A smoothly weighted census in slab coordinates. The four accumulators
// store the sum of the lineage colors and local population density.
export class Territory {
  private density = new Float32Array(SIDE*SIDE*4);
  private pixels = new Uint8Array(SIDE*SIDE*4);
  readonly texture = new THREE.DataTexture(this.pixels,SIDE,SIDE,THREE.RGBAFormat);
  private tick = -1;
  private clade = -1;
  constructor() {
    this.texture.minFilter=this.texture.magFilter=THREE.LinearFilter;
    this.texture.needsUpdate=true;
  }
  invalidate() { this.tick=-1; }
  survey(w: World, focus: number, exact=false) {
    if (this.clade===focus && (this.tick===w.tick ||
        !exact && Math.floor(this.tick/12)===Math.floor(w.tick/12))) return;
    this.tick=w.tick;
    this.clade=focus;
    const d = this.density, a = w.organisms;
    d.fill(0);
    for (let i=0;i<w.count;i++) {
      const c = a.cladeId[i];
      if (focus && focus!==c) continue;
      const rgb = w.clades[c-1].color;
      const r = rgb>>16, g = (rgb>>8)&255, b = rgb&255;
      const x = a.x[i]*SIDE/DOMAIN-0.5, y = a.y[i]*SIDE/DOMAIN-0.5;
      const radius = 3.8+1.4*w.senses.radius[i];
      const x0 = Math.max(0,Math.ceil(x-radius)), x1 = Math.min(SIDE-1,x+radius);
      const y0 = Math.max(0,Math.ceil(y-radius)), y1 = Math.min(SIDE-1,y+radius);
      for (let v=y0;v<=y1;v++) for (let u=x0;u<=x1;u++) {
        const weight = 1-((x-u)*(x-u)+(y-v)*(y-v))/(radius*radius);
        if (weight<=0) continue;
        const amount = weight*weight*weight, j = (v*SIDE+u)*4;
        d[j]+=amount*r; d[j+1]+=amount*g; d[j+2]+=amount*b; d[j+3]+=amount;
      }
    }
    for (let j=0;j<d.length;j+=4) {
      const n = d[j+3], k = n>0 ? 1/n : 0;
      this.pixels[j]=Math.round(d[j]*k); this.pixels[j+1]=Math.round(d[j+1]*k); this.pixels[j+2]=Math.round(d[j+2]*k);
      this.pixels[j+3]=Math.round(255*n/(n+(focus ? 0.56 : 2.12)));
    }
    this.texture.needsUpdate=true;
  }
}
