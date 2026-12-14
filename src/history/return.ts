import { departure, extend, finished, summarize, type Report } from '../sim/expedition';
import type { Timelines } from './timelines';
import type { Expeditions } from './persistence';
import { ExpeditionEngine } from './worker';
import { type Hud, message } from '../ui/hud';

// One pending expedition per active world. The work ticket guards against a
// response racing a page hide, seek or a newly selected starter.
export class ReturnJourney {
  private engine=new ExpeditionEngine();
  private ticket=0;
  private resume=false;
  running=false;
  report?:Report;
  constructor(private history:()=>Timelines,private storage:Expeditions,private hud:Hud,
    private restored:()=>void) {}
  get paused() { return this.report ? !this.resume : this.hud.paused; }
  save(at?:number) { return this.storage.save(this.history(),this.paused,this.report,at); }

  async enter(seconds:number,previous?:Report,advance=0) {
    if (!Number.isFinite(seconds) || seconds<0) throw RangeError('Invalid elapsed time');
    if ((!previous && seconds<60 && !advance) || this.running) return;
    const t=this.history(), w=t.world;
    const start=performance.now();
    if (previous?.advance && seconds>=60) previous=undefined;
    if (this.report && !previous) this.dismiss(false);
    const continuing=previous && previous===this.report;
    this.hud.reset();
    if (!continuing) this.resume=!this.hud.paused && !advance;
    this.hud.pause(true);
    if (t.past && !previous) {
      if (advance) {
        if (!t.canFork) { message('Six timelines in use · Return to live to advance'); return; }
        t.fork();
      } else {
        // Extend the actual living tip, never an old preview or a fork
        // silently created by leaving the tape rewound.
        this.hud.lock(true);
        try { await t.switchTo(t.book.active); this.restored(); }
        finally { this.hud.lock(false); }
      }
    }
    if (previous) {
      this.report=previous;
      if (seconds>=60) extend(w,previous,Math.floor(seconds));
    } else {
      this.report=departure(w,Math.floor(seconds),advance);
      t.mark([{kind:'departure',text:advance ? 'Fast-forward began' : 'Left the observatory'}]);
    }
    if (advance || seconds>=60) await this.run(!!advance);
    else this.hud.report(this.report,false);
    if (!this.report) return;
    return {...summarize(w,this.report),milliseconds:performance.now()-start};
  }

  private async run(continuous:boolean) {
    const report=this.report;
    if (!report || this.running) return;
    const ticket=++this.ticket,t=this.history(),w=t.world;
    this.running=true;
    this.hud.report(report,true);
    try {
      while (!finished(w,report.remaining)) {
        const from=w.tick;
        const result=await this.engine.run(w,report.remaining,this.storage.canonical(t),continuous ? 720 : 1030);
        if (this.ticket!==ticket || this.history()!==t) return;
        t.absorb(result,from);
        report.shifts+=result.shifts.length;
        report.remaining=result.remaining;
        this.restored();
        if (w.tick===from || !continuous) break;
        this.hud.report(report,true);
        // Yield between batches so a phone can paint progress or stop.
        if (!finished(w,report.remaining)) await new Promise(resolve=>requestAnimationFrame(resolve));
        if (this.ticket!==ticket) return;
      }
    } catch (error) {
      if (this.ticket!==ticket) return;
      if ((error as Error).name!=='AbortError') message((error as Error).message);
    } finally {
      if (this.ticket===ticket) this.stop();
    }
  }
  proceed() {
    if (this.running) this.stop();
    else void this.run(true);
  }
  stop() {
    this.ticket++;
    this.engine.cancel();
    if (!this.running || !this.report) return;
    this.running=false;
    const t=this.history();
    if (t.world.tick>this.report.tick && t.current.epochs.at(-1)?.events[0].kind!=='return')
      t.mark([{kind:'return',text:this.report.advance ? 'Fast-forward ended' : 'Expedition survey'}]);
    this.hud.report(this.report,false);
    this.hud.refresh();
    void this.save();
  }
  dismiss(scrub:boolean) {
    const report=this.report;
    if (this.running || !report) return;
    this.report=undefined;
    this.hud.close();
    if (scrub) void this.hud.elapsedHistory(report.tick);
    else if (this.resume) this.hud.pause(false);
    void this.save();
  }
}
