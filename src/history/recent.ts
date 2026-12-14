import { Edit } from '../sim/fields';
import { pack } from '../sim/snapshot';
import { clamp, DOMAIN, Gene, GENE_COUNT, HZ, smooth, TAU, WATER_COLUMN } from '../sim/storage';
import { emptyWorld, type World } from '../sim/world';

export const WINDOW=60*HZ;
const INTERVAL=3;
const STRIDE=22;
const SIDE=48;
const ANCHOR=120;
const LIMIT=112*1024*1024;

export type Checkpoint = {tick:number; bytes:Uint8Array; changes?:number};
type Layer={relief:World['fields']['relief']; refs:number};
type Frame = {
  tick:number;
  generation:number;
  count:number;
  pixels:Uint8Array;
  vents:World['vents'];
  falls:World['falls'];
  edits:number;
  layer?:Layer;
};
const byte=(v:number)=>Math.round(255*clamp(v));

// Quantize ONLY values the optical pass consumes. IDs stay intact across
// swaps, infant growth is baked into body size and headings wrap on a turn.
// Nothing in this format is ever used as an ecological initial condition.
function expose(w:World):Frame {
  const a=w.organisms, f=w.fields, n=w.size;
  const extra=w.edits & (Edit.Metals|Edit.Current) ? 3 : 0;
  const pixels=new Uint8Array(w.count*STRIDE+SIDE*SIDE*(3+extra+Number(!!w.falls.length)));
  let p=0;
  for (let i=0;i<w.count;i++) {
    const x=Math.round(a.x[i]*65535/DOMAIN), y=Math.round(a.y[i]*65535/DOMAIN);
    const j=i*GENE_COUNT, id=a.id[i], c=a.cladeId[i];
    const size=a.generation[i] ? 0.33+0.67*smooth(0,w.senses.mature[i],a.age[i]) : 1;
    pixels[p++]=x; pixels[p++]=x>>>8;
    pixels[p++]=y; pixels[p++]=y>>>8;
    pixels[p++]=byte(a.z[i]/WATER_COLUMN);
    pixels[p++]=Math.round(a.heading[i]*256/TAU);
    pixels[p++]=Math.round(a.phase[i]*256/TAU);
    pixels[p++]=byte(a.energy[i]/w.senses.capacity[i]);
    pixels[p++]=byte(a.withdrawn[i]); pixels[p++]=byte(a.signal[i]);
    pixels[p++]=w.senses.form[i];
    pixels[p++]=byte(size*a.genes[j]);
    pixels[p++]=byte(a.genes[j+Gene.AspectRatio]);
    pixels[p++]=byte(a.genes[j+Gene.ArmorPlates]);
    pixels[p++]=byte(a.genes[j+Gene.MouthSpec]);
    pixels[p++]=byte(a.genes[j+Gene.Camouflage]);
    pixels[p++]=c; pixels[p++]=c>>>8;
    pixels[p++]=id; pixels[p++]=id>>>8; pixels[p++]=id>>>16; pixels[p++]=id>>>24;
  }
  const scale=(n-1)/(SIDE-1);
  for (let y=0;y<SIDE;y++) for (let x=0;x<SIDE;x++) {
    const k=Math.round(y*scale)*n+Math.round(x*scale);
    pixels[p++]=byte(f.matBiomass[k]);
    pixels[p++]=byte((f.temperature[k]-2)/110);
    pixels[p++]=byte(f.sulfide[k]*0.59);
    if (w.falls.length) pixels[p++]=byte(f.detritus[k]*0.9);
    if (w.edits & (Edit.Metals|Edit.Current)) {
      pixels[p++]=byte(f.metals[k]);
      pixels[p++]=byte(0.5+f.flowX[k]/6);
      pixels[p++]=byte(0.5+f.flowY[k]/6);
    }
  }
  return {tick:w.tick,generation:w.generation,count:w.count,pixels,vents:w.vents.map(v=>({...v})),
    edits:w.edits,falls:w.falls.map(f=>({...f}))};
}

function develop(frame:Frame,w:World) {
  const b=frame.pixels,a=w.organisms,f=w.fields;
  w.tick=frame.tick;
  w.generation=frame.generation;
  w.count=frame.count;
  w.vents=frame.vents;
  w.edits=frame.edits;
  w.falls=frame.falls;
  if (frame.layer) f.relief=frame.layer.relief;
  let p=0;
  for (let i=0;i<frame.count;i++) {
    const j=i*GENE_COUNT;
    a.x[i]=(b[p++] | b[p++]<<8)*DOMAIN/65535;
    a.y[i]=(b[p++] | b[p++]<<8)*DOMAIN/65535;
    a.z[i]=b[p++]*WATER_COLUMN/255;
    a.heading[i]=b[p++]*TAU/256; a.phase[i]=b[p++]*TAU/256;
    a.energy[i]=b[p++]/255;
    a.withdrawn[i]=b[p++]/255; a.signal[i]=b[p++]/255;
    w.senses.form[i]=b[p++];
    a.genes[j]=b[p++]/255;
    a.genes[j+Gene.AspectRatio]=b[p++]/255;
    a.genes[j+Gene.ArmorPlates]=b[p++]/255;
    a.genes[j+Gene.MouthSpec]=b[p++]/255;
    a.genes[j+Gene.Camouflage]=b[p++]/255;
    a.cladeId[i]=b[p++] | b[p++]<<8;
    a.id[i]=b[p++] | b[p++]<<8 | b[p++]<<16 | b[p++]<<24;
    w.senses.radius[i]=0.24+a.genes[j];
  }
  const extra=Number(!!frame.falls.length);
  const stride=(w.edits & (Edit.Metals|Edit.Current) ? 6 : 3)+extra;
  const scale=(SIDE-1)/(w.size-1);
  for (let y=0,k=0;y<w.size;y++) for (let x=0;x<w.size;x++,k++) {
    const j=p+stride*(Math.round(y*scale)*SIDE+Math.round(x*scale));
    f.matBiomass[k]=b[j]/255;
    f.temperature[k]=2+b[j+1]*110/255;
    f.sulfide[k]=b[j+2]/(0.59*255);
    if (extra) f.detritus[k]=b[j+3]/(255*0.9);
    if (stride>=6) {
      f.metals[k]=b[j+3+extra]/255;
      f.flowX[k]=6*(b[j+4+extra]/255-0.5);
      f.flowY[k]=6*(b[j+5+extra]/255-0.5);
    }
  }
  return w;
}

const footprint=(frame:Frame)=>frame.pixels.byteLength+256+frame.vents.length*160+frame.falls.length*88;

// Only the active branch has a live ring. Exact anchors can thin under
// pressure without reducing the one-minute optical exposure. Older epochs
// and all inactive histories live in the archive.
export class Recent {
  private frames:Frame[]=[];
  private anchors:Checkpoint[]=[];
  private decoder?:World;
  private registry:World['clades']=[];
  private used=0;
  private layer?:Layer;
  invalidateGround() { this.layer=undefined; }
  private release(frame:Frame) {
    this.used-=footprint(frame);
    if (frame.layer && !--frame.layer.refs) this.used-=frame.layer.relief.byteLength;
  }

  get stats() {
    return {first:this.frames[0]?.tick,last:this.frames.at(-1)?.tick,previews:this.frames.length,
      anchors:this.anchors.length,bytes:this.used};
  }
  clear() {
    this.frames=[];
    this.anchors=[];
    this.used=0;
    this.registry=[];
    this.decoder=undefined;
    this.invalidateGround();
  }
  truncate(tick:number) {
    while (this.frames.length && this.frames.at(-1)!.tick>=tick) this.release(this.frames.pop()!);
    while (this.anchors.length && this.anchors.at(-1)!.tick>=tick) this.used-=this.anchors.pop()!.bytes.byteLength;
  }
  add(w:World,checkpoint?:Uint8Array) {
    if (w.tick%INTERVAL && !checkpoint) return;
    if (w.tick<=(this.frames.at(-1)?.tick ?? -1)) this.truncate(w.tick);
    // At most one off-grid image is provisional between regular exposures,
    // even when an operator edits every tick.
    if (this.frames.length>1 && this.frames.at(-1)!.tick%INTERVAL && w.tick-this.frames.at(-1)!.tick<INTERVAL)
      this.release(this.frames.pop()!);
    const frame=expose(w);
    if (w.edits & Edit.Relief) {
      const layer=this.layer??={relief:w.fields.relief.slice(),refs:0};
      if (!layer.refs++) this.used+=layer.relief.byteLength;
      frame.layer=layer;
    }
    this.registry=w.clades;
    this.frames.push(frame);
    this.used+=footprint(frame);
    while (this.frames[1]?.tick<=w.tick-WINDOW-INTERVAL) this.release(this.frames.shift()!);
    if (w.tick%ANCHOR===0 || !this.anchors.length) {
      const bytes=checkpoint ?? pack(w);
      this.anchors.push({tick:w.tick,bytes});
      this.used+=bytes.byteLength;
    }
    while (this.anchors.length && (this.anchors[1]?.tick<=w.tick-WINDOW-INTERVAL || this.used>LIMIT))
      this.used-=this.anchors.shift()!.bytes.byteLength;
  }
  anchor(tick:number) {
    for (let i=this.anchors.length-1;i>=0;i--) if (this.anchors[i].tick<=tick) return this.anchors[i];
  }
  preview(tick:number,size:number) {
    if (!this.frames.length || tick<this.frames[0].tick || tick>this.frames.at(-1)!.tick+INTERVAL) return;
    let lo=0,hi=this.frames.length-1;
    while (lo<hi) {
      const mid=(lo+hi+1)>>1;
      if (this.frames[mid].tick<=tick) lo=mid;
      else hi=mid-1;
    }
    const frame=this.frames[lo];
    if (!frame || tick-frame.tick>INTERVAL) return;
    if (!this.decoder) {
      this.decoder=emptyWorld(0,0,size);
      this.decoder.senses.capacity.fill(1);
    }
    this.decoder.clades=this.registry;
    return develop(frame,this.decoder);
  }
}
