import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { desktop, load, ready, withBrowser, withBuild } from './browser';

// Tap the real output with a passive analyser. Also observe the graph's
// automation events, so a UI flag or an instantaneous mute cannot pass.
async function probe(page:Page) {
  return page.evaluateHandle(()=>{
    const meter={
      analyser:undefined as AnalyserNode|undefined,
      master:undefined as AudioParam|undefined,
      destinations:0, filters:0, panners:0, oscillators:0, loops:0,
      fades:[] as {value:number;constant:number}[],
      level() {
        const values=new Float32Array(2048);
        this.analyser!.getFloatTimeDomainData(values);
        return {rms:Math.sqrt(values.reduce((n,v)=>n+v*v,0)/values.length),
          peak:Math.max(...values.map(Math.abs)),time:this.analyser!.context.currentTime};
      },
    };
    const connect=AudioNode.prototype.connect, automate=AudioParam.prototype.setTargetAtTime;
    AudioNode.prototype.connect=function(this:AudioNode,...args:unknown[]) {
      const result=Reflect.apply(connect,this,args);
      if (this instanceof BiquadFilterNode) meter.filters++;
      if (this instanceof StereoPannerNode) meter.panners++;
      if (this instanceof OscillatorNode) meter.oscillators++;
      if (this instanceof AudioBufferSourceNode && this.loop) meter.loops++;
      if (args[0]===this.context.destination && this instanceof GainNode) {
        meter.destinations++;
        meter.master=this.gain;
        meter.analyser=this.context.createAnalyser();
        meter.analyser.fftSize=2048;
        Reflect.apply(connect,this,[meter.analyser]);
      }
      return result;
    } as AudioNode['connect'];
    AudioParam.prototype.setTargetAtTime=function(value,time,constant) {
      if (this===meter.master) meter.fades.push({value,constant});
      return automate.call(this,value,time,constant);
    };
    return meter;
  });
}

async function check(browser:Browser,base:string) {
  const page=await browser.newPage({...desktop,reducedMotion:'reduce'});
  const audioFiles:string[]=[];
  page.on('request',r=>{
    if (r.resourceType()==='media' || /\.(mp3|wav|m4a|aac|ogg|flac|opus)(\?|$)/i.test(r.url())) audioFiles.push(r.url());
  });
  const healthy=await load(page,base+'?ticks=0');
  const meter=await probe(page);
  const audio=()=>page.evaluate(()=>window.__BENTHOS__.audio);
  const sound=page.locator('#sound');
  const level=()=>meter.evaluate(m=>m.level());
  assert.equal((await audio()).state,'idle');
  assert.equal(await sound.getAttribute('aria-pressed'),'false');
  // An unavailable Web Audio API must leave the control off and usable.
  await page.evaluate(()=>{
    const descriptor=Object.getOwnPropertyDescriptor(window,'AudioContext')!;
    try {
      Object.defineProperty(window,'AudioContext',{configurable:true,value:undefined});
      document.getElementById('sound')!.click();
    } finally { Object.defineProperty(window,'AudioContext',descriptor); }
  });
  assert.equal((await audio()).state,'idle');
  assert.equal(await sound.getAttribute('aria-pressed'),'false');
  assert.match(await page.locator('#toast').innerText(),/Sound unavailable/);
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>window.__BENTHOS__.world.tick>2);
  assert.equal((await audio()).state,'idle','Playback must never enable sound');
  await sound.click();
  await page.waitForFunction(()=>window.__BENTHOS__.audio.master>0.8 && window.__BENTHOS__.audio.motion>0.96);
  const graph=await meter.evaluate(m=>({outputs:m.destinations,filters:m.filters,pan:m.panners,
    oscillators:m.oscillators,noiseConnections:m.loops,rate:m.analyser!.context.sampleRate}));
  assert.ok(graph.outputs===1 && graph.filters>=4 && graph.pan>=2 && graph.oscillators>=6 && graph.noiseConnections>=2);
  const start=await level(),far=await audio();
  assert.ok(start.rms>0.002 && start.peak<0.6 && far.reading!.active===4 && far.reading!.biomass>0);
  assert.equal(await sound.getAttribute('aria-pressed'),'true');
  for (const cam of ['mid-ridge','closeup-rov'] as const) {
    await page.locator('#camera').click();
    await page.locator('[data-view="'+cam+'"]').click();
    await page.waitForFunction(zoom=>{
      const a=window.__BENTHOS__.audio;
      return a.reading!.zoom>zoom && Math.abs(a.reading!.plume-a.vent)<0.02;
    },cam==='mid-ridge' ? 0.28 : 0.95);
    if (cam==='mid-ridge') {
      const mid=await audio();
      assert.ok(mid.vent>far.vent+0.18 && mid.vent<0.55 && mid.counts!.shell===0);
      console.log('Mid-ridge',mid.vent);
    }
  }
  await page.waitForFunction(()=>{
    const c=window.__BENTHOS__.audio.counts!;
    return c.shell>0 && c.shimmer>0 && c.bubble>0;
  });
  const hot=await audio(),close=await level();
  assert.ok(hot.vent>0.72 && hot.pan< -0.35 && close.rms>0.005 && close.peak<0.6);
  assert.notEqual(hot.reading!.biomass,far.reading!.biomass);
  // Rotate around the same target, then move the ROV onto cold rock.
  await page.evaluate(()=>window.__BENTHOS__.frame(75.3,46.09,5.64,15.45,14.4,77.8));
  await page.waitForFunction(()=>window.__BENTHOS__.audio.pan>0.35);
  await page.evaluate(()=>window.__BENTHOS__.frame(5,114,6,15.45,27,35));
  await page.waitForFunction(()=>window.__BENTHOS__.audio.vent<0.04);
  const cold=await audio();
  assert.equal(cold.reading!.zoom,1);
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>window.__BENTHOS__.audio.motion<0.28);
  const rest=await audio();
  assert.ok(rest.motion>0.2 && rest.master>0.8);
  await page.keyboard.press('m');
  await page.waitForFunction(()=>window.__BENTHOS__.audio.state==='suspended');
  const silent=await level();
  assert.equal((await audio()).master,0);
  assert.ok(silent.rms<0.0001);
  await page.keyboard.press('m');
  await page.waitForFunction(()=>window.__BENTHOS__.audio.master>0.8);
  const resumed=await level();
  assert.ok(resumed.rms>0.002 && resumed.peak<0.6);
  const fades=await meter.evaluate(m=>m.fades);
  assert.deepEqual(fades.map(f=>f.value>0),[true,false,true]);
  assert.ok(fades.every(f=>f.constant>0.015 && f.constant<0.2));
  // Reverse an in-flight fade repeatedly. It cannot suspend a newer graph.
  await page.evaluate(()=>{
    const control=document.getElementById('sound')!;
    for (let i=0;i<6;i++) control.click();
  });
  await page.waitForFunction(t=>window.__BENTHOS__.audio.master>0.8 && performance.now()>t+370,
    await page.evaluate(()=>performance.now()));
  assert.equal(await meter.evaluate(m=>m.destinations),1);
  assert.equal((await audio()).state,'running');

  // Simulate the page cache lifecycle with the real browser audio clock.
  // A return restores user intent and reuses the sole output graph.
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await page.waitForFunction(()=>window.__BENTHOS__.audio.state==='suspended');
  assert.ok((await audio()).enabled && (await level()).rms<0.0001);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await page.waitForFunction(()=>window.__BENTHOS__.audio.master>0.8);
  assert.equal(await meter.evaluate(m=>m.destinations),1);
  assert.equal((await audio()).state,'running');

  await page.keyboard.press('r');
  await page.locator('#sandbox-toggle').click();
  const at=async(x:number,y:number)=>{
    const p=await page.evaluate(([x,y])=>window.__BENTHOS__.projectBed(x,y),[x,y]);
    await page.mouse.click(p.x,p.y);
    await ready(page);
  };
  await page.locator('[data-tool=vent]').click();
  await at(81,25);
  await page.waitForFunction(()=>window.__BENTHOS__.audio.reading!.active===5);
  await at(57,60);
  await page.locator('[data-tool=whale]').click();
  await at(80,34);
  await page.locator('[data-tool=collector]').click();
  await at(92,50);
  await at(25,29);
  const cues=(await audio()).counts!;
  for (const kind of ['fissure','choke','whale','collect','release'] as const) assert.equal(cues[kind],1,kind);
  await page.locator('#sandbox-toggle').click();
  await page.evaluate(()=>window.__BENTHOS__.step(85));
  await ready(page);
  const box=(await page.locator('#scrub').boundingBox())!;
  const y=box.y+box.height/2;
  await page.mouse.move(box.x+box.width-1,y);
  const before=await level();
  await page.mouse.down();
  // WebKit can coalesce a whole mouse.move({steps}) burst into one
  // render. Drag over several frames, with dense input within each frame.
  for (let i=1;i<=8;i++) {
    await page.mouse.move(box.x+box.width*(1-i/8),y,{steps:4});
    await ready(page);
  }
  await page.waitForFunction(()=>window.__BENTHOS__.audio.motion<0.08);
  const ticks=(await audio()).counts!.tick;
  const elapsed=(await level()).time-before.time;
  assert.ok(ticks>1 && ticks<=Math.ceil(elapsed/0.048)+1,
    'Expected rate-limited vernier ticks, heard '+ticks+' over '+elapsed+'s');
  await page.mouse.up();
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.world.tick===0);
  await page.evaluate(()=>window.__BENTHOS__.step(window.__BENTHOS__.history.current.tip));
  await page.waitForFunction(()=>window.__BENTHOS__.audio.voices===0);
  assert.deepEqual((await audio()).counts,{...cues,tick:ticks},'Rewind and resumed playback must not repeat impacts');
  await sound.click();
  await page.waitForFunction(()=>window.__BENTHOS__.audio.state==='suspended');
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false})));
  assert.equal((await audio()).state,'idle');
  assert.equal(await meter.evaluate(m=>m.analyser!.context.state),'closed');
  assert.deepEqual(audioFiles,[]);
  healthy();
  console.log({graph,levels:{start,close,silent,resumed},far:far.vent,hot:hot.vent,cold:cold.vent,rest:rest.motion,
    fades,ticks,cues});
  await meter.dispose();
  await page.close();
}

await withBuild(async base=>{
  for (const engine of ['chromium','webkit'] as const) await withBrowser(engine,browser=>check(browser,base));
});
