// Bounded renderer/audio regression runner. Never builds dist or touches a shared preview.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {tmpdir} from 'node:os';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(tmpdir(),'apex-harbour-regression');
const files = ['src/scene/scene.js','src/scene/environment.js','src/scene/harbour.js','src/scene/vehicle.js','src/scene/motion.js','src/audio.js','public/assets/af-01.glb'];
const hashes = async () => Object.fromEntries(await Promise.all(files.map(async file => [file,createHash('sha256').update(await readFile(path.join(root,file))).digest('hex')])));
const before = await hashes();
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Harbour regression</title><link rel="icon" href="data:,"><style>body{margin:0}canvas{width:100vw;height:100vh;display:block}nav{position:fixed;bottom:0;left:0}</style><canvas></canvas><nav><button id="sound">Sound <b>off</b></button><button id="grid">Grid</button><button id="play">Play public example</button><button id="stop">Stop</button><button id="pit">Pit cue</button><button id="finish">Finish cue</button><button id="dispose">Dispose</button>${['control','chase','trackside','map','auto'].map(name=>'<button data-camera="'+name+'">'+name+'</button>').join('')}</nav><script type="module">
import {createRaceScene} from '/src/scene/scene.js';import {raceAudio} from '/src/audio.js';
window.view=createRaceScene(document.querySelector('canvas'),{reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});window.audio=raceAudio(document.querySelector('#sound'));audio.setPhase('exhibition');
let frame={progress:[0,-.013],lane:[-2.15,2.15],speed:[0,0]},playing=false,last;
function paint(){view.setFrame(frame);audio.setMotion(frame);}
document.querySelector('#grid').onclick=()=>{playing=false;view.setMode('race');frame={progress:[0,-.013],lane:[-2.15,2.15],speed:[0,0]};paint();audio.setPhase('grid');};
document.querySelector('#play').onclick=()=>{view.setMode('race');audio.setPhase('race');frame.progress=[.71,.695];frame.speed=[.78,.74];paint();playing=true;last=undefined;};
document.querySelector('#stop').onclick=()=>{playing=false;frame.speed=[0,0];paint();audio.setPhase('grid');};
document.querySelector('#pit').onclick=()=>audio.cue('pit');document.querySelector('#finish').onclick=()=>audio.cue('finish');document.querySelector('#dispose').onclick=()=>{playing=false;view.dispose();audio.dispose();};
document.querySelectorAll('[data-camera]').forEach(button=>button.onclick=()=>view.setCamera(button.dataset.camera));
function tick(now){if(playing){const dt=last===undefined?0:Math.min((now-last)/1000,.05);frame.progress=frame.progress.map(p=>p+dt*.065);paint();}last=now;requestAnimationFrame(tick);}requestAnimationFrame(tick);
</script></html>`;
const server = await createServer({ configFile:false,root,cacheDir:out+'/vite-cache',logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:true},plugins:[{name:'harbour-check',configureServer(server){server.middlewares.use('/__harbour-check',(_req,res)=>{res.setHeader('content-type','text/html');res.end(html);});}}] });
let browser;
const errors=[],warnings=[],failures=[],checks=[];
try {
  await mkdir(out,{recursive:true});await server.listen();
  const url=`http://127.0.0.1:${server.httpServer.address().port}/__harbour-check`;
  browser=await chromium.launch({headless:true,executablePath:process.env.APEX_CHROMIUM||undefined});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());if(m.type()==='warning')warnings.push(m.text());});page.on('requestfailed',r=>failures.push(r.url()+': '+r.failure()?.errorText));
  await page.addInitScript(()=>{
    window.audioProof={starts:[],contexts:[]};
    const pitches=new WeakMap(),set=AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime=function(value,...args){pitches.set(this,value);return set.call(this,value,...args);};
    const start=OscillatorNode.prototype.start;OscillatorNode.prototype.start=function(...args){window.audioProof.starts.push({type:this.type,frequency:pitches.get(this.frequency),time:this.context.currentTime});return start.apply(this,args);};
    const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(destination,...args){const result=connect.call(this,destination,...args);if(destination instanceof AudioDestinationNode){const analyser=this.context.createAnalyser();analyser.fftSize=2048;connect.call(this,analyser);window.audioProof.analyser=analyser;window.audioProof.contexts.push(this.context);}return result;};
  });
  await page.goto(url);await page.waitForFunction(()=>document.querySelector('canvas').dataset.assetStatus==='ready');
  assert.equal(await page.evaluate(()=>audioProof.starts.length),0);checks.push('silent until opt-in');
  await page.getByRole('button',{name:'Grid',exact:true}).click();await page.waitForTimeout(600);
  const still=await page.evaluate(()=>view.getDiagnostics());
  await page.waitForTimeout(600);const held=await page.evaluate(()=>view.getDiagnostics());
  assert.deepEqual(held.cars.map(c=>c.progress),still.cars.map(c=>c.progress));
  assert.ok(held.cars.every(c=>c.wheels.length===4));checks.push('authored four-wheel rigs loaded; race holds caller progress');
  for(const name of ['control','chase','trackside','map','auto']){
    await page.getByRole('button',{name,exact:true}).click();await page.waitForTimeout(200);
    const d=await page.evaluate(()=>view.getDiagnostics());assert.equal(d.camera,name);
    assert.ok(d.cars.every(c=>c.projected.every(Number.isFinite)));
    assert.ok(d.cars.every(c=>Math.abs(c.projected[0])<1.1&&Math.abs(c.projected[1])<1.1),`${name} grid cars in frame`);
  }
  checks.push('five camera modes and projected grid-car visibility');
  await page.getByRole('button',{name:'chase',exact:true}).click();
  await page.getByRole('button',{name:'Play public example',exact:true}).click();await page.waitForTimeout(900);
  const moving=await page.evaluate(()=>view.getDiagnostics());
  await page.waitForTimeout(600);const moving2=await page.evaluate(()=>view.getDiagnostics());
  assert.notEqual(moving2.cars[0].wheels[0].spin,moving.cars[0].wheels[0].spin);
  assert.ok(moving2.cars.some(c=>Math.abs(c.roll)>.001));assert.ok(moving2.cars.some(c=>Math.abs(c.wheels[2].steer)>.001));checks.push('native renderer wheels spin, front steering and chassis roll');
  await page.getByRole('button',{name:'Stop',exact:true}).click();await page.waitForTimeout(500);
  const stopped=await page.evaluate(()=>view.getDiagnostics());await page.waitForTimeout(300);
  assert.deepEqual((await page.evaluate(()=>view.getDiagnostics())).cars.map(c=>c.wheels[0].spin),stopped.cars.map(c=>c.wheels[0].spin));checks.push('mechanical motion stops without frames');
  await page.getByRole('button',{name:'Sound off',exact:true}).click();
  await page.waitForFunction(()=>{const a=audioProof.analyser;if(!a)return false;const b=new Float32Array(a.fftSize);a.getFloatTimeDomainData(b);return b.some(n=>Math.abs(n)>.00001);},null,{timeout:5000});
  const rms=await page.evaluate(()=>{const a=audioProof.analyser,b=new Float32Array(a.fftSize);a.getFloatTimeDomainData(b);return Math.sqrt(b.reduce((s,n)=>s+n*n,0)/b.length);});assert.ok(rms>0.00001);checks.push('native WebAudio opt-in produces signal');
  assert.equal(await page.evaluate(()=>audioProof.starts.some(s=>s.frequency===108)),false,'grid music has no race kick');
  await page.getByRole('button',{name:'Play public example',exact:true}).click();await page.waitForTimeout(650);
  assert.ok(await page.evaluate(()=>audioProof.starts.some(s=>s.frequency===108)),'race adds a distinct percussion layer');
  await page.getByRole('button',{name:'Stop',exact:true}).click();checks.push('grid/race soundtrack changes its arrangement');
  await page.getByRole('button',{name:'Pit cue',exact:true}).click();assert.ok(await page.evaluate(()=>audioProof.starts.some(s=>s.type==='square')));checks.push('original pit square cue preserved');
  await page.getByRole('button',{name:'Finish cue',exact:true}).click();await page.waitForTimeout(200);
  await page.getByRole('button',{name:'Sound on',exact:true}).click();await page.waitForTimeout(500);
  const muted=await page.evaluate(()=>audioProof.starts.length);await page.getByRole('button',{name:'Pit cue',exact:true}).click();await page.waitForTimeout(100);
  assert.equal(await page.evaluate(()=>audioProof.starts.length),muted);
  const muteRms=await page.evaluate(()=>{const a=audioProof.analyser,b=new Float32Array(a.fftSize);a.getFloatTimeDomainData(b);return Math.sqrt(b.reduce((s,n)=>s+n*n,0)/b.length);});assert.ok(muteRms<.000001);checks.push('mute suppresses signal and new cues');
  const stats=await page.evaluate(()=>({diagnostics:view.getDiagnostics(),canvas:{...document.querySelector('canvas').dataset},graphics:(()=>{const gl=document.querySelector('canvas').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);})()}));
  await page.getByRole('button',{name:'Dispose',exact:true}).click();assert.equal(await page.evaluate(()=>document.querySelector('canvas').dataset.assetStatus),'disposed');checks.push('renderer/audio dispose');
  const reduced=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});reduced.on('pageerror',e=>errors.push(String(e)));await reduced.goto(url);await reduced.waitForFunction(()=>document.querySelector('canvas').dataset.assetStatus==='ready');
  const a=await reduced.evaluate(()=>view.getDiagnostics());await reduced.waitForTimeout(350);const b=await reduced.evaluate(()=>view.getDiagnostics());assert.deepEqual(a.cars,b.cars);checks.push('reduced-motion exhibition fully still');
  await reduced.getByRole('button',{name:'Grid',exact:true}).click();for(const name of ['control','chase','map']){await reduced.getByRole('button',{name,exact:true}).click();await reduced.waitForTimeout(100);const d=await reduced.evaluate(()=>view.getDiagnostics());assert.ok(d.cars.every(c=>Math.abs(c.projected[0])<1&&Math.abs(c.projected[1])<1),`portrait ${name} grid cars in frame`);}checks.push('portrait control/chase/map projected visibility');
  await reduced.getByRole('button',{name:'Dispose',exact:true}).click();
  // Synthetic timestamp scaling exercises the fallback branch, not a device benchmark.
  const slow=await browser.newPage({viewport:{width:960,height:600}});
  await slow.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=callback=>raf(time=>callback(time*8));});
  slow.on('pageerror',e=>errors.push(String(e)));await slow.goto(url);
  await slow.waitForFunction(()=>document.querySelector('canvas').dataset.quality==='adaptive-low',null,{timeout:15000});
  const adaptive=await slow.evaluate(()=>view.getDiagnostics());assert.equal(adaptive.quality,'adaptive-low');
  checks.push('adaptive-low branch under synthetic slow-frame timestamps');
  await slow.getByRole('button',{name:'Dispose',exact:true}).click();
  const unavailable=await browser.newPage();await unavailable.addInitScript(()=>{window.AudioContext=undefined;window.webkitAudioContext=undefined;});await unavailable.goto(url);await unavailable.getByRole('button',{name:'Sound off',exact:true}).click();assert.equal(await unavailable.getByRole('button',{name:'Sound unavailable in this browser',exact:true}).isDisabled(),true);checks.push('audio-unavailable fallback');
  const after=await hashes();assert.deepEqual(after,before,'candidate remained stable during regression');assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  const result={url,checks,hashes:after,stats,audio:{rms,muteRms},errors,warnings,failures,limitations:['renderer-only harness; not full application integration','no screenshots: parent owns final visual proof','native scheduled signal, not listening or LUFS approval','no physical-device performance claim']};await writeFile(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {if(browser)await browser.close();await server.close();}
