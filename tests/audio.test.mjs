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

async function harness() {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('http://apex-audio.test/**', async route => {
    if (new URL(route.request().url()).pathname === '/audio.js') {
      return route.fulfill({ contentType: 'text/javascript', body: await readFile(new URL('../src/audio.js', import.meta.url), 'utf8') });
    }
    return route.fulfill({ contentType: 'text/html', body: '<button id="sound" aria-label="Sound"><b>off</b></button><script type="module">import {raceAudio} from "/audio.js"; window.audio=raceAudio(document.querySelector("button")); window.ready=true;</script>' });
  });
  await page.addInitScript(() => {
    window.probe = { contexts: [], oscillators: [], noise: [], targets: 0, meter: null };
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
        s.start = at => { Object.assign(record, { at, loop: s.loop, filter: filter.type, frequency: filter.frequency?.value }); window.probe.noise.push(record); start(at); };
        s.stop = at => { record.end=at; stop(at); };
        return s;
      }
      createDynamicsCompressor() {
        const c = super.createDynamicsCompressor(), a = this.createAnalyser();
        c.connect(a); window.probe.meter = a; return c;
      }
    };
    window.level = () => {
      const a = window.probe.meter; if (!a) return 0;
      const values = new Float32Array(a.fftSize); a.getFloatTimeDomainData(values);
      return Math.sqrt(values.reduce((sum, n) => sum + n * n, 0) / values.length);
    };
  });
  await page.goto('http://apex-audio.test/');
  await page.waitForFunction(() => window.ready);
  return { page, context };
}

async function optIn(page) {
  await page.click('#sound');
  await page.waitForFunction(() => document.querySelector('button').getAttribute('aria-pressed') === 'true');
}

async function signature(page, name) {
  return page.evaluate(name => {
    const p = window.probe, os = p.oscillators.length, ns = p.noise.length;
    window.audio.cue(name);
    return { tones: p.oscillators.slice(os).map(o => [o.type, ...o.events.map(e => Number(e[0].toFixed(2)))]), noise: p.noise.slice(ns).map(n => [n.filter, n.frequency]), longest: Math.max(0, ...p.oscillators.slice(os).concat(p.noise.slice(ns)).map(n=>n.end-n.at)) };
  }, name);
}

test('opt-in produces real signal, mute suppresses cues, and visibility suspends the audio context', async () => {
  const { page, context } = await harness();
  try {
    await page.evaluate(() => { window.audio.setPhase('exhibition'); window.audio.cue('pit'); window.audio.setMotion({speed:[1]}); });
    assert.equal(await page.evaluate(() => window.probe.contexts.length), 0, 'no startup AudioContext');
    await optIn(page);
    await page.waitForFunction(() => window.level() > .003);
    console.log('exhibition opt-in RMS:', await page.evaluate(() => window.level()));
    await page.click('#sound');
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
    assert.equal(await page.getAttribute('#sound', 'aria-pressed'), 'false');
  } finally { await context.close(); }
});

test('race score uses broken kicks and sparse metallic identity instead of an arpeggio loop', async () => {
  const { page, context } = await harness();
  try {
    await page.evaluate(() => window.audio.setPhase('race'));
    await optIn(page);
    await page.waitForTimeout(3800);
    const voices = await page.evaluate(() => window.probe.oscillators);
    const kicks = voices.filter(o => o.type === 'sine' && o.events[0]?.[0] === 145);
    assert.ok(kicks.length >= 8, 'two bars have the new low kick');
    const sixteenth = 60 / 136 / 4;
    const positions = kicks.map(k => Math.round((k.at - kicks[0].at) / sixteenth));
    assert.deepEqual(positions.slice(0, 8), [0, 3, 7, 10, 16, 22, 26, 30], 'authored alternating broken-beat bars, not four-on-the-floor');
    const melody = voices.filter(o => o.events[0]?.[0] > 350 && o.events[0]?.[0] !== 400);
    assert.ok(melody.length <= 8, 'identity leaves space, not a continuous treble arpeggio');
  } finally { await context.close(); }
});

test('re-enabling sound during a decision restores the restrained but audible grid bed', async () => {
  const { page, context } = await harness();
  try {
    await optIn(page);
    await page.waitForTimeout(1500);
    await page.click('#sound');
    await page.evaluate(() => window.audio.cue('pit'));
    await optIn(page);
    await page.waitForTimeout(550);
    const levels = [];
    for (let i=0;i<4;i++) { levels.push(await page.evaluate(() => window.level())); await page.waitForTimeout(140); }
    console.log('restored grid RMS samples:', levels);
    assert.ok(Math.min(...levels) > .003, 'grid signal remains measurable after the short UI pip decays');
  } finally { await context.close(); }
});

test('phase changes strip drums from decisions and motion updates do not allocate audio sources', async () => {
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
    await page.evaluate(() => window.audio.setPhase('grid'));
    await page.waitForTimeout(200);
    const start = await page.evaluate(() => window.probe.oscillators.length);
    await page.waitForTimeout(2000);
    const decisionVoices = await page.evaluate(start => window.probe.oscillators.slice(start), start);
    assert.equal(decisionVoices.filter(o=>o.events[0]?.[0]===145||o.events[0]?.[0]===184).length, 0, 'no kick or snare while deciding');
    await page.evaluate(() => window.audio.setPhase('finish'));
    const finishStart = await page.evaluate(() => window.probe.oscillators.length);
    await page.waitForTimeout(3800);
    const finishVoices = await page.evaluate(start => window.probe.oscillators.slice(start), finishStart);
    assert.ok(finishVoices.length > 0, 'finish has a music bed');
    assert.equal(finishVoices.filter(o=>o.events[0]?.[0]===145||o.events[0]?.[0]===184).length, 0, 'finish has no driving drums');
  } finally { await context.close(); }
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
