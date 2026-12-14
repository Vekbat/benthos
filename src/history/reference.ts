// Lazy, local checkpoints of the real seed-42 run. No network assets enter
// the optical path. Only the requested generation is read and inflated.
import seriesURL from '../assets/series.json?url';
import type { Census } from '../sim/journal';
import type { Expedition, Goal, Observation } from '../sim/expedition';
import { pack, unpack } from '../sim/snapshot';
import { createWorld, type World } from '../sim/world';

const files=import.meta.glob<string>('../assets/*.bths.gz',{eager:true,query:'?url',import:'default'});
type Core={generation:number; tick:number; hash:string};
type Series={
  origin:string;
  cores:Core[];
  events:Observation[];
  samples:Census[];
  leaders:Expedition['shifts'];
};

let index:Promise<Series>|undefined;
async function series() {
  if (!index) index=fetch(seriesURL).then(response=>{
    if (!response.ok) throw Error('The expedition index is unavailable');
    return response.json();
  });
  try { return await index; }
  catch (error) { index=undefined; throw error; }
}

async function verify(bytes:Uint8Array,expected:string) {
  // SubtleCrypto requires a secure context. A phone on an HTTP LAN can
  // still verify the gzip checksum and the binary's tick, seed and cohort.
  if (!crypto.subtle) return;
  const digest=await crypto.subtle.digest('SHA-256',bytes as Uint8Array<ArrayBuffer>);
  const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  if (hex!==expected) throw Error('Reference checkpoint mismatch');
}

export async function readCore(generation:number,deep=false) {
  let world:World;
  if (!generation) world=createWorld(42);
  else {
    const url=files['../assets/history-'+generation+'.bths.gz'];
    if (!url) throw Error('Unknown generation');
    const [data,response]=await Promise.all([series(),fetch(url)]);
    const checkpoint=data.cores.find(c=>c.generation===generation);
    if (!checkpoint || !response.ok) throw Error('The requested checkpoint is unavailable');
    let bytes=new Uint8Array(await response.arrayBuffer());
    // Some static hosts already decode a .gz via Content-Encoding.
    if (bytes[0]===31 && bytes[1]===139) {
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      bytes=new Uint8Array(await new Response(stream).arrayBuffer());
    }
    await verify(bytes,checkpoint.hash);
    world=unpack(bytes);
    if (world.seed!==42 || world.tick!==checkpoint.tick || world.generation!==generation || world.preset!=='rift')
      throw Error('Incompatible reference checkpoint');
    if (!deep) return bytes;
  }
  if (deep) world.preset='deep';
  return pack(world);
}

// The digest identifies the initial condition. A canonical history may
// have stopped between cores. Its entire prefix must be free of commands.
export async function referenceBatch(w:World,goal:Goal,canonical:boolean,throughTick=Infinity):Promise<Expedition|undefined> {
  if (!canonical || w.seed!==42 || w.size!==128 || (w.preset!=='rift' && w.preset!=='deep') ||
      w.edits || w.ledger.whale || goal.generation<=w.generation) return;
  const data=await series();
  const end=data.cores.filter(c=>c.generation<=goal.generation && c.tick>w.tick && c.tick<=throughTick).at(-1);
  if (!end) return;
  const exact=data.cores.find(c=>c.tick===w.tick);
  if (w.tick===0 || exact) {
    // Deep History uses identical ecology and a distinct preset tag.
    await verify(pack({...w,preset:'rift'}),exact?.hash??data.origin);
  }
  const state=await readCore(end.generation,w.preset==='deep');
  const included=({tick}:{tick:number})=>tick>w.tick && tick<=end.tick;
  const epochs:Expedition['epochs']=data.events.filter(included).map(e=>({...e}));
  for (const core of data.cores.filter(included)) {
    const at=epochs.find(e=>e.tick===core.tick);
    if (at) at.core=core.generation;
    else epochs.push({tick:core.tick,generation:core.generation,core:core.generation,
      events:[{kind:'generation',text:'Generation '+core.generation}]});
  }
  epochs.sort((a,b)=>a.tick-b.tick);
  return {remaining:{...goal},state,epochs,samples:data.samples.filter(included),shifts:data.leaders.filter(included)};
}
