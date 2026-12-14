import * as THREE from 'three';
import { type Fall } from '../sim/fields';
import { hash } from '../sim/geology';
import { HZ, smooth, TAU } from '../sim/storage';
import { FALL_LIFE } from '../sim/sandbox';
import type { World } from '../sim/world';
import type { Bed } from './bed';
import { Loft } from './mesh';

type Node=[number,number,number,number];

// An articulated carcass in local axial coordinates. Individual vertebrae
// settle on the substrate. Ribs arch over them and open toward the sediment.
function skeleton(f:Fall,bed:Bed) {
  const m=new Loft(),cos=Math.cos(f.angle),sin=Math.sin(f.angle),sides=7;
  const position=(s:number,t:number,h:number)=>{
    const y=t+0.61*Math.sin(0.45*s)-0.14*s;
    const x=f.x+s*cos-y*sin,v=f.y+s*sin+y*cos;
    return new THREE.Vector3(x,v,h);
  };
  const floor=(s:number,t=0)=>{
    const p=position(s,t,0);
    return Math.max(bed.supportAt(p.x,p.y),bed.supportAt(p.x+0.25,p.y+0.3)-0.17);
  };
  // A spine can articulate over a slope, but it spans narrow cracks. Fit
  // a continuous support profile so adjacent vertebrae share their joints.
  const supports=Float32Array.from({length:73},(_,i)=>{
    const s=i*0.25-9;
    let h=Math.max(floor(s),floor(s,0.4)-0.15,floor(s,-0.4)-0.15);
    if (s>=-4.5 && s<=2.5) h=Math.max(h,floor(s,1.6)-0.78,floor(s,-1.6)-0.78);
    return h;
  });
  for (let i=1;i<supports.length;i++) supports[i]=Math.max(supports[i],supports[i-1]-0.12);
  for (let i=supports.length-2;i>=0;i--) supports[i]=Math.max(supports[i],supports[i+1]-0.12);
  const spine=(s:number)=>{
    const p=(s+9)*4,i=Math.floor(p);
    return supports[i]+(supports[i+1]-supports[i])*(p-i);
  };
  function bone(nodes:Node[],tone:number) {
    const points=nodes.map(([s,t,h])=>position(s,t,h));
    const previous=new THREE.Vector3(0,0,1);
    for (let i=0;i<nodes.length;i++) {
      const p=points[i],r=nodes[i][3];
      const dir=points[Math.min(i+1,nodes.length-1)].clone().sub(points[Math.max(i-1,0)]).normalize();
      if (Math.abs(previous.dot(dir))>0.99) previous.set(1,0,0);
      const normal=dir.clone().cross(previous).normalize(), up=previous.crossVectors(normal,dir);
      const start=m.count;
      for (let j=0;j<sides;j++) {
        const a=j*TAU/sides,k=r*(0.88+0.23*hash(i+3,j));
        const q=p.clone().addScaledVector(up,k*Math.cos(a)).addScaledVector(normal,k*Math.sin(a));
        m.vertex(q.x,q.y,q.z,tone,0,0,0);
      }
      if (i) m.join(start-sides,sides,true);
    }
  }
  for (let i=0;i<26;i++) {
    const s=-4.2+i*0.51,h=0.49-0.19*(i/26),z=spine(s)+h;
    const r=0.31-0.17*(i/26)**2;
    bone([[s-0.26,0,spine(s-0.26)+h,0.04],[s-0.18,0,spine(s-0.18)+h,r],[s,0,z,r*0.73],
      [s+0.17,0,spine(s+0.17)+h,r],[s+0.25,0,spine(s+0.25)+h,0.05]],0.98);
    bone([[s,0,z,0.13],[s+0.1,0,z+1.5*r,0.105],[s+0.27,0,z+2.38*r,0.014]],0.89);
  }
  for (const side of [-1,1]) {
    for (let i=0;i<12;i++) {
      const x=-3.9+i*0.54,z=spine(x)+0.56,y=(1.54+0.8*Math.sin(i*0.3))*side;
      const toe=Math.max(z-1.1,floor(x+0.66,y*1.05)+0.07);
      const arch=Math.max(z+0.7,toe+0.64,floor(x+0.25,y*0.86)+0.6);
      bone([[x,0,z,0.16],[x+0.04,y*0.38,arch-0.12,0.15],[x+0.18,y*0.72,arch,0.12],
        [x+0.37,y*0.94,arch-0.2,0.106],[x+0.53,y*1.05,(arch+toe)*0.5,0.088],
        [x+0.66,y*1.05,toe,0.048]],0.8+0.14*hash(i,side));
    }
    const z=spine(-4.8)+0.54;
    bone([[-4.05,0,z,0.28],[-4.83,0.52*side,z+0.14,0.7],[-5.45,0.52*side,z+0.2,0.48],
      [-6.2,0.27*side,spine(-6.2)+0.46,0.32],[-8.71,0.03*side,spine(-8.71)+0.13,0.06]],0.97);
    bone([[-4.47,0.82*side,z+0.13,0.06],[-5.07,1.13*side,z,0.23],[-6.67,0.82*side,spine(-6.67)+0.24,0.14],
      [-8.67,0.07*side,spine(-8.67)+0.08,0.065]],0.88);
    for (let k=0;k<8;k++) {
      const x=13*hash(k,side)-6.5,y=(2.4+hash(side,k)*1.63)*side,h=floor(x,y);
      bone([[x,y,h,0.01],[x+0.22,y+0.02,h+0.16,0.14],[x+0.69,y+0.23,h+0.06,0.01]],0.73);
    }
  }
  return m.geometry();
}

export class WhaleFalls extends THREE.Group {
  private cache=new Map<string,THREE.Mesh>();
  constructor(private bed:Bed,private material:THREE.Material) { super(); }
  update(w:World) {
    if (!w.falls.length && !this.cache.size) return false;
    let changed=false;
    const used=new Set<string>();
    for (const f of w.falls) {
      const key=[this.bed.revision,f.start,f.x,f.y,f.angle].join('/');
      used.add(key);
      let mesh=this.cache.get(key);
      if (!mesh) {
        mesh=new THREE.Mesh(skeleton(f,this.bed),this.material);
        this.cache.set(key,mesh);
        this.add(mesh);
        changed=true;
      }
      const age=w.tick-f.start;
      const z=3.7*(1-smooth(0,HZ*2.3,age))-1.15*smooth(FALL_LIFE-HZ*38,FALL_LIFE,age);
      if (mesh.position.z!==z) { mesh.position.z=z; changed=true; }
    }
    for (const [key,mesh] of this.cache) if (!used.has(key)) {
      this.remove(mesh); mesh.geometry.dispose();
      this.cache.delete(key);
      changed=true;
    }
    return changed;
  }
}
