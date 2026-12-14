import { quantize } from './energy';
import { Edit, sample, separated } from './fields';
import { distance, inheritPedigree, lostMember } from './lineage';
import { fieldCell, Motor, physiology, prohibited, sense } from './policy';
import { gaussian, random } from './random';
import { ACTIVATIONS, Behavior, clamp, DOMAIN, DT, Form, Gene, GENE_COUNT, HZ, MAX_ORGANISMS,
  POLICY_WEIGHTS, TAU, transferSlot, WATER_COLUMN } from './storage';
import type { World } from './world';

function move(w: World, i: number, sleeping: boolean) {
  const a = w.organisms, s = w.senses, type = s.form[i];
  const x = a.x[i], y = a.y[i], z = a.z[i], theta = a.heading[i];
  const j = i*GENE_COUNT, power = a.genes[j+Gene.PropulsionPower], f = w.fields;
  const pelagic = type===Form.Stalker || type===Form.Medusa;
  const phase = a.phase[i] + DT*(1+power*(pelagic ? 3.3 : 10))*(sleeping ? 0.09 : 1);
  a.phase[i] = phase>TAU ? phase-TAU : phase;
  if ((type===Form.Tube || sleeping) && !prohibited(w,x,y,s.radius[i],pelagic)) {
    a.vx[i] = a.vy[i] = a.vz[i] = 0;
    return 0;
  }
  const q = i*ACTIVATIONS, field = s.field[i], affinity = a.genes[j+Gene.BenthicAffinity];
  const fx = s.repelX[i], fy = s.repelY[i];
  const ax = s.ux[i], ay = s.uy[i];
  const thrust = 0.51+0.49*a.brain[q+Motor.Thrust];
  const alarm = s.threat[i], pursuing = s.prey[i]>=0;
  const speed = s.speed[i]*thrust*(1+0.45*alarm+(pursuing ? 0.19 : 0));
  const scatter = (random(w.rng)-0.5)*1.07;
  let torque = a.brain[q+Motor.Turn]*2.3 + scatter + (ax*fy-ay*fx)*1.9;
  if (!pursuing) torque += 0.27*Math.sin(phase*0.72+i);
  const current = pelagic ? 1/(1+0.28*z) : 0;
  // Crawl against contact normals. The speed bound keeps very crowded birth
  // sites from ejecting small juveniles through a neighboring shell.
  const strength = (pelagic ? 0.98 : 2.08)/Math.max(1,Math.abs(fx)+Math.abs(fy));
  let vx = speed*ax + fx*strength + f.flowX[field]*current;
  let vy = speed*ay + fy*strength + f.flowY[field]*current;
  const nx = x+vx*DT, ny = y+vy*DT;
  const slope = pelagic ? 0 : Math.abs(sample(f.height,x+ax*0.61,y+ay*0.61,w.size)-
    sample(f.height,x-ax*0.61,y-ay*0.61,w.size));
  const limit = 1.93+power*1.2-0.22*a.genes[j+Gene.ArmorPlates];
  if (prohibited(w,nx,ny,s.radius[i],pelagic) || slope>limit) {
    torque = (a.id[i]&1 ? -1 : 1)*3.38;
    if (slope>limit) {
      vx = vy = 0;
    } else {
      // Slide along the obstruction where possible, so a gregarious cohort
      // cannot jam against a hot fissure or a neighbor's carapace.
      const tangent = (a.id[i]&1 ? 1 : -1)*0.48;
      vx = -ay*tangent+fx*strength; vy = ax*tangent+fy*strength;
      if (prohibited(w,x+vx*DT,y+vy*DT,s.radius[i],pelagic)) vx=vy=0;
    }
    // A newly accreting cone displaces residents at its foot.
    if (prohibited(w,x,y,s.radius[i],pelagic)) {
      for (let k=0;k<w.vents.length;k++) {
        const v = w.vents[k];
        if (v.kind==='fissure' || !v.intensity) continue;
        const dx = x-v.x, dy = y-v.y, d = Math.sqrt(dx*dx+dy*dy+0.0001);
        if (d<3*v.radius+s.radius[i]) { vx=1.74*dx/d; vy=1.74*dy/d; break; }
      }
    }
  } else if (slope>0.74) {
    const friction = 1/(1+0.6*(slope-0.74)**2);
    vx*=friction; vy*=friction;
  }
  if (!pelagic && (w.edits & Edit.Relief) && separated(w,x,y,x+vx*DT,y+vy*DT)) {
    vx=vy=0;
    torque=(a.id[i]&1 ? -1 : 1)*3.38;
  }
  const angle = theta+clamp(torque,-3.55,3.55)*DT/(0.91+0.24*s.capacity[i]);
  a.heading[i] = angle>Math.PI ? angle-TAU : angle < -Math.PI ? angle+TAU : angle;
  a.vx[i]=vx; a.vy[i]=vy;
  a.x[i] = clamp(x+vx*DT,1,DOMAIN-1);
  a.y[i] = clamp(y+vy*DT,1,DOMAIN-1);
  if (pelagic) {
    const drifter = type===Form.Medusa;
    const cruise = drifter
      ? 8.7+7*(1-affinity)+4.2*Math.sin(2.39*a.id[i])+2.4*f.sulfide[field]
      : (pursuing ? 0.92+0.72*(1-affinity) : 2.41+3.1*(1-affinity));
    a.vz[i] = clamp((cruise-z)*(drifter ? 0.079 : 0.53)+0.23*Math.sin(phase),-1.08,1.26);
    a.z[i] = clamp(z+a.vz[i]*DT,drifter ? 7.3+3*a.genes[j] : 1.1,WATER_COLUMN);
  }
  return speed*speed + 0.19*(vx*vx+vy*vy);
}

function metabolize(w: World, i: number) {
  const a = w.organisms, s = w.senses, g = a.genes, j = i*GENE_COUNT, q = i*ACTIVATIONS;
  const reserve = a.energy[i]/s.capacity[i], temperature = s.temperature[i];
  const armor = g[j+Gene.ArmorPlates], ability = g[j+Gene.DormancyCapacity];
  const cold = Math.max(0,s.optimum[i]-temperature);
  const hot = Math.max(0,temperature-s.optimum[i]-23*armor);
  const exposure=w.fields.metals[s.field[i]];
  const stress = Math.max(0,Math.max(cold,hot)/s.tolerance[i]-0.72)+exposure*(1.54-1.13*armor);
  const rest = a.brain[q+Motor.Rest]+0.82*ability;
  const sleep = ability>0.16 && (reserve<0.32+0.14*ability || stress>0.53) &&
    rest>(a.dormant[i] ? 0.26 : 0.51) && s.threat[i]<0.67;
  a.dormant[i] = +sleep;
  const flash = a.brain[q+Motor.Light]+0.59*Math.sin(a.phase[i]*0.64+0.013*a.id[i]);
  const signal = a.signal[i] = sleep ? 0 : g[j+Gene.Bioluminescence]*clamp((flash-0.89)*2.73);
  const retraction = sleep ? 1 : s.form[i]===Form.Tube ? clamp(1.5*s.threat[i]+stress*0.52) : 0;
  a.withdrawn[i] += (retraction-a.withdrawn[i])*(retraction>0 ? 0.11 : 0.029);
  const exertion = move(w,i,sleep);
  const scald = Math.max(0,temperature-61-armor*27);
  const basal = s.cost[i]*(1+1.35*stress*stress);
  const burn = quantize((sleep ? basal*(0.39-0.31*ability) : basal)
    + (exertion*(0.0034+0.0025*armor)+0.0077*signal+0.0021*scald*scald)/HZ);
  const spent = Math.min(a.energy[i],burn), organic = quantize(spent*0.24);
  a.burn[i] = spent*HZ;
  a.energy[i] -= spent;
  w.fields.detritus[s.field[i]] += organic;
  w.ledger.respiration += spent;
  w.ledger.dissipated += spent-organic;
  a.behavior[i] = sleep ? Behavior.Dormant : s.threat[i]>0.34 ? Behavior.Fleeing :
    s.prey[i]>=0 ? Behavior.Hunting : signal>0.26 ? Behavior.Signaling :
    s.form[i]===Form.Tube ? Behavior.Filtering : s.form[i]===Form.Crab ? Behavior.Scavenging : Behavior.Foraging;
}

// Lost digestible fraction returns to the local sediment, never to the
// recipient twice. Reproduction and predation use the same energy units.
function feed(w: World, i: number) {
  const s = w.senses, a = w.organisms, f = w.fields, cell = s.field[i], type = s.form[i];
  const intent = 0.5+0.5*a.brain[i*ACTIVATIONS+Motor.Feed];
  const room = s.capacity[i]-a.energy[i];
  if (room<=0 || intent<0.08) return;
  const mass = 0.53+0.47*s.capacity[i];
  const rate = (0.7+0.57*a.genes[i*GENE_COUNT+Gene.MetabolicRate])*mass*intent/HZ;
  const yieldMeat = s.meat[i];
  if (!a.dormant[i] && type>=Form.Stalker) {
    const m = s.prey[i];
    const stalker = type===Form.Stalker;
    // A full stomach limits strike frequency. A lean animal has less to
    // digest after a glancing bite or a meal of small, well-armored prey.
    const hunger = clamp((room/s.capacity[i]-0.32)/0.48);
    const interval = (stalker ? 127 : 301)*(0.89+0.22*((a.id[i]*0.6437)%1))*(1-0.44*hunger);
    const ready = a.lastBite[i] ? w.tick-a.lastBite[i]>interval : a.age[i]>interval*(0.23+0.77*((a.id[i]*0.618034)%1));
    if (m>=0 && a.energy[m]>0 && intent>0.39 && ready) {
      const dx = a.x[i]-a.x[m], dy = a.y[i]-a.y[m], dz = a.z[i]-a.z[m];
      const reach = s.radius[i]+s.radius[m]+(stalker ? 1.06 : 0.47);
      if (dx*dx+dy*dy+0.61*dz*dz<reach*reach) {
        const shield = a.genes[m*GENE_COUNT+Gene.ArmorPlates];
        const bite = Math.min(a.energy[m],quantize((0.18+0.48*s.capacity[i])*(1-0.76*shield)*
          (a.dormant[m] ? 0.39 : 1)*(1-0.41*a.withdrawn[m])*intent));
        const gain = Math.min(room,quantize(bite*yieldMeat));
        a.energy[m] -= bite;
        a.energy[i] += gain;
        f.detritus[cell] += bite-gain;
        w.ledger.hunted += gain;
        w.ledger.strikes++;
        a.lastBite[i] = w.tick;
        if (!a.energy[m]) w.ledger.kills++;
        return;
      }
    }
    const scavenged = Math.min(f.detritus[cell],room,quantize(rate*(stalker ? 0.021 : 0.126)*
      f.detritus[cell]/(f.detritus[cell]+0.114)*yieldMeat));
    f.detritus[cell] -= scavenged;
    a.energy[i] += scavenged;
    w.ledger.scavenged += scavenged;
  }
  if (type>=Form.Stalker) return;
  if (type===Form.Medusa) {
    const pool = w.ledger.seston;
    const filtered = Math.min(room,pool,quantize(rate*0.109*s.plant[i]*(0.72+0.59*clamp(f.sulfide[cell]))*
      pool/(pool+0.65)*(a.dormant[i] ? 0.21 : 1)));
    w.ledger.seston -= filtered;
    w.ledger.consumed += filtered;
    a.energy[i] += filtered;
    return;
  }
  const mat = f.matBiomass[cell];
  const filter = type===Form.Tube;
  const supply = filter ? 0.49+0.56*clamp(2.1*f.sulfide[cell]) : 1;
  const grazing = (type===Form.Tube ? 0.082 : 0.131)*supply;
  const amount = rate*grazing*mat/(mat+0.126)*(a.dormant[i] ? 0.22 : 1);
  const eaten = Math.min(mat,quantize(amount/w.cellStock))*w.cellStock;
  const gain = Math.min(s.capacity[i]-a.energy[i],quantize(eaten*s.plant[i]));
  a.energy[i] += gain;
  f.matBiomass[cell] -= eaten/w.cellStock;
  f.detritus[cell] += eaten-gain;
  w.ledger.consumed += gain;
}

function offspring(w: World, i: number) {
  const a = w.organisms, s = w.senses, g = a.genes, j = i*GENE_COUNT;
  if (w.count===MAX_ORGANISMS || a.dormant[i] || a.energy[i]<s.capacity[i]*s.threshold[i] ||
      a.age[i]<s.mature[i] || w.tick-a.lastBrood[i]<s.mature[i]) return;
  // Crowding reduces the probability of a successful settlement. Eggs and
  // larvae still have to find an actual opening in the nearby garden.
  const density = s.neighbor[i];
  const capacity = (1-w.count/MAX_ORGANISMS);
  const competition = s.form[i]===Form.Stalker ? 4.8 : s.form[i]===Form.Crab ? 0.38 : s.form[i]===Form.Tube ? 0.176 : 0.018;
  const pressure = (s.form[i]===Form.Tube ? 0.208 : 0.29)*capacity*capacity/(1+competition*density*density);
  if (random(w.rng)>pressure) return;
  const type = s.form[i], tube = type===Form.Tube, pelagic = type===Form.Medusa || type===Form.Stalker;
  const k = s.mate[i];
  const sexual = k>=0 && a.energy[k]>0 && random(w.rng)<g[j+Gene.SexualAffinity] &&
    distance(g,j,g,k*GENE_COUNT)<0.15**2;
  const child = w.count, c = child*GENE_COUNT;
  let x=0,y=0,z=0;
  for (let attempt=0;attempt<7;attempt++) {
    const heading = TAU*random(w.rng);
    const drift = random(w.rng);
    // Most tube larvae settle close to the colony. Occasional planktonic
    // dispersal lets them colonize distant vents before the home site cools.
    const range = (tube ? 0.53+5.4*drift**3+52*drift**10 : pelagic ? 2.5+4.8*drift : 0.92+2.85*drift);
    x = a.x[i]+range*Math.cos(heading);
    y = a.y[i]+range*Math.sin(heading);
    z = pelagic ? clamp(a.z[i]+3*random(w.rng)-1.5,type===Form.Medusa ? 11 : 1.45,WATER_COLUMN) : 0;
    if (w.edits & Edit.Current) {
      const origin=s.field[i], drift=tube ? 2.1 : pelagic ? 1.32 : 0.27;
      const dx=w.fields.flowX[origin],dy=w.fields.flowY[origin];
      // Never change larval settlement at a distant, unpainted vent.
      if (dx*dx+dy*dy>0.18) { x+=dx*drift; y+=dy*drift; }
    }
    if (!prohibited(w,x,y,s.radius[i],pelagic) &&
        (pelagic || !separated(w,a.x[i],a.y[i],x,y)) &&
        (!tube || sample(w.fields.sulfide,x,y,w.size)>0.051) && w.spatial.nearest(a,x,y,z,
        (tube ? 1.78 : 1.41)*s.radius[i])<0) break;
    if (attempt===6) return;
  }
  const metals=w.fields.metals[s.field[i]];
  const jump = random(w.rng)<0.023+0.39*metals ? Math.floor(random(w.rng)*GENE_COUNT) : -1;
  if (jump>=0) w.ledger.saltations++;
  for (let b=0;b<GENE_COUNT;b++) {
    const from = sexual && random(w.rng)<0.5 ? k*GENE_COUNT : j;
    g[c+b] = clamp(g[from+b]+gaussian(w.rng)*(b===jump ? 0.18 : 0.024+0.075*metals));
  }
  for (let b=0;b<POLICY_WEIGHTS;b++) {
    const from = sexual && random(w.rng)<0.5 ? k : i;
    const weight = a.policy[from*POLICY_WEIGHTS+b];
    a.policy[child*POLICY_WEIGHTS+b] = clamp(weight+gaussian(w.rng)*(b===jump ? 0.52 : 0.026+0.1*metals),-4,4);
  }
  a.id[child] = w.nextId++;
  a.birthTick[child] = w.tick;
  a.parentA[child] = a.id[i];
  a.parentB[child] = sexual ? a.id[k] : 0;
  a.cladeId[child] = a.cladeId[i];
  a.generation[child] = a.generation[i]+1;
  w.generation = Math.max(w.generation,a.generation[child]);
  inheritPedigree(a,child,i);
  physiology(w,child);
  const form = s.form[child];
  a.x[child]=x; a.y[child]=y;
  a.z[child] = form===Form.Medusa ? Math.max(11,z) : form===Form.Stalker ? Math.max(1.75,z) : 0;
  a.heading[child]=a.heading[i]+(random(w.rng)-0.5)*1.27;
  a.phase[child]=TAU*random(w.rng);
  const transfer = Math.min(s.capacity[child],quantize(a.energy[i]*s.investment[i]));
  const division = quantize(transfer*0.083);
  a.energy[i] -= transfer+division;
  a.energy[child] = transfer;
  a.lastBrood[i] = w.tick;
  a.broods[i]++;
  w.ledger.division += division;
  w.ledger.dissipated += division;
  if (sexual) w.ledger.sexual++;
  else w.ledger.asexual++;
  w.clades[a.cladeId[i]-1].population++;
  w.count++;
  w.spatial.insert(a,child);
}

export function live(w: World) {
  const count = w.count, a = w.organisms;
  for (let i=0;i<count;i++) {
    w.senses.ux[i]=Math.cos(a.heading[i]); w.senses.uy[i]=Math.sin(a.heading[i]);
  }
  for (let i=0;i<count;i++) sense(w,i);
  for (let i=0;i<count;i++) {
    a.age[i]++;
    metabolize(w,i);
  }
  for (let i=0;i<count;i++) if (a.energy[i]>0) feed(w,i);
  for (let i=0;i<count;i++) if ((w.tick+a.id[i])%7===0) offspring(w,i);
  // Remove only after the synchronous sensory and strike passes. Backward
  // compaction never invalidates an outstanding reference to a living target.
  for (let i=count-1;i>=0;i--) {
    if (a.energy[i]>0 && a.age[i]<w.senses.lifespan[i]) continue;
    const onBed = fieldCell(a.x[i],a.y[i],w.size);
    w.fields.detritus[onBed] += a.energy[i];
    lostMember(w,a.cladeId[i]);
    w.ledger.deaths++;
    transferSlot(a,--w.count,i);
    if (i<w.count) physiology(w,i);
  }
  w.spatial.rebuild(a,w.count);
}
