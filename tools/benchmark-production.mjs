#!/usr/bin/env node
/** Local-only production renderer benchmark. No build/app edits, installs, wallets or external requests.
 * node tools/benchmark-production.mjs --dist <frozen-production-dir> --out <scratch-run-dir>
 * Optional: --seconds 3 --repeats 3 --chromium <full-chrome.exe> --headed --smoke --diagnostics-only --self-test
 * Snapshots --dist into --out/production; never serves shared dist. Raw samples are JSONL.
 * Browser-only renderer counterfactuals are separate from unmodified baseline measurements.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import os from 'node:os';

export function stats(raw) {
  const a = raw.filter(Number.isFinite).sort((a, b) => a - b);
  if (!a.length) return { count: 0 };
  const p = q => a[Math.max(0, Math.ceil(q * a.length) - 1)];
  return { count: a.length, mean: a.reduce((x, y) => x + y, 0) / a.length,
    p50: p(.5), p95: p(.95), p99: p(.99), max: a.at(-1),
    over34: a.filter(x => x > 34).length, over50: a.filter(x => x > 50).length };
}
const args = process.argv.slice(2);
const val = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
if (args.includes('--self-test')) {
  assert.equal(stats([1, 2, 3, 4]).p95, 4);
  assert.equal(stats([16, 40, 100]).over34, 2);
  assert.equal(stats([]).count, 0);
  console.log('benchmark statistics self-test PASS');
  process.exit(0);
}
const input = path.resolve(val('--dist', 'dist'));
const output = val('--out');
assert(output, 'Required: --out <new evidence directory outside repo>');
const out = path.resolve(output), root = path.join(out, 'production');
assert(!out.startsWith(path.resolve('.') + path.sep), 'Keep evidence outside repository');
const seconds = Number(val('--seconds', 3)), repeats = Number(val('--repeats', 3));
assert(seconds >= 1 && seconds <= 30 && Number.isInteger(repeats) && repeats >= 1 && repeats <= 10);
await fs.mkdir(out, { recursive: false });
await fs.cp(input, root, { recursive: true, errorOnExist: true, force: false });
async function manifest(dir) {
  const result = [];
  async function walk(current) {
    for (const e of (await fs.readdir(current, { withFileTypes: true })).sort((a,b)=>a.name.localeCompare(b.name))) {
      const f = path.join(current, e.name);
      if (e.isDirectory()) await walk(f);
      else { const b = await fs.readFile(f); result.push({ path: path.relative(dir, f).split(path.sep).join('/'), bytes: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') }); }
    }
  }
  await walk(dir); return result;
}
const build = await manifest(root);
const identity = crypto.createHash('sha256').update(JSON.stringify(build)).digest('hex');
await fs.writeFile(path.join(out, 'manifest.json'), JSON.stringify({ identity, files: build }, null, 2));
let executablePath = val('--chromium', process.env.APEX_CHROMIUM_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH);
if (!executablePath && process.env.LOCALAPPDATA) {
  const base = path.join(process.env.LOCALAPPDATA, 'ms-playwright');
  const candidates = (await fs.readdir(base)).filter(x => /^chromium-\d+$/.test(x)).sort((a,b)=>Number(b.split('-')[1])-Number(a.split('-')[1]));
  for (const c of candidates) {
    const f = path.join(base, c, 'chrome-win64', 'chrome.exe');
    try { await fs.access(f); executablePath = f; break; } catch {}
  }
}
assert(executablePath, 'Pass --chromium or APEX_CHROMIUM_PATH pointing to installed full Chromium');
const mime = { '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.ico':'image/x-icon', '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.glb':'model/gltf-binary', '.woff2':'font/woff2', '.woff':'font/woff', '.json':'application/json', '.wasm':'application/wasm' };
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/__empty') { res.writeHead(200, {'content-type':'text/html'}); res.end('<!doctype html><title>Empty RAF control</title>'); return; }
    const f = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!f.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    const bytes = await fs.readFile(f);
    res.writeHead(200, {'content-type':mime[path.extname(f)] || 'application/octet-stream', 'cache-control':'no-store'}); res.end(bytes);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const baseURL = `http://127.0.0.1:${server.address().port}`;
const summary = { started: new Date().toISOString(), identity, input, baseURL, executablePath,
  host: { platform: os.platform(), release: os.release(), cpus: os.cpus().length, cpu: os.cpus()[0]?.model, memoryBytes: os.totalmem() },
  options: { seconds, repeats, headless: !args.includes('--headed') }, results: [], errors: [], requests: [], blocked: [], diagnostics: [] };
let browser;
const save = async () => fs.writeFile(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
async function append(file, row) { await fs.appendFile(path.join(out, file), JSON.stringify(row) + '\n'); }
// Three's supported devtools observer only retains references. Baseline render methods remain untouched.
function observeThree() {
  const target = new EventTarget(); window.__THREE_DEVTOOLS__ = target;
  window.__bench = { renderers: [], scenes: [] };
  target.addEventListener('observe', e => {
    if (e.detail.isWebGLRenderer) window.__bench.renderers.push(e.detail);
    if (e.detail.isScene) window.__bench.scenes.push(e.detail);
  });
}
async function state(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('#track-canvas');
    const renderer = window.__bench?.renderers.find(r => r.domElement === canvas);
    const gl = renderer?.getContext() || canvas?.getContext('webgl2');
    const debug = gl?.getExtension('WEBGL_debug_renderer_info');
    return { url: location.href, visible: !document.hidden, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      devicePixelRatio, touch: navigator.maxTouchPoints, viewport: [innerWidth, innerHeight],
      canvas: canvas ? { width: canvas.width, height: canvas.height, clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight, data: {...canvas.dataset} } : null,
      gl: gl ? { vendor: gl.getParameter(gl.VENDOR), renderer: gl.getParameter(gl.RENDERER), version: gl.getParameter(gl.VERSION),
        unmaskedVendor: debug && gl.getParameter(debug.UNMASKED_VENDOR_WEBGL), unmaskedRenderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
        gpuTimerAvailable: !!gl.getExtension('EXT_disjoint_timer_query_webgl2') } : null,
      three: renderer ? { render: {...renderer.info.render}, memory: {...renderer.info.memory}, programs: renderer.info.programs?.length, pixelRatio: renderer.getPixelRatio(), shadows: renderer.shadowMap.enabled } : null };
  });
}
async function metrics(cdp) {
  const {metrics} = await cdp.send('Performance.getMetrics'); return Object.fromEntries(metrics.map(m => [m.name, m.value]));
}
async function sample(page, cdp, label, duration = seconds, action) {
  const before = await state(page), m0 = await metrics(cdp);
  const pending = page.evaluate(ms => new Promise(resolve => {
    const deltas = [], start = performance.now(); let last;
    function frame(t) { if (last !== undefined) deltas.push(t - last); last = t;
      if (performance.now() - start >= ms) resolve({ deltas, elapsedMs: performance.now() - start }); else requestAnimationFrame(frame); }
    requestAnimationFrame(frame);
  }), duration * 1000);
  if (action) await action();
  const raw = await pending, m1 = await metrics(cdp), after = await state(page);
  assert(raw.deltas.length > 1, 'No RAF samples');
  assert(after.visible, 'Page hidden: invalid measurement');
  const delta = Object.fromEntries(['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration'].map(k => [k, (m1[k] - m0[k]) * 1000]));
  const row = { label, ...raw, stats: stats(raw.deltas), metricsMs: delta, before, after };
  await append('samples.jsonl', row); summary.results.push({label, stats:row.stats, elapsedMs:raw.elapsedMs, metricsMs:delta, before, after});
  await save(); console.log(label, JSON.stringify(row.stats));
  return row;
}
async function screenshot(page, name) { await page.screenshot({path:path.join(out, name + '.png'),timeout:30000}); }
async function newContext(device, reduced) {
  const context = await browser.newContext({ viewport: device === 'desktop' ? {width:1366,height:768} : {width:390,height:844},
    deviceScaleFactor: device === 'desktop' ? 1 : 2, isMobile: device !== 'desktop', hasTouch: device !== 'desktop', reducedMotion: reduced ? 'reduce' : 'no-preference', serviceWorkers:'block' });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (new URL(url).origin === baseURL) return route.continue();
    summary.blocked.push({url,method:route.request().method()}); return route.abort('blockedbyclient');
  });
  await context.addInitScript(observeThree);
  const page = await context.newPage(); page.setDefaultTimeout(45000);
  page.on('pageerror', e => summary.errors.push({type:'pageerror', message:e.message}));
  page.on('console', e => { if (['error','warning'].includes(e.type())) summary.errors.push({type:e.type(),message:e.text()}); });
  page.on('requestfailed', r => summary.errors.push({type:'requestfailed',url:r.url(),message:r.failure()?.errorText}));
  const cdp = await context.newCDPSession(page); await cdp.send('Performance.enable');
  let phase = 'entry';
  page.on('response', async r => { try { const size=await r.request().sizes(); summary.requests.push({device,reduced,phase,url:r.url(),status:r.status(),bodyBytes:size.responseBodySize,headersBytes:size.responseHeadersSize}); } catch {} });
  return { context, page, cdp, setPhase: value => { phase=value; } };
}
try {
  browser = await chromium.launch({executablePath, headless:!args.includes('--headed'), args:['--enable-unsafe-swiftshader','--disable-background-networking']});
  summary.browserVersion = browser.version();
  const browserCDP = await browser.newBrowserCDPSession();
  try { summary.gpu = await browserCDP.send('SystemInfo.getInfo'); } catch (e) { summary.gpuError=e.message; }
  const devices = args.includes('--diagnostics-only') ? [] : args.includes('--smoke') ? ['desktop'] : ['desktop','mobile'];
  const looks = args.includes('--smoke') ? ['clear-night'] : ['clear-night','wet-day'];
  for (const device of devices) for (const reduced of [false,true]) for (const look of looks) {
    const run = await newContext(device,reduced), {context,page,cdp} = run;
    const id = `${device}-${reduced?'reduced':'motion'}-${look}`;
    try {
      await page.goto(baseURL+'/__empty');
      for(let i=0;i<repeats;i++) await sample(page,cdp,`${id}/empty/${i}`);
      await page.goto(baseURL+'/');
      await page.locator('#track-canvas[data-asset-status="ready"]').waitFor();
      await page.getByLabel('Practice conditions').selectOption(look);
      await page.waitForTimeout(1000);
      for(let i=0;i<repeats;i++) await sample(page,cdp,`${id}/${reduced?'reduced-idle':'exhibition'}/${i}`);
      await screenshot(page,id+'-paddock');
      run.setPhase('practice');
      const play=page.getByRole('button',{name:'Play Practice',exact:true});
      if(device==='mobile')await play.tap();else await play.click();
      await page.getByRole('heading',{name:'Harbour Straight',exact:true}).waitFor();
      for(let i=0;i<repeats;i++) await sample(page,cdp,`${id}/decision/${i}`);
      if(!reduced){
        for (const [i,call] of [1,2,0].entries()) {
          const choice=page.locator(`[data-call="${call}"]`);
          if(device==='mobile')await choice.tap();else await choice.click();
          await sample(page,cdp,`${id}/playback/${i}`,3.25,async()=>{
            if(device==='mobile')await page.getByRole('button',{name:'Lock call'}).tap();else await page.getByRole('button',{name:'Lock call'}).click();
          });
          await page.getByRole('button',{name:'Lock call'}).waitFor();
          await page.waitForTimeout(700);
        }
      } else {
        await page.locator('[data-call="1"]').click(); await page.getByRole('button',{name:'Lock call'}).click();
        await page.getByRole('heading',{name:'Breakwater',exact:true}).waitFor();
      }
      await screenshot(page,id+'-practice');
    } finally { await context.close(); await save(); }
  }
  // Fresh dry desktop context for on-wire Garage and diagnostic-only renderer interventions.
  const {context,page,cdp,setPhase} = await newContext('desktop',false);
  try {
    await page.goto(baseURL+'/'); await page.locator('#track-canvas[data-asset-status="ready"]').waitFor();
    setPhase('garage'); await page.getByRole('button',{name:'Garage',exact:true}).click();
    await page.getByRole('dialog',{name:'AF-01 Garage'}).locator('canvas[data-asset-status="ready"]').waitFor();
    await screenshot(page,'garage');
    await page.getByRole('button',{name:'Close garage'}).click();
    await page.getByRole('button',{name:'Play Practice',exact:true}).click();
    await page.waitForTimeout(1000);
    // Inventory all submitted scene meshes by top-level group, without mutating app/game state.
    summary.scene = await page.evaluate(()=>{
      const s=window.__bench.scenes.find(s=>s.getObjectByName('racing-surface'));
      if(!s)return null;
      return s.children.map(o=>{let meshes=0,triangles=0,casters=0;o.traverse(n=>{if(n.isMesh){meshes++;casters+=Number(n.castShadow);triangles+=(n.geometry.index?.count||n.geometry.attributes.position?.count||0)/3*(n.isInstancedMesh?n.count:1);}});return {name:o.name||o.type,meshes,triangles,casters};});
    });
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval',{interval:1000}); await cdp.send('Profiler.start');
    await sample(page,cdp,'diagnostic/profile/full',5);
    const {profile} = await cdp.send('Profiler.stop');
    await fs.writeFile(path.join(out,'cpu-profile.cpuprofile'),JSON.stringify(profile));
    const nodes=new Map(profile.nodes.map(n=>[n.id,n])); const times=new Map();
    for(let i=0;i<(profile.samples||[]).length;i++){const id=profile.samples[i];times.set(id,(times.get(id)||0)+(profile.timeDeltas?.[i]||0));}
    summary.cpuProfileTop=[...times].map(([id,us])=>({ms:us/1000,...nodes.get(id).callFrame})).sort((a,b)=>b.ms-a.ms).slice(0,35);
    await cdp.send('Profiler.disable');
    // Separately instrument render and shadow CPU submission; GPU query only when supported.
    summary.instrumentation = await page.evaluate(()=>{
      const renderer=window.__bench.renderers.find(r=>r.domElement.id==='track-canvas');
      if(!renderer)return {error:'renderer observer unavailable'};
      const gl=renderer.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const record={renderMs:[],shadowMs:[],gpuMs:[],disjoint:0,epoch:0};window.__bench.timing=record;
      const original=renderer.render.bind(renderer),shadow=renderer.shadowMap.render.bind(renderer.shadowMap);let tick=0,pending;
      renderer.shadowMap.render=(...a)=>{const t=performance.now();try{return shadow(...a);}finally{record.shadowMs.push(performance.now()-t);}};
      renderer.render=(...a)=>{
        if(pending&&gl.getQueryParameter(pending.query,gl.QUERY_RESULT_AVAILABLE)){
          if(pending.epoch===record.epoch){
            if(!gl.getParameter(ext.GPU_DISJOINT_EXT))record.gpuMs.push(gl.getQueryParameter(pending.query,gl.QUERY_RESULT)/1e6);else record.disjoint++;
          }
          gl.deleteQuery(pending.query);pending=null;
        }
        const query=ext&&!pending&&tick++%10===0?gl.createQuery():null;
        if(query)gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
        const t=performance.now();try{return original(...a);}finally{record.renderMs.push(performance.now()-t);if(query){gl.endQuery(ext.TIME_ELAPSED_EXT);pending={query,epoch:record.epoch};}}
      };
      return {gpuQuerySupported:!!ext};
    });
    const original=await page.evaluate(()=>{
      const r=window.__bench.renderers.find(r=>r.domElement.id==='track-canvas');
      const scene=window.__bench.scenes.find(s=>s.getObjectByName('racing-surface'));
      const light=scene.children.find(o=>o.isDirectionalLight&&o.castShadow);
      return {size:light.shadow.mapSize.toArray(),dpr:r.getPixelRatio(),enabled:r.shadowMap.enabled};
    });
    const alternate=original.size[0]===1024?2048:1024;
    for(const variant of ['full',`shadow-${alternate}`,'no-shadows','no-shadows-half-dpr','full-restored']){
      await page.evaluate(({variant,original,alternate})=>{
        const r=window.__bench.renderers.find(r=>r.domElement.id==='track-canvas');
        const scene=window.__bench.scenes.find(s=>s.getObjectByName('racing-surface'));
        if(variant===`shadow-${alternate}`||variant==='full-restored'){
          const size=variant==='full-restored'?original.size:[alternate,alternate];
          scene.traverse(o=>{if(o.isDirectionalLight&&o.castShadow){o.shadow.mapSize.set(...size);o.shadow.map?.dispose();o.shadow.map=null;}});
        }
        r.shadowMap.enabled=variant.startsWith('no-shadows')?false:original.enabled;
        if(variant==='no-shadows-half-dpr'||variant==='full-restored'){
          r.setPixelRatio(variant==='full-restored'?original.dpr:.5);
          r.setSize(r.domElement.clientWidth,r.domElement.clientHeight,false);
        }
      },{variant,original,alternate});
      await page.waitForTimeout(500);
      for(let repeat=0;repeat<repeats;repeat++){
      await page.evaluate(()=>{
        const timing=window.__bench.timing;
        timing.renderMs.length=0;timing.shadowMs.length=0;timing.gpuMs.length=0;timing.disjoint=0;timing.epoch++;
      });
      const row=await sample(page,cdp,`diagnostic/${variant}/${repeat}`,5);
      const timing=await page.evaluate(()=>window.__bench.timing);
      await append('renderer-timing.jsonl',{variant,repeat,...timing});
      summary.diagnostics.push({variant,repeat,state:row.after,renderCpuMs:stats(timing.renderMs),shadowCpuMs:stats(timing.shadowMs),gpuMs:stats(timing.gpuMs),disjoint:timing.disjoint});
      }
    }
  } finally { await context.close(); }
  assert.deepEqual(await manifest(root),build,'Frozen production changed during benchmark');
  summary.stableBuild=true; summary.completed=new Date().toISOString();
} catch(e) { summary.failure={message:e.message,stack:e.stack}; process.exitCode=1; }
finally { if(browser)await browser.close(); await new Promise(resolve=>server.close(resolve)); await save(); }
console.log(`Evidence: ${out}`);
if(summary.failure)console.error(summary.failure.stack);
