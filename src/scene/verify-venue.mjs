// Disposable loopback proof. Never writes dist, changes gameplay, or touches a shared preview.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const out=path.join(tmpdir(),'apex-dock-venue-proof');
const files=['src/scene/environment.js','src/scene/harbour.js','src/scene/venue.js','src/scene/venue-kit.js','src/scene/scene.js','src/scene/track.js','public/assets/af-01.glb'];
const hashes=async()=>Object.fromEntries(await Promise.all(files.map(async f=>[f,createHash('sha256').update(await readFile(path.join(root,f))).digest('hex')])));
const before=await hashes();await mkdir(out,{recursive:true});
const html=`<!doctype html><meta charset="utf-8"><title>APEX FEINT / dry dock venue proof</title><link rel="icon" href="data:,"><style>body{margin:0;background:#101b24}canvas{width:100vw;height:100vh;display:block}nav{position:fixed;bottom:8px;left:8px;display:flex;gap:4px}button{background:#15232c;border:1px solid #718694;color:#ddd9cc;padding:8px;font:12px system-ui}</style><canvas></canvas><nav>${['control','chase','map','trackside'].map(c=>'<button data-camera="'+c+'">'+c+'</button>').join('')}<button id="harbour">Harbour</button><button id="breakwater">Breakwater</button><button id="lighthouse">Lighthouse</button><button id="run">Drive public lap</button><button id="hold">Hold</button></nav><script type="module">
import{createRaceScene}from'/src/scene/scene.js';window.view=createRaceScene(document.querySelector('canvas'),{reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});view.setMode('race');
let progress=.02,running=false,last;function paint(){view.setFrame({progress:[progress,progress-.015],lane:[-2.15,2.15],speed:running?[.8,.78]:[0,0]});}paint();
for(const b of document.querySelectorAll('[data-camera]'))b.onclick=()=>view.setCamera(b.dataset.camera);
for(const [id,p]of[['harbour',.02],['breakwater',.42],['lighthouse',.78]])document.getElementById(id).onclick=()=>{progress=p;running=false;paint();};
document.getElementById('run').onclick=()=>{running=true;last=undefined};document.getElementById('hold').onclick=()=>{running=false;paint();};
function tick(now){if(running){progress+=last===undefined?0:Math.min((now-last)/1000,.05)*.08;paint();}last=now;requestAnimationFrame(tick);}requestAnimationFrame(tick);
</script>`;
const server=await createServer({configFile:false,root,cacheDir:out+'/vite-cache',logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'dry-venue-proof',configureServer(s){s.middlewares.use('/__venue-proof',(_req,res)=>{res.setHeader('content-type','text/html');res.end(html);});}}]});
let browser;const errors=[],warnings=[],failures=[],checks=[],samples=[];
try{
 await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port,url=origin+'/__venue-proof';
 browser=await chromium.launch({headless:true,executablePath:process.env.APEX_CHROMIUM||undefined});
 const context=await browser.newContext({viewport:{width:1440,height:900},recordVideo:{dir:out+'/video',size:{width:1280,height:800}}});
 const observe=page=>{page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());if(m.type()==='warning')warnings.push(m.text());});page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')failures.push(r.url()+': '+r.failure()?.errorText);});};
 const page=await context.newPage();observe(page);await page.goto(url);await page.waitForFunction(()=>document.querySelector('canvas').dataset.assetStatus==='ready');
 const button=async(name)=>{await page.getByRole('button',{name,exact:true}).click();await page.waitForTimeout(300);};
 for(const sector of ['Harbour','Breakwater','Lighthouse']){
   await button(sector);
   for(const camera of ['control','chase']){
     await button(camera);const d=await page.evaluate(()=>view.getDiagnostics());samples.push({sector,camera,...d});
     assert.ok(d.cars.every(({projected:[x,y,z]})=>Math.abs(x)<.62&&y>-.55&&y<.65&&z>0&&z<1),`${sector} ${camera}: car centres need space for bodywork and broadcast HUD: ${JSON.stringify(d.cars.map(c=>c.projected))}`);
     await page.screenshot({path:out+'/'+sector.toLowerCase()+'-'+camera+'.png'});
   }
 }
 await button('map');await page.screenshot({path:out+'/whole-venue-map.png'});
 await button('Harbour');await button('chase');const held=await page.evaluate(()=>view.getDiagnostics().cars.map(c=>c.progress));await page.waitForTimeout(500);assert.deepEqual(await page.evaluate(()=>view.getDiagnostics().cars.map(c=>c.progress)),held);checks.push('caller-authoritative race holds');
 await button('Drive public lap');const moving=await page.evaluate(()=>view.getDiagnostics());
 for(let n=0;n<10;n++){await page.waitForTimeout(1300);samples.push({moving:true,...await page.evaluate(()=>view.getDiagnostics())});if(n===1||n===4||n===7)await page.screenshot({path:out+'/moving-'+n+'.png'});}
 const moved=await page.evaluate(()=>view.getDiagnostics());assert.ok(moved.cars[0].progress>moving.cars[0].progress+.7);assert.notEqual(moved.cars[0].wheels[0].spin,moving.cars[0].wheels[0].spin);checks.push('real user-input public lap with moving wheel rigs through all sectors');
 await button('Hold');
 const stats=await page.evaluate(()=>({canvas:{...document.querySelector('canvas').dataset},renderer:(()=>{const gl=document.querySelector('canvas').getContext('webgl2'),e=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(e?e.UNMASKED_RENDERER_WEBGL:gl.RENDERER);})()}));
 const reduced=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});observe(reduced);await reduced.goto(url);await reduced.waitForFunction(()=>document.querySelector('canvas').dataset.assetStatus==='ready');
 const still=await reduced.locator('canvas').screenshot();await reduced.waitForTimeout(600);assert.deepEqual(await reduced.locator('canvas').screenshot(),still);checks.push('reduced-motion rendered canvas remains pixel-identical');await reduced.screenshot({path:out+'/portrait-reduced.png'});await reduced.close();
 // Actual integrated practice, driven only through its normal user controls.
 await page.goto(origin+'/');await page.waitForFunction(()=>document.querySelector('#track-canvas')?.dataset.assetStatus==='ready');
 await page.locator('#practice').click();
 await page.getByRole('button',{name:'Chase',exact:true}).click();
 const appBefore=await page.locator('#track-canvas').getAttribute('data-render-progress');
 await page.locator('[data-call="1"]').click();await page.getByRole('button',{name:'Lock call',exact:true}).click();
 await page.waitForFunction(p=>document.querySelector('#track-canvas').dataset.renderProgress!==p,appBefore);await page.waitForTimeout(1200);await page.screenshot({path:out+'/practice-moving-chase.png'});
 await page.getByRole('heading',{name:'Breakwater',exact:true}).waitFor({timeout:20000});
 await page.locator('[data-camera="control"]').click();await page.locator('[data-call="2"]').click();await page.getByRole('button',{name:'Lock call',exact:true}).click();await page.waitForTimeout(1600);await page.screenshot({path:out+'/practice-moving-control.png'});
 await page.getByRole('heading',{name:'Lighthouse Bend',exact:true}).waitFor({timeout:20000});checks.push('integrated practice: Push/lock drove Harbour; Pit/lock drove Breakwater; Lighthouse decision reached');
 const appAfter=await page.locator('#track-canvas').getAttribute('data-render-progress');assert.notEqual(appBefore,appAfter);
 const video=await page.video().path();await context.close();
 const after=await hashes();assert.deepEqual(after,before,'candidate source changed during proof');assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
 const result={url,checks,hashes:after,stats,samples,video,appBefore,appAfter,errors,warnings,failures,limitations:['development server, not frozen production build','renderer and two practice sectors, not full match acceptance','scratch evidence expires','no physical-device performance or artistic user approval']};await writeFile(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify({out,checks,stats,errors,warnings,failures,video},null,2));
}finally{if(browser)await browser.close();await server.close();}
