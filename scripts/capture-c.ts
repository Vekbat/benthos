import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { desktop, load, ready, withBrowser, withBuild } from './browser';
import { HZ } from '../src/sim/storage';
import type { Command } from '../src/sim/sandbox';

type Save=(name:string,image:Buffer,width?:number,height?:number)=>Promise<void>;
type Frame={png:string;time:number;label:string};
type Sheet=(page:Page,frames:Frame[])=>Promise<void>;
const whale:Command={kind:'whale',x:80,y:34};
const fault:Command={kind:'vent',x:66,y:28};
const ridge:Command={kind:'sculpt',x:96,y:35,to:{x:101,y:65},mode:'raise'};

async function change(page:Page,...commands:Command[]) {
  await page.evaluate(commands=>{
    const d=window.__BENTHOS__;
    for (const c of commands) if (!d.intervene(c)) throw Error('Could not apply '+c.kind);
  },commands);
}
async function go(page:Page,tick:number) {
  await page.evaluate(async t=>{
    const d=window.__BENTHOS__;
    if (d.world.tick>t) await d.seek(t);
    else if (d.world.tick<t) d.step(t-d.world.tick);
    if (d.world.tick!==t || !d.paused) throw Error('Unexpected tape cursor');
  },tick);
  await ready(page);
}

async function scene(browser:Browser,base:string,save:Save,preset='rift',width=1440,height=900) {
  const phone=width<1000;
  const page=await browser.newPage({...desktop,viewport:{width,height},deviceScaleFactor:phone ? 2 : 1,
    reducedMotion:'reduce',hasTouch:phone,isMobile:phone});
  const healthy=await load(page,base+'?preset='+preset+'&seed=42&ticks=0');
  const capture=async(name:string,keepPointer=false)=>{
    if (!keepPointer && !phone) await page.mouse.move(0,0);
    await page.evaluate(()=>document.fonts.ready);
    await ready(page);
    const state=await page.evaluate(()=>{
      const d=window.__BENTHOS__;
      return {actors:d.stats.organisms,n:d.world.count,paused:d.paused,gen:d.world.generation,tick:d.world.tick};
    });
    assert.ok(state.paused && state.actors===state.n);
    await save(name,await page.screenshot({type:'png',scale:'css',animations:'disabled'}),width,height);
    healthy();
  };
  return {page,capture};
}

async function filmAndTools(browser:Browser,base:string,save:Save,sheet:Sheet) {
  const {page,capture}=await scene(browser,base,save);
  await page.keyboard.press('c');
  const frames:Frame[]=[];
  // A single fixed ROV and continuous world. The last frame returns to
  // the new fissure using the regular tape after the cone has grown.
  const frame=async(tick:number,label:string)=>{
    await go(page,tick);
    await page.evaluate(()=>window.__BENTHOS__.frame(73,31,4,37,34,23));
    await ready(page);
    const png=await page.screenshot({type:'png',animations:'disabled',clip:{x:360,y:0,width:720,height:900}});
    frames.push({png:png.toString('base64'),time:Math.floor(tick/HZ),label});
  };
  await frame(0,'Rift floor');
  await go(page,30);
  await change(page,whale);
  await frame(36,'Whale-fall');
  await frame(120,'First arrivals');
  await frame(660,'Scavengers');
  await go(page,1170);
  await change(page,ridge,fault);
  await frame(1170,'Fissure opens');
  await go(page,1230);
  await page.keyboard.press('c');
  await page.evaluate(()=>window.__BENTHOS__.frame(71,44,8.2,71,29,31));
  await page.locator('#sandbox-toggle').click();
  await page.locator('button[data-tool=sculpt]').click();
  await ready(page);
  const aim=await page.evaluate(()=>window.__BENTHOS__.projectBed(96.5,38));
  await page.mouse.move(aim.x,aim.y);
  assert.ok(await page.locator('#brush-guide').isVisible());
  await capture('sandbox-tools',true);
  await page.locator('#sandbox .dismiss').click();
  await page.keyboard.press('c');
  await frame(1290,'Mineral plume');
  await frame(1620,'Chimney accretes');
  await frame(1230,'Rewind to eruption');
  await sheet(page,frames);
  await page.keyboard.press('c');
  await page.evaluate(()=>window.__BENTHOS__.look('overview'));
  await compareBranches(page);
  await capture('timeline-branches');
  await page.close();
}

async function compareBranches(page:Page) {
  await go(page,2340);
  await go(page,210);
  await change(page,{kind:'vent',x:57,y:60},{kind:'vent',x:42,y:58},{kind:'vent',x:75,y:58},
    {kind:'sculpt',x:59,y:22,to:{x:61,y:94},mode:'carve'},
    {kind:'mineral',x:33,y:57,to:{x:79,y:57}},{kind:'vent',x:34,y:34});
  await go(page,2340);
  await go(page,2010);
  await page.locator('#branches').click();
  assert.equal(await page.locator('#divergence polyline').count(),2);
  assert.ok(await page.evaluate(()=>{
    const d=window.__BENTHOS__,h=d.history;
    return h.past && h.current.id==='B' && h.book.branches.every(b=>b.tip===2340);
  }));
}

async function starters(browser:Browser,base:string,save:Save) {
  const twins=await scene(browser,base,save,'ridges');
  await twins.capture('preset-twin-ridges');
  await twins.page.close();
  const {page,capture}=await scene(browser,base,save,'deep');
  await page.locator('#atlas').click();
  const trunk=page.locator('[data-clade="1"] .trunk');
  if (await trunk.getAttribute('aria-expanded')==='false') await trunk.click();
  const living=page.locator('[data-clade="249"] .lineage');
  await living.click();
  await page.locator('[data-clade="76"]').evaluate(el=>el.scrollIntoView({block:'start'}));
  await page.evaluate(()=>window.__BENTHOS__.frame(64,58,3.4,114,23,18));
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.world.generation===120 && window.__BENTHOS__.highlight===249));
  await capture('preset-deep-history');
  await page.close();
  const away=await scene(browser,base,save);
  const result=await away.page.evaluate(()=>window.__BENTHOS__.simulateAway(21600));
  assert.ok(result?.complete && result.generations===120 && result.extinctions===225);
  await away.capture('away-chronicle');
  await away.page.close();
}

async function mobile(browser:Browser,base:string,save:Save) {
  const {page,capture}=await scene(browser,base,save,'rift',390,844);
  await change(page,whale,ridge,fault);
  await go(page,90);
  await page.locator('#sandbox-toggle').tap();
  await page.locator('button[data-tool=collector]').tap();
  await ready(page);
  const p=await page.evaluate(()=>window.__BENTHOS__.projectBed(80,34));
  await page.touchscreen.tap(p.x,p.y);
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.held>0));
  assert.ok(await page.locator('#brush-guide').isVisible());
  await capture('phone-portrait');
  await page.close();
  const land=await scene(browser,base,save,'rift',844,390);
  const report=await land.page.evaluate(()=>window.__BENTHOS__.simulateAway(21600));
  assert.ok(report?.complete);
  await land.capture('phone-landscape');
  await land.page.close();
}

export async function captureC(save:Save,sheet:Sheet) {
  await withBuild(async base=>{
    await withBrowser('chromium',async browser=>{
      await starters(browser,base,save);
      await filmAndTools(browser,base,save,sheet);
    });
    await withBrowser('webkit',browser=>mobile(browser,base,save));
  });
}

// Repeat the exact C intervention sequence and cursor, without re-rendering
// the filmstrip or overwriting the reference PNGs.
export async function captureD(save:Save) {
  await withBuild(async base=>{
    await withBrowser('chromium',async browser=>{
      const {page,capture}=await scene(browser,base,save);
      assert.ok(await page.evaluate(()=>window.__BENTHOS__.lens==='optical' &&
        !!document.querySelector('.optics #sandbox-toggle') && !!document.querySelector('.optics #sound')));
      await capture('overview-final');
      await go(page,30);
      await change(page,whale);
      await go(page,1170);
      await change(page,ridge,fault);
      await compareBranches(page);
      assert.equal(await page.locator('#comparison i').count(),2);
      assert.deepEqual((await page.locator('#divergence .marker').allTextContents()).sort(),['Cursor','Fork']);
      assert.equal(await page.locator('#comparison small').innerText(),'Branch tips');
      await capture('timeline-branches-final');
      await page.close();
    });
    await withBrowser('webkit',async browser=>{
      for (const [width,height] of [[390,844],[844,390]]) {
        const {page,capture}=await scene(browser,base,save,'rift',width,height);
        await capture(width<height ? 'phone-portrait-final' : 'phone-landscape-final');
        await page.close();
      }
    });
  });
}
