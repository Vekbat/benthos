import * as THREE from 'three';
import { Form, HZ, MAX_ORGANISMS } from '../sim/storage';
import type { World } from '../sim/world';
import type { Bed } from './bed';
import { SCALE } from './camera';
import type { Uniforms } from './observatory';
import vertex from './shaders/trail.vert.glsl?raw';
import fragment from './shaders/trail.frag.glsl?raw';

export const EXPOSURE = 16;
export const CADENCE = 12;
const SAMPLES = EXPOSURE*HZ/CADENCE;
const STRIDE = 8;

// This is an optical exposure. Store measured positions in a rolling ring
// keyed to organism IDs. It is reset, never extrapolated, on discontinuity.
export class Migration extends THREE.Mesh<THREE.InstancedBufferGeometry,THREE.ShaderMaterial> {
  private readonly index = new Map<number,number>();
  private readonly free = new Uint16Array(MAX_ORGANISMS);
  private readonly observed = new Uint32Array(MAX_ORGANISMS);
  private readonly points = new Float32Array(MAX_ORGANISMS*SAMPLES*3);
  private readonly recorded = new Uint8Array(MAX_ORGANISMS);
  private readonly segments = new THREE.InstancedInterleavedBuffer(
    new Float32Array(STRIDE*MAX_ORGANISMS*SAMPLES),STRIDE);
  private slots = 0;
  private head = -1;
  private tick = -1;
  private started = -1;
  private painted = -1;

  get since() {
    return this.started<0 ? undefined : Math.max(this.started,this.tick-(SAMPLES-1)*CADENCE);
  }

  constructor(private bed: Bed, uniforms: Uniforms) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute([0,-1,0,0,1,0,1,-1,0,1,1,0],3));
    g.setIndex([0,2,1,2,3,1]);
    const m = new THREE.ShaderMaterial({
      uniforms,vertexShader:vertex,fragmentShader:fragment,
      transparent:true,depthWrite:false,side:THREE.DoubleSide,
      blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
    });
    m.forceSinglePass = true;
    super(g,m);
    this.scale.copy(SCALE);
    this.frustumCulled=false;
    this.renderOrder=4;
    this.segments.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('origin',new THREE.InterleavedBufferAttribute(this.segments,4,0));
    g.setAttribute('destination',new THREE.InterleavedBufferAttribute(this.segments,4,4));
    this.reset();
  }

  reset() {
    this.head=this.started=this.tick=this.painted=-1;
    this.index.clear();
    this.recorded.fill(0);
    this.slots=MAX_ORGANISMS;
    for (let i=0;i<this.slots;i++) this.free[i]=this.slots-1-i;
    this.geometry.instanceCount=0;
  }

  private altitude(w: World, i: number) {
    const a=w.organisms, x=a.x[i], y=a.y[i], type=w.senses.form[i];
    return type===Form.Stalker || type===Form.Medusa ? this.bed.glideAt(x,y)+a.z[i] :
      this.bed.supportAt(x,y)+0.26+w.senses.radius[i]*0.54;
  }

  expose(w: World) {
    if (this.tick===w.tick) return;
    if (this.started<0) this.started=w.tick;
    // A URL seek or accelerated playback can span several exposures before
    // the next draw. Sample the rock height at the time of each footprint.
    this.bed.syncCollars(w);
    const a=w.organisms;
    this.tick=w.tick;
    this.head=(this.head+1)%SAMPLES;
    this.observed.fill(0);
    for (let i=0;i<w.count;i++) {
      const track=this.index.get(a.id[i]);
      if (track!==undefined) this.observed[track]=1;
    }
    this.index.forEach((track,id)=>{
      if (this.observed[track]) return;
      this.index.delete(id);
      this.recorded[track]=0;
      this.free[this.slots++]=track;
    });
    for (let i=0;i<w.count;i++) {
      if (w.senses.form[i]===Form.Tube) continue;
      const id = a.id[i];
      let track=this.index.get(id);
      if (track===undefined) {
        track=this.free[--this.slots];
        this.index.set(id,track);
      }
      const j = (track*SAMPLES+this.head)*3;
      this.points[j]=a.x[i]; this.points[j+1]=a.y[i]; this.points[j+2]=this.altitude(w,i);
      if (this.recorded[track]<SAMPLES) this.recorded[track]++;
    }
  }

  trace(w: World) {
    if (this.painted===w.tick || this.head<0) return;
    this.painted=w.tick;
    const a=w.organisms, p=this.points, out=this.segments.array;
    let at=0;
    for (let i=0;i<w.count;i++) {
      const track=this.index.get(a.id[i]);
      if (track===undefined) continue;
      let x=a.x[i], y=a.y[i], z=this.altitude(w,i);
      const n=this.recorded[track], type=w.senses.form[i];
      for (let age=0;age<n;age++) {
        const j = (track*SAMPLES+(this.head+SAMPLES-age)%SAMPLES)*3;
        const dx=x-p[j], dy=y-p[j+1], dz=z-p[j+2];
        if (dx*dx+dy*dy+dz*dz>0.0005) {
          out[at++]=p[j]; out[at++]=p[j+1]; out[at++]=p[j+2];
          out[at++]=1-(age+(w.tick-this.tick)/CADENCE)/SAMPLES;
          out[at++]=x; out[at++]=y; out[at++]=z; out[at++]=type;
        }
        x=p[j]; y=p[j+1]; z=p[j+2];
      }
    }
    this.geometry.instanceCount=at/STRIDE;
    this.segments.clearUpdateRanges();
    if (at) this.segments.addUpdateRange(0,at);
    this.segments.needsUpdate=true;
  }
}
