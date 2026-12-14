import { clamp, smooth } from '../sim/storage';
import type { World } from '../sim/world';

export type Listener={x:number; y:number; yaw:number; logSpan:number};

// Listen at the ROV's point of interest. At long range the sensor covers
// many vents. A dive narrows the field and resolves individual plumes.
export function listen(w:World,at:Listener) {
  const span=Math.exp(at.logSpan);
  const zoom=clamp(Math.log(122/span)/Math.log(122/15.45));
  const macro=1-smooth(18,38,span);
  const radius=16+0.32*span;
  const c=Math.cos(at.yaw),s=Math.sin(at.yaw);
  let active=0,pressure=0,bearing=0;
  for (const v of w.vents) {
    if (v.phase==='dormant') continue;
    active++;
    const dx=(v.x-at.x)*0.9,dy=(v.y-at.y)*1.11;
    const power=v.intensity*Math.exp(-(dx*dx+dy*dy)/(radius*radius));
    pressure+=power;
    bearing+=power*clamp((dx*c+dy*s)/radius,-1,1);
  }
  const plume=(0.08+0.92*zoom)*(1-Math.exp(-pressure*1.65));
  const pan=0.85*bearing/Math.max(0.05,pressure);
  // Use the atlas definition of active biomass (E). Within a few body
  // lengths, resolve local filter feeders, crawlers and light pulses too.
  const a=w.organisms;
  let biomass=0,nearby=0,light=0;
  for (let i=0;i<w.count;i++) {
    if (a.dormant[i]) continue;
    biomass+=a.energy[i];
    if (!macro) continue;
    const dx=a.x[i]-at.x,dy=a.y[i]-at.y;
    const weight=1-(dx*dx+dy*dy)/225;
    if (weight<=0) continue;
    nearby+=weight;
    light+=weight*a.signal[i];
  }
  const life=macro*(1-Math.exp(-nearby/20));
  const shimmer=life*(0.22+0.78*(1-Math.exp(-light/3)));
  const stock=clamp(biomass/2600);
  return {active,biomass,zoom,pan,plume,life,shimmer,
    root:48.1+stock*1.2+active*0.14, swell:0.19+stock*0.09+active*0.009};
}

export type Reading=ReturnType<typeof listen>;
