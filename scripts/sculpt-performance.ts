import assert from 'node:assert/strict';
import type { Browser } from 'playwright';
import { type desktop, load, ready } from './browser';

// Like the tape sweep, use a real captured pointer and one move per frame.
// A full scene also forces the bone geometry and mineral plume to update
// above the displaced terrain. One stroke must still produce one keyframe.
export async function sculptPerformance(browser:Browser,base:string,size:typeof desktop) {
  const page=await browser.newPage(size);
  try {
    const healthy=await load(page,base+'?preset=rift&seed=42&ticks=0');
    await page.evaluate(()=>{
      const d=window.__BENTHOS__;
      d.intervene({kind:'whale',x:80,y:34});
      d.intervene({kind:'current',x:28,y:58,to:{x:86,y:57}});
      d.intervene({kind:'mineral',x:31,y:49,to:{x:70,y:57}});
      d.intervene({kind:'vent',x:66,y:28});
    });
    await page.locator('#sandbox-toggle').click();
    await page.locator('[data-tool=sculpt]').click();
    const [start,end]=await page.evaluate(async()=>{
      for (let i=0;i<60;i++) await new Promise(r=>requestAnimationFrame(r));
      const d=window.__BENTHOS__;
      return [d.projectBed(18,31),d.projectBed(102,30)];
    });
    const pointer=await page.evaluateHandle(()=>{
      const capture={id:-1};
      document.querySelector('canvas')!.addEventListener('pointerdown',e=>capture.id=e.pointerId,{once:true});
      return capture;
    });
    await page.mouse.move(start.x,start.y);
    await page.mouse.down();
    const stroke=await page.evaluate(async({pointer,start,end})=>{
      const d=window.__BENTHOS__,canvas=document.querySelector('canvas')!;
      if (!canvas.hasPointerCapture(pointer.id)) throw Error('The brush never captured the pointer');
      const clock={raf() { return new Promise<number>(r=>requestAnimationFrame(r)); }};
      const resources=d.stats.resources,gaps:number[]=[];
      let t=await clock.raf();
      const frame=d.frames,begin=t;
      for (let i=1;i<=90;i++) {
        canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:pointer.id,buttons:1,
          pointerType:'mouse',clientX:start.x+(end.x-start.x)*i/90,
          clientY:start.y+(end.y-start.y)*i/90,bubbles:true}));
        const now=await clock.raf();
        gaps.push(now-t);
        t=now;
      }
      gaps.sort((a,b)=>a-b);
      return {frames:d.frames-frame,fps:(d.frames-frame)*1000/(t-begin),medianMs:gaps[44],
        p95Ms:gaps[85],maxMs:gaps[89],resources,endResources:d.stats.resources};
    },{pointer,start,end});
    await page.mouse.move(end.x,end.y);
    await page.mouse.up();
    await pointer.dispose();
    await ready(page);
    const result=await page.evaluate(()=>{
      const d=window.__BENTHOS__,b=d.history.current;
      return {edits:b.changes.length,epochs:b.epochs.length,segments:b.changes.at(-1)!.commands.length,
        relief:Math.max(...d.world.fields.relief),falls:d.world.falls.length,tick:d.world.tick};
    });
    console.log('Sculpting over a current, mineral deposit, whale-fall and fissure',stroke,result);
    assert.deepEqual(stroke.resources,stroke.endResources);
    assert.equal(stroke.frames,90);
    assert.equal(result.segments,90);
    assert.ok(result.relief>10 && result.edits===5 && result.epochs===6 && result.falls===1 && result.tick===0);
    assert.ok(Math.round(stroke.fps)>=60 && stroke.p95Ms<17);
    await page.mouse.move(0,0);
    await page.keyboard.press('Space');
    const live=await page.evaluate(async()=>{
      const d=window.__BENTHOS__,gaps:number[]=[];
      const clock={raf() { return new Promise<number>(r=>requestAnimationFrame(r)); }};
      for (let i=0;i<45;i++) await clock.raf();
      let t=await clock.raf();
      const begin=t,tick=d.world.tick,frame=d.frames;
      for (let i=0;i<240;i++) {
        const now=await clock.raf();
        gaps.push(now-t);
        t=now;
      }
      gaps.sort((a,b)=>a-b);
      return {fps:(d.frames-frame)*1000/(t-begin),medianMs:gaps[119],p95Ms:gaps[227],maxMs:gaps[239],
        frames:d.frames-frame,ticks:d.world.tick-tick,organisms:d.world.count};
    });
    console.log('Sandbox playing',live);
    assert.equal(live.frames,240);
    assert.ok(live.ticks>=119 && Math.round(live.fps)>=60 && live.p95Ms<17);
    healthy();
  } finally { await page.close(); }
}
