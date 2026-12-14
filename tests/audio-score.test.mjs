import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCORE, SIXTEENTH, scoreStep, renderInstrument } from '../src/audio-score.js';

const bar=(n,phase='race')=>Array.from({length:16},(_,p)=>scoreStep(n*16+p,phase)).flat();

test('finish resolves to the tonic instead of continuing the moving harmonic cycle',()=>{
  const tonic=scoreStep(0,'finish').map(e=>e.note);
  assert.deepEqual(scoreStep(48,'finish').map(e=>e.note),tonic);
  assert.deepEqual(tonic,[54,57,61]);
});

test('Redline Relay has an authored hook, four harmonic roots and contrasting sections',()=>{
  assert.equal(SCORE.bpm,152);
  assert.equal(SCORE.bars,32);
  assert.equal(SCORE.key,'F# minor');
  assert.equal(SIXTEENTH,60/152/4);
  assert.deepEqual([0,2,4,6].map(b=>bar(b).find(e=>e.instrument==='bass').note),[30,26,33,28]);
  assert.deepEqual(bar(0).filter(e=>e.instrument==='lead').map(e=>e.note),[73,73,76,78,76]);
  assert.equal(bar(8).filter(e=>e.instrument==='lead'||e.instrument==='snare').length,0);
  assert.ok(bar(16).length>bar(8).length*2,'drop and refrain differ in density');
  assert.ok(bar(15).filter(e=>e.instrument==='metal').length>=8,'build into the refrain');
  assert.notDeepEqual(bar(0),bar(1),'variation is authored, not a repeated single bar');
  assert.deepEqual(scoreStep(0,'race'),scoreStep(512,'race'),'32-bar loop is deterministic');
  for(const phase of ['grid','finish'])for(let i=0;i<512;i++)assert.ok(scoreStep(i,phase).every(e=>e.instrument==='pad'));
});

test('the finite instrument bank is repeatable, finite, click-free and bounded',()=>{
  const keys=new Map();
  for(let i=0;i<512;i++)for(const e of scoreStep(i,'race'))keys.set(`${e.instrument}:${e.note}`,e);
  let samples=0;
  for(const e of keys.values()){
    const data=renderInstrument(e.instrument,e.note,24000);
    samples+=data.length;
    assert.ok(data.length>100);
    assert.ok(Math.abs(data[0])<.0001);
    assert.ok(Math.abs(data.at(-1))<.003,'quiet end prevents clicks');
    let peak=0,power=0;
    for(const n of data){assert.ok(Number.isFinite(n));peak=Math.max(peak,Math.abs(n));power+=n*n;}
    assert.ok(peak>.005&&peak<1,`${e.instrument} peak ${peak}`);
    assert.ok(power>0);
    assert.deepEqual(data,renderInstrument(e.instrument,e.note,24000));
  }
  assert.ok(keys.size<65,'small finite bank');
  assert.ok(samples*4<8e6,'lean decoded bank at 24 kHz');
  assert.throws(()=>renderInstrument('download',60,24000),/Unknown instrument/);
});
