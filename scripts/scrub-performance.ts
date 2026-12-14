import assert from 'node:assert/strict';
import { chromium, type Browser } from 'playwright';
import { load, ready } from './browser';

// A 60 Hz display quantizes the ordinary RAF timestamps to 16.6–16.8 ms.
// Separately measure available throughput with the presentation cap lifted.
// Same hardware renderer, complete scene, post-processing and resolution.
type Display={viewport:{width:number;height:number};deviceScaleFactor:number};
export async function scrubPerformance(base:string,viewport:Display) {
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-frame-rate-limit','--disable-gpu-vsync']});
  try { await sweep(browser,base,viewport,true); }
  finally { await browser.close(); }
}

export async function sweep(browser:Browser,base:string,viewport:Display,uncapped=false) {
  const page=await browser.newPage(viewport);
  try {
    const healthy=await load(page,base+'?seed=42&ticks=0');
    await page.evaluate(()=>window.__BENTHOS__.step(2180));
    await ready(page);
    const box=(await page.locator('#scrub').boundingBox())!;
    const y=box.y+box.height/2;
    await page.mouse.move(box.x+box.width-1,y);
    const pointer=await page.evaluateHandle(()=>{
      const info={id:-1};
      document.querySelector('#scrub')!.addEventListener('pointerdown',e=>info.id=(e as PointerEvent).pointerId,{once:true});
      return info;
    });
    await page.mouse.down();
    const result=await page.evaluate(async ({pointer,box,y,uncapped})=>{
      const d=window.__BENTHOS__, ruler=document.querySelector<HTMLElement>('#scrub')!;
      const gl=document.querySelector('canvas')!.getContext('webgl2')!;
      const renderer=String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')!.UNMASKED_RENDERER_WEBGL));
      if (!ruler.hasPointerCapture(pointer.id)) throw Error('The pointer was never captured');
      const pixel=new Uint8Array(4);
      const controls={
        raf() { return new Promise<number>(r=>requestAnimationFrame(time=>{
          // Without vsync a CPU can submit several frames before the first
          // completes, then stall on the driver queue. Require the final
          // pass to complete for every measured frame in the uncapped run.
          if (uncapped) gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          r(uncapped ? performance.now() : time);
        })); },
        move(u:number) { return ruler.dispatchEvent(new PointerEvent('pointermove',{
          pointerId:pointer.id,pointerType:'mouse',clientX:box.x+u*box.width,clientY:y,buttons:1,bubbles:true,
        })); }
      };
      for (let i=0;i<45;i++) { controls.move(i/45); await controls.raf(); }
      const before=d.history.recent.stats,resources=d.stats.resources;
      const gaps:number[]=[], ticks=new Set<number>();
      const start=d.frames;
      let last=await controls.raf(), organisms=Infinity;
      for (let i=0;i<180;i++) {
        // A single move per render, across the entire minute.
        controls.move((179-i)/179);
        const now=await controls.raf();
        gaps.push(now-last);
        last=now;
        ticks.add(d.previewTick!);
        organisms=Math.min(organisms,d.stats.organisms);
      }
      gaps.sort((a,b)=>a-b);
      return {renderer,resources,endResources:d.stats.resources,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,
        organisms,moves:gaps.length,frames:d.frames-start,distinct:ticks.size,
        medianMs:gaps[89],p95Ms:gaps[170],maxMs:gaps.at(-1),before,after:d.history.recent.stats};
    },{pointer,box,y,uncapped});
    console.log('180-move Time Tape,',uncapped ? 'uncapped GPU-complete' : 'display-paced',result);
    await page.mouse.up();
    await page.waitForFunction(()=>!window.__BENTHOS__.seeking);
    assert.equal(await pointer.evaluate(p=>document.getElementById('scrub')!.hasPointerCapture(p.id)),false);
    await pointer.dispose();
    healthy();
    assert.doesNotMatch(result.renderer,/swiftshader|llvmpipe|software/i);
    assert.ok(result.organisms>=2500 && result.distinct===180);
    assert.equal(result.frames,180);
    assert.deepEqual(result.resources,result.endResources,'GPU resource counts changed during scrub');
    assert.deepEqual(result.after,result.before,'Scrubbing grew the live buffer');
    assert.ok(result.before.last!-result.before.first>=1800 && result.before.bytes<120*1024*1024);
    if (uncapped) assert.ok(result.p95Ms<16.7,'Scrub frame gaps must be under 16.7 ms at p95');
    else assert.ok(result.p95Ms<17,'Scrub missed the native presentation cadence');
  } finally { await page.close(); }
}
