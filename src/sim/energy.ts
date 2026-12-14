import type { World } from './world';
import { HZ } from './storage';

// Reserves and living mats use integer multiples of 2^-20, exactly
// representable even in single precision at the largest metabolic capacity.
// The sediment and cumulative ledger use doubles. No residual correction.
export const QUANTA = 1048576;
export function quantize(energy: number) { return Math.round(energy*QUANTA)/QUANTA; }

export function makeLedger() {
  return {
    initial:0, seston:0, geothermal:0, snow:0, dissipated:0, recycled:0, consumed:0, hunted:0,
    scavenged:0, division:0, respiration:0, asexual:0, sexual:0, deaths:0,
    kills:0, strikes:0, saltations:0, eruptions:0, collapses:0, splits:0,
    lastSources:0, lastLoss:0, lastConsumed:0, lastHunted:0, lastScavenged:0,
    productionRate:0, lossRate:0, consumptionRate:0, huntingRate:0, scavengingRate:0, whale:0,
  };
}
export type Ledger = ReturnType<typeof makeLedger>;

export function measureFlux(l: Ledger, ticks: number) {
  if (ticks % HZ) return;
  const input = l.geothermal+l.snow+l.whale;
  l.productionRate = input-l.lastSources;
  l.lossRate = l.dissipated-l.lastLoss;
  l.consumptionRate = l.consumed-l.lastConsumed;
  l.huntingRate = l.hunted-l.lastHunted;
  l.scavengingRate = l.scavenged-l.lastScavenged;
  l.lastSources = input;
  l.lastLoss = l.dissipated;
  l.lastConsumed = l.consumed;
  l.lastHunted = l.hunted;
  l.lastScavenged = l.scavenged;
}

export function stock(w: World) {
  const { matBiomass, detritus } = w.fields;
  let total = w.ledger.seston;
  for (const fall of w.falls) total+=fall.remaining;
  for (let i=0;i<w.count;i++) total += w.organisms.energy[i];
  for (let i=0;i<matBiomass.length;i++) total += matBiomass[i]*w.cellStock + detritus[i];
  return total;
}

export function balance(w: World) {
  const l = w.ledger;
  return l.initial + l.geothermal + l.snow + l.whale - l.dissipated - stock(w);
}
