import assert from 'node:assert/strict';
import type { Browser, JSHandle, Page } from 'playwright';
import { desktop, load, ready, withBrowser, withBuild } from './browser';
import { lenses } from '../src/config';
import { historyChecks } from './check-history';
import { hudChecks, measureCanvas, sizes } from './check-hud';
import { shareChecks } from './check-share';
import { sandboxChecks, awayChecks } from './check-sandbox';
import { createHash } from 'node:crypto';
import { createWorld, advance } from '../src/sim/world';
import { pack } from '../src/sim/snapshot';

async function read(page: Page) {
  return page.evaluate(()=>{
    const d = window.__BENTHOS__;
    return {tick:d.world.tick,paused:d.paused,hud:d.hud,rate:d.rate,camera:d.camera,stats:d.stats};
  });
}

async function desktopControls(browser: Browser,base: string) {
  const page = await browser.newPage(desktop);
  const healthy = await load(page,base+'?preset=rift&seed=42&ticks=137&cam=overview&lens=optical');
  const initial = await read(page);
  assert.equal(initial.tick,137);
  assert.ok(initial.paused && initial.hud);
  await measureCanvas(page);
  await sizes(page);
  const restored = await page.evaluate(()=>{
    const d = window.__BENTHOS__, start = d.snapshot();
    d.step(120);
    const expected = d.snapshot();
    d.restore(start); d.step(120);
    const actual = d.snapshot();
    d.restore(start);
    return expected.length === actual.length && expected.every((v,i)=>v===actual[i]);
  });
  assert.ok(restored);
  await page.keyboard.press('Space');
  await page.waitForFunction(()=>window.__BENTHOS__.world.tick>=143);
  await page.keyboard.press('Space');
  const paused = await read(page);
  assert.ok(paused.paused);
  await page.keyboard.press(']');
  assert.equal((await read(page)).rate,4);
  await page.keyboard.press('[');
  assert.equal((await read(page)).rate,1);
  await page.keyboard.press('c');
  assert.equal((await read(page)).hud,false);
  await page.keyboard.press('c');
  await page.keyboard.press('3');
  assert.equal(await page.locator('#lenses button').count(),5);
  assert.equal(await page.locator('#lenses button:disabled').count(),0);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.lens),'trophic');
  await page.keyboard.press('1');
  await page.locator('#lens').click();
  assert.ok(await page.locator('#lenses').isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#lenses').isHidden());
  await page.mouse.move(625,450);
  await page.mouse.down();
  await page.mouse.move(758,500,{steps:7});
  await page.mouse.up();
  await ready(page);
  assert.notEqual((await read(page)).camera.yaw,initial.camera.yaw);
  await page.mouse.down({button:'right'});
  await page.mouse.move(671,482,{steps:5});
  await page.mouse.up({button:'right'});
  await ready(page);
  assert.notEqual((await read(page)).camera.x,initial.camera.x);
  await page.mouse.wheel(0,-480);
  await page.waitForFunction(span=>window.__BENTHOS__.camera.logSpan<span-0.38,initial.camera.logSpan);
  await page.keyboard.press('r');
  await page.waitForFunction(span=>Math.abs(window.__BENTHOS__.camera.logSpan-span)<0.00001,initial.camera.logSpan);
  assert.equal((await read(page)).tick,paused.tick);
  await page.locator('#camera').click();
  await page.locator('[data-view="closeup-rov"]').click();
  await page.waitForFunction(()=>Math.exp(window.__BENTHOS__.camera.logSpan)<15.46);
  await ready(page);
  const dive = await read(page);
  assert.ok(dive.stats.organisms===paused.stats.organisms && dive.stats.triangles>500000);
  await page.mouse.dblclick(700,500);
  await page.waitForFunction(()=>Math.exp(window.__BENTHOS__.camera.logSpan)>121.99);
  await ready(page);
  const recoverable = await page.evaluate(()=>{
    const canvas = document.querySelector('canvas')!;
    const ext = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context');
    if (!ext) return false;
    canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),90),{once:true});
    ext.loseContext();
    return true;
  });
  if (recoverable) {
    await page.waitForFunction(()=>window.__BENTHOS__.stats.lost);
    await page.waitForFunction(()=>!window.__BENTHOS__.stats.lost);
    await ready(page);
    const post = await read(page);
    assert.equal(post.tick,paused.tick);
    assert.ok(post.stats.triangles>500000);
    const image = await page.screenshot();
    assert.ok(image.length>300000,'Blank image after context restoration');
  }
  healthy();
  console.log('Desktop replay, Space, speed, chrome, lenses, orbit, pan, wheel, dive, reset and context recovery',recoverable);
  await page.close();
}

const phones=[[390,844],[844,390],[320,568],[568,320]];

// Give the mouse its own mobile context. Mobile WebKit may suppress a
// synthetic mouse press directly after emulating a tap on the same surface.
async function mobileRotation(browser: Browser,base: string) {
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,
    hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const healthy=await load(page,base+'?seed=42&ticks=0');
  const pointer=await page.evaluateHandle(()=>{
    const info={id:-1};
    document.querySelector('canvas')!.addEventListener('pointerdown',e=>{ info.id=e.pointerId; });
    return info;
  });
  const captured=()=>pointer.evaluate(p=>document.querySelector('canvas')!.hasPointerCapture(p.id));
  for (const [width,height] of phones) {
    await page.setViewportSize({width,height});
    await page.waitForFunction(([w,h])=>innerWidth===w && innerHeight===h,[width,height]);
    await ready(page);
    const prior=await read(page);
    await page.mouse.move(width/2,height/2);
    await page.mouse.down();
    await page.waitForFunction(()=>window.__BENTHOS__.stats.pointers===1,null,{timeout:3000});
    await page.mouse.move(width/2+55,height/2-25,{steps:4});
    await page.waitForFunction(yaw=>Math.abs(window.__BENTHOS__.camera.yaw-yaw)>0.28,
      prior.camera.yaw,{timeout:3000});
    assert.ok(await captured(),'Drag owns the active pointer');
    await page.setViewportSize({width:height,height:width});
    await page.waitForFunction(()=>window.__BENTHOS__.stats.pointers===0);
    assert.equal(await captured(),false,'Rotation must release browser capture before pointerup');
    await page.mouse.up();
    await ready(page);
    assert.equal((await read(page)).tick,prior.tick);
    console.log('Mobile drag and rotation release',width,height);
  }
  await pointer.dispose();
  healthy();
  await page.close();
}

async function mobileControls(browser: Browser,base: string,cdp: boolean) {
  const page = await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true,
    reducedMotion:'reduce'});
  const healthy = await load(page,base+'?seed=42');
  assert.ok((await read(page)).paused,'Reduced motion should start paused');
  for (const [width,height] of phones) {
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>innerWidth===w,width);
    await ready(page);
    await sizes(page);
    await page.locator('#lens').tap();
    assert.ok(await page.locator('#lenses').isVisible());
    await page.locator('[data-lens="1"]').tap();
    await page.locator('#speed').tap();
    await sizes(page);
    await page.locator('[data-speed="2"]').tap();
    assert.equal((await read(page)).rate,4);
    const tick = (await read(page)).tick;
    await page.locator('#play').tap();
    await page.waitForFunction(before=>window.__BENTHOS__.world.tick>before+3,tick);
    await page.locator('#play').tap();
    assert.ok((await read(page)).paused);
    for (const view of ['mid-ridge','closeup-rov','overview'] as const) {
      await page.locator('#camera').tap();
      await sizes(page);
      await page.locator('[data-view="'+view+'"]').tap();
      await ready(page);
      const at = await read(page);
      assert.ok(Math.abs(Math.exp(at.camera.logSpan)-{overview:122,'mid-ridge':64,'closeup-rov':15.45}[view])<0.01);
      assert.equal(at.stats.organisms,await page.evaluate(()=>window.__BENTHOS__.world.count));
    }
    await page.locator('#hide').tap();
    assert.ok(!(await read(page)).hud);
    await page.touchscreen.tap(width/2,height/2);
    assert.ok((await read(page)).hud);
    // A direct double-tap has no menu repaint to rely on. With reduced
    // motion the instant jump must render even when the clock is frozen.
    const beforeDive = await page.evaluate(()=>window.__BENTHOS__.frames);
    await page.touchscreen.tap(width/2,height/2);
    await page.touchscreen.tap(width/2,height/2);
    await ready(page);
    assert.ok((await read(page)).camera.logSpan < 3);
    assert.ok(await page.evaluate(f=>window.__BENTHOS__.frames>f,beforeDive));
    await page.locator('#camera').tap();
    await page.locator('[data-view="overview"]').tap();
    await ready(page);
    assert.equal((await read(page)).stats.pointers,0);
    console.log('Touch targets, taps, pause/resume, speed, views, hide/restore and double-tap',width,height);
  }
  if (cdp) {
    const session = await page.context().newCDPSession(page);
    const gesture = async (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',points: number[][]) =>
      session.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],i)=>({x,y,id:i+1}))});
    for (const [width,height] of [[390,844],[844,390]]) {
      await page.setViewportSize({width,height});
      await ready(page);
      const x=width/2, y=height/2;
      const pre = await read(page);
      await gesture('touchStart',[[x-48,y],[x+48,y]]);
      await gesture('touchMove',[[x-97,y],[x+97,y]]);
      await ready(page);
      const spread = await read(page);
      assert.ok(spread.camera.logSpan < pre.camera.logSpan-0.4);
      await gesture('touchMove',[[x-61,y+10],[x+133,y+10]]);
      await ready(page);
      const moved = await read(page);
      assert.ok(Math.hypot(moved.camera.x-spread.camera.x,moved.camera.y-spread.camera.y)>1);
      await gesture('touchEnd',[]);
      await gesture('touchStart',[[x,y]]);
      await gesture('touchMove',[[x+65,y-15]]);
      await ready(page);
      await gesture('touchCancel',[]);
      const end = await read(page);
      assert.notEqual(end.camera.yaw,pre.camera.yaw);
      assert.equal(end.stats.pointers,0);
      console.log('Chromium synthesized pinch, two-finger pan, one-finger orbit, cancellation',width,height);
    }
  }
  healthy();
  await page.close();
  await mobileRotation(browser,base);
}

// Check a genuinely lost individual, including the dense slot reused by a
// survivor. A follow camera must never switch silently to the replacement.
async function continuity(browser: Browser,base: string) {
  const page = await browser.newPage({...desktop,reducedMotion:'reduce'});
  const healthy = await load(page,base+'?seed=42&ticks=0');
  const world=createWorld(42);
  const start=await page.evaluateHandle(()=>window.__BENTHOS__.snapshot());
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.inspect(2312)));
  await ready(page);
  assert.equal(await page.locator('#behavior').innerText(),'Founder');
  await page.evaluate(()=>window.__BENTHOS__.step(49));
  await ready(page);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.selected),2312);
  assert.notEqual(await page.locator('#behavior').innerText(),'Founder');
  await page.evaluate(()=>window.__BENTHOS__.step(1));
  await ready(page);
  assert.ok(await page.locator('#inspector').isHidden());
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.following),false);
  assert.match(await page.locator('#loss').innerText(),/2312/);
  await page.evaluate(bytes=>window.__BENTHOS__.restore(bytes),start);
  await start.dispose();
  await page.keyboard.press('5');
  await ready(page);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.trails),0,'Do not connect unrelated histories');
  assert.ok(await page.locator('#loss').isHidden());
  let beforeEruption: JSHandle<Uint8Array> | undefined;
  for (const tick of [0,60,600,1020,1500]) {
    const actual = await page.evaluate(async t=>{
      const d=window.__BENTHOS__;
      d.step(t-d.world.tick);
      const hash=await crypto.subtle.digest('SHA-256',d.snapshot() as Uint8Array<ArrayBuffer>);
      return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    },tick);
    advance(world,tick-world.tick);
    const expected=createHash('sha256').update(pack(world)).digest('hex');
    assert.equal(actual,expected,'Browser diverged from headless world at tick '+tick);
    await ready(page);
    if (tick) assert.ok(await page.evaluate(()=>window.__BENTHOS__.trails>1000));
    if (tick===1020) beforeEruption=await page.evaluateHandle(()=>window.__BENTHOS__.snapshot());
    healthy();
  }
  // The first new chimney grows throughout this exposure. Its talus must
  // lift the tracks identically with or without intermediate render passes.
  assert.ok(beforeEruption);
  await page.keyboard.press('c');
  await page.evaluate(()=>window.__BENTHOS__.look('overview'));
  await ready(page);
  const count=await page.evaluate(()=>window.__BENTHOS__.trails);
  const expected=await page.screenshot();
  for (const burst of [480,12]) {
    await page.evaluate(async ({bytes,burst})=>{
      const d=window.__BENTHOS__;
      d.restore(bytes);
      for (let i=0;i<480;i+=burst) {
        d.step(burst);
        await new Promise(resolve=>requestAnimationFrame(resolve));
      }
    },{bytes:beforeEruption,burst});
    await ready(page);
    assert.equal(await page.evaluate(()=>window.__BENTHOS__.trails),count,'Footprints changed with frame cadence');
    assert.ok(expected.equals(await page.screenshot()),'The migration exposure changed after restore');
    healthy();
  }
  await beforeEruption.dispose();
  console.log('Specimen death, exposure reset,',count,'repeatable tracks and Node/browser snapshot parity through tick 1,500');
  await page.close();
}

async function science(browser: Browser, base: string, touch: boolean) {
  const page=await browser.newPage({
    ...desktop, deviceScaleFactor:touch ? 2 : 1, hasTouch:touch, isMobile:touch, reducedMotion:'reduce',
  });
  const healthy=await load(page,base+'?seed=42&ticks=270&cam=overview&lens=thermal');
  const press=async (selector: string)=>{
    const loc=page.locator(selector);
    if (touch) await loc.tap({timeout:5000});
    else await loc.click({timeout:5000});
    await ready(page);
  };
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.lens),'thermal');
  const opening=await page.evaluateHandle(()=>window.__BENTHOS__.snapshot());
  const family=await page.evaluateHandle(()=>{
    const d=window.__BENTHOS__;
    d.step(480);
    return d.snapshot();
  });
  for (const [width,height] of touch ? [...phones,[768,1024]] : [[1440,900]]) {
    console.log('Science controls',width,height);
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>innerWidth===w,width);
    await page.evaluate(bytes=>{
      const d=window.__BENTHOS__;
      d.restore(bytes);
      d.look('overview');
      d.step(48);
    },opening);
    await ready(page);
    const images: Buffer[]=[];
    for (const key of [2,3,4,5,1]) {
      if (touch) {
        await press('#lens');
        await sizes(page);
        await press('[data-lens="'+key+'"]');
      } else {
        await page.keyboard.press(String(key));
        await ready(page);
      }
      assert.equal(await page.evaluate(()=>window.__BENTHOS__.lens),lenses[key-1]);
      assert.equal(await page.locator('#lenses [aria-pressed="true"]').getAttribute('data-lens'),String(key));
      assert.equal(await page.locator('#legend').isVisible(),key!==1);
      if (key===5) assert.ok(await page.evaluate(()=>window.__BENTHOS__.trails>1000),'Measured routes');
      if (key===3) assert.match(await page.locator('.flux').innerText(),/E\/s/);
      await sizes(page);
      const image=await page.screenshot({clip:{x:width/2-75,y:height/2-62,width:150,height:124}});
      assert.ok(image.length>4000 && images.every(previous=>!image.equals(previous)),'Lens must change actual seafloor pixels');
      images.push(image);
      healthy();
    }
    // Unobstructed shrimp, worm, stalker and crab at tick 318. The portrait
    // camera has a different angle, so the foreground specimens differ too.
    const pick=async (id: number)=>{
      const point=await page.evaluate(id=>window.__BENTHOS__.project(id),id);
      assert.ok(point?.onScreen);
      if (touch) await page.touchscreen.tap(point.x,point.y);
      else await page.mouse.click(point.x,point.y);
      await page.waitForFunction(()=>window.__BENTHOS__.selected!==0,null,{timeout:4000});
      await ready(page);
      assert.equal(await page.evaluate(()=>window.__BENTHOS__.selected),id,'Pick must match the visible animal');
    };
    if (!touch || width===390 || width===844) {
      const samples=width===390 ? [1874,221,1,1564] : [2049,157,1,1559];
      for (const id of samples) {
        await pick(id);
        await page.evaluate(()=>window.__BENTHOS__.look('overview'));
        await ready(page);
      }
    }
    await pick(7);
    assert.ok(await page.locator('#reticle').isVisible());
    assert.equal(await page.locator('#binomial').textContent(),'Umbraculum cyanis');
    assert.equal(await page.locator('#niche').textContent(),'Pelagic filter');
    assert.equal(await page.locator('#web circle').count(),21);
    assert.equal(await page.locator('#web path').count(),90);
    assert.equal(await page.locator('.kin').first().innerText(),'G0');
    assert.equal(await page.locator('#traits .trait:visible').count(),5);
    assert.equal(await page.locator('#follow').getAttribute('aria-pressed'),'true');
    await sizes(page);
    const visible=await page.evaluate(()=>{
      const p=document.getElementById('reticle')!.getBoundingClientRect();
      const sheet=document.getElementById('inspector')!.getBoundingClientRect();
      return p.left>=-2 && p.top>=-2 && (p.right<=sheet.x || p.bottom<=sheet.y);
    });
    assert.ok(visible,'Reticle clears the inspector');
    const previous=await page.locator('#web').innerHTML();
    await page.evaluate(()=>window.__BENTHOS__.step());
    await ready(page);
    const before=await page.locator('#web').innerHTML();
    assert.notEqual(previous,before,'A single paused step updates live activations');
    assert.equal(await page.locator('#population').innerText(),
      await page.evaluate(()=>window.__BENTHOS__.world.count.toLocaleString('en-US')));
    await press('#follow');
    const lock=(await read(page)).camera;
    await page.evaluate(()=>window.__BENTHOS__.step(18));
    await ready(page);
    assert.deepEqual((await read(page)).camera,lock);
    assert.notEqual(await page.locator('#web').innerHTML(),before);
    await press('#follow');
    await page.evaluate(()=>window.__BENTHOS__.step(15));
    await ready(page);
    const followed=await page.evaluate(()=>{
      const d=window.__BENTHOS__;
      return [d.following,d.camera.x,d.world.organisms.x[d.world.organisms.id.indexOf(7)]];
    });
    assert.equal(followed[0],true);
    assert.notEqual(followed[1],lock.x);
    assert.equal(followed[1],followed[2]);
    await press('#expand-traits');
    assert.equal(await page.locator('#traits .trait:visible').count(),16);
    assert.equal(await page.locator('#traits output span:visible').count(),48,'Expanded values include both means');
    await page.locator('#ancestors').scrollIntoViewIfNeeded();
    await sizes(page);
    await press('#inspector .dismiss');
    await page.evaluate(bytes=>{
      const d=window.__BENTHOS__;
      d.restore(bytes);
      d.look('overview');
    },family);
    await ready(page);
    await press('#atlas');
    await sizes(page);
    assert.equal(await page.locator('.branch').count(),5);
    assert.ok(await page.locator('#tree').evaluate(el=>el.clientHeight>=112),
      'The smallest viewports should expose at least two standard rows');
    assert.equal(await page.locator('.trend polyline').count(),5);
    await press('[data-clade="1"] .lineage');
    assert.equal(await page.evaluate(()=>window.__BENTHOS__.highlight),1);
    await press('[data-clade="1"] .sample');
    assert.equal(await page.evaluate(()=>window.__BENTHOS__.highlight),0);
    assert.equal(await page.locator('#binomial').textContent(),'Rimicaris aurea');
    assert.equal(await page.locator('#generation-id').innerText(),'Gen 1');
    assert.equal(await page.locator('.kin').count(),2);
    const parents=await page.locator('#parents').innerText();
    await press('.kin:first-child');
    assert.match(await page.locator('#parents').innerText(),/Founder .* Gen 0 .* Mat grazer/);
    await press('.kin:first-child');
    assert.equal(await page.locator('#parents').innerText(),parents);
    assert.ok(await page.evaluate(()=>{
      const d=window.__BENTHOS__, a=d.world.organisms;
      const slot=a.id.indexOf(d.selected);
      return a.parentA[slot]===Number(document.querySelector<HTMLElement>('.kin')!.dataset.ancestor);
    }));
    await sizes(page);
    if (touch) await press('#inspector .dismiss');
    else await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>window.__BENTHOS__.selected),0);
    assert.ok(await page.locator('#inspector').isHidden());
    healthy();
  }
  if (!touch) {
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(bytes=>{
      const d=window.__BENTHOS__;
      d.restore(bytes); d.look('overview'); d.step(48);
    },opening);
    await ready(page);
    const hit=await page.evaluate(()=>window.__BENTHOS__.project(7));
    assert.ok(hit?.onScreen);
    await page.mouse.click(hit.x,hit.y);
    const flight=await page.evaluate(async()=>{
      const d=window.__BENTHOS__, begin=performance.now();
      let middle=0;
      while (performance.now()-begin<1800) {
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const span=Math.exp(d.camera.logSpan);
        if (span>20 && span<100) middle++;
      }
      return {id:d.selected,middle,span:Math.exp(d.camera.logSpan)};
    });
    assert.ok(flight.id===7 && flight.middle>3 && flight.span<16,'Approach the specimen continuously');
    await page.keyboard.press('Space');
    const drift=await page.evaluate(async()=>{
      const d=window.__BENTHOS__, initial=d.camera;
      const center=d.project(7)!;
      let error=0;
      for (let i=0;i<60;i++) {
        await new Promise(resolve=>requestAnimationFrame(resolve));
        const p=d.project(7)!;
        if (!p?.onScreen || !d.following) throw Error('Lost target');
        error=Math.max(error,Math.hypot(p.x-center.x,p.y-center.y));
      }
      return {error,travel:Math.hypot(d.camera.x-initial.x,d.camera.y-initial.y)};
    });
    assert.ok(drift.error<25 && drift.travel>0.1);
    await page.keyboard.press('Space');
    await page.mouse.move(404,360);
    await page.mouse.down({button:'right'});
    await page.mouse.move(476,321,{steps:5});
    await page.mouse.up({button:'right'});
    assert.equal(await page.evaluate(()=>window.__BENTHOS__.following),false);
    await press('#atlas');
    await page.waitForFunction(()=>Math.exp(window.__BENTHOS__.camera.logSpan)>121.99);
    assert.ok(await page.locator('#cladogram').isVisible());
    console.log('Smooth approach, live tracking and manual release',drift);
    healthy();
  }
  await opening.dispose(); await family.dispose();
  await page.close();
}

await withBuild(async base=>{
  await withBrowser('chromium',async browser=>{
    await desktopControls(browser,base);
    await historyChecks(browser,base);
    await hudChecks(browser,base);
    await shareChecks(browser,base);
    await continuity(browser,base);
    await mobileControls(browser,base,true);
    await science(browser,base,false);
    await science(browser,base,true);
    await sandboxChecks(browser,base);
    await awayChecks(browser,base);
  });
  await withBrowser('webkit',async browser=>{
    await desktopControls(browser,base);
    await historyChecks(browser,base);
    await hudChecks(browser,base);
    await shareChecks(browser,base);
    await continuity(browser,base);
    await mobileControls(browser,base,false);
    await science(browser,base,false);
    await science(browser,base,true);
    await sandboxChecks(browser,base);
    await awayChecks(browser,base);
  });
});
