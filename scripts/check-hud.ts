import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { desktop, load, ready } from './browser';

export async function measureCanvas(page:Page) {
  const clear=await page.evaluate(()=>{
    let pixels=0;
    for (const region of document.querySelectorAll('.identity,.optics,.tape')) {
      const r=region.getBoundingClientRect();
      pixels+=r.width*r.height;
    }
    return 100-100*pixels/(innerWidth*innerHeight);
  });
  console.log('Unobstructed desktop canvas',page.viewportSize(),clear.toFixed(3)+'%');
  assert.ok(clear>=94,'Keep the default optical view clear of panels');
}

export async function sizes(page: Page) {
  const issues = await page.evaluate(()=>{
    const buttons = [...document.querySelectorAll<HTMLElement>('button,#scrub,summary,input')];
    const problems: string[] = [];
    for (const part of ['.heading','#scenario','.readout','.optics','.tape']) {
      const r = document.querySelector(part)!.getBoundingClientRect();
      if (r.left < -0.5 || r.right > innerWidth+0.5 || r.top < 0 || r.bottom > innerHeight+0.5)
        problems.push(part+' falls outside the viewport');
      if (part === '.heading' || part === '#scenario' || part === '.readout') {
        const lens = document.querySelector('.optics')!.getBoundingClientRect();
        if (r.right > lens.left && lens.bottom > r.top+0.5)
          problems.push(part+' overlaps the lens');
      }
    }
    for (const selector of ['.drawer:not([hidden])','.drawer:not([hidden]) .scroll','#legend:not([hidden])','.menu:not([hidden])']) {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) continue;
      const r=el.getBoundingClientRect();
      if (r.left<-0.5 || r.right>innerWidth+0.5 || r.top<0 || r.bottom>innerHeight+0.5)
        problems.push(selector+' exceeds the viewport');
      if (el.scrollWidth>el.clientWidth+1) problems.push(selector+' has horizontal overflow');
      if (el.classList.contains('drawer')) {
        const t=document.querySelector('.tape')!.getBoundingClientRect();
        const o=document.querySelector('.optics')!.getBoundingClientRect();
        if (r.bottom>t.top+0.5 || r.top<o.bottom-0.5) problems.push('Drawer obscures controls');
      }
    }
    for (const el of buttons) {
      if (!el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      const name = el.id || el.textContent?.trim();
      if (r.width<43.99 || r.height<43.99) problems.push(name+' is too small');
      const clip=el.closest('.scroll, .menu')?.getBoundingClientRect();
      // Only the exposed part of a scrolling list can receive a pointer.
      const y=r.y+r.height/2;
      if (clip && (y<clip.top+1 || y>clip.bottom-1)) continue;
      if (clip && (r.left<clip.left-1 || r.right>clip.right+1)) problems.push(name+' exceeds its panel');
      if (!el.hasAttribute('disabled') && !clip && (r.left<-0.5 || r.right>innerWidth+0.5 || r.top<0 || r.bottom>innerHeight+0.5))
        problems.push(name+' is offscreen');
      if (!el.hasAttribute('disabled') && !el.contains(document.elementFromPoint(r.x+r.width*0.5,r.y+r.height*0.5)))
        problems.push(name+' fails hit testing');
    }
    if (document.documentElement.scrollWidth>innerWidth || document.documentElement.scrollHeight>innerHeight)
      problems.push('Page scrolls');
    return problems;
  });
  assert.deepEqual(issues,[]);
}

async function keyboard(page:Page) {
  const key=(k:string)=>page.keyboard.press(k);
  const active=(selector:string)=>page.evaluate(s=>document.activeElement?.matches(s)??false,selector);
  const tab=async(selector:string,limit=20)=>{
    for (let i=0;i<limit;i++) {
      await key('Tab');
      if (await active(selector)) return;
    }
    assert.fail('Tab could not reach '+selector+' from '+await page.evaluate(()=>document.activeElement?.tagName));
  };
  const tick=()=>page.evaluate(()=>window.__BENTHOS__.world.tick);
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.paused && matchMedia('(prefers-reduced-motion:reduce)').matches));
  await tab('#scenario',2);
  await key('Enter');
  await tab('[data-preset="rift"]',2);
  await key('Escape');
  assert.ok(await active('#scenario'));
  await tab('#sandbox-toggle');
  await key('Enter');
  await tab('[data-tool=vent]');
  await key('Enter');
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.tool),'vent');
  await key('Escape');
  assert.ok(await active('#sandbox-toggle') && await page.locator('#sandbox').isHidden());
  await tab('#atlas');
  await key('Enter');
  await tab('#tree .sample');
  await key('Enter');
  await ready(page);
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.following));
  await key('Escape');
  await key('r');
  await tab('#lens');
  await key('Enter');
  await tab('[data-lens="2"]');
  await key('Enter');
  assert.ok(await active('#lens'));
  for (const [i,lens] of ['optical','thermal','trophic','clades','migration'].entries()) {
    await key(String(i+1));
    assert.equal(await page.evaluate(()=>window.__BENTHOS__.lens),lens);
  }
  await key('1');
  await key('m');
  await page.waitForFunction(()=>window.__BENTHOS__.audio.state==='running');
  await key('m');
  await key('c');
  assert.ok(await page.locator('#hud').isHidden());
  await key('Escape');
  await key(']');
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.rate),4);
  await key('[');
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.rate),1);
  await key('Space');
  await page.waitForFunction(()=>window.__BENTHOS__.world.tick>5);
  await key('Space');
  const paused=await tick();
  await key(',');
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking);
  assert.equal(await tick(),paused-1);
  await key('.');
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking);
  assert.equal(await tick(),paused);
  await tab('#branches');
  await key('Enter');
  await tab('[data-metric=biomass]');
  await key('Enter');
  assert.equal(await page.locator('[data-metric=biomass]').getAttribute('aria-pressed'),'true');
  await key('Escape');
  assert.ok(await active('#branches'));
  await tab('#camera');
  await key('Enter');
  await tab('[data-view=closeup-rov]');
  await key('Enter');
  await ready(page);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.camera.logSpan),Math.log(15.45));
  await key('r');
  await ready(page);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.camera.logSpan),Math.log(122));
  // Changing the OS preference mid-dive must also cancel an existing flight.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await key('Space');
  await page.locator('#camera').click();
  await page.locator('[data-view=closeup-rov]').click();
  await page.waitForFunction(()=>window.__BENTHOS__.camera.logSpan<4.7);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>window.__BENTHOS__.paused);
  await ready(page);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.camera.logSpan),Math.log(15.45));
  await key('r');
  console.log('Keyboard traversal, drawer focus return, shortcuts and reduced motion including a flight in progress');
}

async function rails(page:Page,left:number,top:number,bottom:number) {
  await sizes(page);
  const results=await page.evaluate(({left,top,bottom})=>{
    const issues:string[]=[];
    const rail=document.querySelector('.optics')!.getBoundingClientRect();
    const rects=[];
    for (const selector of ['#scenario','#sandbox-toggle','#atlas','#lens','#sound','#hide','#play','#speed',
      '#step-back','#step-next','#scrub','#branches','#camera']) {
      const node=document.querySelector(selector)!;
      const r=node.getBoundingClientRect();
      if (r.x<left-0.5 || r.right>innerWidth-left+0.5 || r.y<top-0.5 || r.bottom>innerHeight-bottom+0.5)
        issues.push(selector+' inside unsafe region '+JSON.stringify(r));
      if (node.closest('.optics') && (r.y!==rail.y || r.bottom!==rail.bottom))
        issues.push(selector+' out of alignment');
      if (r.height>44.5) issues.push(selector+' wraps');
      for (const [other,b] of rects) if (r.left<b.right-0.1 && r.right>b.left+0.1 && r.top<b.bottom-0.1 && r.bottom>b.top+0.1)
        issues.push(selector+' overlaps '+other);
      rects.push([selector,r] as const);
    }
    const span=document.querySelector('#scenario span')!;
    if (span.clientHeight>20) issues.push('Scenario name wraps');
    return issues;
  },{left,top,bottom});
  assert.deepEqual(results,[],JSON.stringify(page.viewportSize())+' '+results.join(', '));
}

export async function hudChecks(browser:Browser,base:string) {
  const page=await browser.newPage({...desktop,reducedMotion:'reduce'});
  const ok=await load(page,base+'?preset=rift&seed=42');
  await keyboard(page);
  await page.setViewportSize({width:1512,height:982});
  await ready(page);
  await measureCanvas(page);
  await rails(page,0,0,0);
  ok();
  await page.close();
  const phone=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    deviceScaleFactor:2,reducedMotion:'reduce'});
  const healthy=await load(phone,base+'?preset=shifting&seed=86&ticks=0&lens=trophic');
  // Synthetic insets include a large camera housing and home indicator.
  // Also exercise the smallest unnotched portrait and landscape profiles.
  for (const [width,height,left,top,bottom] of [
    [390,844,0,59,34],[844,390,59,0,21],[320,568,0,0,0],[568,320,0,0,0],[768,1024,0,24,20],
  ]) {
    await phone.setViewportSize({width,height});
    await phone.evaluate(([left,top,bottom])=>{
      const root=document.documentElement.style;
      root.setProperty('--edge-left',left+'px');
      root.setProperty('--edge-right',left+'px');
      root.setProperty('--edge-top',top+'px');
      root.setProperty('--edge-bottom',bottom+'px');
      // Keep the OS clipboard untouched, and exercise the manual route.
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});
    },[left,top,bottom]);
    await ready(phone);
    await rails(phone,left,top,bottom);
    await phone.locator('#scenario').tap();
    await sizes(phone);
    await phone.locator('[data-preset=shifting]').tap();
    await phone.locator('#lens').tap();
    await sizes(phone);
    await phone.locator('[data-lens="3"]').tap();
    await phone.locator('#sandbox-toggle').tap();
    await phone.locator('[data-tool=vent]').tap();
    await sizes(phone);
    await phone.locator('#sandbox-toggle').tap();
    await phone.locator('#sound').tap();
    await phone.waitForFunction(()=>window.__BENTHOS__.audio.master>0.5);
    await phone.locator('#sound').tap();
    await phone.locator('#camera').tap();
    await sizes(phone);
    await phone.locator('#copy-view').tap();
    const field=phone.locator('#manual-copy input');
    assert.ok(await field.isVisible());
    assert.equal(await field.inputValue(),await phone.evaluate(()=>window.__BENTHOS__.link()));
    await sizes(phone);
    await phone.locator('#camera').tap();
    await phone.locator('#branches').tap();
    await phone.locator('#fork-branch').tap();
    await phone.locator('[data-metric=predators]').tap();
    await sizes(phone);
    await phone.locator('#timelines .dismiss').tap();
    await phone.waitForFunction(()=>window.__BENTHOS__.audio.state==='suspended');
    console.log('Both rails, longest labels, drawers, share fallback, sound and safe areas',width,height,left,top,bottom);
  }
  healthy();
  await phone.close();
}
