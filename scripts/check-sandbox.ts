import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Browser, Page } from 'playwright';
import { desktop, load, ready } from './browser';
import { presets, type Preset } from '../src/config';
import { applyCommand, type Command, type Point } from '../src/sim/sandbox';
import { pack } from '../src/sim/snapshot';
import { advance, createWorld } from '../src/sim/world';

const digest=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const coreHash=(g:number)=>digest(gunzipSync(readFileSync('src/assets/history-'+g+'.bths.gz')));
async function hash(page:Page) {
  return page.evaluate(async()=>{
    const hash=await crypto.subtle.digest('SHA-256',window.__BENTHOS__.snapshot() as Uint8Array<ArrayBuffer>);
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  });
}

async function bounds(page:Page,id:string) {
  const problems=await page.locator(id).evaluate(panel=>{
    const errors:string[]=[];
    const r=panel.getBoundingClientRect();
    const tape=document.querySelector('.tape')!.getBoundingClientRect();
    const top=document.querySelector('.optics')!.getBoundingClientRect();
    if (r.left<0 || r.top<top.bottom-0.5 || r.right>innerWidth || r.bottom>tape.top+0.5)
      errors.push('panel outside clear area '+JSON.stringify(r.toJSON()));
    for (const e of panel.querySelectorAll<HTMLElement>('.scroll,button')) {
      if (!e.getClientRects().length) continue;
      const b=e.getBoundingClientRect(),name=e.innerText;
      if (e.scrollWidth>e.clientWidth+1) errors.push(name+' overflows');
      if (e.tagName!=='BUTTON') continue;
      if (b.width<43.99 || b.height<43.99) errors.push(name+' smaller than 44 px');
      if (b.left<r.left-1 || b.right>r.right+1) errors.push(name+' outside panel');
      if (!e.hasAttribute('disabled') && !e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)))
        errors.push(name+' not tappable');
    }
    return errors;
  });
  assert.deepEqual(problems,[],id+' at '+JSON.stringify(page.viewportSize())+' '+problems.join(', '));
}

async function scenario(page:Page,preset:Preset,touch:boolean) {
  const press=(s:string)=>touch?page.locator(s).tap():page.locator(s).click();
  await press('#scenario');
  const start=await page.evaluate(()=>performance.now());
  await press('[data-preset="'+preset+'"]');
  await page.waitForFunction(key=>window.__BENTHOS__.world.preset===key,preset);
  await ready(page);
  return page.evaluate(t=>performance.now()-t,start);
}
async function project(page:Page,x:number,y:number) {
  return page.evaluate(([x,y])=>window.__BENTHOS__.projectBed(x,y),[x,y]);
}

// Chromium exposes touch motion through CDP. WebKit's Playwright touch
// surface has taps only. Its drags use real mouse pointer capture in the
// mobile viewport, and taps use the emulated touchscreen throughout.
async function stroke(page:Page,touchMotion:boolean,a:Point,b:Point) {
  const steps=9;
  if (touchMotion) {
    const cdp=await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...a,id:1}]});
      for (let k=1;k<=steps;k++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{
        x:a.x+(b.x-a.x)*k/steps,y:a.y+(b.y-a.y)*k/steps,id:1,
      }]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } finally { await cdp.detach(); }
  } else {
    await page.mouse.move(a.x,a.y);
    await page.mouse.down();
    await page.mouse.move(b.x,b.y,{steps});
    await page.mouse.up();
  }
  await ready(page);
}

async function tools(browser:Browser,base:string,width:number,height:number) {
  const touch=width<1000;
  const touchMotion=touch && browser.browserType().name()==='chromium';
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:touch?2:1,
    hasTouch:touch,isMobile:touch,reducedMotion:'reduce'});
  const ok=await load(page,base+'?preset=rift&seed=42&ticks=0');
  const press=async(s:string)=>{
    const b=page.locator(s);
    if (touch) await b.tap(); else await b.click();
    await ready(page);
  };
  const tap=async(p:Point)=>{
    if (touch) await page.touchscreen.tap(p.x,p.y);
    else await page.mouse.click(p.x,p.y);
    await ready(page);
  };
  const select=(name:string)=>press('button[data-tool="'+name+'"]');
  const projectAt=(x:number,y:number)=>project(page,x,y);
  const paint=async(x:number,y:number,u:number,v:number)=>{
    const [a,b]=await Promise.all([projectAt(x,y),projectAt(u,v)]);
    await stroke(page,touchMotion,a,b);
  };
  const start=await page.evaluate(()=>performance.now());
  await press('#sandbox-toggle');
  assert.equal(await page.locator('button[data-tool]').count(),7);
  await bounds(page,'#sandbox');
  await select('inspect');
  const specimen=await page.evaluate(()=>window.__BENTHOS__.project(7));
  assert.ok(specimen?.onScreen);
  await tap(specimen);
  await page.waitForFunction(()=>window.__BENTHOS__.following);
  assert.ok((await page.evaluate(()=>window.__BENTHOS__.selected))>0);
  await press('#inspector .dismiss');
  await press('#sandbox-toggle');
  await select('vent');
  await tap(await projectAt(57,60));
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.world.vents[0].phase),'dormant');
  await tap(await projectAt(81,25));
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.world.vents[5].phase),'erupting');
  await select('whale');
  await tap(await projectAt(80,34));
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.world.ledger.whale===1152 &&
    window.__BENTHOS__.world.falls[0].remaining>0));
  await select('collector');
  await tap(await projectAt(92,50));
  const held=await page.evaluate(()=>window.__BENTHOS__.held);
  assert.ok(held>0 && held<=12,'Expected a founder cohort');
  assert.ok(await page.locator('#brush-guide').isVisible());
  await tap(await projectAt(25,29));
  const moved=await page.evaluate(()=>{
    const d=window.__BENTHOS__, a=d.world.organisms;
    const c=d.history.current.changes.at(-1)!.commands[0];
    return c.kind==='release' && !d.held ? c.ids.filter(id=>{
      const i=a.id.indexOf(id);
      return i>=0 && i<d.world.count && Math.hypot(a.x[i]-c.x,a.y[i]-c.y)<9;
    }).length : 0;
  });
  assert.equal(moved,held);
  await select('current');
  await paint(38,36,83,42);
  assert.ok(await page.evaluate(()=>Math.max(...window.__BENTHOS__.world.fields.flowX)>1.4));
  await select('mineral');
  await paint(56,28,76,41);
  assert.ok(await page.evaluate(()=>Math.max(...window.__BENTHOS__.world.fields.metals)>0.95));
  await select('sculpt');
  await bounds(page,'#sandbox');
  const before=await page.evaluate(()=>window.__BENTHOS__.history.current.changes.length);
  await paint(65,15,98,32);
  const raised=await page.evaluate(()=>{
    const d=window.__BENTHOS__, t=d.history.current;
    const {commands,tick}=t.changes.at(-1)!;
    const {x,y}=commands[Math.floor(commands.length/2)];
    return {x,y,z:d.height(x,y),peak:Math.max(...d.world.fields.relief),count:commands.length,
      tick,edits:t.changes.length};
  });
  assert.equal(raised.tick,0);
  assert.equal(raised.edits,before+1);
  assert.ok(raised.count>1 && raised.peak>11);
  await press('[data-mode=carve]');
  await paint(26,25,49,42);
  const summary=await page.evaluate(async()=>{
    const d=window.__BENTHOS__, t=d.history, b=t.current;
    const bytes=await t.archive.read(b.epochs.at(-1)!.key);
    return {edits:b.changes.length,epochs:b.epochs.filter(e=>e.events[0].kind==='intervention').length,
      stored:bytes?.length,flags:d.world.edits,low:Math.min(...d.world.fields.relief),
      command:b.changes.at(-1)!.commands[0],instances:d.stats.organisms,pointers:d.stats.pointers};
  });
  assert.equal(summary.edits,8);
  assert.equal(summary.epochs,8);
  assert.equal(summary.flags,7);
  assert.ok(summary.low<-10 && summary.stored!>2600000);
  assert.equal(summary.pointers,0);
  assert.equal(summary.instances,2500);
  assert.equal(summary.command.kind,'sculpt');
  assert.equal(summary.command.mode,'carve');
  const toolMs=await page.evaluate(t=>performance.now()-t,start);
  await press('#sandbox .dismiss');
  await page.evaluate(()=>window.__BENTHOS__.step(18));
  await ready(page);
  const parent=await hash(page);
  const tape=(await page.locator('#scrub').boundingBox())!;
  await tap({x:tape.x+tape.width*0.35,y:tape.y+22});
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.history.past);
  const fork=await page.evaluate(()=>window.__BENTHOS__.world.tick);
  assert.ok(fork>0 && fork<18);
  await press('#sandbox-toggle');
  await select('whale');
  await tap(await projectAt(29,52));
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.history.current.id),'B');
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.history.current.forkTick),fork);
  await press('#branches');
  assert.equal(await page.locator('#divergence polyline').count(),2);
  await press('[data-branch=A]');
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.history.current.id==='A');
  assert.equal(await hash(page),parent);
  await press('[data-branch=B]');
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.history.current.id==='B');
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.world.falls.length),2);
  await press('#timelines .dismiss');
  const times:Record<string,number>={};
  for (const name of [...presets.slice(1),presets[0]]) {
    times[name]=Math.round(await scenario(page,name,touch));
    const state=await page.evaluate(({x,y})=>{
      const d=window.__BENTHOS__,w=d.world;
      return {tick:w.tick,gen:w.generation,n:w.count,clades:w.clades.length,fossils:w.clades.filter(c=>c.extinctTick).length,
        vents:w.vents.filter(v=>v.intensity).length,min:Math.min(...w.fields.relief),height:d.height(x,y),
        next:w.nextEruption,first:d.history.first};
    },{x:raised.x,y:raised.y});
    if (name==='genesis') {
      assert.equal(state.clades,1); assert.equal(state.vents,1);
      assert.ok(raised.z-state.height>8,'The live basalt mesh must actually rise');
    }
    if (name==='ridges') assert.ok(state.min<-10 && state.vents===4);
    if (name==='shifting') assert.ok(state.next<=180);
    if (name==='deep') {
      assert.ok(state.gen===120 && state.fossils>200 && state.first===0);
      assert.ok(times[name]<1500,'Deep History picker took '+times[name]+' ms');
      await press('#atlas');
      assert.match(await page.locator('#census').innerText(),/41 living · 225 fossils/);
      await press('[data-clade="1"] .trunk');
      await press('#tree .sample:enabled >> nth=0');
      assert.ok(await page.locator('#ancestors .kin').count()>1);
      await press('#inspector .dismiss');
      assert.ok(await page.evaluate(async()=>{
        const d=window.__BENTHOS__,e=d.history.current.epochs.find(e=>e.key==='core/100')!;
        await d.seek(e.tick);
        return d.world.generation===100 && d.history.past && d.fork()==='B';
      }));
    }
    if (name==='rift') assert.equal(state.n,2500);
  }
  const home=await hash(page);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.simulateAway(59)),undefined);
  assert.equal(await hash(page),home);
  const result=await page.evaluate(()=>window.__BENTHOS__.simulateAway(21600));
  await ready(page);
  assert.ok(result?.complete && result.milliseconds<1800);
  assert.equal(await hash(page),coreHash(120));
  assert.deepEqual([result.generations,result.eruptions,result.collapses,result.splits,result.extinctions],[120,57,57,261,225]);
  assert.ok(result.shifts>0 && result.initialLeader!==result.leader);
  assert.match(await page.locator('#elapsed-away').innerText(),/6 hours away.*120 generations/);
  assert.match(await page.locator('#observations').innerText(),/261 new lineages and 225 extinctions/);
  await bounds(page,'#chronicle');
  await press('#scrub-away');
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && !window.__BENTHOS__.world.tick);
  assert.equal(await hash(page),home);
  assert.equal(await page.locator('#scrub').getAttribute('aria-valuemax'),String(result.ticks));
  const range=(await page.locator('#scrub').boundingBox())!;
  const moveAt=await page.evaluate(()=>performance.now());
  await tap({x:range.x+range.width*0.5,y:range.y+22});
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.world.generation===60);
  const epochMs=await page.evaluate(t=>performance.now()-t,moveAt);
  assert.ok(epochMs<1500,'Elapsed history should seek to the nearest saved survey');
  assert.equal(await hash(page),coreHash(60));
  assert.ok(await page.locator('#epochs details').count()>0);
  if (!touch) {
    const group=page.locator('#epochs details').first();
    await group.locator('summary').click();
    await group.locator('button').first().waitFor();
    assert.ok(await group.locator('button').count()>5);
    await group.locator('summary').click();
  }
  await press('#return-tip');
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && !window.__BENTHOS__.history.past);
  assert.equal(await hash(page),coreHash(120));
  await press('#timelines .dismiss');
  if (!touch) {
    await press('#sandbox-toggle');
    const then=await page.evaluate(()=>performance.now());
    await press('#advance');
    await page.waitForFunction(()=>!window.__BENTHOS__.returning && window.__BENTHOS__.world.generation===130);
    const took=await page.evaluate(t=>performance.now()-t,then);
    assert.equal(await hash(page),coreHash(130));
    await press('#dismiss-away');
    console.log('+10 Gen from G120 to G130 including click and paint',Math.round(took),'ms');
  } else {
    const multi=await page.evaluate(()=>window.__BENTHOS__.simulateAway(3*86400));
    assert.ok(multi && !multi.complete && multi.milliseconds<1800);
    await ready(page);
    await bounds(page,'#chronicle');
    assert.ok(await page.locator('#continue-away').isVisible());
    await press('#dismiss-away');
  }
  console.log('M5 inputs',width,height,{touch,touchMotion,toolMs:Math.round(toolMs),moved,segments:raised.count,
    fork,starterMs:times,awayMs:Math.round(result.milliseconds),epochMs:Math.round(epochMs)});
  ok();
  await page.close();
}

export async function sandboxChecks(browser:Browser,base:string) {
  for (const [width,height] of [[1440,900],[390,844],[844,390]]) await tools(browser,base,width,height);
}

export async function awayChecks(browser:Browser,base:string) {
  const page=await browser.newPage({...desktop,reducedMotion:'reduce'});
  const ok=await load(page,base+'?preset=rift&seed=42&ticks=0&awaySeconds=43200');
  await page.waitForFunction(()=>!!window.__BENTHOS__.report && !window.__BENTHOS__.returning);
  const elapsed=await page.evaluate(()=>performance.now());
  assert.ok(elapsed<2000,'The 12 h return took '+elapsed+' ms');
  assert.equal(await hash(page),coreHash(240));
  assert.match(await page.locator('#elapsed-away').innerText(),/12 hours away.*240 generations/);
  await page.locator('#dismiss-away').click();
  assert.ok(await page.locator('#chronicle').isHidden());
  await page.goto(base+'?preset=deep&ticks=0');
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
  const deep=await page.evaluate(()=>({ms:performance.now(),generation:window.__BENTHOS__.world.generation}));
  assert.ok(deep.ms<1500 && deep.generation===120,'Cold starter '+JSON.stringify(deep));
  console.log('Navigation through first frame, 12h Chronicle and Deep History (ms)',Math.round(elapsed),Math.round(deep.ms));
  ok();
  await page.close();
  await persistence(browser,base);
  await blockedStorage(browser,base);
  await tabClose(browser,base);
}

// Closing the whole tab can abort an exit transaction even when a
// synthetic pagehide on an otherwise live page succeeds. The last 23
// ticks here have no intervening edit, timer or explicit save.
async function tabClose(browser:Browser,base:string) {
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,
    hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const url=base+'?preset=rift&seed=327&paused';
  try {
    const page=await context.newPage(),ok=await load(page,url);
    await page.evaluate(async()=>{
      const d=window.__BENTHOS__;
      d.step(38);
      await d.seek(14);
      d.intervene({kind:'whale',x:80,y:34});
      d.intervene({kind:'sculpt',x:43,y:18,to:{x:54,y:55},mode:'raise'});
      if (!await d.save()) throw Error('The departure checkpoint was not committed');
      d.step(23);
    });
    const expected=await hash(page);
    ok();
    await page.close();
    const reopened=await context.newPage(),healthy=await load(reopened,url);
    assert.equal(await hash(reopened),expected);
    assert.deepEqual(await reopened.evaluate(()=>{
      const d=window.__BENTHOS__;
      return [d.history.book.active,d.history.book.branches[0].tip,d.world.tick,d.history.current.tip];
    }),['B',38,37,37]);
    healthy();
    console.log('Full tab close retained the unsaved 23-tick tail and both branch ends');
  } finally { await context.close(); }
}

async function blockedStorage(browser:Browser,base:string) {
  const page=await browser.newPage({viewport:{width:320,height:568},deviceScaleFactor:2,
    hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  await page.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:undefined}));
  const ok=await load(page,base+'?preset=rift&paused');
  const result=await page.evaluate(async()=>{
    const d=window.__BENTHOS__;
    d.step(17);
    d.intervene({kind:'whale',x:68,y:33});
    d.step(9);
    const a=d.snapshot();
    await d.seek(15);
    d.intervene({kind:'vent',x:64,y:31});
    d.step(4);
    const child=d.history.current.id;
    await d.switchTo('A');
    const restored=d.snapshot();
    return {child,saved:await d.save(),identical:a.length===restored.length && a.every((x,i)=>x===restored[i])};
  });
  assert.deepEqual(result,{child:'B',saved:false,identical:true});
  await page.locator('#sandbox-toggle').tap();
  for (const [width,height] of [[320,568],[568,320]]) {
    await page.setViewportSize({width,height});
    await ready(page);
    await bounds(page,'#sandbox');
    assert.equal(await page.locator('#storage-notice').innerText(),'Saving unavailable');
    assert.ok(await page.locator('#storage-notice').evaluate(node=>{
      const rect=node.getBoundingClientRect();
      return rect.width>0 && rect.right<innerWidth && rect.bottom<document.getElementById('sandbox')!.getBoundingClientRect().top;
    }));
  }
  ok();
  await page.close();
  console.log('No storage, in-memory fork and byte-exact return, tools clear at 320 × 568 and 568 × 320');
}

async function persistence(browser:Browser,base:string) {
  const page=await browser.newPage({...desktop,reducedMotion:'reduce'});
  const url=base+'?preset=rift&seed=712&paused';
  const ok=await load(page,url);
  const edits:Command[]=[
    {kind:'whale',x:80,y:34},{kind:'sculpt',x:26,y:4,to:{x:26,y:100},mode:'raise'},
    {kind:'vent',x:57,y:60},{kind:'current',x:34,y:50,to:{x:75,y:56}},
    {kind:'mineral',x:33,y:59,to:{x:55,y:61}},
  ];
  const namespace=await page.evaluate(async edits=>{
    const d=window.__BENTHOS__;
    d.step(48);
    await d.seek(11);
    for (const c of edits) if (!d.intervene(c)) throw Error('Intervention failed');
    d.step(7);
    if (!await d.save()) throw Error('No IndexedDB record');
    return d.namespace;
  },edits);
  const branch=await hash(page);
  const control=advance(createWorld(712),11);
  for (const c of edits) applyCommand(control,c);
  advance(control,7);
  assert.equal(branch,digest(pack(control)));
  await page.reload();
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
  assert.equal(await hash(page),branch);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.namespace),namespace);
  assert.ok(await page.evaluate(async()=>{
    const d=window.__BENTHOS__;
    if (d.history.current.id!=='B' || d.world.falls.length!==1 || d.history.book.branches.length!==2) return false;
    await d.switchTo('A');
    return d.world.tick===48 && !d.world.falls.length && !d.world.edits;
  }));
  assert.equal(await hash(page),digest(pack(advance(createWorld(712),48))));
  await page.evaluate(()=>window.__BENTHOS__.switchTo('B'));
  assert.equal(await hash(page),branch);
  const result=await page.evaluate(async()=>{
    const d=window.__BENTHOS__,start=performance.now();
    let frames=0;
    const pending=d.simulateAway(60);
    while (d.returning) {
      await new Promise(resolve=>requestAnimationFrame(resolve));
      frames++;
    }
    const stats=await pending;
    return {stats,frames,ms:performance.now()-start};
  });
  assert.ok(result.ms<1800 && result.frames>3,'The worker must yield to the live viewport');
  if (!result.stats!.complete) {
    await page.locator('#continue-away').click();
    await page.waitForFunction(()=>!window.__BENTHOS__.returning);
  }
  assert.equal(await hash(page),digest(pack(advance(control,270))));
  await page.locator('#scrub-away').click();
  await page.waitForFunction(()=>!window.__BENTHOS__.seeking && window.__BENTHOS__.world.tick===18);
  assert.equal(await hash(page),branch);
  // The auto-save path must retain a rewound cursor as well as both tips.
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.reload();
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
  assert.equal(await hash(page),branch);
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.history.current.tip),288);
  await page.evaluate(()=>window.__BENTHOS__.switchTo('B'));
  assert.equal(await hash(page),digest(pack(control)));
  await page.evaluate(()=>window.__BENTHOS__.save());
  // Navigate to an isolated tick before adjusting only this context's
  // stored clock. A real reload must discover the time in IndexedDB.
  await page.goto(base+'?ticks=0');
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
  const stamped=await page.evaluate(()=>new Promise<boolean>((resolve,reject)=>{
    const open=indexedDB.open('benthos-expeditions');
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('expeditions','readwrite');
      const store=tx.objectStore('expeditions'), req=store.get('rift/712');
      req.onsuccess=()=>{
        const saved=req.result;
        if (!(saved.lastActiveAt>0 && saved.book.active==='B')) return reject(Error('Missing saved expedition'));
        saved.lastActiveAt=Date.now()-3*86400*1000;
        store.put(saved,'rift/712');
      };
      tx.oncomplete=()=>{ db.close(); resolve(true); };
      tx.onabort=()=>reject(tx.error);
    };
  }));
  assert.ok(stamped);
  await page.goto(url);
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0 && !window.__BENTHOS__.returning);
  const returned=await page.evaluate(()=>{
    const d=window.__BENTHOS__;
    return {seconds:d.report?.seconds,tick:d.world.tick,start:d.report?.tick,namespace:d.namespace};
  });
  assert.ok(returned.seconds!>=3*86400 && returned.tick>288 && returned.start===288 && returned.namespace===namespace);
  assert.equal(await hash(page),digest(pack(advance(control,returned.tick-288))));
  await page.locator('#continue-away').click();
  await page.waitForFunction(()=>window.__BENTHOS__.returning);
  await page.waitForFunction(tick=>window.__BENTHOS__.world.tick>tick,returned.tick);
  await page.locator('#continue-away').click();
  await page.waitForFunction(()=>!window.__BENTHOS__.returning);
  const stop=await page.evaluate(()=>window.__BENTHOS__.world.tick);
  assert.equal(await hash(page),digest(pack(advance(control,stop-returned.tick))));
  // A stopped expedition survives a refresh, including the original
  // departure and its unconsumed work, with no duplicate batch.
  const pending=await page.evaluate(()=>window.__BENTHOS__.report);
  await page.reload();
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0 && !window.__BENTHOS__.returning);
  assert.equal(await hash(page),digest(pack(control)));
  assert.deepEqual(await page.evaluate(()=>window.__BENTHOS__.report),pending);
  assert.ok(await page.locator('#continue-away').isVisible());
  await page.locator('#dismiss-away').click();
  console.log('IndexedDB cursor, branches, pagehide and edited worker',result,'three days, stop at',stop);
  await scenario(page,'genesis',false);
  assert.notEqual(await page.evaluate(()=>window.__BENTHOS__.namespace),namespace);
  await scenario(page,'rift',false);
  assert.equal(await hash(page),digest(pack(control)));
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.namespace),namespace);

  // Leave a non-aligned cursor strictly to the periodic save. Observe the
  // committed IDB entry directly, before navigating or asking for a save.
  const next=await page.evaluate(()=>{
    const d=window.__BENTHOS__;
    d.step(19);
    return {tip:d.world.tick,after:Date.now()};
  });
  await page.waitForFunction(({tip,after})=>new Promise<boolean>((resolve,reject)=>{
    const open=indexedDB.open('benthos-expeditions');
    open.onsuccess=()=>{
      const db=open.result,req=db.transaction('expeditions').objectStore('expeditions').get('rift/712');
      req.onsuccess=()=>{
        const saved=req.result;
        resolve(saved.lastActiveAt>=after && saved.book.active==='B' && saved.book.branches[1].tip===tip);
        db.close();
      };
      req.onerror=()=>reject(req.error);
    };
    open.onerror=()=>reject(open.error);
  }),next,{polling:500,timeout:22000});
  assert.equal(await hash(page),digest(pack(advance(control,19))));
  const long=await page.evaluate(()=>window.__BENTHOS__.simulateAway(170));
  assert.ok(long && long.milliseconds<1800);
  if (!long.complete) {
    await page.locator('#continue-away').click();
    await page.waitForFunction(()=>!window.__BENTHOS__.returning);
  }
  assert.equal(await hash(page),digest(pack(advance(control,765))));
  assert.ok(await page.locator('#progress').isHidden());
  console.log('Periodic autosave, preset isolation, stopped report and 765-tick completion, first batch',long.ticks,
    'in',Math.round(long.milliseconds),'ms');
  // A transient read error must preserve the last saved record, even if
  // the next put would have succeeded and overwritten it with a fresh reef.
  await page.locator('#dismiss-away').click();
  assert.ok(await page.evaluate(()=>window.__BENTHOS__.save()));
  const before=await hash(page);
  await page.addInitScript(()=>{
    if (sessionStorage.getItem('blocked-once')) return;
    const original=IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get=function(key) {
      if (this.name==='expeditions') {
        IDBObjectStore.prototype.get=original;
        sessionStorage.setItem('blocked-once','1');
        throw new DOMException('Test read failure','InvalidStateError');
      }
      return original.call(this,key);
    };
  });
  await page.reload();
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
  assert.ok(await page.locator('#storage-notice').isVisible());
  assert.equal(await page.evaluate(()=>window.__BENTHOS__.save()),false);
  await page.reload();
  await page.waitForFunction(()=>window.__BENTHOS__?.frames>0);
  assert.ok(await page.locator('#storage-notice').isHidden());
  assert.equal(await hash(page),before);
  ok();
  await page.close();
}
