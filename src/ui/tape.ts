import { WINDOW } from '../history/recent';
import type { Epoch, Timelines } from '../history/timelines';
import { HZ, clamp } from '../sim/storage';
import type { World } from '../sim/world';
import { Comparison, stamp } from './comparison';

const el=(id:string)=>document.getElementById(id)!;
const button=(id:string)=>el(id) as HTMLButtonElement;
const format=(tick:number)=>stamp(tick)+' · '+String(tick%HZ).padStart(2,'0');
export type TapeActions={
  history:()=>Timelines;
  paused:()=>boolean;
  prepare:()=>void;
  redraw:()=>void;
  save:()=>void;
  restored:()=>void;
  next:()=>void;
  error:(text:string)=>void;
  cancel:()=>void;
  tick:()=>void;
};
type Drag={id:number; left:number; width:number; min:number; max:number};

export class TimeTape {
  private ruler=el('scrub');
  private cursor=el('cursor');
  private status=el('seek-status');
  private compare:Comparison;
  private drag?:Drag;
  private settle?:number;
  private request=0;
  private entire?:boolean;
  private indexed?:Epoch[];
  private indexedLength=0;
  private intervals:{from:number;to:number}[]=[];
  private get full() { return this.entire??this.intervals.length>0; }
  private since?:number;
  private tick?:number;
  private lastFrame?:World;
  private previewRequest=0;
  private previewPending=false;
  private label='';
  private ticks='';
  private min=0;
  private max=0;
  busy=false;
  get dragging() { return !!this.drag; }
  get scanning() { return this.dragging && this.settle!==undefined; }
  get target() { return this.tick; }
  private get tape() { return this.actions.history(); }

  constructor(private actions:TapeActions) {
    this.compare=new Comparison(actions.history,id=>void this.seek(undefined,id),tick=>void this.seek(tick));
    el('fork-branch').onclick=()=>this.fork();
    el('return-tip').onclick=()=>void this.seek(this.tape.current.tip);
    el('step-back').onclick=()=>this.step(-1);
    el('step-next').onclick=()=>this.step(1);
    el('tape-range').onclick=()=>{
      this.entire=!this.full;
      this.since=undefined;
      this.update(true);
    };
    const r=this.ruler;
    r.onpointerdown=e=>{
      if (e.button!==0 || this.drag) return;
      e.preventDefault();
      this.cancel();
      this.actions.prepare();
      const rect=r.getBoundingClientRect();
      if (e.isTrusted) r.setPointerCapture(e.pointerId);
      this.drag={id:e.pointerId,left:rect.left,width:rect.width,min:this.min,max:this.max};
      this.move(e);
    };
    r.onpointermove=e=>this.move(e);
    r.onpointerup=e=>{
      if (this.drag?.id!==e.pointerId) return;
      this.move(e);
      this.drag=undefined;
      void this.seek(this.tick!);
    };
    r.onlostpointercapture=r.onpointercancel=()=>{ if (this.drag) this.reset(); };
    r.onkeydown=e=>{
      if (e.key==='ArrowLeft' || e.key==='ArrowRight') this.step(e.key==='ArrowLeft' ? -1 : 1);
      else if (e.key==='Home' || e.key==='End') void this.seek(e.key==='Home' ? this.tape.first : this.tape.current.tip);
      else return;
      e.preventDefault();
    };
    const abort=()=>{ if (this.drag) this.reset(); };
    window.addEventListener('blur',abort);
    window.addEventListener('resize',abort);
    document.addEventListener('visibilitychange',abort);
  }
  private move(e:PointerEvent) {
    const drag=this.drag;
    if (!drag || drag.id!==e.pointerId) return;
    const f=clamp((e.clientX-drag.left)/drag.width);
    let target=Math.round(drag.min+(drag.max-drag.min)*f);
    // A full-history drag across a precomputed interval lands on the
    // nearer physical checkpoint. Tick steps, precise seeks and event
    // buttons retain the exact intervening history via the replay worker.
    if (this.full) {
      const interval=this.intervals.find(({from,to})=>from<target && target<to);
      if (interval) target=target-interval.from<interval.to-target ? interval.from : interval.to;
    }
    if (target===this.tick) return;
    if (target!==(this.tick??this.tape.world.tick)) this.actions.tick();
    this.tick=target;
    // A stationary finger deserves the same optical detail as a paused
    // frame. Request one final draw even if the pointer is still down.
    clearTimeout(this.settle);
    this.settle=window.setTimeout(()=>{
      this.settle=undefined;
      if (this.drag) this.actions.redraw();
    },100);
    this.actions.redraw();
  }

  // The renderer asks once per frame even if the input device supplies a
  // dozen events. The decoder is wholly separate from the live World.
  preview() {
    if (this.tick===undefined) return;
    const frame=this.tape.preview(this.tick);
    if (frame) {
      this.previewRequest++;
      this.lastFrame=frame;
    } else if (!this.previewPending && this.drag && this.lastFrame?.tick!==this.tick) {
      const ticket=++this.previewRequest, tick=this.tick;
      this.previewPending=true;
      void this.tape.epochPreview(tick).then(w=>{
        if (this.previewRequest!==ticket || !this.drag || this.tick!==tick) return;
        if (this.lastFrame?.tick!==w.tick) { this.lastFrame=w; this.actions.redraw(); }
      }).catch(()=>{}).finally(()=>{
        this.previewPending=false;
        if (this.drag && tick!==this.tick) this.actions.redraw();
      });
    }
    return this.lastFrame;
  }
  private cancel() {
    clearTimeout(this.settle);
    this.settle=undefined;
    const pointer=this.drag?.id;
    this.drag=undefined;
    if (pointer!==undefined && this.ruler.hasPointerCapture(pointer)) this.ruler.releasePointerCapture(pointer);
    this.request++;
    this.previewRequest++;
    this.actions.cancel();
    this.tick=this.lastFrame=undefined;
    this.busy=false;
  }
  reset() {
    this.cancel();
    this.compare.reset();
    this.entire=this.indexed=undefined;
    this.intervals=[];
    this.since=undefined;
    this.ticks=this.label='';
    this.actions.redraw();
  }
  elapsed(tick:number) {
    this.entire=true;
    this.since=tick;
    return this.seek(tick);
  }
  step(n:number) {
    if (this.busy || this.drag) return;
    const t=this.tape;
    if (n>0 || t.world.tick>t.first) this.actions.tick();
    if (n>0 && !t.past) this.actions.next();
    else void this.seek(clamp(t.world.tick+n,t.first,t.current.tip));
  }
  async seek(tick?:number,id=this.tape.book.active) {
    const b=this.tape.book.branches.find(b=>b.id===id);
    if (!b) throw RangeError('Unknown timeline');
    if (id!==this.tape.book.active || (tick??b.tip)<(this.since??0)) this.since=undefined;
    this.actions.cancel();
    this.actions.prepare();
    this.tick=tick??b.tip;
    this.busy=true;
    this.actions.redraw();
    const request=++this.request;
    try {
      const success=await this.tape.seek(this.tick,id);
      if (success && request===this.request) {
        this.cancel();
        this.actions.restored();
        this.actions.save();
        return true;
      }
    } catch (error) {
      if (request===this.request) this.actions.error((error as Error).message);
    } finally {
      if (request===this.request) { this.cancel(); this.actions.redraw(); }
    }
    return false;
  }
  fork() {
    const t=this.tape;
    if (this.busy || this.drag || !t.canFork) return;
    this.actions.prepare();
    t.fork();
    this.actions.save();
    this.update(true);
    this.actions.redraw();
  }

  update(force=false) {
    const t=this.tape,b=t.current, tick=this.tick??t.world.tick, paused=this.actions.paused();
    if (b.epochs!==this.indexed || b.epochs.length!==this.indexedLength) {
      this.indexed=b.epochs;
      this.indexedLength=b.epochs.length;
      this.intervals=[];
      let from=t.first;
      for (const e of b.epochs) {
        if (!e.key) continue;
        if (e.key.startsWith('core/')) this.intervals.push({from,to:e.tick});
        from=e.tick;
      }
    }
    const past=tick<b.tip;
    const label=[b.id,paused,past,this.busy,this.dragging,this.full,t.canFork].join('/');
    const changed=label!==this.label;
    if (force || changed) {
      this.label=label;
      el('branches').querySelector('span')!.textContent=b.id;
      el('branches').setAttribute('aria-label','Timelines · Timeline '+b.id);
      el('branches').classList.toggle('rewound',past);
      el('step-back').hidden=el('step-next').hidden=!paused;
      button('fork-branch').disabled=!t.canFork || this.busy || !!this.drag;
      button('fork-branch').textContent=t.canFork ? 'Fork Branch' : 'Six branches saved';
      button('return-tip').disabled=!past || this.busy;
      el('tape-range').textContent=this.full ? 'Recent minute' : 'Full history';
      el('tape-range').setAttribute('aria-pressed',String(this.full));
      this.status.hidden=!(this.busy || this.drag || past);
      this.ruler.dataset.mode=this.busy ? 'seek' : this.drag ? 'drag' : past ? 'past' : 'live';
    }
    button('step-back').disabled=tick<=t.first || this.busy;
    button('step-next').disabled=this.busy;
    if (!this.status.hidden) this.status.textContent=(this.busy ? 'Restoring  ' : this.drag ? '' : 'Rewound  ')+format(tick);
    const min=this.drag?.min ?? (this.full ? this.since??t.first :
      Math.max(t.first,t.world.tick>=b.tip-WINDOW ? b.tip-WINDOW : Math.floor((t.world.tick-t.first)/WINDOW)*WINDOW+t.first));
    const max=this.drag?.max ?? (this.full ? b.tip : Math.min(b.tip,min+WINDOW));
    const windowChanged=this.min!==min || this.max!==max;
    this.min=min; this.max=max;
    if (windowChanged || force) {
      this.ruler.setAttribute('aria-valuemin',String(min));
      this.ruler.setAttribute('aria-valuemax',String(max));
    }
    const frac=max===min ? 1 : clamp((tick-min)/(max-min));
    this.cursor.style.left=(100*frac)+'%';
    this.ruler.setAttribute('aria-valuenow',String(tick));
    this.ruler.setAttribute('aria-valuetext',format(tick));
    const signature=[b.id,b.epochs.length,min,max].join('/');
    if (signature!==this.ticks || force) {
      this.ticks=signature;
      const notches=el('notches');
      const markers=[];
      for (let i=b.epochs.length-1;i>=0;i--) {
        const e=b.epochs[i];
        if (e.tick<min) break;
        if (!e.key && this.full) continue;
        if (e.tick>max || e.tick===min || e.events[0].kind==='survey') continue;
        markers.push('<b data-kind="'+e.events[0].kind+'" style="left:'+(100*(e.tick-min)/(max-min))+'%"></b>');
      }
      notches.innerHTML=markers.join('');
    }
    if (!el('timelines').hidden) this.compare.update(force || changed,tick);
  }
}
