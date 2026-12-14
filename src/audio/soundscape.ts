import type { World } from '../sim/world';
import { listen, type Listener, type Reading } from './hydrophone';
import { Score, type Cue } from './score';

export class Soundscape {
  private score?:Score;
  private enabled=false;
  private hidden=false;
  private suspendTimer?:number;
  private revision=0;
  private next=0;
  private paused=false;
  private scrubbing=false;
  private reading?:Reading;

  constructor(private changed:(on:boolean,error?:string)=>void) {}

  toggle() {
    this.enabled=!this.enabled;
    this.sync();
  }
  background(hidden:boolean) {
    if (this.hidden===hidden) return;
    this.hidden=hidden;
    if (this.enabled) this.sync();
  }
  close() {
    clearTimeout(this.suspendTimer);
    this.revision++;
    this.enabled=false;
    void this.score?.context.close().catch(()=>{});
    this.score=undefined;
  }

  private sync() {
    const ticket=++this.revision;
    clearTimeout(this.suspendTimer);
    this.changed(this.enabled);
    if (!this.enabled || this.hidden) {
      const audio=this.score;
      if (!audio) return;
      audio.fade(false);
      this.suspendTimer=window.setTimeout(()=>{
        if (this.revision===ticket) void audio.context.suspend().catch(()=>{});
      },290);
      return;
    }
    const fail=()=>{
      if (ticket!==this.revision) return;
      this.close();
      this.changed(false,'Sound unavailable · Tap Sound to retry');
    };
    try {
      // Creation and resume stay inside the actual click or key gesture.
      if (!this.score) {
        const context=new AudioContext();
        try { this.score=new Score(context); }
        catch (error) { void context.close().catch(()=>{}); throw error; }
      }
      this.next=0;
      void this.score.context.resume().catch(fail);
      this.score.fade(true);
    } catch { fail(); }
  }

  update(w:World,at:Listener,paused:boolean,scrubbing:boolean) {
    const audio=this.score;
    if (!this.enabled || !audio || this.hidden) return;
    const now=audio.context.currentTime;
    if (now<this.next && paused===this.paused && scrubbing===this.scrubbing) return;
    this.paused=paused;
    this.scrubbing=scrubbing;
    this.next=now+0.08;
    // The optical drag preview has only a subset of the biochemical
    // fields. Stay on the real world, duck the plumes and play just ticks.
    this.reading=listen(w,at);
    audio.update(this.reading,paused,scrubbing);
  }

  cue(kind:Cue,pan=0) {
    if (this.enabled && !this.hidden && (kind==='tick' || !this.scrubbing))
      this.score?.cue(kind,pan);
  }

  get status() {
    const s=this.score;
    return {enabled:this.enabled,state:s?.context.state??'idle',master:s?.master.gain.value??0,
      motion:s?.motion.gain.value??0,vent:s?.thermal.gain.value??0,pan:s?.position.pan.value??0,
      voices:s?.sounding??0,counts:s && {...s.counts},reading:this.reading && {...this.reading}};
  }
}
