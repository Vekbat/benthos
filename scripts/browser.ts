import { build, preview } from 'vite';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import assert from 'node:assert/strict';

export async function withBuild(run: (base: string) => Promise<void>) {
  // Opt in to testing the exact dist served by an existing npm run preview.
  // The normal commands remain self-contained and close their own servers.
  const port=process.env.BENTHOS_PREVIEW_PORT;
  if (port) {
    assert.ok(/^\d+$/.test(port) && +port>=1 && +port<=65535,'Invalid local preview port');
    return run('http://127.0.0.1:'+port+'/');
  }
  await build({logLevel:'error'});
  const server = await preview({preview:{host:'127.0.0.1',port:0,open:false},logLevel:'error'});
  try {
    const base = server.resolvedUrls!.local[0];
    assert.ok(base);
    await run(base);
  } finally { await server.close(); }
}

export async function withBrowser(engine: 'chrome' | 'chromium' | 'webkit', run: (browser: Browser) => Promise<void>) {
  const browser = engine === 'webkit' ? await webkit.launch() :
    await chromium.launch({channel:engine,headless:true});
  try {
    console.log(engine, browser.version());
    await run(browser);
  } finally { await browser.close(); }
}

export async function load(page: Page, url: string) {
  const errors: string[] = [];
  const origin = new URL(url).origin;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
  page.on('requestfailed', r => errors.push(r.url()+' '+r.failure()?.errorText));
  page.on('response', r => { if (r.status()>=400) errors.push(r.status()+' '+r.url()); });
  page.on('request', r => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin) errors.push('Remote request '+r.url());
  });
  const healthy = () => assert.deepEqual(errors,[]);
  await page.goto(url);
  await page.waitForFunction(() => window.__BENTHOS__?.frames > 0 || !document.getElementById('message')?.hidden);
  healthy();
  const state = await page.evaluate(async () => {
    await document.fonts.ready;
    const d = window.__BENTHOS__;
    const canvas = document.querySelector('canvas')!;
    const gl=canvas.getContext('webgl2');
    return {fonts:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family),
      actors:d?.stats.organisms,living:d?.world.count,webgl:!!gl,error:gl?.getError()};
  });
  assert.equal(state.webgl,true);
  assert.equal(state.error,0,'First WebGL frame must be error-free');
  assert.equal(state.actors,state.living);
  assert.ok(state.actors>0);
  for (const name of ['Inter','JetBrains Mono','Instrument Serif']) assert.ok(state.fonts.some(f=>f.includes(name)),name);
  return healthy;
}

export const desktop = {viewport:{width:1440,height:900},deviceScaleFactor:1};
export async function ready(page: Page) {
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
}
