import { summarize, type Report } from '../sim/expedition';
import { HZ } from '../sim/storage';
import type { World } from '../sim/world';

const el=(id:string)=>document.getElementById(id)!;
const count=(n:number,word:string)=>n.toLocaleString('en-US')+' '+word+(n===1 ? '' : 's');

function elapsed(seconds:number) {
  const days=Math.floor(seconds/86400),hours=Math.floor(seconds/3600)%24,min=Math.floor(seconds/60)%60;
  return [days && count(days,'day'),hours && count(hours,'hour'),min && count(min,'minute')].filter(Boolean).join(' ');
}

export function chronicle(world:World,report:Report,branch:string,running:boolean) {
  const s=summarize(world,report),manual=!!report.advance;
  el('report-title').textContent=manual ? (s.complete ? 'Field Notes' : 'Fast-Forward') : 'While You Were Away';
  el('report-branch').textContent='Timeline '+branch;
  el('elapsed-away').textContent=(manual ? 'Lab run' : elapsed(report.seconds)+' away')+'  ·  '+
    (s.generations ? count(s.generations,'generation') : (s.ticks/HZ).toFixed(1)+' s simulated');
  const list=el('observations');
  list.replaceChildren();
  const line=(text:string,species?:string)=>{
    const li=document.createElement('li');
    li.textContent=text;
    if (species) {
      const em=document.createElement('em');
      em.textContent=species;
      li.append(em);
    }
    list.append(li);
  };
  if (s.eruptions || s.collapses) line(count(s.eruptions,'eruption')+' and '+count(s.collapses,'vent collapse')+'.');
  if (s.splits || s.extinctions) line(count(s.splits,'new lineage')+' and '+count(s.extinctions,'extinction')+'.');
  if (!s.eruptions && !s.collapses && !s.splits && !s.extinctions && s.ticks)
    line('No eruptions, collapses or changes to the lineage tree.');
  if (s.leader && s.ticks) {
    if (s.initialLeader!==s.leader) {
      line('',s.leader);
      const previous=document.createElement('em');
      previous.textContent=s.initialLeader;
      list.lastElementChild!.append(' overtook ',previous,' as the most abundant lineage.');
    }
    else if (s.shifts) line('The lead returned to ',s.leader);
    else line('The most abundant lineage remains ',s.leader);
  }
  if (s.ticks) line(count(world.count,'organism')+' across '+count(world.clades.filter(c=>c.population).length,'living clade')+'.');
  list.hidden=!list.children.length;
  el('progress').hidden=s.complete;
  el('continue-away').hidden=s.complete;
  if (!s.complete) {
    const remaining=report.remaining;
    const bar=el('progress-bar') as HTMLProgressElement;
    const target=remaining.generation-report.generation;
    bar.max=Math.max(1,target);
    bar.value=s.generations;
    el('progress-label').textContent=(running ? 'Simulating' : 'Paused')+' at generation '+world.generation+
      (remaining.generation>world.generation ? ' of '+remaining.generation : ' · '+remaining.tail+' ticks left');
    el('continue-away').textContent=running ? 'Stop here' : manual ? 'Continue' : 'Finish catch-up';
  }
  (el('scrub-away') as HTMLButtonElement).disabled=running || !s.ticks;
  (el('dismiss-away') as HTMLButtonElement).disabled=running;
}
