import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balance, quantize, stock } from '../src/sim/energy';
import { ancestors, inheritPedigree } from '../src/sim/lineage';
import { evaluate, Motor, physiology } from '../src/sim/policy';
import { pack, unpack } from '../src/sim/snapshot';
import { ACTIVATIONS, Gene, GENE_COUNT, makeOrganisms, PEDIGREE, POLICY_WEIGHTS } from '../src/sim/storage';
import { advance, createWorld, step } from '../src/sim/world';

test('the complete 10 by 6 by 5 network matches a scalar reference, including all motor biases', () => {
  const w = createWorld(16,300);
  step(w);
  const a = w.organisms;
  assert.equal(ACTIVATIONS,21);
  for (let i=0;i<w.count;i++) {
    const q: number = i*ACTIVATIONS, p: number = i*POLICY_WEIGHTS;
    for (let row=0;row<11;row++) {
      const hidden = row<6, first=hidden ? 0 : 10, n=hidden ? 10 : 6;
      let sum = hidden ? 0 : a.policy[p+90+row-6];
      for (let k=0;k<n;k++) {
        const weight = hidden ? p+row*n+k : p+60+(row-6)*n+k;
        sum += a.brain[q+first+k]*a.policy[weight];
      }
      assert.equal(a.brain[q+10+row],Math.fround(Math.tanh(sum)));
    }
  }
  const response = a.brain[Motor.Turn];
  a.policy[90]+=1;
  evaluate(a,0);
  assert.ok(a.brain[Motor.Turn]>response);
});

test('phenotypic costs, mobility and digestive specialization are heritable trade-offs', () => {
  const w = createWorld(44,2);
  const g = w.organisms.genes, s = w.senses;
  g.fill(0.35);
  g[Gene.PropulsionPower] = 0.6;
  g[Gene.BenthicAffinity] = 0.91;
  g.copyWithin(GENE_COUNT,0,GENE_COUNT);
  g[GENE_COUNT+Gene.ArmorPlates]=0.98;
  g[GENE_COUNT+Gene.Camouflage]=0.91;
  g[GENE_COUNT+Gene.MouthSpec]=0.94;
  g[GENE_COUNT+Gene.OffspringInvestment]=0.91;
  physiology(w,0); physiology(w,1);
  assert.ok(s.speed[1]<s.speed[0] && s.cost[1]>s.cost[0]);
  assert.ok(s.plant[0]>30*s.plant[1] && s.meat[1]>4*s.meat[0]);
  assert.ok(s.investment[1]>s.investment[0]);
});

test('compressed lineage keeps the founding genotype and recent unbroken chain at depth 1,024', () => {
  const a = makeOrganisms();
  for (let gen=0;gen<1024;gen++) {
    const i = gen%2;
    a.id[i]=gen+11; a.cladeId[i]=1+(gen>>7); a.generation[i]=gen;
    a.genes[i*GENE_COUNT]=gen/1024;
    a.genes[i*GENE_COUNT+Gene.MouthSpec]=0.71;
    inheritPedigree(a,1-i,i);
  }
  const history=ancestors(a,0);
  assert.equal(history.length,PEDIGREE);
  assert.equal(a.samples[0],history.length);
  assert.equal(history[0].id,11);
  assert.deepEqual(history.slice(-8).map(c=>c.generation),[1016,1017,1018,1019,1020,1021,1022,1023]);
  for (const entry of history) {
    assert.equal(entry.id,entry.generation+11);
    assert.equal(entry.cladeId,1+(entry.generation>>7));
    assert.ok(Math.abs(entry.genes[0]-entry.generation/1024)<0.002);
    assert.ok(Math.abs(entry.genes[Gene.MouthSpec]-0.71)<0.002);
  }
});

test('an isolated dark bed only receives snow while death transfers existing reserves', () => {
  const w = createWorld(256,60,96);
  for (const vent of w.vents) { vent.phase='dormant'; vent.intensity=0; }
  w.fields.sulfide.fill(0);
  w.fields.temperature.fill(2);
  // Force terminal age and verify that the removed slot is not creating food.
  w.senses.lifespan[1]=1;
  advance(w,25);
  assert.equal(w.ledger.geothermal,0);
  assert.ok(w.ledger.deaths>=1 && w.ledger.snow>0 && w.ledger.recycled>0);
  assert.equal(balance(w),0);
  assert.deepEqual(pack(unpack(pack(w))),pack(w));
});

test('hungry hunters can strike sooner after a small meal, with all transfers balanced', () => {
  function encounter(reserve: number, protection: number) {
    const w=createWorld(42,2), a=w.organisms;
    w.tick=94;
    a.age[0]=a.age[1]=w.tick;
    a.lastBite[0]=1;
    a.genes.fill(0.4);
    a.genes[Gene.MouthSpec]=0.88;
    a.genes[Gene.DormancyCapacity]=0;
    a.genes[GENE_COUNT+Gene.BenthicAffinity]=0.88;
    a.genes[GENE_COUNT+Gene.ArmorPlates]=protection;
    a.policy.fill(0);
    a.policy[92]=3;
    a.x.set([30,30.9]); a.y.set([62,62]); a.z.set([1.25,0]);
    physiology(w,0); physiology(w,1);
    a.energy[0]=quantize(w.senses.capacity[0]*reserve);
    a.energy[1]=w.senses.capacity[1];
    w.spatial.rebuild(a,2);
    w.ledger.initial=stock(w);
    step(w);
    assert.equal(balance(w),0);
    return w.ledger.hunted;
  }
  const fed=encounter(0.8,0.1);
  const lean=encounter(0.18,0.1);
  const shielded=encounter(0.18,0.9);
  assert.equal(fed,0);
  assert.ok(lean>shielded && shielded>0);
});
