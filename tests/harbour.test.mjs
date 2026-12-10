import test from 'node:test';
import assert from 'node:assert/strict';
import { createChallenge, settleChallenge, challengeOutcome, readHistory, appendHistory, saveHistory, HISTORY_KEY, HISTORY_LIMIT } from '../src/harbour.js';

test('Lighthouse defence needs an affordable Cover to hold the lead',()=>{
  const run=createChallenge('defence');
  assert.equal(run.startSector,5);
  assert.equal(run.entrants[0].energy,24);
  const win=play('defence',[4]);
  assert.equal(challengeOutcome('defence',win),true);
  assert.equal(win.verb,'cover');
  for(const call of [0,1,2,3])assert.equal(challengeOutcome('defence',play('defence',[call])),false);
  assert.equal(challengeOutcome('defence',undefined),false);
  run.entrants[0].tyre=0;
  assert.equal(createChallenge('defence').entrants[0].tyre,70);
});

const play=(id,calls)=>calls.reduce((previous,call)=>settleChallenge(previous,call,id),undefined);
test('Tyre undercut is three real final-lap calls: fresh tyres win, staying out loses',()=>{
  const run=createChallenge('undercut');
  assert.equal(run.startSector,3);
  assert.deepEqual(run.entrants[0],{tyre:20,energy:40,total:0});
  const win=play('undercut',[2,0,3]);
  assert.equal(win.sector,6);
  assert.equal(win.leader,0);
  assert.equal(challengeOutcome('undercut',win),true);
  assert.equal(challengeOutcome('undercut',play('undercut',[0,0,0])),false);
  assert.deepEqual(play('undercut',[2,0,3]),win);
  assert.throws(()=>settleChallenge(win,0,'undercut'),RangeError);
  assert.throws(()=>settleChallenge(undefined,3,'undercut'),RangeError);
  assert.throws(()=>createChallenge('unknown'),RangeError);
});

const empty={version:1,races:[],cleared:[]};
const race={challenge:null,outcome:'won',at:100,calls:[1,2,0,1,2,3]};
const storage=raw=>({raw,getItem(key){assert.equal(key,HISTORY_KEY);return this.raw;},setItem(key,value){assert.equal(key,HISTORY_KEY);this.raw=value;}});
test('local history round-trips only bounded, versioned non-sensitive summaries',()=>{
  let data=readHistory(storage(null));
  for(let i=0;i<20;i++)data=appendHistory(data,{...race,at:i,wallet:'must not persist'});
  assert.equal(data.races.length,HISTORY_LIMIT);
  assert.equal(data.races[0].at,19);
  const saved=storage(null);
  assert.equal(saveHistory(data,saved),true);
  assert.deepEqual(readHistory(saved),data);
  assert.equal(saved.raw.includes('wallet'),false);
  assert.equal(JSON.parse(saved.raw).version,1);
});
test('clears survive the recent-history bound without gating races',()=>{
  let data=appendHistory(empty,{challenge:'defence',outcome:'won',at:1,calls:[4]});
  data=appendHistory(data,{challenge:'undercut',outcome:'lost',at:2,calls:[0,0,0]});
  assert.deepEqual(data.cleared,['defence']);
  data=appendHistory(data,{challenge:'undercut',outcome:'won',at:3,calls:[2,0,3]});
  for(let i=0;i<12;i++)data=appendHistory(data,race);
  assert.deepEqual(data.cleared,['undercut','defence']);
  assert.equal(data.races.length,HISTORY_LIMIT);
  assert.deepEqual(empty,{version:1,races:[],cleared:[]});
});
test('malformed, future, huge and unavailable storage fail harmlessly',()=>{
  for(const raw of ['{','null','[]',JSON.stringify({...empty,version:2}),'x'.repeat(20000)])assert.deepEqual(readHistory(storage(raw)),empty);
  const malformed=storage(JSON.stringify({version:1,cleared:['unknown','defence','defence'],races:[race,{...race,calls:[4]}, {...race,at:-1},{...race,outcome:'<img>'},{...race,challenge:'unknown'}, {...race,calls:[1,2,0,1,2,99]}]}));
  assert.deepEqual(readHistory(malformed),{version:1,races:[race],cleared:['defence']});
  const denied={getItem(){throw Error('denied');},setItem(){throw Error('quota');}};
  assert.deepEqual(readHistory(denied),empty);
  assert.equal(saveHistory(empty,denied),false);
  assert.equal(saveHistory(empty,{setItem(){},getItem(){return null;}}),false);
  assert.deepEqual(appendHistory(empty,{...race,calls:[]}),empty);
  assert.equal(saveHistory(empty,storage(null)),true);
});
