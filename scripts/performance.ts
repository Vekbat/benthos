import assert from 'node:assert/strict';
import { desktop, load, withBrowser, withBuild } from './browser';
import { viewpoints } from '../src/config';
import { scrubPerformance, sweep } from './scrub-performance';
import { sculptPerformance } from './sculpt-performance';
import { phonePerformance } from './phone-performance';

const hidpi = process.argv.includes('--hidpi');
const size = hidpi ? {viewport:{width:1512,height:982},deviceScaleFactor:2} : desktop;

await withBuild(async base=>{
  await withBrowser('chrome',async browser => {
    const page = await browser.newPage(size);
    const healthy = await load(page,base+'?preset=rift&seed=42&ticks=300');
    await page.keyboard.press('Space');
    const display = await page.evaluate(()=>{
      const c = document.querySelector('canvas')!;
      const gl = c.getContext('webgl2')!;
      const debug = gl.getExtension('WEBGL_debug_renderer_info')!;
      return {width:c.width,height:c.height,renderer:gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) as string};
    });
    console.log(display);
    assert.equal(display.width,hidpi ? 1906 : 1440);
    assert.equal(display.height,hidpi ? 1238 : 900);
    assert.doesNotMatch(display.renderer,/swiftshader|llvmpipe|software/i);
    const slow: string[] = [];
    // A fourth sample spans the first rupture at 35 s. The initial three
    // cameras finish before any new geometry or rock shadows are moving.
    for (const [index,view] of [...viewpoints, 'overview' as const].entries()) {
      const eruption=index===viewpoints.length;
      const stats = await page.evaluate(async view=>{
        const d = window.__BENTHOS__;
        d.look(view);
        for(let i=0;i<90;i++) await new Promise<number>(resolve=>requestAnimationFrame(resolve));
        const samples = 360;
        let previous = await new Promise<number>(resolve=>requestAnimationFrame(resolve));
        const start = previous, startWall = performance.now(), first = d.frames, tick = d.world.tick;
        const gaps: number[] = [];
        let organisms = d.stats.organisms, growthFrames = 0;
        for(let i=0;i<samples;i++) {
          const t = await new Promise<number>(resolve=>requestAnimationFrame(resolve));
          gaps.push(t-previous);
          previous=t;
          organisms = Math.min(organisms,d.stats.organisms);
          if (d.world.vents.some(v=>v.growth>0 && v.growth<1)) growthFrames++;
        }
        const wallMs = performance.now()-startWall;
        gaps.sort((a,b)=>a-b);
        const frames = d.frames-first;
        return {view,organisms,frames,ticks:d.world.tick-tick,growthFrames,
          rafFps:+(1000*frames/(previous-start)).toFixed(3), wallFps:+(1000*frames/wallMs).toFixed(3),
          medianMs:+gaps[Math.ceil(0.5*samples)-1].toFixed(2),p95Ms:+gaps[Math.ceil(0.95*samples)-1].toFixed(2),
          longestMs:+gaps[samples-1].toFixed(2),over20ms:gaps.filter(t=>t>20).length};
      },view);
      console.log(stats);
      healthy();
      assert.ok(stats.organisms>=2500, 'Requires at least 2500 live instances on every frame');
      assert.equal(stats.frames,360);
      assert.ok(stats.ticks>=178);
      if (eruption) assert.ok(stats.growthFrames>=200,'Must exercise the rising chimney');
      if (Math.round(Math.min(stats.rafFps,stats.wallFps))<60 || stats.p95Ms>17)
        slow.push(eruption ? 'eruption' : view);
    }
    assert.deepEqual(slow,[],'60 fps target missed in '+slow.join(', '));
    await page.close();
    await sweep(browser,base,size);
    await sculptPerformance(browser,base,size);
  });
  await scrubPerformance(base,size);
  if (!hidpi) await phonePerformance(base);
});
