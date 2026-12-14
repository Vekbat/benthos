import * as THREE from 'three';
import { random, seedState } from '../sim/random';
import type { World } from '../sim/world';
import type { Uniforms } from './observatory';
import { densityVolume } from './textures';
import { SCALE } from './camera';
import diagnostics from './shaders/diagnostics.glsl?raw';
import depth from './shaders/depth.glsl?raw';
import smokeVert from './shaders/plume.vert.glsl?raw';
import smokeFrag from './shaders/plume.frag.glsl?raw';
import snowVert from './shaders/snow.vert.glsl?raw';
import snowFrag from './shaders/snow.frag.glsl?raw';
import scatterVert from './shaders/scatter.vert.glsl?raw';
import scatterFrag from './shaders/scatter.frag.glsl?raw';
import { Edit, sample, SEAM, VENT_SITES } from '../sim/fields';
import { seamX } from '../sim/geology';
import type { Bed } from './bed';

export function marineSnow(uniforms: Uniforms) {
  const n = 5200;
  const grains = new THREE.BufferGeometry();
  const rng = seedState(738);
  const positions = new Float32Array(n*3);
  const variation = new Float32Array(n*4);
  for (let i=0; i<n; i++) {
    positions[i*3] = random(rng)*230-55;
    positions[i*3+1] = random(rng)*210-45;
    positions[i*3+2] = random(rng)*105-15;
    for (let j=0; j<4; j++) variation[i*4+j] = random(rng);
  }
  grains.setAttribute('position',new THREE.BufferAttribute(positions,3));
  grains.setAttribute('variation',new THREE.BufferAttribute(variation,4));
  const mat = new THREE.ShaderMaterial({uniforms,vertexShader:snowVert,fragmentShader:depth+snowFrag,
    depthTest:false,depthWrite:false,transparent:true,blending:THREE.AdditiveBlending});
  const cloud = new THREE.Points(grains,mat);
  cloud.renderOrder = 40;
  cloud.frustumCulled = false;
  cloud.scale.copy(SCALE);
  return cloud;
}

export class Plumes extends THREE.Group {
  private sources: THREE.Mesh<THREE.BoxGeometry,THREE.ShaderMaterial>[] = [];
  constructor(uniforms: Uniforms, w: World) {
    super();
    const texture = densityVolume();
    const geometry = new THREE.BoxGeometry(1,1,1);
    this.scale.copy(SCALE);
    w.vents.forEach((v,i)=>{
      const steam = v.kind === 'fissure';
      const spatial = steam ? uniforms.uSeam.value : uniforms.uMouth.value[i];
      const src = new THREE.Vector4(spatial.x,spatial.y,spatial.z-(steam?3.4:2.4),v.radius);
      const halfBox = steam ? new THREE.Vector3(17,15,17.8) : new THREE.Vector3(25,23,24);
      const mat = new THREE.ShaderMaterial({
        uniforms:{ ...uniforms, uSource:{value:src},uHalfBox:{value:halfBox},uSeed:{value:i*7.65+3.2},
          uDrift:{value:new THREE.Vector2()},uStrength:{value:v.intensity},uSteam:{value:+steam}, uTurbulence:{value:texture} },
        side:THREE.BackSide,vertexShader:smokeVert,fragmentShader:diagnostics+depth+smokeFrag,
        transparent:true,depthTest:false,depthWrite:false,
      });
      const plume = new THREE.Mesh(geometry,mat);
      plume.frustumCulled = false;
      this.sources.push(plume);
      this.add(plume);
    });
  }

  update(camera: THREE.Camera, w: World) {
    const pos = camera.position;
    for (let i=0; i<this.sources.length; i++) {
      const plume = this.sources[i], v = w.vents[i];
      const u = plume.material.uniforms;
      plume.visible = v.intensity > 0;
      u.uStrength.value = v.intensity;
      u.uSteam.value = v.kind==='fissure' ? 1 : 1-v.growth;
      const s = u.uSource.value;
      const source=v.kind==='fissure' ? u.uSeam.value : u.uMouth.value[i];
      s.set(source.x,source.y,source.z-(v.kind==='fissure' ? 3.4 : 2.4),v.radius);
      const drift=u.uDrift.value;
      if (w.edits & Edit.Current) drift.set(sample(w.fields.flowX,v.x,v.y,w.size),sample(w.fields.flowY,v.x,v.y,w.size));
      if (!(w.edits & Edit.Current) || drift.lengthSq()<=0.18) drift.set(0,0);
      plume.renderOrder = -Math.hypot(s.x*SCALE.x-pos.x,s.y*SCALE.y-pos.y,s.z-pos.z);
    }
  }
}

// A thin halo of light scattered by suspended minerals. Occlusion uses the
// resolved opaque depth so a glow cannot show through a ridge or cut wall.
export class Scattering extends THREE.Mesh {
  private colors: THREE.InstancedBufferAttribute;
  private source: THREE.InstancedBufferAttribute;
  private mouths: THREE.Vector4[];
  private weights: [number,number][] = [];
  constructor(uniforms: Uniforms, private bed: Bed) {
    const quad = new THREE.PlaneGeometry();
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(quad.index);
    g.setAttribute('position',quad.getAttribute('position'));
    const m = new THREE.ShaderMaterial({uniforms,vertexShader:scatterVert,fragmentShader:depth+scatterFrag,
      transparent:true,depthTest:false,depthWrite:false,blending:THREE.AdditiveBlending});
    super(g,m);
    this.scale.copy(SCALE);
    this.frustumCulled = false;
    this.renderOrder = 20;
    const spots: number[] = [];
    const add = (x: number,y: number,z: number,r: number,source: number,weight: number) => {
      spots.push(x,y,z,r);
      this.weights.push([source,weight]);
    };
    this.mouths = uniforms.uMouth.value;
    for (let i=0;i<VENT_SITES;i++) {
      if (i===SEAM) continue;
      const p = uniforms.uBase.value[i], t = uniforms.uMouth.value[i];
      add(p.x,p.y,p.z-0.68,18.5,i,0.145);
      add(t.x,t.y,t.z+0.6,8.4,i,0.066);
      add(t.x,t.y,t.z+0.2,4.6,i,0.052);
      for (let k=0;k<3;k++) {
        const a = i*1.182 + k*2.37;
        const x = p.x+6.7*Math.cos(a), y = p.y+6.7*Math.sin(a);
        add(x,y,bed.at(x,y)+1.42,6.3,i,0.092);
      }
    }
    for (let i=0;i<=4;i++) {
      const y = 0.8+i*4.43, x = seamX(y);
      add(x,y,bed.at(x,y)+5.35,7.62,4,0.165);
    }
    this.source = new THREE.InstancedBufferAttribute(new Float32Array(spots),4);
    g.setAttribute('source',this.source);
    this.colors = new THREE.InstancedBufferAttribute(new Float32Array(spots.length),4);
    g.setAttribute('radiance',this.colors);
    g.instanceCount = this.weights.length;
  }

  update(w: World) {
    for (let i=0;i<this.weights.length;i++) {
      const [vent,weight] = this.weights[i], v = w.vents[vent];
      const pulse = 0.96 + 0.05*Math.sin(w.tick*0.043+i*3.1);
      if (vent===SEAM) {
        this.source.setZ(i,this.bed.at(this.source.getX(i),this.source.getY(i))+5.35);
      } else if (i%6===1 || i%6===2) {
        const p=this.mouths[vent];
        this.source.setXYZ(i,p.x,p.y,p.z+(i%6===1 ? 0.6 : 0.2));
      } else {
        const angle=vent*1.182+(i%6-3)*2.37,r=i%6 ? 6.7 : 0;
        const x=v.x+r*Math.cos(angle),y=v.y+r*Math.sin(angle);
        this.source.setXYZ(i,x,y,this.bed.at(x,y)+(r ? 1.42 : 2.62));
      }
      this.colors.setXYZW(i,1,0.444,0.159,pulse*v.intensity*weight);
    }
    this.source.needsUpdate = true;
    this.colors.needsUpdate = true;
  }
}
