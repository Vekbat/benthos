import { collect, radius, type Command, type Point, type Tool } from '../sim/sandbox';
import type { Timelines } from '../history/timelines';
import type { InstrumentInput } from '../view/camera';
import type { Observatory } from '../view/observatory';
import type { Cue } from '../audio/score';

const el=(id:string)=>document.getElementById(id)!;
const tools=el('sandbox').querySelectorAll<HTMLButtonElement>('[data-tool]');
const modes=el('sculpt-mode').querySelectorAll<HTMLButtonElement>('button');
const hints:Record<Tool,string>={
  inspect:'Tap an animal to follow it. Drag to orbit the seafloor.',
  vent:'Tap basalt to open a fissure. Tap a smoker to choke it.',
  sculpt:'Drag across the bed to isolate colonies with a ridge or a cold trench.',
  whale:'Tap the bed to feed a colony of scavengers for several generations.',
  current:'Drag in the direction of flow to steer plumes and drifting larvae.',
  mineral:'Paint a mineral deposit to intensify stress and local mutation.',
  collector:'Tap a colony to collect up to 12 animals, then tap a new site.',
};
type Stroke={x:number; y:number; last?:Point; height?:Float32Array<ArrayBuffer>; moved:boolean; heading?:number};
interface Controls {
  history:()=>Timelines;
  paused:()=>boolean;
  pause:(value:boolean)=>void;
  allowed:()=>boolean;
  redraw:()=>void;
  refresh:()=>void;
  saved:()=>void;
  cue:(kind:Cue,pan:number)=>void;
}

export class Instruments implements InstrumentInput {
  private guide=el('brush-guide');
  private feedback=el('tool-feedback');
  private detail=el('tool-instruction');
  private mode:'raise'|'carve'='raise';
  private stroke?:Stroke;
  private point?:Point;
  private resume=false;
  private ids:number[]=[];
  private selected:Tool='inspect';
  get tool() { return this.selected; }
  get held() { return this.ids.length; }
  get busy() { return !!this.stroke || this.held>0; }
  private get active() { return this.tool!=='inspect' && this.actions.allowed(); }

  constructor(private view:Observatory,private actions:Controls) {
    view.camera.instrument=this;
    for (const button of tools) button.onclick=()=>this.select(button.dataset.tool as Tool);
    for (const button of modes) button.onclick=()=>{
      this.finish();
      this.mode=button.dataset.mode as 'raise'|'carve';
      for (const item of modes) item.setAttribute('aria-pressed',String(item===button));
      this.feedback.textContent='';
    };
    this.select('inspect');
  }

  select(tool:Tool) {
    this.finish();
    this.ids=[];
    this.release();
    this.selected=tool;
    this.point=undefined;
    this.guide.setAttribute('hidden','');
    this.guide.dataset.tool=tool;
    this.view.canvas.classList.toggle('instrument',tool!=='inspect');
    this.feedback.textContent='';
    this.detail.textContent=hints[tool];
    el('sculpt-mode').hidden=tool!=='sculpt';
    for (const button of tools) button.setAttribute('aria-pressed',String(button.dataset.tool===tool));
  }
  private hold() {
    if (!this.actions.paused()) {
      this.resume=true;
      this.actions.pause(true);
    }
  }
  private release() {
    if (!this.resume || this.busy) return;
    this.resume=false;
    this.actions.pause(false);
  }
  private target(e:PointerEvent) {
    return this.view.ground(e.clientX,e.clientY,this.tool==='vent',this.stroke?.height);
  }
  hover(e?:PointerEvent) {
    if (e && this.active) this.point=this.target(e);
    else if (!this.stroke) this.point=undefined;
    this.ring();
  }
  ring() {
    const p=this.point;
    if (!p || !this.active) {
      if (!this.guide.hasAttribute('hidden')) this.guide.setAttribute('hidden','');
      return;
    }
    // Project the tool's actual footprint on a level plane. The small
    // crosshair still identifies the exact sample on broken ground.
    const r=radius[this.tool], z=this.view.bed.at(p.x,p.y)+0.24;
    const center=this.view.projectBed(p.x,p.y,z);
    let path='';
    for (let i=0;i<36;i++) {
      const a=i*Math.PI/18;
      const q=this.view.projectBed(p.x+r*Math.cos(a),p.y+r*Math.sin(a),z);
      path+=(i ? 'L' : 'M')+q.x.toFixed(1)+' '+q.y.toFixed(1);
    }
    this.guide.removeAttribute('hidden');
    this.guide.querySelector('.rim')!.setAttribute('d',path+'Z');
    const aim=this.guide.querySelector('.aim')!,stroke=this.stroke;
    if (this.tool==='current' && stroke?.moved && stroke.last) {
      const last=this.view.projectBed(stroke.last.x,stroke.last.y,z);
      const dx=center.x-last.x,dy=center.y-last.y;
      if (Math.hypot(dx,dy)>0.5) stroke.heading=180/Math.PI*Math.atan2(dy,dx);
    }
    // Show downstream direction even when the simulation is paused.
    const heading=stroke?.heading;
    aim.setAttribute('transform','translate('+center.x+' '+center.y+') rotate('+(heading??0)+')');
    aim.setAttribute('d',heading===undefined ? 'M-4 0h8M0 -4v8' : 'M-12 0H12M5 -5L12 0L5 5');
  }

  start(e:PointerEvent) {
    if (!this.active) return false;
    const p=this.target(e);
    this.stroke={x:e.clientX,y:e.clientY,last:p,moved:false,
      height:this.tool==='sculpt' ? this.view.bed.height.slice() : undefined};
    this.feedback.textContent='';
    this.point=p;
    if (this.tool==='current' || this.tool==='sculpt' || this.tool==='mineral') this.hold();
    this.ring();
    return true;
  }
  move(e:PointerEvent) {
    const stroke=this.stroke;
    if (!stroke || !this.active) return;
    const p=this.point=this.target(e), last=stroke.last;
    if (Math.hypot(stroke.x-e.clientX,stroke.y-e.clientY)>4) stroke.moved=true;
    this.ring();
    const kind=this.tool;
    if (kind!=='current' && kind!=='sculpt' && kind!=='mineral') return;
    if (!stroke.moved || (last && p && Math.hypot(last.x-p.x,last.y-p.y)<0.35)) return;
    stroke.last=p;
    if (last && p) {
      this.apply(kind==='sculpt' ? {kind,...last,to:p,mode:this.mode} : {kind,...last,to:p},true);
    }
  }
  finish(e?:PointerEvent) {
    const stroke=this.stroke;
    if (!stroke) return;
    const t=this.actions.history();
    if (e && this.active) {
      this.move(e);
      const p=this.point, kind=this.tool;
      if (!p && !t.painting) this.feedback.textContent='Choose a spot on the seafloor';
      else if (p && !stroke.moved) {
        if (kind==='vent' || kind==='whale') this.apply({kind,...p},true);
        else if (kind==='collector') this.collector(p);
        else if (kind==='sculpt') this.apply({kind,...p,to:p,mode:this.mode},true);
        else if (kind==='mineral') this.apply({kind,...p,to:p},true);
        else if (kind==='current') this.feedback.textContent='Drag to set a direction';
      }
    }
    const painted=t.painting;
    // A second finger, rotation or page hide seals only what was painted.
    // A cancelled tap never moves animals or opens a vent.
    t.seal();
    this.stroke=undefined;
    this.release();
    if (painted) {
      this.actions.refresh();
      this.actions.saved();
    }
    if (!e || (e.pointerType==='touch' && !this.held)) this.hover();
  }
  private collector(p:Point) {
    if (!this.ids.length) {
      this.ids=collect(this.view.world,p);
      if (this.held) {
        this.hold();
        this.feedbackTone('collect',p);
        this.detail.textContent='Tap a new site to release the cohort. Switch tools to cancel.';
        this.feedback.textContent=this.held+' held · Clock paused';
      } else this.feedback.textContent='No animals here · Try a vent colony';
    } else if (this.apply({kind:'release',...p,ids:this.ids},true)) {
      this.ids=[];
      this.detail.textContent=hints.collector;
    }
  }

  private feedbackTone(kind:Cue,at:Point) {
    const screen=this.view.projectBed(at.x,at.y);
    this.actions.cue(kind,Math.max(-0.72,Math.min(0.72,2*screen.x/innerWidth-1)));
  }

  // All pointer, touch and debug interventions pass through the same
  // command ledger. Feedback never creates an extra event of its own.
  apply(command:Command,more=false) {
    const t=this.actions.history();
    try {
      const before=t.world.ledger.eruptions;
      const note=t.intervene(command,more);
      if (command.kind==='vent') this.feedbackTone(t.world.ledger.eruptions>before ? 'fissure' : 'choke',command);
      if (command.kind==='whale' || command.kind==='release') this.feedbackTone(command.kind,command);
      this.view.edited(command.kind==='sculpt');
      if (command.kind==='release') this.view.migration.reset();
      this.feedback.textContent=note+' · '+t.current.id;
      if (!more) {
        this.actions.refresh();
        this.actions.saved();
      }
      this.actions.redraw();
      return true;
    } catch (error) {
      this.feedback.textContent=(error as Error).message;
      return false;
    }
  }
}
