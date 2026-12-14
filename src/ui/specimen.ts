import { ancestors } from '../sim/lineage';
import { localTemperature } from '../sim/policy';
import { Behavior, Form, Gene, GENE_COUNT, HZ, morph } from '../sim/storage';
import type { World } from '../sim/world';
import { niche, silhouette, SparkWeb, swatch } from './biology';

const el=(s:string)=>document.getElementById(s)!;
const loci: [Gene,string][]=[
  [Gene.BodyScale,'Body size'],[Gene.ArmorPlates,'Armor'],[Gene.MouthSpec,'Carnivory'],[Gene.PropulsionPower,'Propulsion'],
  [Gene.ThermalOptimum,'Heat optimum'],[Gene.AspectRatio,'Elongation'],[Gene.Camouflage,'Camouflage'],
  [Gene.Bioluminescence,'Luminescence'],[Gene.BenthicAffinity,'Bed affinity'],[Gene.MetabolicRate,'Metabolism'],
  [Gene.ThermalBreadth,'Heat tolerance'],[Gene.ReproThreshold,'Breeding threshold'],
  [Gene.OffspringInvestment,'Brood investment'],[Gene.DormancyCapacity,'Dormancy'],
  [Gene.SexualAffinity,'Sexual affinity'],[Gene.ChemoSensitivity,'Chemosensitivity'],
];
const pc=(v:number)=>(v*100).toFixed(1)+'%';

export class Specimen {
  private web=new SparkWeb(document.querySelector<SVGSVGElement>('#web')!);
  private subject=0;
  private clade=0;
  private tick=-1;
  private lastMean=-1;
  private traits: HTMLElement[];
  private lineage: string[]=[];
  private parentage='';
  private lastId=0;
  private lastGeneration=0;
  private means=new Float64Array(GENE_COUNT*2);
  constructor(private world: World) {
    el('traits').innerHTML=loci.map(([,label])=>
      '<div class="trait"><span>'+label+'</span><div><i></i><b></b><u></u></div><output><span></span><span></span><span></span></output></div>').join('');
    this.traits=Array.from(document.querySelectorAll<HTMLElement>('.trait'));
    const expand=el('expand-traits'), sample=el('expand-line');
    expand.onclick=()=>{
      const open=expand.getAttribute('aria-expanded')!=='true';
      expand.setAttribute('aria-expanded',String(open));
      expand.textContent=open ? 'Fewer' : 'All 16';
      el('traits').classList.toggle('all',open);
    };
    sample.onclick=()=>this.pedigree(sample.getAttribute('aria-expanded')!=='true');
    el('ancestors').onclick=event=>{
      const button=(event.target as Element).closest<HTMLButtonElement>('.kin');
      if (!button) return;
      const active=button.getAttribute('aria-pressed')!=='true';
      const prev=document.querySelector('.kin[aria-pressed=true]');
      prev?.setAttribute('aria-pressed','false');
      button.setAttribute('aria-pressed',String(active));
      el('parents').textContent=active ? button.title : this.parentage;
    };
  }

  reset() { this.subject=0; }
  update(i: number, force=false) {
    const w=this.world, a=w.organisms;
    const newSubject=this.subject!==a.id[i];
    const changed=newSubject || this.clade!==a.cladeId[i];
    if (!force && !changed && w.tick>=this.tick && w.tick-this.tick<4) return;
    if (changed) {
      this.subject=a.id[i]; this.clade=a.cladeId[i];
      const c=w.clades[this.clade-1];
      el('binomial').textContent=c.name;
      el('niche').textContent=niche[w.senses.form[i]];
      el('inspector').style.setProperty('--clade',swatch(c.color));
      el('tag').textContent='#'+this.subject;
      el('generation-id').textContent='Gen '+a.generation[i];
      this.family(i);
      if (newSubject) {
        const expand=el('expand-traits');
        if (expand.getAttribute('aria-expanded')==='true') expand.click();
        document.querySelector('#inspector .scroll')!.scrollTop=0;
      }
    }
    this.tick=w.tick;
    const age=Math.floor(a.age[i]/HZ), reserve=a.energy[i]/w.senses.capacity[i];
    el('age').textContent=(age>=60 ? Math.floor(age/60)+'m ' : '')+age%60+'s old';
    const reacting=w.senses.form[i]===Form.Tube && a.behavior[i]===Behavior.Fleeing;
    el('behavior').textContent=!a.age[i] ? (a.generation[i] ? 'Newborn' : 'Founder') :
      reacting ? 'Retracting' : Behavior[a.behavior[i]];
    el('reserve').textContent=Math.round(reserve*100)+'%';
    el('reserve').title=a.energy[i].toFixed(3)+' of '+w.senses.capacity[i].toFixed(3)+' energy units';
    document.querySelector<HTMLElement>('.meter i')!.style.width=pc(reserve);
    el('burn').innerHTML=a.burn[i].toFixed(3)+'<small> E/s</small>';
    el('temperature').innerHTML=localTemperature(w,i).toFixed(1)+'<small> / '+w.senses.optimum[i].toFixed(1)+' °C</small>';
    this.web.update(a,i);
    if (force || changed || this.lastMean>this.tick || this.tick-this.lastMean>=HZ) this.compare(i);
  }

  private compare(i: number) {
    const w=this.world, a=w.organisms, stats=this.means;
    stats.fill(0);
    let relatives=0;
    for (let k=0;k<w.count;k++) {
      const same=a.cladeId[k]===this.clade;
      if (same) relatives++;
      for (let j=0;j<GENE_COUNT;j++) {
        const value=a.genes[k*GENE_COUNT+j];
        stats[j]+=value;
        if (same) stats[GENE_COUNT+j]+=value;
      }
    }
    this.lastMean=w.tick;
    for (let k=0;k<this.traits.length;k++) {
      const row=this.traits[k], [j,label]=loci[k];
      const self=a.genes[i*GENE_COUNT+j], clade=stats[j+GENE_COUNT]/relatives, rift=stats[j]/w.count;
      row.style.setProperty('--value',pc(self));
      row.style.setProperty('--relative',pc(clade));
      row.style.setProperty('--rift',pc(rift));
      const columns=row.querySelectorAll('output span');
      columns[0].textContent=self.toFixed(2);
      columns[1].textContent=clade.toFixed(2);
      columns[2].textContent=rift.toFixed(2);
      row.title=label+' · Specimen '+self.toFixed(3)+' · Clade '+clade.toFixed(3)+' · Rift '+rift.toFixed(3);
      row.setAttribute('aria-label',row.title);
    }
  }

  private family(i: number) {
    const w=this.world, a=w.organisms;
    const line=ancestors(a,i);
    const parents=[a.parentA[i],a.parentB[i]].filter(Boolean).map(id=>'#'+id);
    this.lastId=a.id[i]; this.lastGeneration=a.generation[i];
    line.push({id:this.subject,generation:a.generation[i],cladeId:this.clade,genes:a.genes.slice(i*GENE_COUNT,(i+1)*GENE_COUNT)});
    this.lineage=line.map(sample=>{
      const {id,generation,cladeId,genes}=sample;
      const c=w.clades[cladeId-1];
      const title=(generation===0 ? 'Founder · ' : '')+c.name+' #'+id+' · Gen '+generation+' · '+niche[morph(genes,0)];
      return '<button class="kin" aria-pressed="false" data-ancestor="'+id+'" title="'+title+'" aria-label="'+title+'" style="--tint:'+swatch(c.color)+'">'+
        silhouette(genes)+'<span>G'+generation+'</span></button>';
    });
    this.parentage=parents.length ? (parents.length===2 ? 'Parents ' : 'Budded from ')+parents.join(' × ') : 'Founding generation';
    this.pedigree(false);
  }

  private pedigree(expanded: boolean) {
    const n=this.lineage.length, toggle=el('expand-line');
    toggle.hidden=n<=5;
    toggle.textContent=expanded ? 'Fewer' : 'All '+n;
    toggle.setAttribute('aria-expanded',String(expanded));
    const set=expanded || n<=5 ? this.lineage : [0,1,2,3,4].map(k=>this.lineage[Math.round((n-1)*k/4)]);
    const strip=el('ancestors');
    el('parents').textContent=this.parentage;
    strip.innerHTML=set.join('');
    strip.setAttribute('aria-label','Lineage of #'+this.lastId+' from founder to generation '+this.lastGeneration);
  }
}
