import test from 'node:test';
import assert from 'node:assert/strict';
import { canDo, decodeHistory, parseRaceId, phase, resultCode, raceKind, resumeKind } from '../src/duel-state.js';

test('race locator uses bounded positive uint256 IDs',()=>{
  assert.equal(parseRaceId('42'),42n);
  for(const s of ['0','00','1e2','-1','1.2','', '9'.repeat(78)]) assert.throws(()=>parseRaceId(s));
});
test('only the expected wallet can act and only after required phase transitions',()=>{
  const race={phase:phase.active,submitted:0,deadline:121};
  assert.deepEqual(canDo(race,2,100),[]);
  assert.deepEqual(canDo(race,0,100),['submit']);
  assert.deepEqual(canDo({...race,submitted:1},0,100),[]);
  assert.deepEqual(canDo({...race,submitted:1},0,121),['abort']);
  assert.deepEqual(canDo({...race,submitted:2},0,100),['submit']);
  assert.deepEqual(canDo({...race,phase:phase.reveal},1,130),['publish']);
  assert.deepEqual(canDo({...race,phase:phase.lobby},1,100),['join']);
  assert.deepEqual(canDo({...race,phase:phase.aborted},0,100),[]);
});
test('history refuses duplicates, intermediate results and conflicting or missing published windows',()=>{
  const ev=(sector,leader=1,gapBucket=1,finished=false)=>({sector,leader,gapBucket,finished});
  const race={phase:phase.finished,sector:2,leader:2,gapBucket:3};
  const great=[ev(2,2,3,true),ev(0),ev(1,0,0)];
  assert.deepEqual(decodeHistory(race,great).map(({sector,span,leader,band})=>[sector,span,leader,band]),[[2,2,0,1],[4,2,-1,0],[6,2,1,3]]);
  assert.equal(decodeHistory({...race,phase:phase.reveal,sector:1,leader:1,gapBucket:1},[ev(0)]).length,1);
  for(const a of [[...great,ev(0)],great.slice(1),[ev(0),ev(1,1,1,true),ev(2,2,3,true)],[ev(0),ev(1),ev(2,2,3,false)]]) assert.throws(()=>decodeHistory(race,a));
});
test('public proof cleartext must encode one canonical valid result',()=>{
  assert.equal(resultCode('0x'+'0'.repeat(62)+'0e'),14);
  for(const s of ['0x0e','0x'+'0'.repeat(62)+'04','0x'+'0'.repeat(62)+'0e00','0x'+'0'.repeat(62)+'02']) assert.throws(()=>resultCode(s));
});
test('only the zero-address seat on chain denotes solo; invite URL hints never override it',()=>{
  const solo={opponent:'0x'+'0'.repeat(40),phase:phase.active,submitted:0,deadline:121};
  assert.equal(raceKind(solo.opponent),'solo');
  assert.equal(raceKind('0x'+'1'.repeat(40)),'duel');
  assert.equal(resumeKind('solo'),'solo');
  assert.equal(resumeKind('duel'),'duel');
  assert.equal(resumeKind(null),'duel');
  assert.equal(resumeKind('anything-else'),'duel');
  assert.deepEqual(canDo(solo,0,100),['submit']);
  for(const kind of [phase.active,phase.lobby,phase.reveal])assert.deepEqual(canDo({...solo,phase:kind},1,100),[]);
  assert.deepEqual(canDo({...solo,phase:phase.reveal},0,130),['publish']);
  assert.deepEqual(canDo(solo,0,121),['abort']);
});
test('public race history can carry links to the authenticated publication receipts',()=>{
  const tx='0x'+'a'.repeat(64), race={phase:phase.active,sector:1,leader:1,gapBucket:1};
  const published={sector:0,leader:1,gapBucket:1,finished:false,tx};
  assert.equal(decodeHistory(race,[published])[0].tx,tx);
  assert.equal(decodeHistory(race,[{...published,tx:'javascript:'}])[0].tx,undefined);
});