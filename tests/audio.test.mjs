import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

// A real Chromium/Web Audio harness, isolated from the shared preview and dist.
const browser = await chromium.launch({
  executablePath: process.env.APEX_CHROMIUM_PATH || undefined,
  args: ['--autoplay-policy=user-gesture-required'],
});
after(() => browser.close());

async function harness({failFirst=false}={}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  let trackRequests=0;
  await page.route('http://apex-audio.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/audio.js') {
      return route.fulfill({ contentType: 'text/javascript', body: await readFile(new URL(`../src${path}`, import.meta.url), 'utf8') });
    }
    if(path==='/assets/medium-alert-loop.mp3'){
      trackRequests++;
      if(failFirst&&trackRequests===1)return route.fulfill({status:503,body:'Unavailable'});
      return route.fulfill({contentType:'audio/mpeg',body:await readFile(new URL('../src/assets/medium-alert-loop.mp3',import.meta.url))});
    }
    return route.fulfill({ contentType: 'text/html', body: '<button id="music">Music <b>off</b></button><button id="effects">Game sounds <b>off</b></button><script type="module">import {raceAudio} from "/audio.js"; window.audio=raceAudio(document.querySelector("#music"),document.querySelector("#effects")); window.ready=true;</script>' });
  });
  await page.addInitScript(() => {
    window.probe = { contexts: [], oscillators: [], noise: [], tracks: [], targets: 0, meter: null };
    const target = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function(...args) { window.probe.targets++; return target.apply(this,args); };
    const AC = window.AudioContext;
    window.AudioContext = class extends AC {
      constructor(...args) { super(...args); window.probe.contexts.push(this); }
      createOscillator() {
        const o = super.createOscillator(), events = [];
        const set = o.frequency.setValueAtTime.bind(o.frequency);
        o.frequency.setValueAtTime = (value, at) => { events.push([value, at]); return set(value, at); };
        const start = o.start.bind(o), stop = o.stop.bind(o), record = { type: '', events, at: 0 };
        o.start = at => { record.type=o.type; record.at=at; window.probe.oscillators.push(record); start(at); };
        o.stop = at => { record.end=at; stop(at); };
        return o;
      }
      createBufferSource() {
        const s = super.createBufferSource(), start = s.start.bind(s), stop = s.stop.bind(s), connect = s.connect.bind(s), record = {};
        let filter;
        s.connect = target => { filter = target; return connect(target); };
        s.start = (...args) => {
          const at=args[0];
          if(s.buffer.duration>30){
            const meter=this.createAnalyser(),mixed=this.createAnalyser();connect(meter);filter.connect(mixed);window.probe.tracks.push({meter,mixed,node:s});
          }else{
            Object.assign(record,{at,loop:s.loop,duration:s.buffer.duration,filter:filter.type,frequency:filter.frequency?.value});window.probe.noise.push(record);
          }
          start(...args);
        };
        s.stop = at => { record.end=at; stop(at); };
        return s;
      }
      createDynamicsCompressor() {
        const c = super.createDynamicsCompressor(), a = this.createAnalyser();
        c.connect(a); window.probe.meter = a; return c;
      }
    };
    window.level = (musicOnly=false) => {
      const a = musicOnly==='mixed'?window.probe.tracks[0]?.mixed:musicOnly?window.probe.tracks[0]?.meter:window.probe.meter; if (!a) return 0;
      const values = new Float32Array(a.fftSize); a.getFloatTimeDomainData(values);
      return Math.sqrt(values.reduce((sum, n) => sum + n * n, 0) / values.length);
    };
  });
  await page.goto('http://apex-audio.test/');
  await page.waitForFunction(() => window.ready);
  return { page, context, trackRequests:()=>trackRequests };
}

async function optIn(page) {
  await page.click('#music');await page.click('#effects');
  await page.waitForFunction(() => [...document.querySelectorAll('button')].every(b=>b.getAttribute('aria-pressed')==='true'));
}
async function muteBoth(page){await page.click('#music');await page.click('#effects');}

async function signature(page, name) {
  return page.evaluate(name => {
    const p = window.probe, os = p.oscillators.length, ns = p.noise.length;
    window.audio.cue(name);
    return { tones: p.oscillators.slice(os).map(o => [o.type, ...o.events.map(e => Number(e[0].toFixed(2)))]), noise: p.noise.slice(ns).map(n => [n.filter, n.frequency]), longest: Math.max(0, ...p.oscillators.slice(os).concat(p.noise.slice(ns)).map(n=>n.end-n.at)) };
  }, name);
}

test('music and game sounds produce audio independently, starting with game sounds only',async()=>{
  const {page,context,trackRequests}=await harness();
  try{
    await page.evaluate(()=>window.audio.setPhase('exhibition'));
    assert.equal(await page.getAttribute('#music','aria-pressed'),'false');
    await page.click('#effects');
    assert.equal(await page.getAttribute('#effects','aria-pressed'),'true');
    await page.waitForFunction(()=>window.level()>.002,null,{timeout:2500});
    assert.equal(trackRequests(),0,'game sounds must not fetch music');
    assert.ok((await signature(page,'pit')).tones.length>0);
    await page.click('#music');
    await page.waitForFunction(()=>window.level('mixed')>.008,null,{timeout:3500});
    await page.click('#music');
    await page.waitForFunction(()=>window.level('mixed')<.00001&&window.level()>.002,null,{timeout:2500});
    assert.equal(await page.getAttribute('#effects','aria-pressed'),'true');
    await page.click('#music');
    await page.click('#effects');
    await page.waitForFunction(()=>window.level()>.006,null,{timeout:2500});
    assert.deepEqual((await signature(page,'win')).tones,[],'no cues while game sounds are off');
    await page.click('#music');
    await page.waitForFunction(()=>window.level()<.00001,null,{timeout:2500});
    await page.click('#music');
    await page.waitForFunction(()=>window.level()>.006,null,{timeout:2500});
    assert.equal(await page.evaluate(()=>window.probe.tracks.length),1,'unmuting does not restart the music');
    assert.equal(trackRequests(),1);
    assert.equal(await page.getAttribute('#effects','aria-pressed'),'false');
  }finally{await context.close();}
});

test('opt-in produces real signal, mute suppresses cues, and visibility suspends the audio context', async () => {
  const { page, context } = await harness();
  try {
    await page.evaluate(() => { window.audio.setPhase('exhibition'); window.audio.cue('pit'); window.audio.setMotion({speed:[1]}); });
    assert.equal(await page.evaluate(() => window.probe.contexts.length), 0, 'no startup AudioContext');
    await optIn(page);
    await page.waitForFunction(() => window.level() > .003);
    console.log('exhibition opt-in RMS:', await page.evaluate(() => window.level()));
    await muteBoth(page);
    await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => window.level()) < .00001, 'muted output settles to silence');
    const mutedStarts = await page.evaluate(() => window.probe.oscillators.length + window.probe.noise.length);
    await page.evaluate(() => { for (const n of ['win','loss','tie','boost','recovery','wear','brake','pit','crowd','radio','rain','wind']) window.audio.cue(n); });
    assert.equal(await page.evaluate(() => window.probe.oscillators.length + window.probe.noise.length), mutedStarts, 'muted one-shots are not allocated');
    await optIn(page);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.probe.contexts[0].state === 'suspended', null, {timeout: 2000});
    const hiddenStarts = await page.evaluate(() => window.probe.oscillators.length);
    await page.evaluate(() => window.audio.cue('pit'));
    assert.equal(await page.evaluate(() => window.probe.oscillators.length), hiddenStarts);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.probe.contexts[0].state === 'running');
    await page.waitForFunction(() => window.level() > .001);
    await page.evaluate(() => window.audio.dispose());
    await page.waitForFunction(() => window.probe.contexts[0].state === 'closed');
    assert.equal(await page.getAttribute('#music', 'aria-pressed'), 'false');
    assert.equal(await page.getAttribute('#effects', 'aria-pressed'), 'false');
  } finally { await context.close(); }
});

test('one continuous audible music loop survives racing, decision, finish and mute without restarting', async () => {
  const { page, context, trackRequests } = await harness();
  try {
    assert.equal(trackRequests(),0,'no music download before opt-in');
    await optIn(page);
    await page.waitForFunction(()=>window.probe.tracks.length===1&&window.level(true)>.015,null,{timeout:3500});
    assert.equal(await page.evaluate(()=>window.probe.tracks[0].node.loop),true);
    for (const phase of ['race','grid','race','grid','finish']) {
      const lowest=await page.evaluate(async phase=>{
        window.audio.setPhase(phase);if(phase==='race')window.audio.cue('lock');
        const samples=[];
        for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,85));samples.push(window.level(true));}
        return Math.min(...samples);
      },phase);
      assert.ok(lowest>.002,`${phase}: recorded music, not just ambient or sound effects, is present`);
    }
    await muteBoth(page);await page.waitForFunction(()=>window.level()<.00001);
    await optIn(page);await page.waitForFunction(()=>window.level()>.004);
    assert.equal(await page.evaluate(()=>window.probe.tracks.length),1,'same source and playhead throughout');
    assert.equal(trackRequests(),1);
  } finally { await context.close(); }
});

test('re-enabling sound during a decision restores audible background music', async () => {
  const { page, context } = await harness();
  try {
    await optIn(page);
    await page.waitForTimeout(1500);
    await muteBoth(page);
    await page.evaluate(() => window.audio.cue('pit'));
    await optIn(page);
    await page.waitForTimeout(550);
    const levels = [];
    for (let i=0;i<4;i++) { levels.push(await page.evaluate(() => window.level())); await page.waitForTimeout(140); }
    console.log('restored grid RMS samples:', levels);
    assert.ok(Math.min(...levels) > .003, 'grid signal remains measurable after the short UI pip decays');
  } finally { await context.close(); }
});

test('motion updates do not allocate audio sources or drive automation on every frame', async () => {
  const { page, context } = await harness();
  try {
    await page.evaluate(() => window.audio.setPhase('race'));
    await optIn(page);
    await page.waitForTimeout(300);
    const updates = await page.evaluate(() => {
      const p=window.probe, before=p.oscillators.length+p.noise.length, targets=p.targets;
      for(let i=0;i<2000;i++)window.audio.setMotion({speed:[.7,.8]});
      return { allocations: p.oscillators.length+p.noise.length-before, targets: p.targets-targets };
    });
    assert.equal(updates.allocations, 0, 'frame updates change controls, not voice allocation');
    assert.equal(updates.targets, 0, 'motion automation is batched on the audio scheduler, not every frame');
  } finally { await context.close(); }
});

test('a failed soundtrack request leaves effects working and retries at the next Sound opt-in',async()=>{
  const {page,context,trackRequests}=await harness({failFirst:true});
  try{
    const failed=page.waitForResponse(r=>r.url().endsWith('medium-alert-loop.mp3')&&r.status()===503);
    await optIn(page);
    await failed;
    assert.ok((await signature(page,'pit')).tones.length>0);
    assert.equal(await page.evaluate(()=>window.probe.tracks.length),0);
    await page.click('#music');await page.click('#music');
    await page.waitForFunction(()=>window.probe.tracks.length===1&&window.level(true)>.015,null,{timeout:3500});
    assert.equal(trackRequests(),2);
  }finally{await context.close();}
});

test('original decision cues have distinct, bounded voices, retaining one square pit tool', async () => {
  const { page, context } = await harness();
  try {
    await optIn(page);
    const names = ['win', 'loss', 'tie', 'boost', 'recovery', 'wear', 'brake', 'pit', 'crowd', 'radio', 'rain', 'wind', 'select', 'lock', 'sector', 'lap', 'finish'];
    const signatures = {};
    await page.waitForFunction(() => window.probe.contexts[0].currentTime > .2); // Let the opt-in pip expire in audio time.
    for (const name of names) {
      signatures[name] = await signature(page, name);
      assert.ok(signatures[name].tones.length + signatures[name].noise.length > 0, `${name} schedules a sound`);
      assert.ok(signatures[name].tones.length <= 8 && signatures[name].noise.length <= 4, `${name} stays bounded`);
      assert.ok(signatures[name].longest <= 1.2, `${name} has a clean short decay`);
    }
    assert.equal(new Set(Object.values(signatures).map(({tones,noise})=>JSON.stringify({tones,noise}))).size, names.length, 'all named cues have different synthesis signatures');
    assert.equal(signatures.pit.tones.filter(t => t[0] === 'square').length, 1);
  } finally { await context.close(); }
});
