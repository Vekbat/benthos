import type { SharedView } from '../share';
import type { Observatory } from '../view/observatory';
import type { Timelines } from './timelines';
import { ExpeditionEngine } from './worker';

export function prefixEnd(link:SharedView) {
  return Math.min(link.changes[0]?.tick??link.ticks,link.exposure??link.ticks);
}

// Replay into the isolated timeline through the usual intervention path.
// Long gaps run off-thread. Only the visible tail of a migration exposure
// needs the renderer to measure actual footprints at the regular cadence.
export async function retrace(link:SharedView,t:Timelines,view:Observatory,simulate:(n:number)=>void) {
  const w=t.world,engine=new ExpeditionEngine();
  const controls=document.getElementById('hud')!,progress=document.getElementById('replay-view')!;
  const label=progress.querySelector('span')!,button=progress.querySelector('button')!;
  const from=w.tick;
  let stopped=false,lastPaint=performance.now();
  const stop=()=>{ stopped=true; engine.cancel(); };
  const key=(e:KeyboardEvent)=>{ if (e.code==='Escape') stop(); };
  controls.inert=true;
  button.onclick=stop;
  window.addEventListener('keydown',key);
  const show=window.setTimeout(()=>{
    progress.hidden=false;
    view.draw(-1);
  },350);
  async function reach(tick:number) {
    while (w.tick<tick) {
      if (stopped) throw new DOMException('Replay stopped','AbortError');
      const gap=Math.min(tick,link.exposure??tick)-w.tick;
      if (gap>60 && w.count) {
        const start=w.tick;
        const result=await engine.run(w,{generation:w.generation,tail:gap},false,720);
        // Retain events, but don't fill the visitor's disk with a temporary
        // binary copy of every historical survey from a long-running dive.
        for (const e of result.epochs) if (e.tick<link.ticks-1800) delete e.bytes;
        t.absorb(result,start);
        if (w.tick===start) throw Error('Replay made no progress');
        view.restored();
      } else {
        simulate(Math.min(12,gap>0 ? gap : tick-w.tick));
      }
      if (w.tick===link.exposure) {
        view.migration.reset();
        view.migration.expose(w);
      }
      if (performance.now()-lastPaint>70) {
        label.textContent='Retracing the expedition · '+Math.floor(100*(w.tick-from)/(link.ticks-from))+'%';
        await new Promise(resolve=>setTimeout(resolve,0));
        lastPaint=performance.now();
      }
    }
  }
  try {
    for (const edit of link.changes) {
      await reach(edit.tick);
      for (const command of edit.commands) t.intervene(command,true);
      t.seal();
      view.edited(true);
      if (edit.commands.some(c=>c.kind==='release')) view.migration.reset();
    }
    await reach(link.ticks);
    if (stopped) throw new DOMException('Replay stopped','AbortError');
  } finally {
    clearTimeout(show);
    engine.cancel();
    window.removeEventListener('keydown',key);
    button.onclick=null;
    progress.hidden=true;
    controls.inert=false;
  }
}
