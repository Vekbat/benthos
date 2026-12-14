import type { Branch, Epoch, Timelines } from '../history/timelines';
import type { Census } from '../sim/journal';
import { HZ } from '../sim/storage';

const colors=['#efb77d','#81d6cf','#b69cda','#e78c90','#bccc8e','#88b5e4'];
const pad=(n:number)=>String(n).padStart(2,'0');
export function stamp(tick:number) {
  const t=Math.floor(tick/HZ);
  return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(pad).join(':');
}
const node=(id:string)=>document.getElementById(id)!;
const metrics={population:'Population',predators:'Predator ratio',biomass:'Active biomass · E',clades:'Living clades'};
type Metric=keyof typeof metrics;
function value(m:Metric,n:number) {
  if (m==='predators') return (100*n).toFixed(1)+'%';
  return Math.round(n).toLocaleString('en-US')+(m==='biomass' ? ' E' : '');
}

// The labels are 10 px monospace. Merge intersecting labels after clamping
// them to the plot, including a cluster right at either end of the tape.
function markers(forks:number[],cursor:number) {
  function label(at:number,count:number,head:boolean) {
    const stem=count>1 ? 'Forks' : count ? 'Fork' : '';
    const text=head ? (stem ? stem+' · Cursor' : 'Cursor') : stem;
    const half=text.length*3.1;
    const center=Math.min(354-half,Math.max(45+half,at));
    return {at,count,head,text,center,left:center-half,right:center+half};
  }
  const entries=[...forks.map(at=>label(at,1,false)),label(cursor,0,true)];
  const groups:typeof entries=[];
  for (let item of entries.sort((a,b)=>a.at-b.at)) {
    while (groups.length && groups.at(-1)!.right+6>item.left) {
      const last=groups.pop()!;
      item=label(item.head ? item.at : last.at,last.count+item.count,last.head || item.head);
    }
    groups.push(item);
  }
  return groups.map(({text,center})=>
    '<text class="marker" text-anchor="middle" x="'+center+'" y="0">'+text+'</text>').join('');
}

export class Comparison {
  private metric:Metric='population';
  private signature='';
  private structure='';
  private lastEpoch='';
  constructor(private history:()=>Timelines,select:(id:string)=>void,jump:(tick:number)=>void) {
    node('branch-tree').onclick=e=>{
      const button=(e.target as Element).closest('button');
      if (button) select(button.dataset.branch!);
    };
    node('metrics').onclick=e=>{
      const button=(e.target as Element).closest('button');
      if (!button) return;
      this.metric=button.dataset.metric as Metric;
      for (const b of node('metrics').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b===button));
      this.update(true);
    };
    node('epochs').onclick=e=>{
      const button=(e.target as Element).closest('button');
      if (button) jump(Number(button.dataset.tick));
    };
  }
  reset() { this.signature=this.structure=this.lastEpoch=''; }
  update(force=false,cursor=this.history().world.tick) {
    const t=this.history(), b=t.current, w=t.world, list=t.book.branches;
    const signature=[b.id,b.epochs.length,list.length,Math.floor(w.tick/15),b.samples.length,
      cursor===w.tick ? '' : cursor].join('/');
    if (!force && signature===this.signature) return;
    this.signature=signature;
    const structure=list.length+b.id;
    if (this.structure!==structure) {
      this.structure=structure;
      const rows:string[]=[];
      const add=(branch:Branch,depth:number)=>{
        const i=list.indexOf(branch), root=depth===0;
        rows.push('<button class="timeline" data-branch="'+branch.id+'" aria-pressed="'+(b===branch)+
          '" style="--ink:'+colors[i]+';--depth:'+depth+'"><i></i><span>Timeline '+branch.id+
          (root ? '' : '<small>From '+branch.parent+' · '+stamp(branch.forkTick)+'</small>')+
          '</span><time></time></button>');
        for (const child of list) if (child.parent===branch.id) add(child,depth+1);
      };
      add(list[0],0);
      node('branch-tree').innerHTML=rows.join('');
      node('branch-limit').textContent=list.length+' / 6';
    }
    for (const branch of list) {
      const label=node('branch-tree').querySelector('[data-branch="'+branch.id+'"] time')!;
      label.textContent=stamp(branch.tip);
    }
    const lastEpoch=b.id+b.epochs.length;
    if (this.lastEpoch!==lastEpoch) {
      this.lastEpoch=lastEpoch;
      const fragment=document.createDocumentFragment();
      const jump=(e:Epoch)=>{
        const btn=document.createElement('button');
        btn.dataset.tick=String(e.tick);
        btn.dataset.kind=e.events[0].kind;
        const time=document.createElement('time');
        time.textContent=stamp(e.tick);
        const note=document.createElement('span');
        const title=e.events.map(event=>event.text).join(' · ');
        note.textContent=e.key.startsWith('core/') && e.events[0].kind!=='generation'
          ? 'G'+e.generation+' · '+title : title;
        btn.append(time,note);
        btn.title='Jump to generation '+e.generation+' · tick '+e.tick;
        return btn;
      };
      for (let i=b.epochs.length-1;i>=0;i--) {
        const e=b.epochs[i];
        if (e.key) { fragment.append(jump(e)); continue; }
        // Keep the physical checkpoints in easy reach, with every event
        // in between still available for an exact, potentially long replay.
        const last=i;
        while (i && !b.epochs[i-1].key) i--;
        const first=i;
        const details=document.createElement('details'),heading=document.createElement('summary');
        heading.textContent=(last-first+1)+' recorded events · G'+b.epochs[first].generation+'–'+e.generation;
        const hint=document.createElement('small');
        hint.textContent='Select an event to replay from the preceding checkpoint. This can take a minute.';
        details.append(heading,hint);
        details.ontoggle=()=>{
          if (details.open && !details.querySelector('button')) {
            for (let j=last;j>=first;j--) details.append(jump(b.epochs[j]));
          }
        };
        fragment.append(details);
      }
      node('epochs').replaceChildren(fragment);
    }
    this.chart(list,cursor);
  }

  private chart(branches:Branch[],tick:number) {
    const m=this.metric, origin=branches[0].samples[0].tick, end=Math.max(...branches.map(b=>b.tip));
    let low=Infinity,high=-Infinity;
    const points:Census[][]=branches.map(branch=>{
      const samples=branch.samples;
      for (const sample of samples) { low=Math.min(low,sample[m]); high=Math.max(high,sample[m]); }
      // Retain true local extremes, independent of display density.
      if (samples.length<=710) return samples;
      const reduced=[samples[0]];
      const stride=Math.ceil(samples.length/350);
      for (let i=1;i<samples.length-1;i+=stride) {
        let min=i,max=i;
        for (let j=i+1;j<Math.min(i+stride,samples.length-1);j++) {
          if (samples[j][m]<samples[min][m]) min=j;
          if (samples[j][m]>samples[max][m]) max=j;
        }
        reduced.push(samples[Math.min(min,max)],samples[Math.max(min,max)]);
      }
      reduced.push(samples.at(-1)!);
      return reduced;
    });
    const margin=Math.max(m==='predators' ? 0.002 : 1,(high-low)*0.12);
    low=Math.max(0,low-margin); high+=margin;
    const x=(at:number)=>(51+296*(at-origin)/Math.max(1,end-origin)).toFixed(2);
    const y=(n:number)=>(10+104*(high-n)/(high-low)).toFixed(2);
    const grid=[high,(high+low)/2,low].map(n=>'<path class="gridline" d="M51 '+y(n)+'h296"/>'+
      '<text x="44" y="'+(+y(n)+3)+'" text-anchor="end">'+value(m,n).replace(' E','')+'</text>').join('');
    const axis='<text x="51" y="137">'+stamp(origin)+'</text><text text-anchor="end" x="347" y="137">'+stamp(end)+'</text>';
    const forkX=[...new Set(branches.slice(1).map(branch=>+x(branch.forkTick)))].sort((a,b)=>a-b);
    const forks=forkX.map(at=>'<path class="split-line" d="M'+at+' 8v110"/>').join('');
    const cursor=+x(tick);
    const curves=points.map((series,i)=>{
      const tip=series.at(-1)!;
      const line=series.map(p=>x(p.tick)+','+y(p[m])).join(' ');
      return '<polyline stroke="'+colors[i]+'" points="'+line+'"/><circle fill="'+colors[i]+
        '" cx="'+x(tip.tick)+'" cy="'+y(tip[m])+'" r="2.6"/>';
    }).join('');
    const graph=node('divergence');
    graph.innerHTML=grid+axis+forks+curves+'<path class="playhead" d="M'+cursor+' 8v110"/>'+markers(forkX,cursor);
    graph.setAttribute('aria-label',metrics[m]+' across '+branches.length+' timelines. Cursor '+stamp(tick)+
      branches.slice(1).map(b=>'. '+b.id+' forked at '+stamp(b.forkTick)).join(''));
    const tips=branches.every(b=>b.tip===b.samples.at(-1)!.tick);
    node('comparison').innerHTML='<small>'+(tips ? 'Branch tips' : 'Latest surveys')+'</small>'+
      branches.map((branch,i)=>{
        const last=branch.samples.at(-1)!;
        return '<span style="--ink:'+colors[i]+'" title="Survey at '+stamp(last.tick)+'"><i></i>'+branch.id+
          ' <b>'+value(m,last[m])+'</b></span>';
      }).join('');
  }
}
