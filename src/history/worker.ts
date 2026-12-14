import type { Expedition, Goal } from '../sim/expedition';
import { pack } from '../sim/snapshot';
import type { World } from '../sim/world';

export interface BatchRequest {
  state:Uint8Array; goal:Goal; deadline:number; canonical:boolean;
}

// The worker has no access to the live arrays or IndexedDB. Termination
// during a preset change or pagehide discards only an uncommitted batch.
export class ExpeditionEngine {
  private worker?:Worker;
  private reject?:(error:Error)=>void;
  cancel() {
    this.worker?.terminate();
    this.worker=undefined;
    this.reject?.(new DOMException('Expedition interrupted','AbortError'));
    this.reject=undefined;
  }
  run(w:World,goal:Goal,canonical:boolean,budget:number) {
    if (this.reject) throw Error('Expedition already in progress');
    const start=Date.now();
    const worker=this.worker??=new Worker(new URL('./expedition.worker.ts',import.meta.url),{type:'module'});
    const state=pack(w);
    const request:BatchRequest={state,goal,canonical,deadline:start+budget};
    return new Promise<Expedition>((resolve,reject)=>{
      const timeout=window.setTimeout(()=>{
        this.cancel();
      },budget+400);
      const done=()=>{ clearTimeout(timeout); this.reject=undefined; };
      this.reject=error=>{ done(); reject(error); };
      worker.onerror=()=>{
        done();
        this.cancel();
        reject(Error('Could not run the expedition worker'));
      };
      worker.onmessage=(event:MessageEvent<Expedition|{error:string}>)=>{
        done();
        if ('error' in event.data) reject(Error(event.data.error));
        else resolve(event.data);
      };
      worker.postMessage(request,[state.buffer]);
    });
  }
}
