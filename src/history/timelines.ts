import { pack, snapshotTick, unpack } from '../sim/snapshot';
import { advance, type World } from '../sim/world';
import { census, Observer, type Census, type EventNote } from '../sim/journal';
import { applyCommand, validate, type Command } from '../sim/sandbox';
import type { Expedition } from '../sim/expedition';
import { HZ } from '../sim/storage';
import { Recent, WINDOW, type Checkpoint } from './recent';
import type { Archive } from './archive';

export const MAX_BRANCHES=6;
export type Epoch = {key:string; tick:number; generation:number; events:EventNote[]; changes?:number};
export type Branch = {
  id:string; parent:string; forkTick:number; tip:number;
  epochs:Epoch[]; samples:Census[]; changes:{tick:number; commands:Command[]}[];
};
export type Book = {active:string; branches:Branch[]};
export type Replay = (bytes:Uint8Array,steps:number)=>Promise<World>;
const localReplay:Replay=async (bytes,n)=>advance(unpack(bytes),n);

function append(branch:Branch,sample:Census) {
  const list=branch.samples;
  if (list.at(-1)?.tick===sample.tick) list.pop();
  list.push(sample);
}

export class Timelines {
  readonly recent=new Recent();
  readonly book:Book;
  private readonly observer:Observer;
  private revision=0;
  private pinned=-1;
  private stroke:Command[]=[];
  private notes:EventNote[]=[];

  constructor(readonly world:World,readonly archive:Archive,private replay:Replay=localReplay,book?:Book) {
    this.observer=new Observer(world);
    this.book=book ?? {active:'A',branches:[{
      id:'A',parent:'',forkTick:world.tick,tip:world.tick,epochs:[],samples:[census(world)],changes:[],
    }]};
    if (!book) this.mark([{kind:'origin',text:'Expedition began'}]);
    this.recent.add(world,pack(world));
  }
  get current() { return this.book.branches.find(b=>b.id===this.book.active)!; }
  get past() { return this.world.tick<this.current.tip; }
  get painting() { return this.stroke.length>0; }
  get first() { return this.current.epochs[0].tick; }
  get canFork() { return this.book.branches.length<MAX_BRANCHES; }

  // Call once after every real step. Traversing an existing future never
  // mutates its telemetry, event list, or high-water mark.
  record() {
    const b=this.current, w=this.world;
    if (w.tick<=b.tip) {
      let edited=false;
      for (const change of b.changes) if (change.tick===w.tick) {
        for (const command of change.commands) applyCommand(w,command);
        edited=true;
      }
      this.observer.sync(w);
      return edited;
    }
    b.tip=w.tick;
    const events=this.observer.after(w);
    if (w.tick%HZ===0 || events) append(b,census(w));
    if (events) this.mark(events);
    else if (w.tick-b.epochs.at(-1)!.tick>=WINDOW) this.mark([{kind:'survey',text:'Seafloor survey'}]);
    this.recent.add(w);
    return false;
  }

  // A brush gesture can contain many bounded segments. They render
  // immediately, but produce one intervention epoch when the stroke ends.
  intervene(command:Command,more=false) {
    const w=this.world,reason=validate(w,command);
    if (reason) throw RangeError(reason);
    if (this.past) {
      if (command.kind==='release') applyCommand(unpack(pack(w)),command);
      this.fork();
    }
    const notes=applyCommand(w,command);
    if (!this.stroke.length) this.notes=notes;
    this.stroke.push(structuredClone(command));
    if (!more) this.seal();
    return notes[0].text;
  }
  seal() {
    if (!this.stroke.length) return;
    const w=this.world,b=this.current;
    b.changes.push({tick:w.tick,commands:this.stroke});
    if (this.stroke.some(c=>c.kind==='sculpt')) this.recent.invalidateGround();
    this.stroke=[];
    append(b,census(w));
    const bytes=pack(w);
    this.mark(this.notes,bytes);
    this.recent.add(w,bytes);
  }

  mark(events:EventNote[],bytes=pack(this.world)) {
    const b=this.current, w=this.world;
    if (this.past) throw Error('Fork before changing recorded time');
    const key=b.id+'/'+b.epochs.length;
    this.archive.write(key,bytes);
    b.epochs.push({key,tick:w.tick,generation:w.generation,events,changes:b.changes.length});
    this.pinned=-1;
    this.observer.sync(w);
  }
  // A worker owns a copy. Only the caller that still owns this tip may
  // import its result. A local core is a lazy checkpoint, while a journal
  // entry between cores is reconstructed by the normal exact replay path.
  absorb(batch:Expedition,fromTick:number) {
    const w=this.world,b=this.current;
    if (this.painting || this.past || w.tick!==fromTick) throw Error('The timeline has moved');
    const next=unpack(batch.state);
    if (next.tick<fromTick || next.seed!==w.seed || next.preset!==w.preset || next.size!==w.size)
      throw Error('Incompatible expedition');
    for (const {tick,generation,events,bytes,core} of batch.epochs) {
      const key=bytes ? b.id+'/'+b.epochs.length : core!==undefined ? 'core/'+core : '';
      if (bytes) this.archive.write(key,bytes);
      b.epochs.push({key,tick,generation,events,changes:b.changes.length});
    }
    for (const sample of batch.samples) append(b,sample);
    Object.assign(w,next);
    append(b,census(w));
    b.tip=w.tick;
    this.pinned=-1;
    this.observer.sync(w);
    this.recent.clear();
    this.recent.add(w,batch.state);
    this.revision++;
  }
  pin() {
    const b=this.current;
    if (this.past || this.pinned===b.tip) return;
    this.archive.write(b.id+'/head',pack(this.world));
    this.pinned=b.tip;
  }
  fork() {
    if (!this.canFork) throw RangeError('All six timelines are in use');
    this.pin();
    const w=this.world,parent=this.current;
    const id=String.fromCharCode(65+this.book.branches.length);
    const child:Branch={
      id,parent:parent.id,forkTick:w.tick,tip:w.tick,
      epochs:parent.epochs.filter(e=>e.tick<=w.tick),
      samples:parent.samples.filter(s=>s.tick<=w.tick),
      changes:parent.changes.filter(s=>s.tick<=w.tick),
    };
    this.book.branches.push(child);
    this.book.active=id;
    append(child,census(w));
    this.recent.truncate(w.tick);
    this.mark([{kind:'fork',text:'Forked from '+parent.id}]);
    this.recent.add(w,pack(w));
    this.revision++;
    return child;
  }

  // For an old branch, a prefix consists only of immutable references.
  // The newest epoch wins over a regular anchor at the same tick.
  private async nearest(b:Branch,tick:number):Promise<Checkpoint> {
    if (tick===b.tip) {
      const head=await this.archive.read(b.id+'/head');
      if (head && snapshotTick(head)===tick) return {tick,bytes:head};
    }
    const anchor=b===this.current ? this.recent.anchor(tick) : undefined;
    for (let i=b.epochs.length-1;i>=0;i--) {
      const e=b.epochs[i];
      if (e.tick>tick) continue;
      if (anchor && anchor.tick>e.tick) return anchor;
      if (!e.key) continue;
      const bytes=await this.archive.read(e.key);
      if (bytes) return {tick:e.tick,bytes,changes:e.changes};
    }
    if (anchor) return anchor;
    throw Error('No readable checkpoint for that time');
  }

  preview(tick:number) { return this.recent.preview(tick,this.world.size); }
  async epochPreview(tick:number) {
    const cp=await this.nearest(this.current,tick);
    return unpack(cp.bytes);
  }
  cancel() { this.revision++; }
  async seek(tick:number,branch=this.book.active) {
    const b=this.book.branches.find(b=>b.id===branch);
    if (!b || !Number.isInteger(tick) || tick<b.epochs[0].tick || tick>b.tip)
      throw RangeError('Time outside this expedition');
    const ticket=++this.revision;
    if (b===this.current && tick===this.world.tick) return true;
    this.pin();
    const cp={...await this.nearest(b,tick)};
    if (this.revision!==ticket) return false;
    // Ordinarily the last intervention is itself a full epoch. If a
    // browser has evicted its bytes, replay commands from the durable log.
    // An older readable epoch may share its tick with one or more missing
    // strokes. Count the edits already committed to that particular image.
    const first=cp.changes??b.changes.findIndex(change=>change.tick>cp.tick);
    for (let i=first;i>=0 && i<b.changes.length;i++) {
      const change=b.changes[i];
      if (change.tick>tick) break;
      const at=await this.replay(cp.bytes,change.tick-cp.tick);
      if (ticket!==this.revision) return false;
      for (const command of change.commands) applyCommand(at,command);
      cp.bytes=pack(at);
      cp.tick=change.tick;
    }
    const state=await this.replay(cp.bytes,tick-cp.tick);
    if (this.revision!==ticket) return false;
    if (b!==this.current) {
      this.recent.clear();
      this.book.active=b.id;
      this.pinned=b.tip;
    }
    Object.assign(this.world,state);
    this.recent.invalidateGround();
    this.observer.sync(this.world);
    return true;
  }

  async switchTo(id:string) {
    const b=this.book.branches.find(b=>b.id===id);
    if (!b) throw RangeError('Unknown branch');
    return this.seek(b.tip,id);
  }
}
