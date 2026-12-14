import * as THREE from 'three';
import { lenses, type Lens, type Viewpoint } from '../config';
import { screenPosition, SensoryArc, sightline, slotFor, specimen } from './inspection';
import { Migration } from './migration';
import { Territory } from './territory';
import type { World } from '../sim/world';
import { clamp, DOMAIN, Form, HZ, smooth } from '../sim/storage';
import { Edit, riftVents, SEAM, VENT_SITES } from '../sim/fields';
import { Plumes, marineSnow, Scattering } from './atmosphere';
import { School } from './fauna/school';
import { Bed } from './bed';
import { DiveCamera, SCALE } from './camera';
import { geology, type Mouth } from './towers';
import { WhaleFalls } from './falls';
import { lithology } from './textures';
import screen from './shaders/screen.vert.glsl?raw';
import abyss from './shaders/abyss.frag.glsl?raw';
import finish from './shaders/finish.frag.glsl?raw';
import depth from './shaders/depth.glsl?raw';
import diagnostics from './shaders/diagnostics.glsl?raw';
import lighting from './shaders/lighting.glsl?raw';
import vertex from './shaders/rock.vert.glsl?raw';
import rock from './shaders/rock.frag.glsl?raw';

export type Uniforms = Record<string, THREE.IUniform>;
function vector() { return new THREE.Vector4(); }

function quad(fragment: string, uniforms: Uniforms) {
  const mat = new THREE.ShaderMaterial({vertexShader:screen,fragmentShader:fragment,
    uniforms,depthTest:false,depthWrite:false});
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2,2), mat);
  mesh.frustumCulled = false;
  return mesh;
}

function makeTarget(size: number, samples = 0) {
  const depthTexture = new THREE.DepthTexture(size,size,THREE.UnsignedIntType);
  // Shadow color is never read. With R8 attachments, three 2048² depth
  // passes use less storage than two depth passes backed by RGBA8.
  const format = samples ? THREE.RGBAFormat : THREE.RedFormat;
  return new THREE.WebGLRenderTarget(size,size,{depthTexture,samples,format});
}

const CHIMNEYS = 2;

export class Observatory {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: DiveCamera;
  readonly atmosphere = new THREE.Scene();
  readonly scattering: Scattering;
  readonly plumes: Plumes;
  readonly worldScene = new THREE.Scene();
  readonly formation = new THREE.Group();
  readonly uniforms: Uniforms;
  readonly bed: Bed;
  readonly school: School;
  readonly liveShadow = makeTarget(2048);
  readonly rockShadow = makeTarget(2048);
  private readonly terrainShadow = makeTarget(2048);
  readonly beauty = makeTarget(1,4);
  readonly sun = new THREE.OrthographicCamera(-96,96,96,-96,1,312);
  readonly resolve: THREE.Mesh;
  readonly territory = new Territory();
  readonly migration: Migration;
  readonly arc: SensoryArc;
  selected = 0;
  following = false;
  private trackedTick = -1;
  chrome = true;
  lens: Lens = 'optical';
  highlight = 0;
  private readonly falls:WhaleFalls;
  private readonly cones:{site:number; x:number; y:number; z:number; mx:number; my:number; mouth:Mouth; mesh:THREE.Mesh}[]=[];
  private bedRevision=-1;
  private lastField = -1;
  private terrainDirty = true;
  // A growing chimney changes its shadow every tick for 17 seconds.
  // Keep the compiled depth pass alive throughout the eruption.
  private readonly rockDepth = new THREE.MeshDepthMaterial({side:THREE.DoubleSide,colorWrite:false});

  constructor(readonly canvas: HTMLCanvasElement, readonly world: World, initial: Viewpoint) {
    const renderer = this.renderer = new THREE.WebGLRenderer({canvas,alpha:false,antialias:false,powerPreference:'high-performance'});
    renderer.info.autoReset = false;
    renderer.autoClear = false;
    const bed = this.bed = new Bed(world);
    // Start movable cones at their geological datum, even on reload.
    const vents=riftVents();
    const rocks = geology({...world,vents},bed);
    bed.addScree(rocks.stones);
    for (const tower of rocks.towers) bed.addCollar(tower,vents[tower.site]);
    const dive = this.camera = new DiveCamera(canvas, bed, rocks.mouths, initial);
    this.formation.scale.copy(SCALE);
    this.worldScene.add(this.formation);
    const target = new THREE.Vector3(60,60,0).multiply(SCALE);
    this.sun.position.copy(new THREE.Vector3(-0.697,-0.248,0.673).multiplyScalar(150)).add(target);
    this.sun.up.set(0,0,1);
    this.sun.lookAt(target);
    this.sun.updateMatrixWorld();
    const sun = new THREE.Matrix4().multiplyMatrices(this.sun.projectionMatrix,this.sun.matrixWorldInverse);
    const base = Array.from({length:VENT_SITES}, vector), mouths = Array.from({length:VENT_SITES},vector);
    rocks.mouths.forEach(m=>{
      const i = m.site;
      const v = m.vent;
      base[i].set(v.x,v.y,bed.at(v.x,v.y)+3.3,v.intensity);
      mouths[i].set(m.x,m.y,m.z+0.6,v.intensity);
    });
    const fissure = world.vents[SEAM];
    this.uniforms = {
      uLens:{value:1},uHighlight:{value:0},uTerritory:{value:this.territory.texture},
      uTime: { value:0 }, uAspect:{value:1}, uRange:{value:1},uResolution:{value:new THREE.Vector2()},
      uScan:{value:0},
      uExperiments:{value:bed.experiments},uEdited:{value:false},
      uStone:{value:lithology()}, uSurface:{value:bed.surface}, uBiomass:{value:bed.biomass},
      uLiveShadow:{value:this.liveShadow.depthTexture},
      uShadow:{value:this.rockShadow.depthTexture},uSun:{value:sun},
      uBase:{value:base}, uMouth:{value:mouths}, uGrowth:{value:new Float32Array(VENT_SITES)},
      uSeam:{value:new THREE.Vector4(fissure.x,fissure.y,bed.at(fissure.x,fissure.y)+6,fissure.intensity)},
      uColor:{value:this.beauty.texture}, uDepth:{value:this.beauty.depthTexture},
      uClip:{value:new THREE.Vector2()}, uFocal:{value:1},
    };
    const rockMesh = (name: string, geometry: THREE.BufferGeometry) => {
      const material = new THREE.ShaderMaterial({
        uniforms: this.uniforms, defines:{[name]:1}, vertexShader:vertex,fragmentShader:diagnostics+lighting+rock,
      });
      const mesh = new THREE.Mesh(geometry,material);
      mesh.name = name;
      this.formation.add(mesh);
      return mesh;
    };
    rockMesh('FLOOR',bed.geometry);
    rockMesh('WALL',bed.wall);
    for (const {site,z,cone,talus} of rocks.towers) {
      const {x,y}=vents[site], mouth=rocks.mouths.find(m=>m.site===site)!;
      const origin={site,x,y,z,mx:mouth.x-x,my:mouth.y-y,mouth};
      this.cones.push({...origin,mesh:rockMesh('TOWER',cone)});
      if (talus) this.cones.push({...origin,mesh:rockMesh('STONE',talus)});
    }
    for (const {mesh} of this.cones) mesh.layers.set(CHIMNEYS);
    dive.camera.layers.enable(CHIMNEYS);
    rockMesh('STONE',rocks.stones);
    this.falls=new WhaleFalls(bed,new THREE.ShaderMaterial({
      uniforms:this.uniforms,defines:{BONE:1},vertexShader:vertex,fragmentShader:diagnostics+lighting+rock,
      side:THREE.DoubleSide,
    }));
    this.formation.add(this.falls);
    dive.syncVents(world.vents);
    this.school = new School(this.uniforms,bed);
    this.migration = new Migration(bed,this.uniforms);
    this.arc = new SensoryArc(bed);
    this.worldScene.add(this.school,this.migration,this.arc);
    this.plumes = new Plumes(this.uniforms, world);
    this.scattering = new Scattering(this.uniforms, bed);
    this.atmosphere.add(this.plumes,this.scattering,marineSnow(this.uniforms));
    this.resolve = quad(depth+finish,this.uniforms);
    // Every render() resolves the entire multisample color and depth pair.
    // Draw the abyss in the same pass as the ridge, outside the sun layer.
    const backdrop = quad(abyss,this.uniforms);
    backdrop.layers.set(1);
    dive.camera.layers.enable(1);
    backdrop.renderOrder=-1;
    this.worldScene.add(backdrop);
    canvas.addEventListener('webglcontextrestored', () => { this.terrainDirty = true; });
    this.resize();
    dive.update(0);
  }

  edited(terrain=false) {
    this.lastField=-1;
    this.trackedTick=-1;
    this.territory.invalidate();
    if (terrain) this.bed.invalidate();
  }
  restored() {
    this.edited(true);
    this.migration.reset();
    this.migration.expose(this.world);
    this.camera.syncVents(this.world.vents);
  }
  projectBed(x:number,y:number,z=this.bed.at(x,y)) {
    const p=new THREE.Vector3(x,y,z).multiply(SCALE).project(this.camera.camera);
    const bounds=this.canvas.getBoundingClientRect();
    return {x:bounds.left+(p.x+1)*bounds.width/2,y:bounds.top+(1-p.y)*bounds.height/2};
  }

  // March in unscaled slab coordinates, then refine the first visible
  // surface intersection. A sculpt stroke uses the pre-stroke surface.
  ground(clientX:number,clientY:number,vent=false,height?:Float32Array<ArrayBuffer>) {
    const rect=this.canvas.getBoundingClientRect();
    const point=new THREE.Vector2(2*(clientX-rect.left)/rect.width-1,1-2*(clientY-rect.top)/rect.height);
    const caster=new THREE.Raycaster();
    caster.setFromCamera(point,this.camera.camera);
    const o=caster.ray.origin.divide(SCALE),d=caster.ray.direction.divide(SCALE).normalize();
    if (vent) {
      let best=Infinity, hit;
      for (const v of this.world.vents) {
        if (!v.growth && !v.intensity) continue;
        const z=this.bed.at(v.x,v.y), a=this.projectBed(v.x,v.y,z),b=this.projectBed(v.x,v.y,z+v.height*v.growth);
        const dx=b.x-a.x,dy=b.y-a.y;
        const r=clamp(((clientX-a.x)*dx+(clientY-a.y)*dy)/(dx*dx+dy*dy||1));
        const dist=Math.hypot(clientX-a.x-dx*r,clientY-a.y-dy*r);
        const edge=this.projectBed(v.x+1.6*v.radius,v.y,z);
        if (dist<Math.max(10,Math.hypot(edge.x-a.x,edge.y-a.y)) && dist<best) {
          best=dist; hit={x:v.x,y:v.y};
        }
      }
      if (hit) return hit;
    }
    let enter=0,exit=Infinity;
    for (const axis of ['x','y','z'] as const) {
      const lo=axis==='z' ? -16.8 : 0,hi=axis==='z' ? 42 : DOMAIN;
      if (Math.abs(d[axis])<1e-10) {
        if (o[axis]<lo || o[axis]>hi) return;
        continue;
      }
      const a=(lo-o[axis])/d[axis],b=(hi-o[axis])/d[axis];
      enter=Math.max(enter,Math.min(a,b));
      exit=Math.min(exit,Math.max(a,b));
    }
    const above=(t:number)=>o.z+d.z*t>this.bed.at(o.x+d.x*t,o.y+d.y*t,height);
    if (enter>=exit || !above(enter)) return;
    for (let t=enter+0.16;t<=exit+0.16;t+=0.16) {
      if (above(Math.min(t,exit))) continue;
      let lo=t-0.16,hi=Math.min(t,exit);
      for (let pass=0;pass<10;pass++) {
        const mid=(lo+hi)/2;
        if (above(mid)) lo=mid; else hi=mid;
      }
      return {x:clamp(o.x+d.x*hi,0,DOMAIN),y:clamp(o.y+d.y*hi,0,DOMAIN)};
    }
  }

  project(id: number) {
    const slot=slotFor(this.world,id);
    if (slot<0) return null;
    return screenPosition(this.world,this.bed,this.camera.camera,slot,this.canvas.clientWidth,this.canvas.clientHeight);
  }
  pick(event: PointerEvent) {
    const rect=this.canvas.getBoundingClientRect();
    return this.school.pick(this.renderer,this.camera.camera,event.clientX-rect.left,event.clientY-rect.top,
      event.pointerType==='touch' ? 22 : 11);
  }
  inspect(id: number, instant=false) {
    const slot=slotFor(this.world,id);
    if (slot<0) return false;
    this.selected=id;
    this.highlight=0;
    this.following=true;
    const {x,y,z,radius,form}=specimen(this.world,this.bed,slot);
    const pelagic=form===Form.Medusa || form===Form.Stalker;
    const span=Math.max(4.4,Math.min(31,5.25*radius+(pelagic ? 3.2 : 2.6)));
    const {yaw,pitch}=sightline(this.world,this.bed,slot,this.camera.pose.yaw,span,
      pelagic ? 26 : form===Form.Tube ? 30 : 43);
    this.camera.focus(x,y,z,span,pitch,yaw,instant);
    this.trackedTick=this.world.tick;
    return true;
  }
  release() {
    this.selected=this.highlight=0;
    this.following=false;
    this.camera.unlock();
  }
  follow() {
    // Keep a paused link's exact in-flight framing until the animal moves.
    if (!this.selected || !this.following || this.trackedTick===this.world.tick) return;
    this.trackedTick=this.world.tick;
    const slot=slotFor(this.world,this.selected);
    if (slot<0) return;
    const {x,y,z}=specimen(this.world,this.bed,slot);
    this.camera.track(x,y,z);
  }
  resize() {
    const width = Math.max(1,this.canvas.clientWidth), height = Math.max(1,this.canvas.clientHeight);
    const scale = Math.min(window.devicePixelRatio, 1.65, Math.sqrt(2360000/(width*height)));
    const w = Math.round(width*scale), h = Math.round(height*scale);
    this.renderer.setSize(w,h,false);
    this.beauty.setSize(w,h);
    this.uniforms.uAspect.value = w/h;
    this.uniforms.uResolution.value.set(w,h);
    this.camera.resize(width,height);
  }
  draw(alpha = 0, w = this.world, scanning = false) {
    const { renderer, camera:dive, uniforms:u } = this;
    const camera = dive.camera;
    u.uLens.value = lenses.indexOf(this.lens)+1;
    u.uHighlight.value=this.highlight;
    if (this.lens==='clades' || this.highlight) this.territory.survey(w,this.highlight,alpha<0);
    renderer.info.reset();
    this.bed.syncCollars(w);
    if (this.bedRevision!==this.bed.revision) {
      this.terrainDirty=true;
      this.bedRevision=this.bed.revision;
    }
    if (this.falls.update(w)) this.terrainDirty=true;
    let shadowDirty=this.terrainDirty;
    u.uEdited.value=!!(w.edits & (Edit.Metals|Edit.Current) || w.falls.length);
    for (const part of this.cones) {
      const {site,mesh,z,mouth}=part,v=w.vents[site],scale=v.growth;
      const base=this.bed.at(v.x,v.y);
      const dx=v.x-part.x,dy=v.y-part.y,dz=base-z*scale;
      if (mesh.scale.z!==scale || mesh.position.x!==dx || mesh.position.y!==dy || mesh.position.z!==dz) {
        mesh.position.set(dx,dy,dz);
        mesh.scale.z=scale;
        const casts=scale>0.006;
        shadowDirty ||= casts || mesh.visible;
        mesh.visible=casts;
      }
      mouth.x=v.x+part.mx; mouth.y=v.y+part.my; mouth.z=base+v.height;
      u.uBase.value[site].set(v.x,v.y,base+3.3,v.intensity);
      u.uMouth.value[site].set(mouth.x,mouth.y,base+v.height*scale+0.6,v.intensity);
      u.uGrowth.value[site] = scale;
    }
    const seam=w.vents[SEAM];
    u.uSeam.value.set(seam.x,seam.y,this.bed.at(seam.x,seam.y)+6,seam.intensity);
    if (shadowDirty) {
      this.migration.visible=this.arc.visible=this.school.visible=false;
      this.worldScene.overrideMaterial = this.rockDepth;
      // Restore the fixed floor depth before adding the towers. This is
      // exact even when a growing chimney shrinks during a backward drag.
      if (this.terrainDirty) {
        renderer.setRenderTarget(this.terrainShadow);
        renderer.clearDepth();
        renderer.render(this.worldScene,this.sun);
        renderer.initRenderTarget(this.rockShadow);
        this.terrainDirty=false;
      }
      renderer.copyTextureToTexture(this.terrainShadow.depthTexture!,this.rockShadow.depthTexture!);
      this.sun.layers.set(CHIMNEYS);
      renderer.setRenderTarget(this.rockShadow);
      renderer.render(this.worldScene,this.sun);
      this.sun.layers.set(0);
      this.worldScene.overrideMaterial = null;
      this.school.visible = true;
    }
    // Pause and capture always resolve the exact census, even between
    // regular texture uploads or after restore and step in one task.
    if (this.lastField!==w.tick && (alpha<0 || (this.lastField>>2)!==(w.tick>>2))) {
      this.bed.feed(w);
      this.lastField = w.tick;
    }
    u.uTime.value = Math.max(0,w.tick+(alpha<0 ? 0 : alpha-1))/HZ;
    u.uRange.value = dive.range;
    u.uScan.value = scanning && w!==this.world ? smooth(74,180,dive.range) : 0;
    u.uClip.value.set(camera.near,camera.far);
    u.uFocal.value = this.beauty.height*0.5 * camera.projectionMatrix.elements[5];
    const focus=this.chrome && this.lens==='clades' ? this.selected : 0;
    this.school.update(w,alpha,camera,u.uFocal.value,this.highlight,focus);
    renderer.setRenderTarget(this.liveShadow);
    renderer.clearDepth();
    renderer.render(this.school.casters,this.sun);
    this.migration.visible=w===this.world && this.lens==='migration';
    if (this.migration.visible) this.migration.trace(w);
    this.arc.track(w,this.chrome ? slotFor(w,this.selected) : -1);
    renderer.setRenderTarget(this.beauty);
    renderer.clear();
    renderer.render(this.worldScene,camera);
    renderer.setRenderTarget(null);
    renderer.render(this.resolve,camera);
    this.plumes.update(camera,w);
    this.scattering.update(w);
    renderer.render(this.atmosphere,camera);
  }
}
