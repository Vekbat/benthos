import * as THREE from 'three';
import { Form, Gene, GENE_COUNT, MAX_ORGANISMS, smooth, TAU } from '../../sim/storage';
import type { World } from '../../sim/world';
import type { Uniforms } from '../observatory';
import type { Bed } from '../bed';
import type { Detail } from './anatomy';
import { shrimp, crab, tube } from './benthic';
import { stalker, medusa } from './pelagic';
import { SCALE } from '../camera';
import lighting from '../shaders/lighting.glsl?raw';
import picking from '../shaders/pick.frag.glsl?raw';
import animalVertex from '../shaders/fauna.vert.glsl?raw';
import animalFragment from '../shaders/fauna.frag.glsl?raw';
import contactVertex from '../shaders/contact.vert.glsl?raw';
import contactFragment from '../shaders/contact.frag.glsl?raw';

const templates = [shrimp, tube, medusa, stalker, crab];
const names = ['SHRIMP','TUBE','MEDUSA','STALKER','CRAB'];
const STRIDE = 20;
const PREV = 5;

export function crawlerScale(form: Form, size: number) {
  return form===Form.Crab ? 0.31+0.87*size : 0.199+1.815*size**1.49;
}

export function visibleSize(w: World, i: number) {
  const a = w.organisms;
  const growth = a.generation[i] ? 0.33+0.67*smooth(0,w.senses.mature[i],a.age[i]) : 1;
  return growth * a.genes[i*GENE_COUNT+Gene.BodyScale];
}

function setInstances(source: THREE.BufferGeometry, data: THREE.InstancedInterleavedBuffer) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(source.index);
  for (const name of ['position','normal','detail']) {
    if (source.hasAttribute(name)) geo.setAttribute(name,source.getAttribute(name));
  }
  ['place','state','genes','niche','tag'].forEach((name,i) =>
    geo.setAttribute(name,new THREE.InterleavedBufferAttribute(data,4,i*4)));
  geo.instanceCount = 0;
  return geo;
}

class Batch {
  readonly records = new Float32Array(STRIDE*MAX_ORGANISMS);
  readonly data = new THREE.InstancedInterleavedBuffer(this.records,STRIDE);
  readonly geometry: THREE.InstancedBufferGeometry;
  private readonly shadow?: THREE.InstancedBufferGeometry;
  private readonly contact?: THREE.InstancedBufferGeometry;
  count = 0;

  constructor(parent: School, species: number, lod: Detail, uniforms: Uniforms) {
    const jelly = species === Form.Medusa;
    const defines = {[names[species]]:1};
    this.data.setUsage(THREE.DynamicDrawUsage);
    this.geometry = setInstances(templates[species](lod),this.data);
    const skin = new THREE.ShaderMaterial({ uniforms,defines,
      vertexShader:animalVertex, fragmentShader:lighting+animalFragment,
      side:THREE.DoubleSide,transparent:jelly,depthWrite:!jelly,alphaToCoverage:!jelly });
    const body = new THREE.Mesh(this.geometry,skin);
    body.name = names[species]+' '+lod;
    body.renderOrder = jelly ? 5 : 1;
    body.frustumCulled = false;
    parent.add(body);
    const token = new THREE.Mesh(this.geometry,new THREE.ShaderMaterial({
      uniforms,defines,vertexShader:animalVertex,fragmentShader:picking,side:THREE.DoubleSide,
    }));
    token.frustumCulled=false;
    parent.tokens.add(token);
    if (!jelly) {
      // A compact silhouette casts a moving shadow even in macro view.
      this.shadow = setInstances(templates[species](0),this.data);
      const caster = new THREE.Mesh(this.shadow,new THREE.ShaderMaterial({
        uniforms,defines,vertexShader:animalVertex,side:THREE.DoubleSide,colorWrite:false,
        fragmentShader:'void main(){gl_FragColor=vec4(0.);}',
      }));
      caster.frustumCulled = false;
      parent.casters.add(caster);
      this.contact = setInstances(new THREE.PlaneGeometry(1,1,4,4),this.data);
      const material = new THREE.ShaderMaterial({ uniforms,defines, vertexShader:contactVertex,
        fragmentShader:contactFragment, transparent:true,depthWrite:false,side:THREE.DoubleSide });
      material.forceSinglePass = true;
      const occlusion = new THREE.Mesh(this.contact,material);
      occlusion.frustumCulled = false;
      occlusion.renderOrder = 2;
      parent.add(occlusion);
    }
  }
  publish() {
    this.geometry.instanceCount = this.count;
    if (this.shadow) this.shadow.instanceCount = this.count;
    if (this.contact) this.contact.instanceCount = this.count;
    if (!this.count) return;
    this.data.clearUpdateRanges();
    this.data.addUpdateRange(0,this.count*STRIDE);
    this.data.needsUpdate = true;
  }
}

function angleLerp(a: number,b: number,t: number) {
  const d = b-a;
  return a+t*(d>Math.PI ? d-TAU : d < -Math.PI ? d+TAU : d);
}

export class School extends THREE.Group {
  readonly casters = new THREE.Group();
  readonly tokens = new THREE.Group();
  private readonly ids = new Uint32Array(MAX_ORGANISMS);
  private readonly sample = new THREE.WebGLRenderTarget(1,1);
  private readonly pointer = new THREE.PerspectiveCamera();
  private readonly pickOrigin = new THREE.Vector2();
  readonly batches: Batch[] = [];
  private previous = new Float32Array(MAX_ORGANISMS*PREV);
  private previousId = new Uint32Array(MAX_ORGANISMS);
  private previousTick = -2;
  private vp = new THREE.Matrix4();
  private point = new THREE.Vector3();
  constructor(uniforms: Uniforms, private readonly bed: Bed) {
    super();
    this.scale.copy(SCALE);
    this.casters.scale.copy(SCALE);
    this.tokens.scale.copy(SCALE);
    uniforms.uPickOrigin={value:this.pickOrigin};
    templates.forEach((_,id)=>{
      for (const lod of [0,1,2] as const) this.batches.push(new Batch(this,id,lod,uniforms));
    });
  }

  // Crop the projection to the pointer footprint. The small ID buffer is
  // rendered and read only on a tap, never in the animation loop.
  pick(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera,
       x: number, y: number, radius: number) {
    const canvas = renderer.domElement;
    const scale = canvas.width/canvas.clientWidth;
    const r = Math.ceil(radius*scale), side=2*r+1;
    const cx=Math.floor(x*scale), cy=canvas.height-1-Math.floor(y*canvas.height/canvas.clientHeight);
    this.pickOrigin.set(cx-r,cy-r);
    this.sample.setSize(side,side);
    this.pointer.copy(camera);
    const crop = new THREE.Matrix4().set(
      canvas.width/side,0,0,(canvas.width-2*cx-1)/side,
      0,canvas.height/side,0,(canvas.height-2*cy-1)/side,
      0,0,1,0, 0,0,0,1);
    this.pointer.projectionMatrix.premultiply(crop);
    const buffer = new Uint8Array(side*side*4);
    renderer.setRenderTarget(this.sample);
    renderer.clear();
    renderer.render(this.tokens,this.pointer);
    renderer.readRenderTargetPixels(this.sample,0,0,side,side,buffer);
    renderer.setRenderTarget(null);
    let best = r*r+1, id = 0;
    for (let j=0;j<side;j++) for (let i=0;i<side;i++) {
      const at = (i+side*j)*4, slot=buffer[at]+256*buffer[at+1];
      if (!slot) continue;
      const d = (i-r)**2+(j-r)**2;
      if (d<best) { best=d; id=this.ids[slot-1]; }
    }
    return id;
  }

  remember(w: World) {
    const a = w.organisms, p = this.previous;
    for (let i=0; i<w.count; i++) {
      const j = PREV*i;
      this.previousId[i] = a.id[i];
      p[j]=a.x[i]; p[j+1]=a.y[i]; p[j+2]=a.z[i]; p[j+3]=a.heading[i]; p[j+4]=a.phase[i];
    }
    this.previousTick = w.tick;
  }

  update(w: World, alpha: number, camera: THREE.Camera, focalPixels: number, highlight: number, selected: number) {
    const a = w.organisms, g = a.genes, p = this.previous;
    const matrix = this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const point = this.point;
    const continuous = this.previousTick === w.tick-1 && alpha >= 0;
    for (const batch of this.batches) batch.count = 0;
    for (let i=0; i<w.count; i++) {
      const j = i*GENE_COUNT, k = i*PREV;
      const type = w.senses.form[i], size = visibleSize(w,i);
      const lerp = continuous && a.id[i]===this.previousId[i];
      const x = lerp ? p[k]+(a.x[i]-p[k])*alpha : a.x[i];
      const y = lerp ? p[k+1]+(a.y[i]-p[k+1])*alpha : a.y[i];
      const height = lerp ? p[k+2]+(a.z[i]-p[k+2])*alpha : a.z[i];
      const pelagic = type === Form.Stalker || type === Form.Medusa;
      const z = pelagic ? height+this.bed.glideAt(x,y) : this.bed.supportAt(x,y);
      point.set(x*SCALE.x,y*SCALE.y,pelagic ? z : z+1.2);
      const pixelScale = focalPixels*(0.49+size)/Math.max(0.5,point.distanceTo(camera.position));
      point.applyMatrix4(matrix);
      // Keep all instances in the buffers, but budget the richest geometry
      // for specimens whose appendages are large enough to resolve.
      const visible = Math.abs(point.x)<1.33 && Math.abs(point.y)<1.48 && point.z < 1;
      const lod = visible && pixelScale>29 ? 2 : visible && pixelScale>11.5 ? 1 : 0;
      const batch = this.batches[type*3+lod], b = batch.count++*STRIDE, out = batch.records;
      out[b]=x; out[b+1]=y; out[b+2]=z;
      out[b+3]=lerp ? angleLerp(p[k+3],a.heading[i],alpha) : a.heading[i];
      out[b+4]=lerp ? angleLerp(p[k+4],a.phase[i],alpha) : a.phase[i];
      out[b+5]=a.energy[i]/w.senses.capacity[i]; out[b+6]=(a.id[i]*0.61803398875)%1; out[b+7]=a.withdrawn[i];
      out[b+8]=size; out[b+9]=g[j+Gene.AspectRatio];
      out[b+10]=g[j+Gene.ArmorPlates]; out[b+11]=g[j+Gene.MouthSpec];
      out[b+12]=a.signal[i]; out[b+13]=g[j+Gene.Camouflage];
      if (type===Form.Shrimp || type===Form.Crab) {
        out[b+2]=this.bed.stanceAt(x,y,out[b+3],crawlerScale(type,size),out,b+14);
      }
      const color = w.clades[a.cladeId[i]-1].color;
      out[b+16]=(color>>16)/255; out[b+17]=((color>>8)&255)/255; out[b+18]=(color&255)/255;
      const marked=highlight===a.cladeId[i] || selected===a.id[i];
      out[b+19]=(i+1)*(marked ? -1 : 1);
      this.ids[i]=a.id[i];
    }
    for (const batch of this.batches) batch.publish();
  }
}
