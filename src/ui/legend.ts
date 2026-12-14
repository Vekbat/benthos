import type { Lens } from '../config';
import { HZ } from '../sim/storage';
import type { World } from '../sim/world';
import { EXPOSURE } from '../view/migration';
import { swatch } from './biology';

const item=(color:string,label:string)=>'<span class="chip" style="--tint:'+color+'">'+label+'</span>';
const row=(items:string[])=>'<div class="legend-row">'+items.join('')+'</div>';
const heading=(label:string)=>'<h3>'+label+'</h3>';

export class Legend {
  private host=document.getElementById('legend')!;
  private last='';
  private survey=-1;
  update(w: World,lens: Lens,force=false) {
    const epoch=Math.floor(w.tick/HZ);
    const changes=lens!==this.last;
    if (!force && !changes && this.survey===epoch) return;
    this.survey=epoch;
    this.last=lens;
    const host=this.host;
    host.hidden=lens==='optical';
    host.dataset.lens=lens;
    if (!changes && !force && lens!=='trophic' && lens!=='clades') return;
    switch (lens) {
      case 'thermal':
        host.innerHTML=heading('Temperature · °C · 10° contours')+'<div class="scale"></div>'+
          '<div class="ticks mono"><span>2</span><span>15</span><span>30</span><span>55</span><span>90+</span></div>';
        break;
      case 'trophic': {
        const {productionRate:input,lossRate:loss}=w.ledger;
        const net=input-loss;
        host.innerHTML=row([item('#51c3ab','Mats'),item('#f2b854','H₂S')])+
          row([item('#92f3d3','Filter'),item('#ffdc8c','Grazer'),item('#db9bed','Scavenger'),item('#ff7964','Predator')])+
          '<div class="flux mono">+'+input.toFixed(1)+' in &nbsp;−'+loss.toFixed(1)+' loss &nbsp;<strong>'+
            (net>=0?'+':'')+net.toFixed(1)+' E/s</strong></div>';
        break;
      }
      case 'clades': {
        const clades=w.clades.filter(c=>c.population>0).sort((a,b)=>b.population-a.population);
        host.innerHTML=heading('Lineages · '+clades.length+' living')+
          '<div class="clade-key">'+clades.slice(0,5).map(c=>item(swatch(c.color),c.name)).join('')+
          (clades.length>5 ? '<span>+'+(clades.length-5)+' in Phylogeny</span>' : '')+'</div>';
        break;
      }
      case 'migration':
        host.innerHTML=heading('Tracks · '+EXPOSURE+' s exposure')+
          row([item('#86dfcc','Grazer'),item('#98ccff','Drifter'),item('#ecbcf1','Scavenger'),item('#ff8462','Hunter')]);
        break;
      case 'optical': host.replaceChildren(); break;
    }
  }
}
