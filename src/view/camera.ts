import * as THREE from 'three';
import type { Viewpoint } from '../config';
import { clamp, smooth } from '../sim/storage';
import type { Bed } from './bed';
import type { Mouth } from './towers';

export const SCALE = new THREE.Vector3(0.9,1.11,1);
interface Pose {
  x: number; y: number; z: number; pitch: number; yaw: number; logSpan: number;
}
export interface CameraFrame { pose:Pose; path:boolean; tilt:number }
interface Finger { x: number; y: number; pan: boolean; tool:boolean }
export interface InstrumentInput {
  start(e:PointerEvent):boolean;
  move(e:PointerEvent):void;
  finish(e?:PointerEvent):void;
  hover(e?:PointerEvent):void;
}
const rad = Math.PI/180;
const keys = ['x','y','z','pitch','yaw','logSpan'] as const;
function viewpoint({logSpan}:Pose):Viewpoint {
  const span=Math.exp(logSpan);
  return span>88 ? 'overview' : span>30 ? 'mid-ridge' : 'closeup-rov';
}

export class DiveCamera {
  readonly camera = new THREE.PerspectiveCamera();
  readonly anchors: Record<Viewpoint,Pose>;
  readonly pointers = new Map<number, Finger>();
  readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  readonly target: Pose;
  readonly pose: Pose;
  private followPath = true;
  private pendingChange = false;
  private tiltOffset = 0;
  private flight?: { start: Pose; elapsed: number; duration: number; lift: number };
  private pinch?: { x: number; y: number; separation: number };
  onTap?: (event: PointerEvent) => boolean;
  onPan?: () => void;
  onNavigate?: () => void;
  instrument?:InstrumentInput;
  private lastX = 0;
  private lastY = 0;
  private offsetX = 0;
  private offsetY = 0;
  private shiftX = 0;
  private shiftY = 0;
  private inspecting = false;
  private aspect = 1;
  private height = 1;
  private lastTap = -1;
  private doubleDestination: Viewpoint='closeup-rov';
  private pressed = 0;
  private moved = 0;
  range = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private bed: Bed,
              private mouths: Mouth[], initial: Viewpoint) {
    const at = (x: number, y: number, z: number, pitch: number, yaw: number, span: number) =>
      ({x,y,z,pitch:pitch*rad,yaw:yaw*rad,logSpan:Math.log(span)});
    this.anchors = {
      overview: at(60,60,-4.4,18.35,38,122),
      'mid-ridge': at(59,53,10.8,24.5,40,64),
      'closeup-rov': at(75.3,46.09,5.64,14.4,-102.2,15.45),
    };
    this.target = {...this.anchors[initial]};
    this.pose = {...this.target};
    this.camera.up.set(0,0,1);
    this.wire();
  }

  syncVents(vents: Mouth['vent'][]) {
    for (const m of this.mouths) m.vent = vents[m.site];
  }
  resize(width: number, height: number) {
    this.aspect = width / height;
    this.height = height;
    this.cancel();
  }
  frameDrawer(right: number, bottom: number) {
    this.shiftX = right/this.canvas.clientWidth;
    this.shiftY = bottom/this.canvas.clientHeight;
    this.pendingChange = true;
  }
  focus(x: number, y: number, z: number, span: number, pitch: number, yaw: number, instant=false) {
    this.interrupt();
    this.followPath = false;
    this.inspecting = true;
    this.tiltOffset=0;
    this.target.x=x; this.target.y=y; this.target.z=z;
    this.target.pitch=pitch*rad;
    this.target.yaw=yaw;
    this.target.logSpan=Math.log(span);
    if (instant || this.reduced.matches) Object.assign(this.pose,this.target);
    else this.flight={start:{...this.pose},elapsed:0,duration:0.91+0.24*Math.abs(yaw-this.pose.yaw),lift:0.28};
    this.pendingChange=true;
  }
  track(x: number,y: number,z: number) {
    this.target.x=x; this.target.y=y; this.target.z=z;
  }
  unlock() { this.inspecting=false; }
  go(name: Viewpoint, immediate = false) {
    this.onNavigate?.();
    this.inspecting = false;
    this.followPath = true;
    this.tiltOffset = 0;
    Object.assign(this.target, this.anchors[name]);
    while (this.pose.yaw-this.target.yaw > Math.PI) this.pose.yaw -= Math.PI*2;
    while (this.pose.yaw-this.target.yaw < -Math.PI) this.pose.yaw += Math.PI*2;
    const turn = Math.abs(this.target.yaw-this.pose.yaw);
    const delta = Math.abs(this.target.logSpan-this.pose.logSpan);
    this.flight = undefined;
    if (immediate || this.reduced.matches) {
      Object.assign(this.pose,this.target);
      this.pendingChange = true;
    } else this.flight = {start:{...this.pose},elapsed:0,duration:0.67+0.31*turn+0.1*delta,
      lift: Math.min(0.52,0.17*turn+0.046*delta) };
  }
  private interrupt() {
    if (this.flight) {
      this.flight = undefined;
      this.followPath = false;
      Object.assign(this.target,this.pose);
    }
  }
  get framing() { return viewpoint(this.target); }
  // The menu advertises the destination, a link records the visible frame.
  get visibleFraming() { return viewpoint(this.pose); }

  get frame():CameraFrame|undefined {
    const anchor=this.anchors[this.visibleFraming];
    if (this.followPath && !this.tiltOffset && keys.every(k=>anchor[k]===this.pose[k])) return;
    return {pose:{...this.pose},path:this.followPath,tilt:this.tiltOffset};
  }

  restoreFrame(frame?:CameraFrame) {
    this.flight=undefined;
    if (frame) {
      this.followPath=frame.path;
      this.tiltOffset=frame.tilt;
      Object.assign(this.target,frame.pose);
      Object.assign(this.pose,frame.pose);
    }
    // Settle the panel offset without animating in from the open ocean.
    this.offsetX=this.shiftX;
    this.offsetY=this.shiftY;
    this.pendingChange=true;
  }

  private get portrait() { return 1-smooth(0.57,1.15,this.aspect); }
  private yawOffset(span: number) {
    return -25*rad*this.portrait*smooth(55,122,span);
  }
  private scaleSpan(span: number) {
    const width = 1.55-0.334*this.portrait*smooth(71,122,span);
    const correction = Math.max(1,width/this.aspect);
    return span * (1 + (correction - 1) * smooth(23,122,span));
  }
  private zoom(amount: number) {
    if (Math.abs(amount)<0.00001) return;
    const p = this.target;
    p.logSpan = clamp(p.logSpan+amount, Math.log(this.inspecting ? 3.6 : 6.4), Math.log(157));
    if (this.inspecting) return;
    if (!this.followPath) {
      const span = Math.exp(p.logSpan);
      const k = smooth(18,102,span);
      p.z = (this.bed.at(p.x,p.y) + Math.min(6,span*0.19))*(1-k) - 4.4*k;
      return;
    }
    const { overview: far, 'mid-ridge': mid, 'closeup-rov': near } = this.anchors;
    const [a,b] = p.logSpan > mid.logSpan ? [mid,far] : [near,mid];
    const t = smooth(a.logSpan,b.logSpan,p.logSpan);
    p.x = a.x + (b.x-a.x)*t;
    p.y = a.y + (b.y-a.y)*t;
    p.z = a.z + (b.z-a.z)*t;
    p.pitch = clamp(a.pitch + (b.pitch-a.pitch)*t + this.tiltOffset,7*rad,81*rad);
  }
  private pan(dx: number, dy: number) {
    if (dx===0 && dy===0) return;
    this.onPan?.();
    this.inspecting=false;
    this.followPath = false;
    const p = this.target, span = Math.exp(p.logSpan);
    const u = this.scaleSpan(span) / this.height;
    const yaw = p.yaw+this.yawOffset(span);
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const fore = dy / Math.max(0.41,Math.sin(p.pitch));
    p.x = clamp(p.x + (-dx*c - fore*s) * u / SCALE.x,1,119);
    p.y = clamp(p.y + (-dx*s + fore*c) * u / SCALE.y,1,119);
    const k = 1-smooth(20,75,span);
    const h = this.bed.at(p.x,p.y)+Math.min(5,span*0.18);
    p.z += k*(h-p.z)*0.23;
  }
  private orbit(dx: number, dy: number) {
    this.target.yaw -= dx * 0.006;
    const before = this.target.pitch;
    this.target.pitch = clamp(before + dy*0.004, 7*rad, 81*rad);
    this.tiltOffset += this.target.pitch-before;
  }
  cancel() {
    this.instrument?.finish();
    this.instrument?.hover();
    this.pinch = undefined;
    // Rotation or blur can end the gesture before pointerup arrives. Drop the
    // browser's capture as well, so later contacts reach the current controls.
    for (const id of this.pointers.keys()) {
      if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    }
    this.pointers.clear();
    this.canvas.classList.remove('grabbing');
    this.lastTap = -1;
  }

  private multiTouch() {
    if (this.pointers.size !== 2) return;
    const [a,b] = this.pointers.values();
    const x = (a.x+b.x)*0.5, y = (a.y+b.y)*0.5, separation = Math.hypot(a.x-b.x,a.y-b.y);
    const last = this.pinch;
    if (last) {
      const dx = x-last.x, dy = y-last.y;
      if (last.separation>3 && separation>3) this.zoom(Math.log(last.separation/separation));
      if (Math.hypot(dx,dy) > Math.abs(last.separation-separation)*0.38) this.pan(dx,dy);
    }
    this.pinch = {x,y,separation};
  }

  private wire() {
    const c = this.canvas, pointers = this.pointers;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => {
      e.preventDefault();
      this.interrupt();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      this.zoom(clamp(delta*(e.ctrlKey ? 0.011 : 0.00165),-0.54,0.54));
    },{passive:false});
    c.addEventListener('pointerdown', e => {
      if (pointers.size === 2) return;
      c.setPointerCapture(e.pointerId);
      const pan=e.button!==0 || e.shiftKey;
      if (pointers.size) this.instrument?.finish();
      const tool=!pan && !pointers.size && !!this.instrument?.start(e);
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,pan,tool});
      this.multiTouch();
      this.pressed = performance.now();
      this.moved = pointers.size > 1 ? 10 : 0;
      c.classList.add('grabbing');
    });
    c.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        if (!pointers.size && e.pointerType!=='touch') this.instrument?.hover(e);
        return;
      }
      this.interrupt();
      const dx = e.clientX-p.x, dy = e.clientY-p.y;
      this.moved += Math.hypot(dx,dy);
      if (pointers.size === 1) {
        if (p.tool) this.instrument?.move(e);
        else if (p.pan) this.pan(dx,dy);
        else this.orbit(dx,dy);
      }
      p.x=e.clientX; p.y=e.clientY;
    });
    // Touch ends with a synthetic pointerleave. Leave a held cohort's
    // projected ring in place between its pickup and release taps.
    c.addEventListener('pointerleave',e=>{
      if (!pointers.size && e.pointerType!=='touch') this.instrument?.hover();
    });
    const end = (e: PointerEvent) => {
      const p=pointers.get(e.pointerId);
      if (!p) return;
      this.multiTouch();
      this.pinch = undefined;
      pointers.delete(e.pointerId);
      if (!pointers.size) c.classList.remove('grabbing');
      if (p.tool) {
        this.instrument?.finish(e.type==='pointerup' ? e : undefined);
        this.lastTap=-1;
        return;
      }
      const t = performance.now();
      if (e.type === 'pointerup' && e.button===0 && !e.shiftKey && this.moved < 6 && t-this.pressed < 320) {
        if (this.lastTap > 0 && t-this.lastTap < 340 && Math.hypot(e.clientX-this.lastX,e.clientY-this.lastY)<24) {
          this.go(this.doubleDestination);
          this.lastTap = -1;
        } else {
          this.doubleDestination=Math.exp(this.target.logSpan)<25 ? 'overview' : 'closeup-rov';
          this.lastX=e.clientX; this.lastY=e.clientY;
          this.lastTap=this.onTap?.(e) ? -1 : t;
        }
      }
    };
    c.addEventListener('pointerup',end);
    c.addEventListener('lostpointercapture',end);
    c.addEventListener('pointercancel',end);
    window.addEventListener('blur', () => this.cancel());
  }

  update(seconds: number) {
    this.multiTouch();
    const p = this.pose, camera = this.camera;
    const damping = this.reduced.matches ? 1 : 1 - Math.exp(-seconds*11.8);
    let changed = this.pendingChange;
    this.pendingChange = false;
    if (this.offsetX!==this.shiftX || this.offsetY!==this.shiftY) {
      this.offsetX += (this.shiftX-this.offsetX)*damping;
      this.offsetY += (this.shiftY-this.offsetY)*damping;
      if (Math.abs(this.offsetX-this.shiftX)<0.00001) this.offsetX=this.shiftX;
      if (Math.abs(this.offsetY-this.shiftY)<0.00001) this.offsetY=this.shiftY;
      changed = true;
    }
    if (this.flight && this.reduced.matches) {
      this.flight=undefined;
      Object.assign(p,this.target);
      changed=true;
    } else if (this.flight) {
      const f = this.flight;
      f.elapsed += seconds;
      const t = smooth(0,f.duration,f.elapsed);
      for (const k of keys) p[k] = f.start[k]+t*(this.target[k]-f.start[k]);
      p.pitch = Math.min(81*rad,p.pitch+f.lift*Math.sin(Math.PI*t));
      changed = true;
      if (t===1) this.flight = undefined;
    } else {
      for (const k of keys) {
        const delta = this.target[k]-p[k];
        if (Math.abs(delta) < 0.00001) p[k] = this.target[k];
        else { p[k] += delta*damping; changed = true; }
      }
    }
    const span = Math.exp(p.logSpan);
    camera.fov = 13 + (1-smooth(12,124,span))*25;
    camera.aspect = this.aspect;
    const atlas = smooth(53,122,span);
    let fit = 1 + Math.abs(this.offsetX)*(0.21+1.13*atlas) + this.offsetY*(0.62-0.42*atlas);
    // In short portrait layouts, the atlas shares the height with the
    // readout and time tape. Fit the tilted slab into the remaining gap.
    if (this.offsetY>0) {
      const room=Math.max(0.24,1-this.offsetY-146/this.height);
      const required=0.89*Math.min(this.aspect,1)/room;
      fit+=Math.max(0,required-fit)*atlas*smooth(0,0.25,this.offsetY);
    }
    this.range = this.scaleSpan(span) * fit * 0.5 / Math.tan(camera.fov*rad*0.5);
    const yaw = p.yaw+this.yawOffset(span);
    const pitch = Math.min(81*rad,p.pitch+this.portrait*18*rad*smooth(51,122,span));
    const radius = Math.cos(pitch)*this.range;
    const x = p.x*SCALE.x+radius*Math.sin(yaw);
    const y = p.y*SCALE.y-radius*Math.cos(yaw);
    let z = p.z + this.range*Math.sin(pitch);
    const sx = x/SCALE.x, sy = y/SCALE.y;
    if (sx >= 0 && sy >= 0 && sx <= 120 && sy <= 120) {
      z = Math.max(z,this.bed.glideAt(sx,sy)+1.36);
      for (const m of this.mouths) {
        if (!m.vent.growth) continue;
        const d = Math.hypot(sx-m.x,sy-m.y);
        const q = smooth(0.83,3.6,d/m.r);
        z = Math.max(z, m.z-(1-m.vent.growth)*m.vent.height+2-(m.vent.height+4)*q);
      }
    }
    camera.position.set(x,y,z);
    camera.lookAt(p.x*SCALE.x,p.y*SCALE.y,p.z);
    camera.near = Math.max(0.065,this.range*0.016);
    camera.far = this.range + 290;
    const macro = this.portrait*(1.-smooth(15,35,span));
    camera.fov += macro*12.;
    if (macro>0 || this.offsetX!==0 || this.offsetY>0) {
      const shift = this.followPath ? clamp((-60-p.yaw/rad)/40) : 0;
      const px = this.offsetX*0.5-macro*0.155*shift;
      camera.setViewOffset(this.aspect,1,this.aspect*px,this.offsetY*0.5,this.aspect,1);
    } else if (camera.view?.enabled) camera.clearViewOffset();
    else camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return changed;
  }
}
