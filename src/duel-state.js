import { PLAN_SIZE, WINDOW_COUNT } from './rules.js';
export const phase = Object.freeze({lobby:0,active:1,reveal:2,finished:3,aborted:4});
const validCodes = new Set([0,5,6,9,10,13,14]);
export const ZERO_HANDLE = `0x${'0'.repeat(64)}`;
export const isHandle = value => typeof value==='string' && /^0x[0-9a-f]{64}$/i.test(value) && value!==ZERO_HANDLE;
export const raceKind = opponent => opponent===`0x${'0'.repeat(40)}`?'solo':'duel';
export const resumeKind = hint => hint==='solo'?'solo':'duel';
export function parseRaceId(source){
  if(typeof source!=='string'||!(/^[1-9]\d{0,77}$/.test(source)))throw new Error('Enter a positive race ID.');
  const id=BigInt(source);
  if(id>=1n<<256n)throw new Error('Race ID is too large.');
  return id;
}
export function canDo(race,seat,chainTime){
  if(seat!==0&&seat!==1)return [];
  if(raceKind(race.opponent)==='solo'&&(seat!==0||race.phase===phase.lobby))return [];
  if(race.phase===phase.reveal)return ['publish'];

  if(![phase.lobby,phase.active].includes(race.phase))return [];
  if(chainTime>=race.deadline)return ['abort'];
  if(race.phase===phase.lobby)return seat===1?['join']:[];
  return race.submitted&(1<<seat)?[]:['submit'];
}
function classify(leader,band){
  if(!Number.isInteger(leader)||!Number.isInteger(band)||leader<0||leader>2||!validCodes.has(leader+4*band))throw new Error('Invalid public classification.');
  return {leader:leader-1,band};
}
export function decodeHistory(race,events){
  const finished=race.phase===phase.finished;
  const count=finished?WINDOW_COUNT:race.phase===phase.lobby?0:race.sector;
  if(!Number.isInteger(count)||count<0||count>WINDOW_COUNT||(!finished&&count===WINDOW_COUNT)||(finished&&race.sector!==WINDOW_COUNT-1)||events.length!==count)throw new Error('Published standings are not yet available from this RPC.');
  const sorted=[...events].sort((a,b)=>a.sector-b.sector);
  const results=sorted.map(({sector,leader,gapBucket,finished:flag,tx},index)=>{
    if(sector!==index||flag!==(index===WINDOW_COUNT-1))throw new Error('Inconsistent window history.');
    const result={sector:(index+1)*PLAN_SIZE,span:PLAN_SIZE,...classify(leader,gapBucket)};
    if(typeof tx==='string'&&/^0x[0-9a-f]{64}$/i.test(tx))result.tx=tx;
    return result;
  });
  const last=results.at(-1);
  if(last&&race.phase!==phase.aborted&&(last.leader!==race.leader-1||last.band!==race.gapBucket))throw new Error('Standings changed during the read. Try syncing again.');
  return results;
}
export function resultCode(bytes){
  if(typeof bytes!=='string'||!/^0x[0-9a-f]{64}$/i.test(bytes))throw new Error('Unexpected public proof result encoding.');
  const n=BigInt(bytes);
  if(n>255n||!validCodes.has(Number(n)))throw new Error('Unexpected public proof result value.');
  return Number(n);
}
