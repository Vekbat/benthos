import { unpack } from '../sim/snapshot';
import { advance, type World } from '../sim/world';

// Long seeks never monopolize the render thread. The source anchor is
// cloned, not transferred out of the ring, so cancelling a seek is harmless.
export class ReplayEngine {
  private worker?:Worker;
  private reject?:(e:Error)=>void;
  cancel() {
    if (!this.reject) return;
    this.worker?.terminate();
    this.worker=undefined;
    this.reject(new DOMException('Seek superseded','AbortError'));
    this.reject=undefined;
  }
  run(bytes:Uint8Array,steps:number):Promise<World> {
    this.cancel();
    if (steps<2) return Promise.resolve(advance(unpack(bytes),steps));
    return new Promise((resolve,reject)=>{
      const worker=this.worker??=new Worker(new URL('./replay.worker.ts',import.meta.url),{type:'module'});
      this.reject=reject;
      worker.onmessage=e=>{
        this.reject=undefined;
        try { resolve(unpack(e.data)); } catch (error) { reject(error); }
      };
      worker.onerror=()=>{
        this.reject=undefined;
        worker.terminate();
        this.worker=undefined;
        reject(Error('The replay worker stopped'));
      };
      worker.postMessage({bytes,steps});
    });
  }
}
