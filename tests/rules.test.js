import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION, initialState, drive, settlePractice, resolvePracticeSector, validPlan, standing, raceFrame, verifiedFrame } from '../src/rules.js';

test('push and conserve trade sector time for private tyre and energy', () => {
  const start = initialState();
  assert.deepEqual(drive(start, ACTION.push, 0), { tyre: 39, energy: 32, total: 197 });
  assert.deepEqual(drive(start, ACTION.conserve, 0), { tyre: 60, energy: 84, total: 260 });
  assert.deepEqual(start, { tyre: 68, energy: 66, total: 0 });
});
test('low-energy push falls back to conserve, tyres saturate and pit replenishes', () => {
  const low = { tyre: 4, energy: 30, total: 200 };
  assert.deepEqual(drive(low, ACTION.push, 1), drive(low, ACTION.conserve, 1));
  assert.equal(drive(low, ACTION.conserve, 1).tyre, 0);
  assert.deepEqual(drive({ ...low, energy: 94 }, ACTION.pit, 1), { tyre: 100, energy: 100, total: 511 });
  assert.throws(() => drive(low, 3, 0), RangeError);
  assert.throws(() => drive(low, 0, 6), RangeError);
});
test('exact tie and coarse gap are unambiguous', () => {
  assert.deepEqual(standing([532,532]), { leader: -1, band: 0 });
  assert.deepEqual(standing([538,532]), { leader: 1, band: 1 });
  assert.deepEqual(standing([400,455]), { leader: 0, band: 2 });
  assert.deepEqual(standing([400,490]), { leader: 0, band: 3 });
});
test('two laps carry the reserves forward and punish holding Push', () => {
  const finish = (calls, profile) => calls.reduce((race, call) => settlePractice(race, call, profile), null);
  const mixed = [1,2,0,1,2,3];
  const firstLap = finish(mixed.slice(0,3),0);
  assert.deepEqual(firstLap.entrants[0],{tyre:92,energy:68,total:746});
  assert.deepEqual(settlePractice(firstLap,1,0).entrants[0],{tyre:63,energy:34,total:919});
  for(let profile=0;profile<3;profile++){
    const win=finish(mixed,profile), loss=finish(Array(6).fill(1),profile);
    assert.equal(win.sector,6);
    assert.equal(win.leader,[0,0,1][profile]);
    assert.equal(loss.leader,1);
    assert.equal(loss.entrants[0].total,1873);
    assert.throws(()=>settlePractice(win,1,profile),RangeError);
  }
  assert.ok(finish([1,2,0,1,0,1],0).entrants[0].total < finish([1,2,0,1,1,1],0).entrants[0].total);
});
test('confirmed race playback is deterministic and keeps its classified margin at the checkpoint', () => {
  const result = settlePractice(null,ACTION.push,1);
  const start = raceFrame(result,0), middle = raceFrame(result,.65), end = raceFrame(result,1);
  assert.deepEqual(start.progress,[0,0]);
  assert.ok(middle.progress[0]>middle.progress[1]);
  assert.ok(end.progress[0]>1/3&&end.progress[1]<1/3);
  assert.deepEqual(raceFrame(result,.65),middle);
});
test('online animation depends only on the confirmed coarse result', () => {
  const publicResult = { sector:2,leader:1,band:2 };
  assert.deepEqual(verifiedFrame(publicResult,.6,1), verifiedFrame({...publicResult,privateTyre:17,ownOrder:1},.6,1));
  const early = verifiedFrame(publicResult,.2,1).progress;
  const late = verifiedFrame(publicResult,.8,1).progress;
  assert.ok(early[0]>early[1] && late[1]>late[0]);
  assert.deepEqual(verifiedFrame(publicResult,1,1).progress,[2/3-.012,2/3+.012]);
});
test('Pressure Duel rewards an open line, denies a covered attack, and checks prior reserves',()=>{
  const full={tyre:68,energy:66,total:0}, low={...full,energy:17};
  const run=(rival,other=full,player=full)=>resolvePracticeSector([player,other],[ACTION.attack,rival],2);
  assert.deepEqual(run(ACTION.conserve).entrants[0],{tyre:39,energy:28,total:190});
  assert.deepEqual(run(ACTION.cover).entrants,[{tyre:39,energy:28,total:260},{tyre:53,energy:48,total:262}]);
  assert.equal(run(ACTION.cover).verb,'blocked');
  assert.equal(run(ACTION.cover,low).verb,'attack');
  assert.equal(run(ACTION.cover,full,low).verb,'fallback');
  assert.deepEqual(run(ACTION.attack).entrants[0],run(ACTION.attack).entrants[1]);
  const [reciprocal]=resolvePracticeSector([full,low],[ACTION.cover,ACTION.attack],2).entrants;
  assert.equal(reciprocal.energy,48,'an unused cover still spends energy');
});
test('plan drafts have exactly two valid calls in the right sectors',()=>{
  assert.equal(validPlan([0,2],0),true);
  assert.equal(validPlan([3,1],1),true);
  assert.equal(validPlan([2,4],2),true);
  for(const [plan,window] of [[[2],0],[[0,undefined],0],[[3,0],0],[[0,3],1],[[0,2],3],[[0,2,1],0],[[0,'2'],0]])assert.equal(validPlan(plan,window),false);
});
test('retired contingencies are invalid at every sector, including the final bend',()=>{
  const cars=[initialState(),initialState()];
  for(let w=0;w<3;w++){
    assert.equal(validPlan([5,0],w),false);
    assert.equal(validPlan([0,5],w),false);
    for(const sector of [w*2,w*2+1]){
      assert.deepEqual(resolvePracticeSector(cars,[5,0],sector).entrants,resolvePracticeSector(cars,[0,0],sector).entrants);
    }
  }
});
test('Practice spans the same 64 rival plans as the local contract reference',async()=>{
  const {default:{PLANS}}=await import('../chain/test/rival-profiles.cjs');
  const actual=Array.from({length:64},(_,i)=>{
    const rival=[];
    for(let sector=0,race=null;sector<6;sector++){
      race=settlePractice(race,ACTION.conserve,i);
      rival.push(race.calls[1]);
    }
    return rival.join('');
  });
  assert.equal(new Set(actual).size,64);
  assert.deepEqual(actual.sort(),PLANS.map(plan=>plan.join('')).sort());
});
test('a verified two-sector playback advances monotonically and never reads private fields',()=>{
  const a={sector:4,span:2,leader:1,band:3}, b={...a,calls:[3,4],ownEnergy:77};
  let prev=verifiedFrame(a,0,3).progress;
  assert.deepEqual(prev,[2/3+.018,2/3-.018]);
  for(let i=1;i<=200;i++){
    const time=i/200, next=verifiedFrame(a,time,3);
    assert.deepEqual(next,verifiedFrame(b,time,3));
    assert.ok(next.progress.every((p,seat)=>p>=prev[seat]));prev=next.progress;
  }
  assert.deepEqual(prev,[4/3-.018,4/3+.018]);
});
test('race playback carries a visible gap across checkpoints and ends with the classified winner ahead',()=>{
  const first={sector:2,span:2,leader:0,band:2}, next={sector:4,span:2,leader:1,band:1};
  const before=verifiedFrame(first,1,0), after=verifiedFrame(next,0,2);
  assert.deepEqual(before,after);
  assert.ok(after.progress[0]>after.progress[1]);
  const close=verifiedFrame(next,.60,2), finish=verifiedFrame(next,1,2);
  assert.ok(Math.abs(close.progress[0]-close.progress[1])<.009);
  assert.ok(finish.progress[1]>finish.progress[0]);
  assert.deepEqual(finish.speed,[0,0]);
});
test('only practice illustrates a known pit call or funded Attack entering a new lane',()=>{
  const result={sector:3,leader:1,band:1,calls:[ACTION.attack,ACTION.pit],verb:'blocked'};
  const face=verifiedFrame(result,.65,0), example=raceFrame(result,.65,0);
  assert.notDeepEqual(example.lane,face.lane);
  assert.deepEqual(example.progress,face.progress);
  assert.deepEqual(raceFrame(result,0,0),verifiedFrame(result,0,0));
  assert.deepEqual(raceFrame(result,1,0),verifiedFrame(result,1,0));
});
