import assert from 'node:assert/strict';
import { load, withBrowser } from './browser';
import { viewpoints } from '../src/config';

// The viewport, input model and device scale are emulated. The CPU and GPU
// belong to the browser host. This does not measure a physical iPhone.
export async function phonePerformance(base:string) {
  for (const engine of ['chromium','webkit'] as const) await withBrowser(engine,async browser=>{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const healthy=await load(page,base+'?preset=rift&seed=42&ticks=300');
    await page.locator('#sound').tap();
    await page.waitForFunction(()=>window.__BENTHOS__.audio.state==='running');
    await page.locator('#play').tap();
    for (const [width,height] of [[390,844],[844,390]]) {
      await page.setViewportSize({width,height});
      for (const view of viewpoints) {
        const sample=await page.evaluate(async view=>{
          const d=window.__BENTHOS__;
          d.look(view);
          for (let i=0;i<30;i++) await new Promise(requestAnimationFrame);
          let last=await new Promise<number>(resolve=>requestAnimationFrame(resolve)),min=d.stats.organisms;
          const start=performance.now(),first=d.frames,tick=d.world.tick,gaps:number[]=[];
          for (let i=0;i<180;i++) {
            const now=await new Promise<number>(resolve=>requestAnimationFrame(resolve));
            gaps.push(now-last);
            min=Math.min(min,d.stats.organisms);
            last=now;
          }
          const frames=d.frames-first,fps=1000*frames/(performance.now()-start);
          gaps.sort((a,b)=>a-b);
          return {frames,min,ticks:d.world.tick-tick,fps,p95:gaps[170],audio:d.audio.state};
        },view);
        healthy();
        console.log('Emulated touch with sound',width,height,view,sample);
        assert.equal(sample.audio,'running');
        assert.equal(sample.frames,180);
        assert.ok(sample.min>=2500 && sample.ticks>0);
        assert.ok(sample.fps>=30,'Phone-size playback fell below 30 fps');
      }
    }
    await page.close();
  });
}
