import { pack, unpack } from '../sim/snapshot';
import { advance } from '../sim/world';

self.onmessage=(e:MessageEvent<{bytes:Uint8Array;steps:number}>)=>{
  const bytes=pack(advance(unpack(e.data.bytes),e.data.steps));
  self.postMessage(bytes,{transfer:[bytes.buffer]});
};
