import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { desktop, load, ready } from './browser';

// Exercise the real button and read exactly what it would have put on the
// clipboard. Never change a developer's system clipboard during a test.
async function clipboard(page:Page) {
  return page.evaluateHandle(()=>{
    const result={url:'',hash:'',count:0,deny:false};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      async writeText(url:string) {
        if (result.deny) throw new DOMException('Clipboard is disabled','NotAllowedError');
        const d=window.__BENTHOS__;
        if (url!==d.link()) throw Error('Serializing one view twice produced different URLs');
        result.url=url;
        result.count++;
        const digest=await crypto.subtle.digest('SHA-256',d.snapshot() as Uint8Array<ArrayBuffer>);
        result.hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      },
    }});
    return result;
  });
}

async function state(page:Page) {
  await ready(page);
  return page.evaluate(async()=>{
    const d=window.__BENTHOS__;
    const digest=await crypto.subtle.digest('SHA-256',d.snapshot() as Uint8Array<ArrayBuffer>);
    return {url:d.link(),hash:Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join(''),
      tick:d.world.tick,preset:d.world.preset,seed:d.world.seed,cam:d.camera,lens:d.lens,
      selected:d.selected,following:d.following,clade:d.highlight,trails:d.lens==='migration' ? d.trails : 0,
      paused:d.paused,changes:d.history.current.changes.filter(c=>c.tick<=d.world.tick)};
  });
}

export async function shareChecks(browser:Browser,base:string) {
  const context=await browser.newContext({...desktop,reducedMotion:'reduce'});
  const page=await context.newPage();
  const saved=base+'?preset=ridges&seed=0&paused';
  const healthy=await load(page,saved);
  async function copy() {
    const capture=await clipboard(page);
    await page.locator('#camera').click();
    await page.locator('#copy-view').click();
    await page.waitForFunction(()=>document.getElementById('toast')!.textContent==='Link copied',null,{timeout:3000});
    const result=await capture.evaluate(c=>c);
    assert.equal(result.count,1);
    assert.equal(new URL(result.url).origin,new URL(base).origin);
    assert.ok(await page.locator('#views').isHidden());
    await capture.dispose();
    return result;
  }
  async function roundTrip() {
    const expected=await state(page);
    const copied=await copy();
    assert.equal(copied.url,expected.url);
    assert.equal(copied.hash,expected.hash);
    const visitor=await context.newPage();
    const ok=await load(visitor,copied.url);
    const actual=await state(visitor);
    assert.deepEqual(actual,expected);
    assert.ok(await visitor.evaluate(()=>!window.__BENTHOS__.audio.enabled && !window.__BENTHOS__.returning));
    if (actual.clade) {
      const row=visitor.locator('[data-clade="'+actual.clade+'"] .lineage');
      assert.equal(await row.getAttribute('aria-pressed'),'true');
      assert.ok(await row.isVisible());
    }
    if (actual.selected) assert.ok(await visitor.locator('#inspector').isVisible());
    assert.equal(await visitor.evaluate(async()=>{
      const d=window.__BENTHOS__;
      d.step(3);
      return d.save();
    }),false,'Reopening the link must not overwrite the expedition slot');
    ok();
    await visitor.close();
    console.log('Shared',actual.preset,actual.tick,actual.lens,'edits',actual.changes.length,'clade',actual.clade,
      'specimen',actual.selected,'trails',actual.trails,actual.hash.slice(0,12));
    return actual;
  }
  try {
    await page.evaluate(async()=>{
      const d=window.__BENTHOS__;
      d.step(17);
      d.intervene({kind:'whale',x:77.125,y:49.54321});
      d.intervene({kind:'sculpt',mode:'raise',x:35,y:86,to:{x:70.324784231,y:35}});
      d.step(73);
      d.intervene({kind:'vent',x:50,y:25});
      await d.seek(41);
      d.intervene({kind:'mineral',x:22,y:30,to:{x:34,y:54}});
      d.step(63);
      await d.save();
    });
    const namespace=await page.evaluate(()=>window.__BENTHOS__.namespace);
    await page.keyboard.press('5');
    await page.mouse.move(727,430);
    await page.mouse.down();
    await page.mouse.move(638,456,{steps:4});
    await page.mouse.up();
    await page.mouse.down({button:'right'});
    await page.mouse.move(730,478,{steps:4});
    await page.mouse.up({button:'right'});
    await page.mouse.wheel(0,-120);
    await page.waitForFunction(()=>window.__BENTHOS__.camera.logSpan<4.7);
    const branch=await roundTrip();
    assert.ok(branch.changes.length===3 && branch.tick===104 && branch.seed===0 && branch.trails>1000);
    assert.ok(branch.url.includes('pose=') && !branch.url.includes('vent,50,25'));
    await page.goto(saved);
    await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
    assert.deepEqual(await page.evaluate(()=>[window.__BENTHOS__.namespace,window.__BENTHOS__.history.current.id,
      window.__BENTHOS__.history.book.branches.length]),[namespace,'B',2]);
    assert.equal((await state(page)).hash,branch.hash);
    // The explicit camera view is reproducible without any local saves.
    await page.goto(base+'?preset=deep&ticks=0&seed=17&lens=clades');
    await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
    await page.locator('#atlas').click();
    const trunk=page.locator('[data-clade="1"] .trunk');
    if (await trunk.getAttribute('aria-expanded')==='false') await trunk.click();
    await page.locator('[data-clade="249"] .lineage').click();
    const atlas=await roundTrip();
    assert.ok(atlas.tick===103054 && atlas.clade===249 && atlas.seed===42);
    await page.locator('[data-clade="249"] .sample').click();
    const tracking=await roundTrip();
    assert.ok(tracking.selected>0 && tracking.following);
    await page.locator('#follow').click();
    const specimen=await roundTrip();
    assert.ok(specimen.selected>0 && !specimen.following && specimen.url.includes('pose='));
    // Copy between the overview and a tracked specimen. A paused recipient
    // should see that frame until playback advances, even with Follow on.
    await page.emulateMedia({reducedMotion:'no-preference'});
    // WebKit updates an existing MediaQueryList on its next rendering turn.
    await ready(page);
    const flight=await page.evaluate(async id=>{
      const d=window.__BENTHOS__;
      d.look('overview');
      d.inspect(id);
      for (let i=0;i<30 && d.camera.logSpan>=Math.log(121);i++) await new Promise(requestAnimationFrame);
      return {camera:d.camera,url:d.link()};
    },specimen.selected);
    assert.ok(flight.camera.logSpan<Math.log(121) && flight.url.includes('cam=overview') && flight.url.includes('pose='));
    const passenger=await context.newPage();
    const fine=await load(passenger,flight.url);
    const landed=await state(passenger);
    assert.deepEqual(landed.cam,flight.camera);
    assert.ok(landed.following && landed.url===flight.url);
    await passenger.evaluate(()=>window.__BENTHOS__.step(1));
    await ready(passenger);
    assert.notDeepEqual(await passenger.evaluate(()=>window.__BENTHOS__.camera),flight.camera);
    fine();
    await passenger.close();
    await page.emulateMedia({reducedMotion:'reduce'});
    await ready(page);
    // A bookmark sent during live playback freezes at the click tick.
    await page.evaluate(()=>window.__BENTHOS__.preset('genesis'));
    await page.locator('#camera').click();
    await page.locator('[data-view=mid-ridge]').click();
    await page.keyboard.press('2');
    await page.keyboard.press('Space');
    await page.waitForFunction(()=>window.__BENTHOS__.world.tick>=72);
    const live=await copy();
    await page.keyboard.press('Space');
    assert.ok(!live.url.includes('pose=') && live.url.includes('cam=mid-ridge'));
    await page.goto(live.url);
    await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
    const stopped=await state(page);
    assert.ok(stopped.paused && stopped.tick>=72 && stopped.hash===live.hash && stopped.lens==='thermal');
    assert.equal(stopped.url,live.url);
    // Browser clipboard denial and a damaged command fragment must fail
    // visibly, without opening an ambiguous or unsafely persisted world.
    const denied=await clipboard(page);
    await denied.evaluate(c=>c.deny=true);
    await page.locator('#camera').click();
    await page.locator('#copy-view').click();
    const field=page.locator('#manual-copy input');
    assert.equal(await field.inputValue(),live.url);
    assert.ok(await field.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#views').isHidden());
    await denied.dispose();
    await page.goto(branch.url.split('#')[0]);
    await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
    assert.match(await page.locator('#toast').innerText(),/Incomplete/);
    assert.equal((await state(page)).tick,0);
    assert.equal(await page.evaluate(()=>window.__BENTHOS__.save()),false);
    // Aborting a long, noncanonical seed must leave a usable isolated view.
    await page.goto(base+'?preset=genesis&seed=157&view=1&ticks=100000');
    await page.locator('#replay-view button').click();
    await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
    assert.equal((await state(page)).tick,0);
    assert.match(await page.locator('#toast').innerText(),/Replay stopped/);
    healthy();
    console.log('Live copy at tick',stopped.tick,'clipboard fallback, isolated saved branch, damaged and cancelled links');
  } finally { await context.close(); }
}
