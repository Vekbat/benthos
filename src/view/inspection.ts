import * as THREE from 'three';
import { clamp, DOMAIN, Form } from '../sim/storage';
import type { World } from '../sim/world';
import type { Bed } from './bed';
import { SCALE } from './camera';
import { crawlerScale, visibleSize } from './fauna/school';

export function slotFor(w: World, id: number) {
  if (id<=0) return -1;
  const i = w.organisms.id.indexOf(id);
  return i<w.count ? i : -1;
}

export function specimen(w: World, bed: Bed, i: number) {
  const a=w.organisms, form=w.senses.form[i], size=visibleSize(w,i);
  const x=a.x[i], y=a.y[i];
  let z=bed.supportAt(x,y), radius=0.36+size*1.09;
  if (form===Form.Stalker || form===Form.Medusa) {
    z=bed.glideAt(x,y)+a.z[i];
    if (form===Form.Medusa) {
      z+=0.35+0.25*Math.sin(a.phase[i]);
      radius=2.08*(0.21+0.96*size);
    } else radius=6.57*(0.263+0.953*size);
  } else if (form===Form.Tube) {
    radius=2.47*(0.138+size**1.32*1.29);
    z+=radius;
  } else {
    const k=crawlerScale(form,size);
    z=bed.stanceAt(x,y,a.heading[i],k)+(form===Form.Crab ? 0.43 : 0.36)*k;
  }
  return {x,y,z,radius,form};
}

// Choose a sightline into a thicket before starting a dive. Sample the actual
// displaced bed and a conservative tapered envelope for each growing smoker.
// A baffled target is approached from the side, not through a chimney wall.
const rad=Math.PI/180;
export function sightline(w: World, bed: Bed, i: number, yaw: number, span: number, pitch: number) {
  const a=w.organisms, self=specimen(w,bed,i);
  const {x,y,z,form,radius}=self;
  const reach=1.68*span;
  const tubes=[];
  for (let j=0;j<w.count;j++) {
    if (w.senses.form[j]!==Form.Tube || j===i) continue;
    const dx=(a.x[j]-x)*SCALE.x, dy=(a.y[j]-y)*SCALE.y;
    if (dx*dx+dy*dy>196) continue;
    const t=specimen(w,bed,j), heading=a.heading[j], drift=0.14*t.radius;
    if (t.z+t.radius<z) continue;
    tubes.push({x:dx+drift*Math.cos(heading),y:dy+drift*Math.sin(heading),
      height:t.z+0.94*t.radius-z,r:0.11+0.115*t.radius});
  }
  const towers=w.vents.filter(v=>v.kind==='chimney' && v.growth>0.01)
    .map(v=>({...v,base:bed.at(v.x,v.y)}));
  let best=Infinity, turn=0, tilt=pitch;
  for (let k=-12;k<12;k++) {
    const bearing=yaw+k*Math.PI/12;
    const ax=Math.sin(bearing), ay=-Math.cos(bearing);
    let slope=Math.tan(pitch*rad);
    const clearance=Math.min(0.55,radius*0.23);
    for (let d=0.11;d<reach;d+=0.092+0.058*d) {
      const u=x+ax*d/SCALE.x, v=y+ay*d/SCALE.y;
      const top=bed.supportAt(u,v)+clearance;
      slope=Math.max(slope,(top-z)/d);
      for (const m of towers) {
        const r=Math.hypot(m.x-u,m.y-v)/m.radius;
        if (r>3.1) continue;
        const fraction=clamp((3.11-r)/1.78);
        slope=Math.max(slope,(m.base+(m.height+1.35)*m.growth*fraction+clearance-z)/d);
      }
    }
    const elevation=Math.atan(slope)/rad;
    let penalty=0;
    for (const t of tubes) {
      const along=t.x*ax+t.y*ay, cross=Math.abs(t.y*ax-t.x*ay);
      if (along<0.06 || along>reach || t.height+clearance<along*slope || cross>t.r+clearance) continue;
      penalty+=Math.min(1,(t.r+clearance-cross)/(0.12+clearance));
    }
    // Prefer a broadside view of a long swimmer or a fan of articulated legs.
    const alignment=Math.abs(ax*Math.cos(a.heading[i])+ay*Math.sin(a.heading[i]));
    const cost=0.73*Math.abs(k)+0.41*(elevation-pitch)+penalty*10+
      (form===Form.Stalker ? 8 : form===Form.Shrimp ? 2 : 0)*alignment*alignment;
    if (cost<best) { best=cost; turn=bearing; tilt=Math.min(elevation,78); }
  }
  return {yaw:turn,pitch:tilt};
}

export function screenPosition(w: World, bed: Bed, camera: THREE.Camera, i: number, width: number, height: number) {
  const {x,y,z,radius}=specimen(w,bed,i);
  const point=new THREE.Vector3(x,y,z).multiply(SCALE);
  const distance=point.distanceTo(camera.position);
  const scale=height*0.5*camera.projectionMatrix.elements[5]/distance;
  point.project(camera);
  return {x:(point.x+1)*width*0.5,y:(1-point.y)*height*0.5,r:radius*scale,
    onScreen:Math.abs(point.x)<1 && Math.abs(point.y)<1 && Math.abs(point.z)<1};
}

// A terrain-conforming sector shows the extent and bearing of the animal's
// current forward field. Its outer rim is the actual neighborhood radius.
const BANDS = 20, STEPS = 60;
export class SensoryArc extends THREE.Mesh<THREE.PlaneGeometry,THREE.ShaderMaterial> {
  constructor(private bed: Bed) {
    const g = new THREE.PlaneGeometry(1,1,STEPS,BANDS);
    const mat = new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,side:THREE.DoubleSide,
      vertexShader:`varying vec2 polar;
        void main() {
          polar = uv;
          gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`varying vec2 polar;
        void main() {
          float d = 1.-polar.y;
          float side = abs(polar.x-0.5)*2.;
          float edge = 1.-smoothstep(0.18,1.78,polar.y/max(fwidth(d),0.0001));
          float fade = smoothstep(0.,0.38,d);
          float radial = 1.-smoothstep(0.28,1.4,(1.-side)/max(0.0001,fwidth(side)));
          float ticks = step(0.87,fract(23.*polar.x+0.44))*smoothstep(0.947,0.967,d);
          float band = 1.-smoothstep(0.1,0.16,polar.y);
          vec3 ink = mix(vec3(0.28,0.786,0.892),vec3(0.91,0.98,0.98),edge+0.45*ticks);
          gl_FragColor=vec4(ink,fade*(0.123*d+0.04*band+0.72*edge+0.31*radial+0.57*ticks));
        }`,
    });
    mat.forceSinglePass=true;
    super(g,mat);
    this.frustumCulled=false;
    this.visible=false;
    this.scale.copy(SCALE);
    this.renderOrder=6;
  }

  track(w: World, i: number) {
    this.visible=i>=0;
    if (!this.visible) return;
    const a=w.organisms, p=this.geometry.getAttribute('position');
    const self=specimen(w,this.bed,i), span=w.senses.vision[i];
    const above=self.form===Form.Medusa || self.form===Form.Stalker;
    for (let j=0;j<=STEPS;j++) {
      const angle=a.heading[i]+1.87*(j/STEPS-0.5);
      const dx=Math.cos(angle)*span, dy=Math.sin(angle)*span;
      const edge=Math.min(1,
        dx>0 ? (DOMAIN-self.x)/dx : dx<0 ? -self.x/dx : 1,
        dy>0 ? (DOMAIN-self.y)/dy : dy<0 ? -self.y/dy : 1);
      for (let k=0;k<=BANDS;k++) {
        const t=Math.min(edge,k/BANDS), x=self.x+t*dx, y=self.y+t*dy;
        const z=above ? self.z-0.13 : this.bed.supportAt(x,y)+0.146;
        p.setXYZ(k*(STEPS+1)+j,x,y,z);
      }
    }
    p.needsUpdate=true;
  }
}
