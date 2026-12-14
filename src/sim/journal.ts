import { Form } from './storage';
import type { World } from './world';

export type EventKind='origin'|'eruption'|'collapse'|'split'|'extinction'|'generation'|'survey'|'fork'|'intervention'|'departure'|'return';
export type EventNote={kind:EventKind; text:string};
export type Census = ReturnType<typeof census>;

// Keep the comparison axes in measured units. Biomass here is the available
// living reserve in E, excluding cysts, microbial mats and detritus.
export function census(w:World) {
  let predators=0, biomass=0, clades=0;
  for (let i=0;i<w.count;i++) {
    if (w.senses.form[i]>=Form.Stalker) predators++;
    if (!w.organisms.dormant[i]) biomass+=w.organisms.energy[i];
  }
  for (const c of w.clades) if (c.population) clades++;
  return {tick:w.tick,generation:w.generation,population:w.count,
    predators:w.count ? predators/w.count : 0,biomass,clades};
}

export function dominant(w:World) {
  let best=0, id=0;
  for (const c of w.clades) if (c.population>best) { best=c.population; id=c.id; }
  return id;
}

// Use ledger deltas for the two vent events. Several clades can split or
// disappear during one tick, so attach all notes to the same exact state.
export class Observer {
  private active=0;
  private eruptions=0;
  private collapses=0;
  private generation=0;
  private deaths=0;
  private clades=0;
  constructor(w:World) { this.sync(w); }
  sync(w:World) {
    this.active=0;
    for (let i=0;i<w.vents.length;i++) if (w.vents[i].phase!=='dormant') this.active|=1<<i;
    this.eruptions=w.ledger.eruptions;
    this.collapses=w.ledger.collapses;
    this.deaths=w.ledger.deaths;
    this.clades=w.clades.length;
    this.generation=w.generation;
  }
  after(w:World) {
    let events:EventNote[]|undefined;
    const l=w.ledger;
    if (l.eruptions!==this.eruptions || l.collapses!==this.collapses) {
      for (let i=0;i<w.vents.length;i++) {
        const v=w.vents[i];
        if (!(this.active & 1<<i) && v.phase==='erupting') (events??=[]).push({kind:'eruption',text:'Vent '+(i+1)+' erupted'});
        if ((this.active & 1<<i) && v.phase==='dormant')
          (events??=[]).push({kind:'collapse',text:'Vent '+(i+1)+' collapsed'});
      }
    }
    if (l.deaths!==this.deaths) {
      for (const c of w.clades) if (c.extinctTick===w.tick)
        (events??=[]).push({kind:'extinction',text:c.name+' went extinct'});
    }
    for (let i=this.clades;i<w.clades.length;i++)
      (events??=[]).push({kind:'split',text:w.clades[i].name+' emerged'});
    if (Math.floor(w.generation/10)>Math.floor(this.generation/10))
      (events??=[]).push({kind:'generation',text:'Generation '+w.generation});
    this.sync(w);
    return events;
  }
}
