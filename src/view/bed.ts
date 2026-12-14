import * as THREE from 'three';
import { hash, noise, riftHeight, seamWidth, seamX, trenchY } from '../sim/geology';
import { Edit, sample } from '../sim/fields';
import { clamp, DOMAIN, smooth, TAU } from '../sim/storage';
import type { World } from '../sim/world';
import { Loft } from './mesh';

const CELLS = 488;
const ROW = CELLS+1;
const DX = DOMAIN / CELLS;
const BOTTOM = -16.8;

function basalt(x: number, y: number) {
  // Displaced joints subdivide the bed into battered columnar blocks.
  const n = noise(x*0.37, y*0.37);
  const r = noise(x*1.6, y*1.6);
  // Rotate the joint set 32 degrees relative to the saw cut. The large
  // folds and the small chips use different displacement fields.
  const u = x + 6.2*(noise(x*0.068,y*0.081)-0.5) + 1.13*n + 0.33*r;
  const v = y + 5.9*(noise(y*0.062,7+x*0.091)-0.5) + 1.26*noise(x*0.28,3+y*0.22) - 0.27*r;
  const qx = (u*0.84805 - v*0.52992)*0.069;
  const qy = (u*0.52992 + v*0.84805)*0.097;
  const ix = Math.floor(qx), iy = Math.floor(qy);
  let f1 = 5, f2 = 5, slab = 0;
  for (let j = iy-1; j <= iy+1; j++) {
    for (let i = ix-1; i <= ix+1; i++) {
      const a = i+0.1+0.8*hash(i,j)-qx, b = j+0.1+0.8*hash(j+39,i)-qy;
      const d = a*a + b*b;
      if (d < f1) { f2 = f1; f1 = d; slab = hash(i-3,j-9); }
      else if (d < f2) f2 = d;
    }
  }
  const joint = Math.sqrt(f2)-Math.sqrt(f1);
  const cut = 1-smooth(0.006, 0.066, joint);
  const fault = Math.abs(u*0.58 + v*0.816 - 67 + 1.5*(n-0.5));
  const rupture = (1-smooth(0.11,1.15,fault))*(0.34+1.97*noise(5+x*0.065,y*0.034));
  return (slab-0.5) * 1.09 + (n-0.5)*0.18 + (r-0.5)*0.17 - rupture
    - cut*(0.64+1.54*n) - 0.13*(1-smooth(0.02,0.16,joint));
}

export class Bed {
  readonly height = new Float32Array(ROW * ROW);
  private footing: Float32Array = this.height;
  private raw:Float32Array;
  private top!:Float32Array;
  private originalNormals:Float32Array;
  private delta=new Float32Array(ROW*ROW);
  private last:Float32Array;
  private plane?:Float32Array|null;
  private edges:Float32Array;
  private rubble!:THREE.BufferGeometry;
  private stoneZ!:Float32Array;
  revision=0;
  private experimentPixels:Uint8Array;
  readonly experiments:THREE.DataTexture;
  private collars=new Map<number,{
    x:number; y:number; z:number; dx:number; dy:number; cells:Uint32Array; peaks:Float32Array; growth:number;
  }>();
  readonly geometry: THREE.BufferGeometry;
  readonly surface: THREE.DataTexture;
  readonly biomass: THREE.DataTexture;
  readonly wall: THREE.BufferGeometry;
  private readonly glide = new Float32Array((DOMAIN+1)**2);
  private readonly bioPixels: Uint8Array;

  constructor(w: World) {
    this.last=new Float32Array(w.size*w.size);
    const geo = new THREE.PlaneGeometry(DOMAIN, DOMAIN, CELLS, CELLS);
    const pos = geo.getAttribute('position');
    const attr = new Float32Array(ROW*ROW*4);
    const pixels = new Uint16Array(ROW*ROW*4);
    for (let j = 0; j < ROW; j++) {
      for (let i = 0; i < ROW; i++) {
        const x = i*DX, y = j*DX, k = i+j*ROW;
        const base = sample(w.fields.height, x, y, w.size)-sample(w.fields.relief,x,y,w.size);
        const bevel = 1 - smooth(0, 0.82, Math.min(x,y,DOMAIN-x,DOMAIN-y));
        const h = base*0.27 + riftHeight(x,y)*0.73 + basalt(x,y) - bevel*0.66;
        this.height[k] = h;
        pos.setXYZ(i+(CELLS-j)*ROW, x, y, h);
      }
    }
    this.buildGlideSurface();
    geo.computeVertexNormals();
    const norm = geo.getAttribute('normal');
    const half = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < ROW; j++) {
      for (let i = 0; i < ROW; i++) {
        const k = i+j*ROW, vertex = i+(CELLS-j)*ROW;
        const x = i*DX, y = j*DX, h = this.height[k];
        let occ = 0;
        // Bent-horizon AO. Crevices retain contact at every camera distance.
        for (let side = 0; side < 8; side++) {
          const a = side*TAU/8;
          const dx = Math.round(Math.cos(a)), dy = Math.round(Math.sin(a));
          let horizon = -0.75;
          for (let r = 1; r <= 24; r *= 2) {
            const p = clamp(i+dx*r,0,CELLS) + ROW*clamp(j+dy*r,0,CELLS);
            const delta = (this.height[p]-h) / (DX*r+0.09);
            horizon = Math.max(horizon, delta);
          }
          occ += clamp(horizon*0.56, -0.35, 1);
        }
        const ao = clamp(1.03 - occ*0.099, 0.19, 1.08);
        const seam = Math.abs(x-seamX(y)) / Math.max(0.1,seamWidth(y));
        const heat = (1 - smooth(0.45,1.62,seam)) * (1-smooth(15,26,y));
        const cut = 1-smooth(0, 3, Math.abs(y-trenchY(x)));
        attr[vertex*4] = ao;
        attr[vertex*4+1] = heat;
        attr[vertex*4+2] = cut;
        attr[vertex*4+3] = 0;
        pixels[k*4] = half(h);
        pixels[k*4+1] = half(norm.getX(vertex));
        pixels[k*4+2] = half(norm.getY(vertex));
        pixels[k*4+3] = half(ao);
      }
    }
    geo.setAttribute('detail', new THREE.BufferAttribute(attr,4));
    this.geometry = geo;
    this.raw=this.height.slice();
    this.originalNormals=new Float32Array(norm.array);
    this.surface = new THREE.DataTexture(pixels,ROW,ROW,THREE.RGBAFormat,THREE.HalfFloatType);
    this.surface.minFilter = this.surface.magFilter = THREE.LinearFilter;
    this.surface.needsUpdate = true;
    this.bioPixels = new Uint8Array(w.size*w.size*4);
    this.biomass = new THREE.DataTexture(this.bioPixels, w.size, w.size, THREE.RGBAFormat);
    this.biomass.minFilter = this.biomass.magFilter = THREE.LinearFilter;
    this.experimentPixels=new Uint8Array(this.bioPixels.length);
    this.experiments=new THREE.DataTexture(this.experimentPixels,w.size,w.size,THREE.RGBAFormat);
    this.experiments.minFilter=this.experiments.magFilter=THREE.LinearFilter;
    this.experiments.needsUpdate=true;
    this.feed(w);
    this.wall = buildWalls(this);
    this.edges=new Float32Array(this.wall.getAttribute('position').array);
  }

  // Swimming animals follow the broad relief, not every individual basalt
  // joint. Propagate the local peaks in two separable sweeps, limiting the
  // grade to 0.31 per axis. The result is continuous even over a deep crack.
  private buildGlideSurface() {
    const n = DOMAIN+1, h = this.glide;
    h.fill(-Infinity);
    for (let j=0; j<ROW; j++) {
      for (let i=0; i<ROW; i++) {
        const cell = Math.round(j*DX)*n + Math.round(i*DX);
        h[cell] = Math.max(h[cell],this.height[j*ROW+i]);
      }
    }
    for (const stride of [1,n]) {
      for (let line=0; line<n; line++) {
        const start = stride===1 ? line*n : line;
        for (let i=1; i<n; i++) {
          const k = start+i*stride;
          h[k] = Math.max(h[k],h[k-stride]-0.31);
        }
        for (let i=n-2; i>=0; i--) {
          const k = start+i*stride;
          h[k] = Math.max(h[k],h[k+stride]-0.31);
        }
      }
    }
  }

  // Rasterize the upper envelope of the loose scree into the fauna contact
  // map. Buried feet and rings behind a boulder otherwise disagree with
  // the terrain used for picking. The immutable basalt relief stays intact.
  private rasterize(geometry: THREE.BufferGeometry, top: Float32Array) {
    const p=geometry.getAttribute('position'), index=geometry.getIndex()!;
    for (let i=0;i<index.count;i+=3) {
      const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2);
      const x=p.getX(a)/DX, y=p.getY(a)/DX, z=p.getZ(a);
      const u=p.getX(b)/DX, v=p.getY(b)/DX, s=p.getX(c)/DX, t=p.getY(c)/DX;
      const det=(u-x)*(t-y)-(s-x)*(v-y);
      if (Math.abs(det)<1e-7) continue;
      const x0=Math.max(0,Math.ceil(Math.min(x,u,s))), x1=Math.min(CELLS,Math.max(x,u,s));
      const y0=Math.max(0,Math.ceil(Math.min(y,v,t))), y1=Math.min(CELLS,Math.max(y,v,t));
      for (let j=y0;j<=y1;j++) for (let k=x0;k<=x1;k++) {
        const l=((k-x)*(t-y)-(j-y)*(s-x))/det, m=((j-y)*(u-x)-(k-x)*(v-y))/det;
        if (l<0 || m<0 || l+m>1) continue;
        const cell=k+ROW*j;
        top[cell]=Math.max(top[cell],z+l*(p.getZ(b)-z)+m*(p.getZ(c)-z));
      }
    }
  }

  addScree(geometry: THREE.BufferGeometry) {
    const top=this.footing=this.height.slice();
    this.rasterize(geometry,top);
    this.top=top.slice();
    this.rubble=geometry;
    this.stoneZ=new Float32Array(geometry.getAttribute('position').array);
    const pixels=this.surface.image.data!;
    for (let i=0;i<top.length;i++) if (top[i]>this.height[i]) pixels[i*4]=THREE.DataUtils.toHalfFloat(top[i]);
    this.surface.needsUpdate=true;
  }

  // A tower's newly accreted rock scales about the same local datum as
  // its mesh. Only the peripheral spurs are walkable. Store their sparse
  // height deltas once so emergence and restore can be applied reversibly.
  addCollar(part: {site:number; z:number; cone:THREE.BufferGeometry; talus?:THREE.BufferGeometry},
            vent: World['vents'][number]) {
    const top=new Float32Array(this.height.length);
    top.fill(-Infinity);
    this.rasterize(part.cone,top);
    if (part.talus) this.rasterize(part.talus,top);
    const cells=[], peaks=[];
    for (let j=0;j<top.length;j++) {
      if (!Number.isFinite(top[j])) continue;
      const dx=(j%ROW)*DX-vent.x, dy=Math.floor(j/ROW)*DX-vent.y;
      if (dx*dx+dy*dy<(1.85*vent.radius)**2) continue;
      cells.push(j); peaks.push(top[j]-part.z);
    }
    this.collars.set(part.site,{x:vent.x,y:vent.y,z:part.z,dx:0,dy:0,
      cells:new Uint32Array(cells),peaks:new Float32Array(peaks),growth:-1});
    this.growCollar(part.site,vent.growth);
  }

  invalidate() { this.plane=undefined; }

  // The floor and its contact texture share a reversible, fine displacement
  // field. Only vertices touching changed simulation cells need new normals.
  // Never add an edit to an already displaced vertex, including during scrub.
  private deform(w:World) {
    const field=w.edits & Edit.Relief ? w.fields.relief : null;
    if (field===this.plane) return false;
    this.plane=field;
    const n=w.size, factor=CELLS/(n-1);
    let left=n, bottom=n, right=-1, top=-1;
    for (let k=0;k<this.last.length;k++) {
      const value=field?.[k]??0;
      if (this.last[k]===value) continue;
      this.last[k]=value;
      const x=k%n,y=Math.floor(k/n);
      left=Math.min(x,left); right=Math.max(x,right);
      bottom=Math.min(y,bottom); top=Math.max(y,top);
    }
    if (right<0) return false;
    const x0=Math.max(0,Math.floor((left-1)*factor)-1), x1=Math.min(CELLS,Math.ceil((right+1)*factor)+1);
    const y0=Math.max(0,Math.floor((bottom-1)*factor)-1), y1=Math.min(CELLS,Math.ceil((top+1)*factor)+1);
    const position=this.geometry.getAttribute('position'), normal=this.geometry.getAttribute('normal');
    const pixels=this.surface.image.data!, half=THREE.DataUtils.toHalfFloat;
    for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
      const k=i+j*ROW,v=i+(CELLS-j)*ROW;
      const d=this.delta[k]=sample(this.last,i*DX,j*DX,n);
      this.height[k]=this.raw[k]+d;
      position.setZ(v,this.height[k]);
      pixels[k*4]=half(this.footing[k]=this.top[k]+d);
    }
    const D=this.delta,N=this.originalNormals;
    for (let j=y0;j<=y1;j++) for (let i=x0;i<=x1;i++) {
      const k=i+j*ROW,v=i+(CELLS-j)*ROW;
      const dx=(D[i<CELLS ? k+1 : k]-D[i ? k-1 : k])/(2*DX);
      const dy=(D[j<CELLS ? k+ROW : k]-D[j ? k-ROW : k])/(2*DX);
      const z=N[v*3+2],x=N[v*3]-z*dx,y=N[v*3+1]-z*dy;
      const length=dx || dy ? Math.sqrt(x*x+y*y+z*z) : 1;
      normal.setXYZ(v,x/length,y/length,z/length);
      pixels[k*4+1]=half(x/length);
      pixels[k*4+2]=half(y/length);
    }
    for (const a of [position,normal] as THREE.BufferAttribute[]) {
      a.addUpdateRange((CELLS-y1)*ROW*3,(y1-y0+1)*ROW*3);
      a.needsUpdate=true;
    }
    if (!x0 || !y0 || x1===CELLS || y1===CELLS) {
      const p=this.wall.getAttribute('position'),t=this.wall.getAttribute('detail');
      for (let k=0;k<p.count;k++) {
        const x=p.getX(k),y=p.getY(k);
        p.setZ(k,this.edges[k*3+2]+t.getX(k)*sample(this.last,x,y,n));
      }
      p.needsUpdate=true;
    }
    const stone=this.rubble.getAttribute('position');
    for (let k=0;k<stone.count;k++) {
      const x=stone.getX(k),y=stone.getY(k);
      if (x<x0*DX || x>x1*DX || y<y0*DX || y>y1*DX) continue;
      stone.setZ(k,this.stoneZ[k*3+2]+sample(this.last,x,y,n));
    }
    stone.needsUpdate=true;
    this.buildGlideSurface();
    this.surface.needsUpdate=true;
    this.revision++;
    return true;
  }
  syncCollars(w: World) {
    const changed=this.deform(w);
    let reset=changed;
    for (const [site,c] of this.collars) {
      const v=w.vents[site];
      if (c.dx!==Math.round((v.x-c.x)/DX) || c.dy!==Math.round((v.y-c.y)/DX)) reset=true;
    }
    if (reset) {
      const pixels=this.surface.image.data!;
      for (const [site,c] of this.collars) {
        for (const j of c.cells) {
          const k=j+c.dx+c.dy*ROW;
          if (k>=0 && k<this.footing.length)
            pixels[k*4]=THREE.DataUtils.toHalfFloat(this.footing[k]=this.top[k]+this.delta[k]);
        }
        const v=w.vents[site];
        c.dx=Math.round((v.x-c.x)/DX); c.dy=Math.round((v.y-c.y)/DX);
        c.z=this.at(v.x,v.y);
        c.growth=-1;
      }
      this.surface.needsUpdate=true;
    }
    for (let site=0;site<w.vents.length;site++) this.growCollar(site,w.vents[site].growth);
    return changed;
  }
  growCollar(site:number,growth:number) {
    const c=this.collars.get(site);
    if (!c || growth===c.growth) return;
    c.growth=growth;
    const pixels=this.surface.image.data!;
    for (let i=0;i<c.cells.length;i++) {
      const j=c.cells[i], x=j%ROW+c.dx,k=j+c.dx+c.dy*ROW;
      if (x<0 || x>CELLS || k<0 || k>=this.footing.length) continue;
      const base=this.top[k]+this.delta[k];
      const h=growth>0.006 ? Math.max(base,c.z+c.peaks[i]*growth) : base;
      this.footing[k]=h;
      const height=THREE.DataUtils.toHalfFloat(h);
      if (pixels[k*4]!==height) {
        pixels[k*4]=height;
        this.surface.needsUpdate=true;
      }
    }
  }

  // The visible plane is split from the lower left to the upper right.
  // Bilinear sampling can bury a small carapace beneath either triangle
  // near a steep fracture, even when the center of the cell looks level.
  supportAt(x: number, y: number) {
    const gx=clamp(x/DOMAIN)*CELLS, gy=clamp(y/DOMAIN)*CELLS;
    const ix=Math.min(CELLS-1,gx|0), iy=Math.min(CELLS-1,gy|0);
    const i=ix+ROW*iy, u=gx-ix, v=gy-iy, h=this.footing;
    return u>=v
      ? h[i]*(1-u)+h[i+1]*(u-v)+h[i+ROW+1]*v
      : h[i]*(1-v)+h[i+ROW]*(v-u)+h[i+ROW+1]*u;
  }

  // One rigid plane per crawling animal, shared by its reticle, articulated
  // mesh and ID pass. Sample under the legs and bound their reach over gaps.
  stanceAt(x: number, y: number, angle: number, k: number, tilt?: Float32Array, offset=0) {
    const co=Math.cos(angle), si=Math.sin(angle), fore=0.58*k, side=0.26*k;
    const head=this.supportAt(x+fore*co,y+fore*si), tail=this.supportAt(x-fore*co,y-fore*si);
    const left=this.supportAt(x-side*si,y+side*co), right=this.supportAt(x+side*si,y-side*co);
    const base=this.supportAt(x,y);
    if (tilt) {
      tilt[offset]=clamp((head-tail)/(2*fore),-1.7,1.7);
      tilt[offset+1]=clamp((left-right)/(2*side),-1.7,1.7);
    }
    const contact=Math.max(base,(head+tail)*0.5,(left+right)*0.5);
    return base+Math.min(contact-base,0.64*k)+0.019;
  }
  glideAt(x: number, y: number) { return sample(this.glide,x,y,DOMAIN+1); }

  feed(w: World) {
    const {matBiomass,temperature,sulfide} = w.fields;
    const data = this.bioPixels;
    for (let i=0;i<matBiomass.length;i++) {
      const m = matBiomass[i], t = temperature[i], s = sulfide[i];
      const growth = smooth(0.024,0.23,s)*(1-smooth(54,84,t))*(0.19+m)*(1-m);
      data[i*4] = 255*m;
      data[i*4+1] = Math.round(255*clamp((t-2)/110));
      data[i*4+2] = Math.round(255*clamp(s*0.59));
      data[i*4+3] = Math.round(255*clamp(growth*2.82));
    }
    this.biomass.needsUpdate = true;
    if (w.edits & (Edit.Current|Edit.Metals) || w.falls.length) {
      const p=this.experimentPixels,f=w.fields;
      for (let i=0;i<f.metals.length;i++) {
        p[i*4]=w.edits & Edit.Metals ? Math.round(f.metals[i]*255) : 0;
        p[i*4+1]=w.edits & Edit.Current ? Math.round(127.5+42*f.flowX[i]) : 128;
        p[i*4+2]=w.edits & Edit.Current ? Math.round(127.5+42*f.flowY[i]) : 128;
        p[i*4+3]=w.falls.length ? Math.round(255*clamp(f.detritus[i]*0.9)) : 0;
      }
      this.experiments.needsUpdate=true;
    }
  }
  at(x:number,y:number,height=this.height) { return sample(height,x,y,ROW); }
}

function buildWalls(bed: Bed) {
  const mesh = new Loft();
  const edge = CELLS*4;
  const bands = 52;
  for (let k = 0; k <= bands; k++) {
    const t = k/bands;
    for (let i = 0; i < edge; i++) {
      const face = Math.floor(i/CELLS), along = i % CELLS * DX;
      const x = face === 0 ? along : face === 1 ? DOMAIN : face === 2 ? DOMAIN-along : 0;
      const y = face === 0 ? 0 : face === 1 ? along : face === 2 ? DOMAIN : DOMAIN-along;
      const h = bed.at(x,y);
      const z = BOTTOM*(1-t)+h*t;
      const band = noise(x*0.075+y*0.075, z*0.89);
      const relief = (noise(x*0.54+y*0.54, z*1.4)*0.218 + band*0.15 + smooth(0.35,0.44,band)*0.099)
        * smooth(0,0.09,1-t)*smooth(0,0.09,t);
      const bevel = -0.68*(1-smooth(0,0.05,t));
      const sx = x === 0 ? -1 : x === DOMAIN ? 1 : 0, sy = y === 0 ? -1 : y === DOMAIN ? 1 : 0;
      mesh.vertex(x+sx*(relief+bevel), y+sy*(relief+bevel), z, t, along, face, band);
    }
    if (k > 0) mesh.join((k-1)*edge,edge);
  }
  const center = mesh.count;
  mesh.vertex(60,60,BOTTOM);
  for (let i = 0; i < edge; i++) mesh.indices.push(i,center,(i+1)%edge);
  return mesh.geometry();
}
