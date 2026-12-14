import { expedition, finished } from '../sim/expedition';
import { unpack } from '../sim/snapshot';
import { referenceBatch } from './reference';
import type { BatchRequest } from './worker';

self.onmessage=async (e:MessageEvent<BatchRequest>)=>{
  const {state,goal,deadline,canonical}=e.data;
  try {
    let w=unpack(state);
    // A missing asset never changes the experiment. Resume stepping the
    // supplied snapshot directly, including edits and arbitrary seeds.
    const reference=await referenceBatch(w,goal,canonical).catch(()=>undefined);
    if (reference) w=unpack(reference.state);
    let result=reference;
    if (!result || !finished(w,goal)) {
      result=expedition(w,goal,()=>Date.now()>=deadline);
      if (reference) {
        result.epochs.unshift(...reference.epochs);
        result.samples.unshift(...reference.samples);
        result.shifts.unshift(...reference.shifts);
      }
    }
    const transfer=[result.state.buffer];
    for (const record of result.epochs) if (record.bytes) transfer.push(record.bytes.buffer);
    self.postMessage(result,{transfer});
  } catch (error) {
    self.postMessage({error:(error as Error).message});
  }
};
