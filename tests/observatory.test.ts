import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferGeometry, Float32BufferAttribute, DataUtils, Ray, Vector3 } from 'three';
import { lenses, readConfig } from '../src/config';
import { createWorld } from '../src/sim/world';
import { Form, Gene, GENE_COUNT, morph } from '../src/sim/storage';
import { silhouette } from '../src/ui/biology';
import { Bed } from '../src/view/bed';
import { Territory } from '../src/view/territory';

test('all five instruments have stable lens URLs and unsupported values open in optical mode', () => {
  assert.equal(lenses.length,5);
  for (const name of lenses) assert.equal(readConfig('?lens='+name).lens,name);
  assert.equal(readConfig('?lens=unknown').lens,'optical');
});

test('range colors and branch filtering come from the live clade census', () => {
  const w=createWorld(42,2), a=w.organisms, territory=new Territory();
  a.x[0]=30; a.y[0]=30; a.x[1]=90; a.y[1]=90;
  a.cladeId[0]=1; a.cladeId[1]=2;
  const {data,width}=territory.texture.image;
  function probe(u: number) {
    const i=4*Math.floor(width*u)*(width+1);
    return {color:data![i]*65536+data![i+1]*256+data![i+2],alpha:data![i+3]};
  }
  territory.survey(w,0);
  assert.equal(probe(0.25).color,w.clades[0].color);
  assert.equal(probe(0.75).color,w.clades[1].color);
  assert.equal(probe(0.5).alpha,0);
  territory.survey(w,1);
  assert.ok(probe(0.25).alpha>0);
  assert.equal(probe(0.75).alpha,0);
  a.x[0]=a.y[0]=60;
  territory.invalidate(); territory.survey(w,1);
  assert.equal(probe(0.25).alpha,0);
  assert.equal(probe(0.5).color,w.clades[0].color);
});

test('the picked and rendered support plane rises over loose rock without changing the basalt', () => {
  const bed=new Bed(createWorld(42,0));
  const geom=new BufferGeometry();
  const z=bed.at(60,60), outside=bed.supportAt(18,18);
  geom.setAttribute('position',new Float32BufferAttribute([57,57,z+1,63,57,z+3,60,63,z+2],3));
  geom.setIndex([0,1,2]);
  bed.addScree(geom);
  const {data,width}=bed.surface.image;
  const gpuHeight=DataUtils.fromHalfFloat(data![4*Math.floor(width*width/2)]);
  assert.ok(Math.abs(bed.supportAt(60,60)-(z+2))<1e-5);
  assert.ok(Math.abs(bed.supportAt(60,60)-gpuHeight)<0.005);
  assert.equal(bed.at(60,60),z);
  assert.equal(bed.supportAt(18,18),outside);
  const v={...createWorld(42,0).vents[0],x:53,y:60,radius:2,growth:0};
  geom.translate(0,0,4);
  bed.addCollar({site:0,z,cone:geom},v);
  assert.ok(Math.abs(bed.supportAt(60,60)-(z+2))<1e-5);
  bed.growCollar(0,1);
  assert.ok(Math.abs(bed.supportAt(60,60)-(z+6))<1e-5);
  bed.growCollar(0,0.5);
  assert.ok(Math.abs(bed.supportAt(60,60)-(z+3))<1e-5);
  bed.growCollar(0,0);
  assert.ok(Math.abs(bed.supportAt(60,60)-(z+2))<1e-5);
});

test('a small crawler straddling a crevice sits above the actual basalt triangles', () => {
  const bed=new Bed(createWorld(42,0));
  const floor=bed.geometry, vertices=floor.getAttribute('position'), triangles=floor.getIndex()!;
  const n=Math.round(Math.sqrt(vertices.count))-1;
  // A generation 56 shrimp at tick 60,000 on seed 2026 exposed the difference
  // between filtered height samples and the triangles of this steep joint.
  const x=102.2054672, y=21.6643848, angle=-1.2373745, scale=0.199;
  const slopes=new Float32Array(2);
  for (const [u,v] of [[x,y],[x-0.09,y+0.075],[x+0.055,y-0.057]]) {
    const cell=Math.floor(u*n/120)+n*(n-1-Math.floor(v*n/120));
    const ray=new Ray(new Vector3(u,v,100),new Vector3(0,0,-1));
    const point=(k:number)=>new Vector3().fromBufferAttribute(vertices,triangles.getX(k));
    const hit=(k:number)=>ray.intersectTriangle(point(k),point(k+1),point(k+2),false,new Vector3());
    const surface=hit(cell*6) ?? hit(cell*6+3);
    assert.ok(surface && Math.abs(surface.z-bed.supportAt(u,v))<0.0001);
    const z=bed.stanceAt(u,v,angle,scale,slopes);
    assert.ok(z>=surface.z && z<surface.z+scale);
    assert.ok(slopes.every(s=>Number.isFinite(s) && Math.abs(s)<1.71));
  }
});

test('pedigree miniatures distinguish the five inherited shapes and respond to within-clade change', () => {
  const w=createWorld(), shapes=new Set<string>();
  for (let form=Form.Shrimp;form<=Form.Crab;form++) {
    const slot=w.senses.form.indexOf(form);
    assert.ok(slot>=0 && slot<w.count);
    const g=w.organisms.genes.slice(slot*GENE_COUNT,(slot+1)*GENE_COUNT);
    assert.equal(morph(g,0),form);
    const svg=silhouette(g);
    assert.doesNotMatch(svg,/NaN|undefined|Infinity/);
    shapes.add(svg);
    g[Gene.BodyScale]=1-g[Gene.BodyScale];
    assert.notEqual(silhouette(g),svg);
  }
  assert.equal(shapes.size,5);
});
