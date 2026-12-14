import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { createWorld, advance, step, type World } from '../src/sim/world';
import { pack, unpack } from '../src/sim/snapshot';
import { balance } from '../src/sim/energy';

function sample(n: number, f: () => void, prepare?: (i:number)=>void) {
  const times = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    prepare?.(i);
    const t = performance.now();
    f();
    times[i] = performance.now() - t;
  }
  times.sort();
  return {median:+times[Math.ceil(n*0.5)-1].toFixed(4),p95:+times[Math.ceil(n*0.95)-1].toFixed(4)};
}

console.log(process.version,cpus()[0].model,process.arch,'seed 42 · ms');
for (const size of [96,128]) {
  const initial = pack(createWorld(42,3000,size));
  const evolved = advance(unpack(initial),300);
  for (let i=0;i<50;i++) unpack(pack(evolved));
  // The population is endogenous. Measure the exact 3,000 load over 30
  // pre-mortality bursts without disabling any behavior. Reset outside the
  // timer. Also time a continuous run with actual deaths, births and splits.
  let w = unpack(initial);
  const steady = sample(1200,()=>step(w),i=>{
    if (i%40===0) w=unpack(initial);
    assert.equal(w.count,3000);
  });
  assert.equal(w.count,3000);
  assert.equal(balance(w),0);
  let bytes = pack(w), restored: World = w;
  const take = sample(300,()=>{ bytes=pack(w); });
  const restore = sample(300,()=>{ restored=unpack(bytes); });
  assert.ok(Buffer.from(pack(restored)).equals(bytes));
  let min = evolved.count, max = min;
  const rolling = sample(1200,()=>step(evolved),()=>{
    min = Math.min(min,evolved.count);
    max = Math.max(max,evolved.count);
  });
  assert.equal(balance(evolved),0);
  console.log({size,organisms:w.count,step:steady,bytes:bytes.byteLength,take,restore,
    live:{step:rolling,min,max,generation:evolved.generation,finalBytes:pack(evolved).length}});
}
