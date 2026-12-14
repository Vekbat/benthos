import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { desktop, load, ready, withBrowser, withBuild } from './browser';
import { lenses, type Viewpoint } from '../src/config';
import { advance, createWorld } from '../src/sim/world';
import { pack } from '../src/sim/snapshot';
import { HZ } from '../src/sim/storage';
import { captureC, captureD } from './capture-c';

const stage=process.argv[2];
if (!['A','B','C','D'].includes(stage)) throw Error('Choose npm run capture -- A, B, C or D');
const directory='reviews/'+stage;
await mkdir(directory,{recursive:true});

async function save(name: string, image: Buffer, width=1440, height=900) {
  assert.equal(image.readUInt32BE(16),width);
  assert.equal(image.readUInt32BE(20),height);
  const path=directory+'/'+name+'.png';
  await writeFile(path,image);
  console.log(createHash('sha256').update(image).digest('hex'),path);
}

async function contactSheet(page: Page, frames: {png:string; time:number; label?:string}[]) {
  assert.equal(frames.length,8);
  assert.equal(new Set(frames.map(f=>f.png)).size,8);
  const output=await page.evaluate(async frames=>{
    const film=document.createElement('canvas');
    film.width=1440; film.height=900;
    const ctx=film.getContext('2d')!;
    ctx.fillStyle='#020910'; ctx.fillRect(0,0,film.width,film.height);
    ctx.imageSmoothingQuality='high';
    await document.fonts.load('12px "JetBrains Mono"');
    for (let i=0;i<frames.length;i++) {
      const {png,time}=frames[i], img=new Image();
      img.src='data:image/png;base64,'+png;
      await img.decode();
      const x=i%4*360, y=Math.floor(i/4)*450;
      ctx.drawImage(img,x+1,y+1,358,448);
      const shade=ctx.createLinearGradient(0,y+385,0,y+450);
      shade.addColorStop(0,'#02091000'); shade.addColorStop(1,'#020910de');
      ctx.fillStyle=shade; ctx.fillRect(x+1,y+385,358,64);
      ctx.fillStyle='#edb980'; ctx.fillRect(x+18,y+426,15,1);
      ctx.font='12px "JetBrains Mono"'; ctx.fillStyle='#e9eeed';
      const stamp='00:'+String(time).padStart(2,'0');
      ctx.fillText(stamp+(frames[i].label ? '   '+frames[i].label : ''),x+42,y+431);
    }
    return film.toDataURL().split(',')[1];
  },frames);
  await save(stage==='C' ? 'filmstrip-sandbox' : 'filmstrip-ecology',Buffer.from(output,'base64'));
}

if (stage==='D') await captureD(save);
else if (stage==='C') await captureC(save,contactSheet);
else await withBuild(base=>withBrowser('chromium',async browser=>{
  const page=await browser.newPage({...desktop,reducedMotion:'reduce'});
  const healthy=await load(page,base+'?preset=rift&seed=42&ticks=0&lens=optical&cam=overview');
  const camera=async (cam: Viewpoint)=>page.evaluate(value=>window.__BENTHOS__.look(value),cam);
  async function capture(name: string) {
    await page.mouse.move(0,0);
    await ready(page);
    await page.evaluate(()=>document.fonts.ready);
    const state=await page.evaluate(()=>{
      const d=window.__BENTHOS__;
      return {paused:d.paused,tick:d.world.tick,gen:d.world.generation,instances:d.stats.organisms,
        live:d.world.count,visible:d.hud,lens:d.lens};
    });
    assert.ok(state.paused);
    assert.equal(state.instances,state.live);
    const image=await page.screenshot({animations:'disabled',type:'png'});
    healthy();
    await save(name,image);
    return state;
  }
  if (stage==='A') {
    for (const shot of ['overview','overview-clean','mid-ridge','closeup-rov'] as const) {
      if (shot==='overview-clean') await page.keyboard.press('c');
      else if (shot!=='overview') await camera(shot);
      const s=await capture(shot);
      assert.equal(s.tick,0); assert.equal(s.live,2500); assert.equal(s.visible,shot==='overview');
    }
    return;
  }

  const initial=await page.evaluateHandle(()=>window.__BENTHOS__.snapshot());
  await page.evaluate(()=>window.__BENTHOS__.step(9*30));
  const overview=await capture('overview-polished');
  assert.ok(overview.gen>0 && overview.visible && overview.lens==='optical');
  await page.evaluate(bytes=>window.__BENTHOS__.restore(bytes),initial);
  await initial.dispose();
  await page.keyboard.press('c');
  await camera('closeup-rov');
  assert.equal((await capture('closeup-polished')).visible,false);
  await camera('overview');

  // One clock, one crop, no interpolated/artificial positions. The western
  // feeding grounds include a crossing stalker, a smoker and the new seam.
  await ready(page);
  await page.mouse.move(700,450);
  await page.mouse.wheel(0,-237);
  await page.waitForFunction(()=>window.__BENTHOS__.camera.logSpan<4.5);
  await page.mouse.down();
  await page.mouse.move(804,450);
  await page.mouse.up();
  await page.mouse.move(700,450);
  await page.mouse.down({button:'right'});
  await page.mouse.move(882,430);
  await page.mouse.up({button:'right'});
  await ready(page);
  const framing=await page.evaluate(()=>window.__BENTHOS__.camera);
  assert.ok(Math.abs(framing.x-41.012)<0.01 && Math.abs(framing.y-50.787)<0.01);
  const frames: {png:string;time:number}[]=[];
  for (let tick=0;tick<=14*HZ;tick+=2*HZ) {
    await page.evaluate(target=>{
      const d=window.__BENTHOS__;
      d.step(target-d.world.tick);
    },tick);
    await ready(page);
    const png=await page.screenshot({type:'png',clip:{x:104,y:0,width:720,height:900}});
    frames.push({png:png.toString('base64'),time:tick/HZ});
    healthy();
    assert.deepEqual(await page.evaluate(()=>window.__BENTHOS__.camera),framing);
  }
  await contactSheet(page,frames);
  await camera('overview');
  await page.keyboard.press('c');
  await page.evaluate(()=>window.__BENTHOS__.step(60));
  for (let k=1;k<lenses.length;k++) {
    await page.keyboard.press(String(k+1));
    const result=await capture('lens-'+lenses[k]);
    assert.equal(result.lens,lenses[k]);
    assert.equal(result.tick,16*HZ);
  }
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.trails>1000));
  await page.keyboard.press('1');

  // Generate the late population from scratch in Node. Page initialization
  // stays responsive and the production binary restore path gets exercised.
  const w=advance(createWorld(42),24000);
  assert.ok(w.clades.some(c=>c.extinctTick) && w.clades.some(c=>c.parentId>5));
  const bytes=Buffer.from(pack(w)).toString('base64');
  await page.evaluate(s=>{
    const d=window.__BENTHOS__;
    d.restore(Uint8Array.from(atob(s),byte=>byte.charCodeAt(0)));
    d.look('overview');
  },bytes);
  await ready(page);
  await page.locator('#atlas').click();
  const trunk=page.locator('[data-clade="1"] .trunk');
  if (await trunk.getAttribute('aria-expanded')==='false') await trunk.click();
  const root=page.locator('[data-clade="8"] .lineage');
  await root.click();
  await page.mouse.move(0,0);
  await root.evaluate(el=>el.scrollIntoView({block:'start'}));
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.highlight),8);
  const leftEdges=await page.evaluate(()=>[8,10,25].map(id=>
    document.querySelector('[data-clade="'+id+'"] .fork i')!.getBoundingClientRect().left));
  assert.ok(leftEdges[0]+10<leftEdges[1] && leftEdges[1]+10<leftEdges[2],'Three generations must branch visibly');
  const fossil=page.locator('.branch.fossil').first();
  assert.ok(await fossil.locator('.lineage').isDisabled());
  assert.ok(await fossil.locator('.sample').isDisabled());
  assert.ok(await fossil.evaluate(row=>{
    const sheet=document.getElementById('tree')!.getBoundingClientRect();
    const rect=row.getBoundingClientRect();
    return rect.top>=sheet.top-1 && rect.bottom<=sheet.bottom+1;
  }),'A fossil must be shown alongside the selected living branch');
  assert.equal((await capture('cladogram')).gen,w.generation);

  // A tenth-generation drifter in the water above the newly active smoker.
  await page.locator('#cladogram .dismiss').click();
  await camera('overview');
  await ready(page);
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.inspect(27699,true)));
  const inspect=await capture('specimen-inspector');
  assert.equal(inspect.tick,w.tick);
  assert.equal(await page.locator('#web circle').count(),21);
  assert.equal(await page.locator('.kin').first().innerText(),'G0');
  assert.ok(await page.locator('#reticle').isVisible());
  assert.ok(await page.evaluate(()=>{
    const bottom=document.getElementById('inspector')!.getBoundingClientRect().bottom;
    return document.getElementById('parents')!.getBoundingClientRect().bottom<=bottom-9;
  }),'A compact pedigree and parent labels should be legible without scrolling');
  const expand=page.locator('#expand-line');
  await expand.click();
  assert.equal(await page.locator('.kin').count(),1+w.organisms.samples[w.organisms.id.indexOf(27699)]);
  await expand.click();
  assert.equal(await page.locator('.kin').count(),5);
  healthy();
}));
