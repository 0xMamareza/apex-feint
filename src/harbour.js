import { ACTION, CALL_COUNT, validCall, resolvePracticeSector } from './rules.js';

export const CHALLENGES = Object.freeze([
  Object.freeze({id:'undercut',title:'Tyre undercut',startSector:3,calls:3,
    description:'Three calls. Start the final lap on worn tyres and beat Sable to the flag.',
    entrants:[{tyre:20,energy:40,total:0},{tyre:45,energy:65,total:0}],rival:[ACTION.conserve,ACTION.pit,ACTION.attack],
    briefs:['Worn tyres cost pace. A pit trades time now for a stronger final lap. Sable pits next sector.','Sable pits here. Build charge or spend it before the final bend.','Sable commits to Attack. Cover denies its bonus; an open-line Attack is quick.'],
    success:'Fresh tyres paid back the pit stop. You took the flag.',failure:'The pit window matters: try fresh tyres early, then manage charge for the final bend.'}),
  Object.freeze({id:'defence',title:'Lighthouse defence',startSector:5,calls:1,
    description:'One call. Protect a narrow lead with only 24 energy. Sable is attacking.',
    entrants:[{tyre:70,energy:24,total:0},{tyre:70,energy:50,total:20}],rival:[ACTION.attack],
    briefs:['You lead, but 24 energy cannot fund Push or Attack. Sable attacks. Cover costs 18 and denies the bonus.'],
    success:'Cover denied the attack bonus. You held the lead with charge to spare.',failure:'Push and Attack need more charge than you have. Try Cover: it costs 18 and shuts down the attack bonus.'}),
]);
function challengeById(id){
  const challenge=CHALLENGES.find(item=>item.id===id);
  if(!challenge)throw new RangeError('Unknown Harbour challenge');
  return challenge;
}
export function createChallenge(id){
  const challenge=challengeById(id);
  return {mode:'practice',seat:0,results:[],challenge:id,startSector:challenge.startSector,entrants:challenge.entrants.map(car=>({...car}))};
}
export function settleChallenge(previous,order,id){
  const challenge=challengeById(id),sector=previous?.sector??challenge.startSector;
  if(!validCall(order,sector)||sector<challenge.startSector||sector>=CALL_COUNT)throw new RangeError('Bad challenge call');
  return resolvePracticeSector(previous?.entrants??challenge.entrants,[order,challenge.rival[sector-challenge.startSector]],sector);
}
export const HISTORY_KEY='apex-feint.harbour.v1', HISTORY_LIMIT=8;
const emptyHistory=()=>({version:1,races:[],cleared:[]});
function cleanRace(value){
  if(!value||!['won','lost','tie'].includes(value.outcome)||!Number.isSafeInteger(value.at)||value.at<0||value.at>8640000000000000)return null;
  const challenge=value.challenge===null?null:CHALLENGES.find(item=>item.id===value.challenge);
  if(value.challenge!==null&&!challenge)return null;
  const start=challenge?.startSector??0;
  if(!Array.isArray(value.calls)||value.calls.length!==CALL_COUNT-start||!value.calls.every((call,i)=>validCall(call,start+i)))return null;
  return {challenge:challenge?.id??null,outcome:value.outcome,at:value.at,calls:[...value.calls]};
}
function cleanHistory(value){
  if(value?.version!==1||!Array.isArray(value.races)||!Array.isArray(value.cleared))return emptyHistory();
  return {version:1,races:value.races.slice(0,HISTORY_LIMIT).map(cleanRace).filter(Boolean),cleared:CHALLENGES.filter(item=>value.cleared.includes(item.id)).map(item=>item.id)};
}
export function readHistory(storage){
  try{
    const raw=(storage??globalThis.localStorage)?.getItem(HISTORY_KEY);
    return typeof raw==='string'&&raw.length<=16000?cleanHistory(JSON.parse(raw)):emptyHistory();
  }catch{return emptyHistory();}
}
export function appendHistory(history,value){
  const data=cleanHistory(history),race=cleanRace(value);
  if(!race)return data;
  data.races=[race,...data.races].slice(0,HISTORY_LIMIT);
  if(race.challenge&&race.outcome==='won')data.cleared=CHALLENGES.filter(item=>item.id===race.challenge||data.cleared.includes(item.id)).map(item=>item.id);
  return data;
}
export function saveHistory(history,storage){
  try{
    const source=storage??globalThis.localStorage,raw=JSON.stringify(cleanHistory(history));
    source.setItem(HISTORY_KEY,raw);return source.getItem(HISTORY_KEY)===raw;
  }
  catch{return false;}
}

export function challengeOutcome(id,result){
  challengeById(id);
  return result?.sector===CALL_COUNT&&result.leader===0;
}
