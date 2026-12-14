// Produce an optional, lazy local reference series from the unmodified
// seed-42 engine. Never bake an edited world or an invented genealogy.
import { writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { pack } from '../src/sim/snapshot';
import { createWorld, step } from '../src/sim/world';
import { balance } from '../src/sim/energy';
import { census, dominant, Observer, type Census, type EventNote } from '../src/sim/journal';

const w=createWorld(42), observer=new Observer(w);
const milestones=[1,5,10,20,25,40,60,80,100,120,130,140,160,180,200,220,240];
const digest=(data:Uint8Array)=>createHash('sha256').update(data).digest('hex');
const samples:Census[]=[census(w)];
const events:{tick:number;generation:number;events:EventNote[]}[]=[];
const cores:{tick:number;generation:number;hash:string}[]=[];
const leaders=[{tick:0,id:dominant(w)}];
const origin=digest(pack(w));
await mkdir('src/assets',{recursive:true});
for (const generation of milestones) {
  while (w.generation<generation) {
    step(w);
    const notes=observer.after(w);
    if (notes) events.push({tick:w.tick,generation:w.generation,events:notes});
    if (w.tick%30===0 || notes || w.generation===generation) {
      if (w.tick%150===0 || notes || w.generation===generation) samples.push(census(w));
      const id=dominant(w);
      if (id!==leaders.at(-1)!.id) leaders.push({tick:w.tick,id});
      if (balance(w)!==0) throw Error('Energy drift');
    }
  }
  const data=pack(w);
  const hash=digest(data);
  const core={tick:w.tick,generation,hash};
  cores.push(core);
  await writeFile('src/assets/history-'+generation+'.bths.gz',gzipSync(data,{level:9}));
  console.log('Reference',w.tick,w.count,w.clades.length,generation,hash);
}
await writeFile('src/assets/series.json',JSON.stringify({origin,cores,samples,events,leaders})+'\n');
