import { ACTIVATIONS, Form, Gene, morph, POLICY_WEIGHTS, type Organisms } from '../sim/storage';

export const niche = ['Mat grazer','Vent filter','Pelagic filter','Ambush predator','Scavenger'];
export const swatch = (rgb: number) => '#'+rgb.toString(16).padStart(6,'0');

// The ring stores eight morphological and dietary loci. Draw each generation
// independently so a change in armor, proportions or feeding plan is visible.
export function silhouette(g: Float32Array) {
  const size=0.61+0.42*g[Gene.BodyScale], length=0.88+0.24*g[Gene.AspectRatio];
  const shell=g[Gene.ArmorPlates], fins=g[Gene.PropulsionPower], mouth=g[Gene.MouthSpec];
  const repeat=(n: number,f:(i:number)=>string)=>Array.from({length:n},(_,i)=>f(i)).join('');
  const mirrored=(s:string)=>s+'<g transform="scale(-1 1)">'+s+'</g>';
  let art='';
  switch (morph(g,0)) {
    case Form.Tube: {
      art=[-12,-6,0,7,12].map((x,i)=>{
        const y=[-2,2,-8,-3,4][i]-g[Gene.ChemoSensitivity]*3;
        const stem='M'+(x*0.71)+' 14 Q'+x+' 7 '+x+' '+y;
        return '<path d="'+stem+'" stroke-width="'+(2.1+1.5*shell)+'"/><path fill="currentColor" d="M'+x+' '+y+'q-5 -5 -2 -10q3 3 2 6q2 -5 3 -6q2 6 -3 10Z"/>';
      }).join('');
      break;
    }
    case Form.Stalker:
      art='<path fill="currentColor" d="M-22 1Q-18 -6 -8 -4L-3 -'+(5+7*fins)+'L5 -3Q12 -1 17 -1L23 -6L21 0L23 6L17 1Q10 2 1 4L-7 '+(4+6*fins)+'L-6 4Q-16 5 -22 1Z"/>'+
        '<circle fill="#122532" stroke="none" cx="-16" cy="-1" r="1.1"/><path stroke="#122532" d="M-12 -3q3 3 0 6"/>';
      break;
    case Form.Medusa:
      art='<path fill="currentColor" d="M-14 -1C-15 -20 15 -20 14 -1Q7 2 0 -1Q-7 2 -14 -1Z"/>'+
        repeat(7,i=>'<path d="M'+(i*4-12)+' -1q-2 4 0 7t-1 '+(4+4*Math.sin(i*4)+5*fins)+'"/>');
      break;
    case Form.Crab:
      art=mirrored(repeat(4,i=>'<path stroke-width="1.8" d="M7 '+(i*4-6)+'l8 '+(i*4-7)+'l4 5"/>')+
        '<path fill="currentColor" d="M7 -6l2 -6l'+(4*mouth)+' -3l1 4l4 -2l-2 5l-5 2Z"/>')+
        '<ellipse fill="currentColor" rx="'+(7+4*shell)+'" ry="10"/>'+
        '<path stroke="#162633" d="M-7 -3q7 -2 14 0M-7 1q7 -2 14 0M-7 5q7 -2 14 0"/>';
      break;
    default:
      art='<path fill="currentColor" d="M-17 -3Q-8 -9 1 -5Q9 -3 12 4L19 4L16 8L11 9L7 5Q0 1 -5 2Q-14 4 -17 -3Z"/>'+
        '<path d="M-12 -3Q-18 -12 -24 -10M-12 -3Q-20 -7 -25 -3M7 3l3 '+(4+3*fins)+'"/>'+
        repeat(6,i=>'<path d="M'+(i*3-11)+' 0l-2 '+(4+shell*3)+'l3 3"/>')+
        '<path stroke="#152532" d="M-5 -6l-1 8M-1 -5l-1 7M3 -4l-2 6M7 -2L5 3"/>'+
        '<circle cx="-12" cy="-2" r="1.3" fill="#152532" stroke="none"/>';
  }
  return '<svg viewBox="-26 -18 52 36" aria-hidden="true"><g transform="scale('+(size*length)+' '+(size/length)+')">'+art+'</g></svg>';
}

const nerves=['Food','Gradient','Comfort','Heat','Prey','Danger','Kin','Barrier','Reserve','Signal',
  'Hidden 1','Hidden 2','Hidden 3','Hidden 4','Hidden 5','Hidden 6','Turn','Thrust','Feed','Light','Rest'];
const positive='#f7bb7e', negative='#78d4e5';

export class SparkWeb {
  private nodes: SVGCircleElement[];
  private edges: SVGPathElement[];
  private sources: number[]=[];
  constructor(svg: SVGSVGElement) {
    const at=(i:number)=>i<10 ? [63,9+14.5*i] : i<16 ? [169,14.25+24*(i-10)] : [279,18.25+28*(i-16)];
    const nodes=nerves.map((label,i)=>{
      const [x,y]=at(i);
      const name = i<10 ? '<text text-anchor="end" x="51" y="'+(y+3.3)+'">'+label+'</text>' :
        i<16 ? '' : '<text x="292" y="'+(y+3.3)+'">'+label+'</text>';
      return name+'<circle cx="'+x+'" cy="'+y+'" r="2.5"><title>'+label+'</title></circle>';
    });
    const edges=[];
    for (let dest=10;dest<21;dest++) {
      const [x,y]=at(dest);
      for (let src=dest<16 ? 0:10;src<(dest<16 ? 10:16);src++) {
        const [u,v]=at(src);
        edges.push('<path d="M'+u+' '+v+'C'+(u+42)+' '+v+' '+(x-42)+' '+y+' '+x+' '+y+'"/>');
        this.sources.push(src);
      }
    }
    svg.innerHTML=edges.join('')+nodes.join('');
    this.nodes=Array.from(svg.querySelectorAll('circle'));
    this.edges=Array.from(svg.querySelectorAll('path'));
  }
  update(a: Organisms, i: number) {
    const k=ACTIVATIONS*i;
    for (let j=0;j<ACTIVATIONS;j++) {
      const v=a.brain[k+j], node=this.nodes[j];
      node.setAttribute('r',(2.06+2.54*Math.min(1,Math.abs(v))).toFixed(2));
      node.setAttribute('fill',Math.abs(v)<0.04 ? '#5c7486' : v>0 ? positive : negative);
      node.firstElementChild!.textContent=nerves[j]+' '+v.toFixed(3);
    }
    for (let j=0;j<this.edges.length;j++) {
      const v=a.brain[k+this.sources[j]]*a.policy[POLICY_WEIGHTS*i+j], p=this.edges[j];
      const strength=Math.min(1,Math.abs(v)**0.61);
      p.setAttribute('stroke',v>=0 ? positive : negative);
      p.setAttribute('opacity',(0.115+0.84*strength).toFixed(2));
      p.setAttribute('stroke-width',(0.65+1.02*strength).toFixed(2));
    }
  }
}
