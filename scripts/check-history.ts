import assert from 'node:assert/strict';
import type { Browser } from 'playwright';
import { desktop, load, ready } from './browser';

export async function historyChecks(browser:Browser,base:string) {
  const page=await browser.newPage({...desktop,reducedMotion:'reduce'});
  const healthy=await load(page,base+'?ticks=0&seed=42');
  const result=await page.evaluate(async()=>{
    const d=window.__BENTHOS__;
    d.step(587);
    const early=d.snapshot();
    d.step(600);
    const late=d.snapshot(), index=JSON.stringify(d.history.current);
    const checked=await d.seek(587);
    const test={match(bytes:Uint8Array){
      const actual=d.snapshot();
      return actual.length===bytes.length && actual.every((value,i)=>value===bytes[i]);
    }};
    const jumped=test.match(early);
    d.step(600);
    const resumed=test.match(late);
    const event=d.history.current.epochs.find(e=>e.events.some(n=>n.kind==='eruption'))!;
    const stored=await d.history.archive.read(event.key);
    await d.seek(587);
    return {checked,jumped,resumed,identical:index===JSON.stringify(d.history.current),stored:stored?.length,
      keyTick:event.tick,instances:d.world.count};
  });
  console.log('Browser replay from tick 587',result);
  assert.ok(result.checked && result.jumped && result.resumed && result.identical);
  assert.ok(result.stored!>3000000 && result.keyTick===1050);
  await ready(page);
  const original=await page.evaluateHandle(()=>structuredClone(window.__BENTHOS__.history.current));
  await page.locator('#branches').click();
  await page.locator('#fork-branch').click();
  assert.equal(await page.locator('[data-branch=B]').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await page.locator('#divergence .marker').allTextContents(),['Fork · Cursor']);
  await page.evaluate(()=>window.__BENTHOS__.step(90));
  await ready(page);
  for (const metric of ['population','predators','biomass','clades']) {
    await page.locator('[data-metric="'+metric+'"]').click();
    assert.equal(await page.locator('#divergence polyline').count(),2);
    assert.equal(await page.locator('#comparison b').count(),2);
    const key=await page.evaluate(()=>({
      lines:[...document.querySelectorAll('#divergence polyline')].map(p=>getComputedStyle(p).stroke),
      dots:[...document.querySelectorAll('#comparison i')].map(p=>getComputedStyle(p).backgroundColor),
      tips:window.__BENTHOS__.history.book.branches.every(b=>b.samples.at(-1)!.tick===b.tip),
      heading:document.querySelector('#comparison small')!.textContent,
    }));
    assert.deepEqual(key.lines,['rgb(239, 183, 125)','rgb(129, 214, 207)']);
    assert.deepEqual(key.dots,key.lines);
    assert.equal(key.heading,key.tips ? 'Branch tips' : 'Latest surveys');
  }
  await page.locator('[data-branch=A]').click();
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.world.tick===1187);
  await ready(page);
  assert.deepEqual(await page.locator('#divergence .marker').allTextContents(),['Fork','Cursor']);
  assert.ok(await page.evaluate(before=>JSON.stringify(window.__BENTHOS__.history.current)===JSON.stringify(before),original));
  await original.dispose();
  await page.locator('[data-kind=eruption][data-tick="1050"]').click();
  await page.waitForFunction(()=>window.__BENTHOS__.world.tick===1050);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.world.vents[5].phase),'erupting');
  await page.locator('#step-next').click();
  await page.waitForFunction(()=>window.__BENTHOS__.world.tick===1051);
  await page.locator('#step-back').click();
  await page.waitForFunction(()=>window.__BENTHOS__.world.tick===1050);
  await page.locator('[data-branch=B]').click();
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.world.tick===677);
  const box=(await page.locator('#scrub').boundingBox())!;
  const y=box.y+box.height/2;
  await page.mouse.move(box.x+box.width-1,y);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*0.34,y,{steps:12});
  const target=await page.evaluate(()=>window.__BENTHOS__.previewTick);
  assert.ok(target && Math.abs(target-230)<5);
  await ready(page);
  const cursor=await page.locator('#divergence .playhead').evaluate(el=>(el as SVGPathElement).getPointAtLength(0).x);
  assert.ok(Math.abs(cursor-(51+296*target/1187))<0.02,'Chart cursor follows the preview before the seek');
  await page.waitForFunction(()=>window.__BENTHOS__.stats.plumeStride===1);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.previewTick),target,'Held preview must settle in place');
  await page.mouse.up();
  await page.waitForFunction(t=>window.__BENTHOS__.world.tick===t && !window.__BENTHOS__.seeking,target);
  await ready(page);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.stats.plumeStride),1);
  await page.locator('#timelines .dismiss').click();
  healthy();
  console.log('Fork, preserve A, four comparison measures, epoch and one-tick steps, drag to',target);
  await page.close();
}
