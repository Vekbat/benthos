import type { Preset } from '../config';
import { type World } from '../sim/world';
import { starter } from '../sim/presets';
import { pack, unpack } from '../sim/snapshot';
import { HZ } from '../sim/storage';
import type { Expedition, Report } from '../sim/expedition';
import { IndexedArchive, readRecord } from './archive';
import { readCore, referenceBatch } from './reference';
import { Timelines, type Book, type Replay } from './timelines';
import { ExpeditionEngine } from './worker';

interface Saved {
  state:Uint8Array;
  book:Book;
  namespace:string;
  lastActiveAt:number;
  canonical:boolean;
  paused:boolean;
  report?:Report;
}
export interface Start {
  world:World;
  temporary?:boolean;
  namespace:string;
  canonical:boolean;
  book?:Book;
  lastActiveAt?:number;
  paused?:boolean;
  report?:Report;
  prefix?:Expedition;
}

function slot(preset:Preset,seed:number) {
  return preset+'/'+(preset==='deep' ? 42 : seed);
}

type Departure=Pick<Saved,'namespace'|'lastActiveAt'|'paused'|'report'> & {
  base:number; active:string; changes:number; tip:number; cursor:number;
};
const departureKey=(w:World)=>'benthos-departure/'+slot(w.preset,w.seed);

// Each starter has its own slot. The manifest, cursor and clock are one
// structured clone in a single transaction, even when the cursor is behind
// the branch tip. The epochs store queues before this transaction.
export class Expeditions {
  private temporary=false;
  private warned=false;
  private current?:Start;
  constructor(private db:IDBDatabase|undefined,private notice:(message:string)=>void,private replay:Replay) {}
  private unavailable=()=>{
    if (this.warned) return;
    this.warned=true;
    this.notice('Storage unavailable · This expedition is temporary');
  };
  get namespace() { return this.current?.namespace; }
  canonical(history:Timelines) {
    return !!this.current?.canonical && !history.current.changes.length;
  }

  async open(preset:Preset,seed:number,temporary=false,throughTick?:number):Promise<Start> {
    if (this.db && !temporary) {
      const data=await readRecord<Saved>(this.db,'expeditions',slot(preset,seed)).catch(()=>{
        // A failed read is not an empty slot. Never overwrite that world.
        temporary=true;
        this.unavailable();
      });
      if (data) {
        try {
          const world=unpack(data.state);
          const branch=data.book.branches.find(b=>b.id===data.book.active);
          if (world.preset!==preset || slot(preset,world.seed)!==slot(preset,seed) ||
              !branch || !branch.epochs.length || world.tick>branch.tip || world.tick<branch.epochs[0].tick)
            throw Error('Inconsistent expedition');
          const start={world,namespace:data.namespace,book:data.book,canonical:data.canonical,
            lastActiveAt:data.lastActiveAt,paused:data.paused,report:data.report};
          // A missing or unreadable hint must never invalidate a good save.
          return await this.recover(data,world).catch(()=>undefined) ?? start;
        } catch {
          // Leave the unreadable bytes available for recovery.
          this.notice('Saved history could not be read · Opening a temporary expedition');
          temporary=true;
        }
      }
    }
    const world=preset==='deep' ? starter('rift',42) : starter(preset,seed);
    if (preset==='deep') world.preset='deep';
    const namespace=crypto.getRandomValues(new Uint32Array(4)).join('-');
    const canonical=world.seed===42 && (preset==='rift' || preset==='deep');
    let prefix:Expedition|undefined;
    if (temporary && throughTick!==undefined) {
      // Linked ticks are absolute, even for a dive rewound before G120.
      // Never skip over an edit or the first visible migration footprint.
      if (canonical && throughTick>=1800)
        prefix=await referenceBatch(world,{generation:Infinity,tail:0},true,throughTick);
    } else if (preset==='deep') {
      prefix=await referenceBatch(world,{generation:120,tail:0},true);
      if (!prefix) throw Error('Deep History checkpoint unavailable');
    }
    return {world,namespace,canonical,prefix,temporary};
  }

  // WebKit can deliver pagehide, then discard an in-flight transaction
  // before the data reaches disk. Only a tiny synchronous cursor is needed.
  // Match the exact acknowledged save and command count before replaying.
  // A later save, another tab or an imported experiment wins over stale data.
  private async recover(saved:Saved,current:World):Promise<Start|undefined> {
    const raw=localStorage.getItem(departureKey(current));
    if (!raw) return;
    const mark:Departure=JSON.parse(raw);
    if (mark.namespace!==saved.namespace || mark.base!==saved.lastActiveAt ||
        !Number.isSafeInteger(mark.lastActiveAt) || mark.lastActiveAt<=mark.base ||
        !Number.isSafeInteger(mark.tip) || !Number.isSafeInteger(mark.cursor)) return;
    const branch=saved.book.branches.find(b=>b.id===mark.active);
    if (!branch || branch.changes.length!==mark.changes || mark.cursor<branch.epochs[0].tick ||
        mark.cursor>mark.tip || mark.tip<branch.tip || mark.tip-branch.tip>30*16*HZ) return;
    const {namespace,canonical}=saved;
    const book=structuredClone(saved.book),world=unpack(saved.state);
    const archive=new IndexedArchive(this.db,namespace,this.unavailable,g=>readCore(g,world.preset==='deep'));
    const t=new Timelines(world,archive,this.replay,book);
    if (mark.tip>branch.tip) {
      await t.switchTo(mark.active);
      const engine=new ExpeditionEngine();
      try {
        while (world.tick<mark.tip) {
          const from=world.tick;
          const batch=await engine.run(world,{generation:world.generation,tail:mark.tip-from},false,1030);
          t.absorb(batch,from);
          if (world.tick===from) return;
        }
      } finally { engine.cancel(); }
    }
    await t.seek(mark.cursor,mark.active);
    return {world,namespace,canonical,book,lastActiveAt:mark.lastActiveAt,paused:mark.paused,report:mark.report};
  }

  mount(start:Start,world:World) {
    this.releaseTemporary();
    this.temporary=!!start.temporary;
    if (!this.temporary && this.db) {
      this.warned=false;
      this.notice('');
    }
    if (!this.db) this.unavailable();
    const {namespace,book,prefix}=start;
    const deep=start.world.preset==='deep';
    Object.assign(world,start.world);
    const archive=new IndexedArchive(this.db,namespace,this.unavailable,g=>readCore(g,deep));
    const history=new Timelines(world,archive,this.replay,book);
    if (prefix) history.absorb(prefix,0);
    // The next save should keep only the live cursor, not the fetched copy.
    this.current={namespace,canonical:start.canonical,world,lastActiveAt:start.lastActiveAt};
    return history;
  }

  // Tick-addressed previews and debug restores get real IndexedDB epochs
  // while open. No persistent manifest can reference their private prefix.
  releaseTemporary() {
    if (!this.temporary || !this.db || !this.namespace) return;
    const prefix=this.namespace+'/';
    try {
      const tx=this.db.transaction('epochs','readwrite');
      tx.objectStore('epochs').delete(IDBKeyRange.bound(prefix,prefix+'\uffff'));
    } catch { this.unavailable(); }
  }

  // Start this transaction synchronously. Waiting for a promise before
  // issuing put() loses the final edits on a WebKit pagehide.
  save(history:Timelines,paused:boolean,report?:Report,leavingAt?:number):Promise<boolean> {
    if (this.temporary || !this.db || !this.current || history.painting) return Promise.resolve(false);
    const current=this.current,{namespace,canonical}=current;
    const lastActiveAt=leavingAt??Date.now();
    const w=history.world;
    if (leavingAt && current.lastActiveAt) {
      const mark:Departure={namespace,base:current.lastActiveAt,lastActiveAt,paused,report,
        active:history.book.active,changes:history.current.changes.length,tip:history.current.tip,cursor:w.tick};
      try { localStorage.setItem(departureKey(w),JSON.stringify(mark)); }
      catch { /* The full IndexedDB transaction still runs in restricted storage. */ }
    }
    try {
      const tx=this.db.transaction(['expeditions','epochs'],'readwrite');
      const state=pack(w);
      const data:Saved={state,book:history.book,namespace,lastActiveAt,paused,report,canonical};
      tx.objectStore('expeditions').put(data,slot(w.preset,w.seed));
      // Start committing in this task. A page exit can tear down the
      // document before IndexedDB reaches its automatic commit turn.
      tx.commit?.();
      return new Promise<boolean>(resolve=>{
        tx.oncomplete=()=>{ current.lastActiveAt=lastActiveAt; resolve(true); };
        tx.onabort=()=>{ this.unavailable(); resolve(false); };
      });
    } catch {
      this.unavailable();
      return Promise.resolve(false);
    }
  }
}
