import { HISTORY, HZ, morph, type Clade } from '../sim/storage';
import type { World } from '../sim/world';
import { niche, swatch } from './biology';

const crosshair='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2v6m0 8v6M2 12h6m8 0h6"/></svg>';

function history(c: Clade) {
  const n=Math.min(c.observations,HISTORY);
  const values=Array.from({length:n},(_,i)=>c.history[(c.observations-n+i)%HISTORY]);
  if (!c.extinctTick || n<2) values.push(c.population);
  const max=Math.max(...values,1), min=Math.min(...values);
  const range=Math.max(1,max-min,max*0.18);
  return values.map((v,i)=>((i*54)/(values.length-1)).toFixed(1)+','+(1.8+14*(max-v)/range).toFixed(1)).join(' ');
}

type Row = {
  name: HTMLButtonElement;
  target: HTMLButtonElement;
  niche: HTMLElement;
  count: HTMLElement;
  chart: SVGPolylineElement;
  item: HTMLElement;
  focus: number;
};

export class Atlas {
  private tree=document.getElementById('tree')!;
  private census=document.getElementById('census')!;
  private rows: Row[]=[];
  private expanded=new Map<number,boolean>();
  private tick=-1;
  private extinct=-1;
  private focus=0;
  private totals=new Uint16Array(0);
  private fitness=new Float32Array(0);
  private choices=new Uint32Array(0);
  constructor(private world:World, private trace:(id:number)=>void, private inspect:(id:number)=>void) {
    this.tree.addEventListener('click',e=>{
      const button=(e.target as Element).closest<HTMLButtonElement>('button');
      if (!button) return;
      const id=Number(button.closest<HTMLElement>('[data-clade]')!.dataset.clade);
      if (button.classList.contains('trunk')) {
        this.expanded.set(id,button.getAttribute('aria-expanded')!=='true');
        this.build();
      } else if (button.classList.contains('sample')) {
        this.update(this.focus,true);
        this.inspect(this.rows[id-1].focus);
      }
      else this.trace(id);
    });
  }

  private build() {
    const w=this.world;
    const kids: number[][]=Array.from({length:w.clades.length+1},()=>[]);
    for (const c of w.clades) kids[c.parentId].push(c.id);
    this.fitness=new Float32Array(kids.length*niche.length);
    this.choices=new Uint32Array(this.fitness.length);
    this.totals=new Uint16Array(kids.length*niche.length);
    // Retain each existing button when a new branch appears. Moving nodes
    // through the fragment must preserve scroll position and keyboard focus.
    const prev=document.activeElement as HTMLElement|null;
    const scroll=this.tree.scrollTop;
    const fragment=document.createDocumentFragment();
    // Registry order is topological, so one reverse sweep counts every
    // descendant, including fossils. A crowded atlas opens on its founders.
    const totals=new Uint32Array(kids.length);
    for (let k=w.clades.length-1;k>=0;k--) {
      const c=w.clades[k];
      totals[c.parentId]+=1+totals[c.id];
    }
    const dense=kids[0].some(id=>totals[id]>=5);
    const branch=(id:number,stem:string,hidden=false)=>{

      const c=w.clades[id-1];
      let row=this.rows[id-1];
      if (!row) {
        const item=document.createElement('div');
        item.className='branch';
        item.dataset.clade=String(c.id);
        item.style.setProperty('--tint',swatch(c.color));
        item.innerHTML='<button class="lineage" aria-pressed="false"><div class="fork"></div>'+
          '<div class="taxon"><em>'+c.name+'</em><span>G'+c.originGeneration+' · <small></small></span></div>'+
          '<div class="trend"><span></span><svg viewBox="0 0 54 18" aria-label="Population history"><polyline/></svg></div>'+
          '</button><button class="sample">'+crosshair+'</button>';
        const target=item.querySelector<HTMLButtonElement>('.sample')!;
        target.title='Follow a specimen of '+c.name;
        target.setAttribute('aria-label',target.title);
        row=this.rows[id-1]={item,target,name:item.querySelector('button')!,niche:item.querySelector('small')!,
          count:item.querySelector<HTMLElement>('.trend span')!,chart:item.querySelector('polyline')!,focus:0};
      }
      row.item.hidden=hidden;
      const collapsed=!c.parentId && !(this.expanded.get(id) ?? !dense);
      if (!c.parentId && totals[id]) {
        let toggle=row.item.querySelector<HTMLButtonElement>('.trunk');
        if (!toggle) {
          toggle=document.createElement('button');
          toggle.className='trunk';
          row.item.append(toggle);
        }
        toggle.setAttribute('aria-expanded',String(!collapsed));
        toggle.title=(collapsed ? 'Expand ' : 'Collapse ')+c.name+' · '+totals[id]+' descendants';
        toggle.setAttribute('aria-label',toggle.title);
        toggle.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>'+totals[id];
      }
      const fork=row.item.querySelector<HTMLElement>('.fork')!;
      fork.innerHTML=stem+'<i></i>';
      fork.classList.toggle('parent',kids[id].length>0 && !collapsed);
      row.name.title=(c.parentId ? 'Descended from '+w.clades[c.parentId-1].name : 'Founder')+
        ' · Origin at generation '+c.originGeneration+(c.extinctTick ? ' · Extinct at '+Math.floor(c.extinctTick/HZ)+' s' : '');
      fragment.append(row.item);
      kids[id].forEach((child,k)=>{
        branch(child,stem+'<s class="'+(k===kids[id].length-1 ? 'last' : '')+'"></s>',hidden || collapsed);
      });
    };
    for (const root of kids[0]) branch(root,'');
    this.tree.replaceChildren(fragment);
    if (prev && this.tree.contains(prev)) prev.focus({preventScroll:true});
    this.tree.scrollTop=scroll;
  }
  reveal(id:number) {
    let root=this.world.clades[id-1];
    while (root.parentId) root=this.world.clades[root.parentId-1];
    this.expanded.set(root.id,true);
    this.build();
    this.update(id,true);
    this.rows[id-1].item.scrollIntoView({block:'center'});
  }

  reset() {
    this.tick=this.extinct=-1;
    this.rows=[];
    this.expanded.clear();
    this.tree.replaceChildren();
  }

  update(focus: number, force=false) {
    const w=this.world, a=w.organisms;
    const rebuild=w.clades.length!==this.rows.length;
    if (!force && !rebuild && this.focus===focus && this.tick>=0 && w.tick-this.tick<10) return;
    if (rebuild) this.build();
    this.tick=w.tick;
    this.focus=focus;
    this.totals.fill(0);
    this.fitness.fill(-1);
    for (let i=0;i<w.count;i++) {
      const id=a.cladeId[i], form=w.senses.form[i];
      this.totals[id*niche.length+form]++;
      const value=a.energy[i]/w.senses.capacity[i]+0.28*w.senses.radius[i]+0.2*Math.min(8,a.generation[i])-
        a.dormant[i]*0.65;
      const key=id*niche.length+form;
      if (value>this.fitness[key]) {
        this.choices[key]=a.id[i];
        this.fitness[key]=value;
      }
    }
    let extinct=0;
    for (const c of w.clades) {
      const row=this.rows[c.id-1];
      const fossil=c.population===0;
      if (fossil) extinct++;
      if (fossil && row.item.classList.contains('fossil')) continue;
      const start=c.id*niche.length;
      let type=morph(c.centroid,0);
      for (let k=0;k<niche.length;k++) if (this.totals[start+k]>this.totals[start+type]) type=k;
      row.focus=this.choices[start+type];
      row.item.classList.toggle('fossil',fossil);
      row.target.disabled=row.name.disabled=fossil;
      row.name.setAttribute('aria-pressed',String(focus===c.id));
      row.count.textContent=fossil ? 'Fossil' : c.population.toLocaleString('en-US');
      row.niche.textContent=niche[type];
      row.chart.setAttribute('points',history(c));
      if (fossil && !rebuild) row.name.title+=' · Extinct at '+Math.floor(c.extinctTick/HZ)+' s';
    }
    if (rebuild || extinct!==this.extinct) {
      this.extinct=extinct;
      this.census.textContent=(w.clades.length-extinct)+' living · '+extinct+(extinct===1 ? ' fossil' : ' fossils');
    }
  }
}
