// Epoch records are immutable. Only named branch heads and the expedition
// manifest may be replaced. IDB serializes transactions on the same stores.
export interface Archive {
  write(key:string,bytes:Uint8Array):void;
  read(key:string):Promise<Uint8Array|undefined>;
  flush():Promise<void>;
}

export class MemoryArchive implements Archive {
  private data=new Map<string,Uint8Array>();
  write(key:string,bytes:Uint8Array) { this.data.set(key,bytes); }
  async read(key:string) { return this.data.get(key); }
  async flush() {}
}

export function openDatabase():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('benthos-expeditions',1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      db.createObjectStore('epochs');
      db.createObjectStore('expeditions');
    };
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('Database upgrade blocked'));
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>db.close();
      resolve(db);
    };
  });
}

export function readRecord<T>(db:IDBDatabase,store:string,key:string):Promise<T|undefined> {
  return new Promise((resolve,reject)=>{
    const r=db.transaction(store).objectStore(store).get(key);
    r.onsuccess=()=>resolve(r.result);
    r.onerror=()=>reject(r.error);
  });
}

export class IndexedArchive implements Archive {
  private pending=new Set<Promise<void>>();
  private cores=new Map<number,Promise<Uint8Array>>();
  // Preserve the origin and each branch tip even in private browsing. The
  // deterministic engine can recover a missing intermediate from an elder.
  private fallback=new Map<string,Uint8Array>();
  private failed=false;
  constructor(readonly db:IDBDatabase|undefined,readonly namespace:string,private warn:()=>void,
    private core?:(generation:number)=>Promise<Uint8Array>) {}
  private unavailable(key:string,bytes?:Uint8Array) {
    if (!this.failed) { this.failed=true; this.warn(); }
    if (bytes && (key==='A/0' || key.endsWith('/head'))) this.fallback.set(key,bytes);
  }
  write(key:string,bytes:Uint8Array) {
    const db=this.db;
    if (!db) { this.unavailable(key,bytes); return; }
    const task=new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('epochs','readwrite');
      tx.objectStore('epochs').put(bytes,this.namespace+'/'+key);
      tx.commit?.();
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    }).then(()=>{ this.fallback.delete(key); },()=>this.unavailable(key,bytes));
    this.pending.add(task);
    void task.then(()=>this.pending.delete(task));
  }
  async read(key:string) {
    if (key.startsWith('core/')) {
      // Asset eviction can slow replay but never strands the timeline.
      if (!this.core) return;
      const generation=Number(key.slice(5));
      const request=this.cores.get(generation)??this.core(generation);
      this.cores.delete(generation);
      this.cores.set(generation,request);
      if (this.cores.size>3) this.cores.delete(this.cores.keys().next().value!);
      try { return await request; }
      catch { this.cores.delete(generation); return; }
    }
    await this.flush();
    const bytes=this.fallback.get(key);
    if (bytes || !this.db) return bytes;
    try { return await readRecord<Uint8Array>(this.db,'epochs',this.namespace+'/'+key); }
    catch { this.unavailable(key); return undefined; }
  }
  async flush() { await Promise.all(this.pending); }
}
