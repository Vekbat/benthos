import { census, dominant, Observer, type Census, type EventNote } from './journal';
import { pack } from './snapshot';
import { HZ } from './storage';
import { step, type World } from './world';

export type Goal={generation:number; tail:number};
export type Observation={tick:number; generation:number; events:EventNote[]};
export type Expedition={
  samples:Census[];
  epochs:(Observation & {bytes?:Uint8Array; core?:number})[];
  shifts:{tick:number;id:number}[];
  state:Uint8Array;
  remaining:Goal;
};
export function awayGoal(w:World,seconds:number):Goal {
  if (!Number.isFinite(seconds) || seconds<0) throw RangeError('Invalid elapsed time');
  // An hour targets 20 inherited generations. For the remainder of a
  // generation, use the measured average of about 810 ecological steps.
  return {generation:w.generation+Math.floor(seconds/180),tail:Math.floor(seconds%180*4.5)};
}
export function finished(w:World,goal:Goal) {
  return !w.count || (w.generation>=goal.generation && !goal.tail);
}

// Batches stop only between complete ecological steps. The caller supplies
// the work budget. Continuing from a boundary is equivalent to one long run.
export function expedition(w:World,goal:Goal,stop:()=>boolean):Expedition {
  const observer=new Observer(w);
  const remaining={...goal},samples:Census[]=[],epochs:Expedition['epochs']=[],shifts:Expedition['shifts']=[];
  let leader=dominant(w), anchor=w.tick;
  while (!finished(w,remaining) && !stop()) {
    if (w.generation>=remaining.generation) remaining.tail--;
    step(w);
    const notes=observer.after(w);
    if (notes || w.tick%HZ===0) {
      samples.push(census(w));
      const next=dominant(w);
      if (next!==leader) { shifts.push({tick:w.tick,id:next}); leader=next; }
    }
    if (notes || w.tick-anchor>=60*HZ) {
      const events:EventNote[]=notes??[{kind:'survey',text:'Seafloor survey'}];
      epochs.push({tick:w.tick,generation:w.generation,events,bytes:pack(w)});
      anchor=w.tick;
      if (epochs.length===8) break;
    }
  }
  return {remaining,epochs,samples,shifts,state:pack(w)};
}

// Store the departure census with the cursor, so resuming a partial return
// after a reload cannot count a split twice or lose the original leader.
export type Report=ReturnType<typeof departure>;
export function departure(w:World,seconds:number,advance=0) {
  const remaining=advance ? {generation:w.generation+advance,tail:0} : awayGoal(w,seconds);
  return {
    seconds,remaining,tick:w.tick,generation:w.generation,advance,
    eruptions:w.ledger.eruptions,collapses:w.ledger.collapses,
    clades:w.clades.length,fossils:w.clades.filter(c=>c.extinctTick).length,
    leader:dominant(w),shifts:0,
  };
}
// A report can remain open over multiple visits. Only unfinished work
// carries forward. Completed fractional steps must never run twice.
export function extend(w:World,report:Report,seconds:number) {
  const extra=awayGoal(w,seconds);
  report.seconds+=seconds;
  report.remaining.generation=Math.max(report.remaining.generation,w.generation)+extra.generation-w.generation;
  report.remaining.tail+=extra.tail;
}
export function summarize(w:World,report:Report) {
  const leader=dominant(w);
  return {
    generations:w.generation-report.generation,ticks:w.tick-report.tick,
    eruptions:w.ledger.eruptions-report.eruptions,collapses:w.ledger.collapses-report.collapses,
    splits:w.clades.length-report.clades,extinctions:w.clades.filter(c=>c.extinctTick).length-report.fossils,
    initialLeader:w.clades[report.leader-1]?.name,leader:w.clades[leader-1]?.name,
    shifts:report.shifts,complete:finished(w,report.remaining),
  };
}
