import './style.css';
import './harbour.css';
import { CHALLENGES, HISTORY_LIMIT, createChallenge, settleChallenge, challengeOutcome, readHistory, appendHistory, saveHistory } from './harbour.js';
import { ACTION, SECTORS, LAPS, CALL_COUNT, PLAN_SIZE, WINDOW_COUNT, RECHARGE, PUSH_COST, ATTACK_COST, COVER_COST, pressureZone, validPlan, initialState, settlePractice, standing, raceFrame, verifiedFrame, checkpointFrame, signedBand } from './rules.js';
import { phase, parseRaceId, resumeKind } from './duel-state.js';
import { raceAudio } from './audio.js';
import { readGarageLook } from './scene/garage-state.js';

const $ = id => document.getElementById(id);
const buttons = selector => [...document.querySelectorAll(selector)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const calls = buttons('[data-call]'), cameras = buttons('[data-camera]'), slots=buttons('[data-slot]'), checkpoints=buttons('#stint-strip li');
const team = ['VEGA','SABLE'], car = ['07','21'], orderNames = ['Conserve','Push','Pit','Attack','Cover'];
const bandText = ['EVEN','CLOSE','CLEAR','WIDE'];
const stay = result => result?checkpointFrame(result.sector,signedBand(result)):checkpointFrame();
const soundSettings=$('sound-settings');
const audio = raceAudio($('sound-music'),$('sound-effects'));
$('sound').onclick=()=>soundSettings.showModal();
audio.setPhase('exhibition');
let scene, mapPoint, currentFrame=stay(), match, order, raf, generation=0, practiceProfile=0, camera='control';
let lobbySession, lobbyGeneration=0, directedShot='control';
let garage, playerLook=readGarageLook();
let localHistory=readHistory(), historySaved=true;
const currentChallenge=()=>CHALLENGES.find(item=>item.id===match?.challenge);
const practiceConditions=$('conditions');
const noop = {setMode(){},setCamera(){},setFrame(){}};
scene=noop;

function applyPresentation(){
  const local=!match||match.mode==='practice';
  scene.setConditions?.(local?practiceConditions.value:'clear-night');
  scene.setPlayerLook?.(playerLook,local);
}
function venueEvent(type){scene.setEvent?.({type,confirmed:true});}

function paintFrame(frame){
  currentFrame=frame;
  scene.setFrame(frame);
  audio.setMotion(frame);
  if (!mapPoint) return;
  for(const [index,id] of ['map-one','map-two'].entries()){
    const [x,y]=mapPoint(frame.progress[index]);
    const same=Math.abs(frame.progress[0]-frame.progress[1])<.001;
    $(id).setAttribute('cx',x+(same?(index===0?-3:3):0)); $(id).setAttribute('cy',y);
  }
}
function changeCamera(next){
  camera=next;
  cameras.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.camera===next)));
  applyRaceCamera();
}
function applyRaceCamera(){scene.setCamera(camera==='director'?(reduced?'control':directedShot):camera);}
function setShot(next){if(directedShot!==next){directedShot=next;if(camera==='director')applyRaceCamera();}}
const sceneLoaders = import.meta.glob('./scene/{scene,track}.js');
const loadScene = async () => {
  try {
    const sceneModule=sceneLoaders['./scene/scene.js'];
    if (!sceneModule) return;
    const [{createRaceScene}] = await Promise.all([sceneModule(),sceneLoaders['./scene/track.js']().then(({MAP_PATH,mapPoint:point})=>{
      mapPoint=point;
      for (const id of ['map-base','map-line']) $(id).setAttribute('d',MAP_PATH);
      paintFrame(currentFrame);
    })]);
    scene=createRaceScene($('track-canvas'),{reducedMotion:reduced});
    scene.setMode(match?'race':'exhibition');
    applyPresentation();
    const confirmed=match?.results.at(-1);
    if(confirmed)venueEvent(confirmed.sector===CALL_COUNT?'finish':'sector');
    if(match){applyRaceCamera();scene.setSeat(match.seat);paintFrame(currentFrame);}else scene.setCamera('auto');
  } catch (error) {
    console.warn('Race renderer unavailable:',error);
    document.querySelector('.feed').hidden=true;
    document.querySelector('.camera').hidden=true;
    const notice=document.createElement('span'); notice.className='render-warning';
    notice.textContent='3D unavailable · strategy controls are still playable'; $('app').append(notice);
  }
};
function tower(confirmed,scenarioStart=false){
  if(confirmed&&!scenarioStart)venueEvent(confirmed.sector===CALL_COUNT?'finish':'sector');
  const leader=confirmed?.leader??-1;
  const seats=leader===1?[1,0]:[0,1];
  const text=(seat)=>!confirmed?'GRID':leader<0?'EVEN':seat===leader?'LEAD':bandText[confirmed.band]??'TRAIL';
  $('standings').replaceChildren(...seats.map((seat,index)=>{
    const row=document.createElement('div'); row.className='entrant';
    row.innerHTML=`<em>${confirmed&&leader>=0?index+1:'–'}</em><em class="seat${seat}">${car[seat]}</em><b class="seat${seat}">${team[seat]}</b><small>${text(seat)}</small>`;
    return row;
  }));
  $('tower-foot').textContent=scenarioStart?'Authored scenario · final lap':confirmed?`Confirmed · sector ${confirmed.sector} of ${CALL_COUNT}`:'Grid · no sector recorded';
  checkpoints.forEach((b,i)=>b.classList.toggle('confirmed',i>=(match?.startSector??0)&&i<(confirmed?.sector??0)));
}
function telemetry(value, locked=false){
  for(const [id,key] of [['tyre','tyre'],['energy','energy']]){
    const n=value?.[key], available=Number.isInteger(n)&&n>=0&&n<=100;
    $(id).textContent=available?`${n}%`:locked?'Locked':'—'; $(id+'-meter').value=available?n:0;
    $(id+'-meter').hidden=!available; $(id+'-meter').textContent=available?`${n}%`:'Unavailable';
  }
}
function status(text){ $('status').textContent=text; }
function setPhase(title, message){$('phase-title').textContent=title;status(message);}
function lockControls(canCall){
  $('controls').hidden=!canCall;
  for(const b of calls) b.disabled=!canCall;
  $('lock').disabled=!canCall||!canLock();
}
const canLock=()=>match?.mode==='duel'?match.planReady():order!==undefined;
function select(value){
  order=value;
  calls.forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.call)===value)));
  $('lock').disabled=!canLock()||$('controls').hidden;
}
function cancelPlayback(){generation++; cancelAnimationFrame(raf);setShot('control');audio.setPhase('grid');}
function closeModal(){if($('modal').open)$('modal').close();}
function showModal(markup){ $('modal-body').innerHTML=markup; if(!$('modal').open)$('modal').showModal(); }
function home(){
  cancelPlayback(); match?.dispose?.(); match=null; order=undefined; closeModal();
  $('app').dataset.screen='home'; $('landing').hidden=false; $('race').hidden=true;
  scene.setMode('exhibition'); scene.setCamera('auto'); audio.setPhase('exhibition');
  applyPresentation(); venueEvent('reset');
}
function openRace(partial){
  cancelPlayback(); match?.dispose?.(); match=partial; closeModal();
  $('race-feedback').textContent='';
  $('app').dataset.screen='race'; $('landing').hidden=true; $('race').hidden=false;
  $('result').hidden=true; $('exit-replay').hidden=true; $('online-actions').hidden=true; $('telemetry-unlock').hidden=true;
  $('mode').textContent=match.challenge?'CHALLENGE':match.mode==='practice'?'PRACTICE':match.kind==='solo'?'SOLO':'DUEL';
  $('plan-slots').hidden=match.mode!=='duel';
  $('lock-label').textContent=match.mode==='duel'?'Seal plan':'Lock call';
  scene.setMode('race'); scene.setSeat?.(match.seat); changeCamera('control'); paintFrame(stay());
  applyPresentation(); venueEvent('reset');
  tower(null); select(undefined); telemetry(match.mode==='practice'?(match.entrants?.[0]??initialState()):null);
  if(match.challenge){
    match.startCheckpoint={sector:match.startSector,entrants:match.entrants,...standing(match.entrants.map(car=>car.total))};
    tower(match.startCheckpoint,true);paintFrame(stay(match.startCheckpoint));
  }
}
function setSector(zero){
  const index=Math.min(CALL_COUNT-1,Math.max(0,zero)), leg=index%SECTORS.length, lap=Math.floor(index/SECTORS.length)+1;
  $('sector-name').textContent=SECTORS[leg]; $('sector-count').textContent=`L${lap}/${LAPS} · S${leg+1}`;
  $('recharge').textContent=`+${RECHARGE[leg]} energy`;
  $('push-effect').textContent=index===CALL_COUNT-1?'Final boost · −34 energy':'−34 energy';
  $('command').classList.toggle('at-pressure',pressureZone(index));
  calls.forEach(b=>{if(Number(b.dataset.call)>ACTION.pit)b.hidden=!pressureZone(index);});
  checkpoints.forEach((b,i)=>{if(i===index)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});
}
function practiceBrief(completed, energy){
  if(pressureZone(completed))return 'Attack is fast on an open line. Cover shuts down the Attack bonus.';
  if(energy<PUSH_COST)return `Push needs ${PUSH_COST} energy. Below that, your car conserves instead.`;
  if(completed===SECTORS.length)return 'Final lap. Your tyres, energy, and time carry over.';
  if(completed%SECTORS.length===1)return 'Breakwater recovers the most energy if you conserve.';
  return completed===0?'Push for pace, Conserve for charge, or Pit for fresh tyres. Choose one, then lock it.':'Check your tyres before committing to the next sector.';
}
function ready(){
  const completed=latest()?.sector??match.startSector??0,challenge=currentChallenge();
  setSector(completed); select(undefined); lockControls(true);
  setPhase(challenge?`CHALLENGE ${match.results.length+1}/${challenge.calls} · ${challenge.title}`:`CALL ${completed+1}/${CALL_COUNT} · YOUR CALL`,challenge?challenge.briefs[completed-challenge.startSector]:practiceBrief(completed,latest()?.entrants[0].energy??initialState().energy));
}
function playFrame(result, previous, mode, onEnd){
  const ticket=++generation;
  const confirmedOnly=mode!=='practice';
  const present=confirmedOnly?verifiedFrame:raceFrame;
  const past=previous?signedBand(previous):0;
  const leadChange=previous?.leader>=0&&result.leader>=0&&previous.leader!==result.leader;
  if(reduced){paintFrame(present(result,1,past));if(leadChange)audio.cue('crowd');raf=requestAnimationFrame(()=>{if(ticket===generation)onEnd();});return;}
  audio.setPhase('race');
  const marquee=leadChange||result.sector===CALL_COUNT||(mode==='practice'&&pressureZone(result.sector-1));
  let beatPlayed=false, brakePlayed=false;
  setShot('chase');
  const duration=result.span===PLAN_SIZE?5500:3300;
  const start=performance.now();
  const step = now => {
    if(ticket!==generation)return;
    const p=Math.min(1,(now-start)/duration);
    paintFrame(present(result,Math.max(0,p),past));
    if(p>=.55&&!beatPlayed){beatPlayed=true;if(marquee)setShot('trackside');if(leadChange)audio.cue('crowd');}
    if(p>=.78&&p<1&&!brakePlayed){brakePlayed=true;audio.cue('brake');}
    if(p<1)raf=requestAnimationFrame(step);else {setShot('control');audio.setPhase('grid');onEnd();}
  };
  paintFrame(present(result,0,past)); raf=requestAnimationFrame(step);
}
function latest(){return match.results.at(-1);}
function showFinish(announce=false){
  if(match.challenge){showChallengeFinish(announce);return;}
  const result=latest(), isPractice=match.mode==='practice';
  if(isPractice)recordLocalResult();
  $('race-feedback').textContent='';
  audio.setPhase('finish');
  if(announce)audio.cue(result.leader<0?'tie':result.leader===match.seat?'win':'loss');
  const title=result.leader<0?'Dead heat':result.leader===match.seat?'Race won':'Race lost';
  const label=isPractice?'PRACTICE CLASSIFICATION':'PROOF-VERIFIED CLASSIFICATION';
  $('result').innerHTML=`<div class="meta">CHEQUERED FLAG / ${label}</div><h2 tabindex="-1">${title}</h2><p class="finish-margin"></p><p class="debrief" hidden></p><div class="hero-actions"><button class="primary" id="again">${isPractice?'Race again':'Back to paddock'}</button><button class="secondary" id="watch">Watch replay</button></div>`;
  $('result').querySelector('p').textContent=result.leader<0?'Both cars finished level.':`${team[result.leader]} takes the flag · ${bandText[result.band].toLowerCase()} margin.`;
  if(isPractice){
    const moves=match.results.map((step,i)=>{
      const gap=r=>r?r.entrants[1].total-r.entrants[0].total:0;
      return {step,change:gap(step)-gap(match.results[i-1])};
    });
    const turning=moves.reduce((best,next)=>Math.abs(next.change)>Math.abs(best.change)?next:best);
    const {step,change}=turning;
    const debrief=$('result').querySelector('.debrief');
    if(change){
      const sector=(step.sector-1)%SECTORS.length, lap=Math.ceil(step.sector/SECTORS.length);
      const action=orderNames[step.calls[0]];
      debrief.textContent=`Biggest swing · Lap ${lap}, ${SECTORS[sector]}: ${action}${step.fallback?' ran as Conserve':''}. You ${change>0?'gained time on':'lost time to'} the rival.`;
      debrief.hidden=false;
    }

  }
  if(!isPractice){
    telemetry(null);$('telemetry-unlock').hidden=true;
    const receipts=document.createElement('nav');receipts.className='proof-links';receipts.setAttribute('aria-label','Verified race checkpoints');
    match.results.forEach((checkpoint,index)=>{if(!checkpoint.tx)return;const a=document.createElement('a');a.textContent=`Window ${index+1} receipt ↗`;a.href=`https://sepolia.etherscan.io/tx/${checkpoint.tx}`;a.target='_blank';a.rel='noopener noreferrer';receipts.append(a);});
    if(receipts.childElementCount)$('result').append(receipts);
  }
  if(isPractice)addNotebookButton();
  $('watch').onclick=watchReplay; $('again').onclick=isPractice?startPractice:home;
  $('result').hidden=false; $('result').querySelector('h2').focus({preventScroll:true});
  $('exit-replay').hidden=true; lockControls(false); $('online-actions').hidden=true;
  setSector(result.sector-1);
  setPhase('RACE COMPLETE',isPractice?'Practice result · local only.':'Standings have been verified by the race contract.');
  tower(result); paintFrame(stay(result));
}
function watchReplay(){
  $('result').hidden=true; $('exit-replay').hidden=false; lockControls(false);
  venueEvent('reset');
  changeCamera(reduced?'control':'director');
  const active=match;
  const step=i=>{
    if(match!==active)return;
    const result=active.results[i];
    if(!result){
      const finish=latest();
      setSector(finish.sector-1);
      tower(finish);
      setPhase('REPLAY COMPLETE','Exit replay to return to the classification.');
      return;
    }
    setSector(result.sector-(result.span??1)); setPhase(`REPLAY · ${active.mode==='duel'?'WINDOW':'CALL'} ${i+1}/${active.mode==='duel'?WINDOW_COUNT:active.challenge?active.results.length:CALL_COUNT}`,'Confirmed classification · illustrative race footage.');
    const previous=active.results[i-1]??active.startCheckpoint;
    tower(previous,i===0&&!!active.challenge); playFrame(result,previous,active.mode,()=>step(i+1));
  };
  step(0); $('exit-replay').focus();
}
function startPractice(){
  openRace({mode:'practice',seat:0,results:[],profile:practiceProfile++}); ready(); $('sector-name').tabIndex=-1; $('sector-name').focus();
  if(practiceConditions.value.startsWith('wet'))audio.cue('rain');
  if(practiceConditions.value.startsWith('snow'))audio.cue('wind');
}
function practiceCall(){
  const active=match, previous=latest()??active.startCheckpoint, result=active.challenge?settleChallenge(previous,order,active.challenge):settlePractice(previous,order,active.profile);
  $('race-feedback').textContent='';
  const detail={blocked:'The rival covered. Your attack cost charge without earning the pace bonus.',attack:'Open line. The attack gained pace.',cover:'Cover engaged. You paid charge to deny an attack bonus.'};
  const message=result.fallback?'Not enough energy for that call. Your car is conserving.':detail[result.verb]??`${orderNames[order]} called · watch the sector unfold.`;
  lockControls(false); setPhase(active.challenge?`CHALLENGE ${active.results.length+1}/${currentChallenge().calls} · ON TRACK`:`CALL ${result.sector}/${CALL_COUNT} · ON TRACK`,message);
  audio.cue(result.verb==='pit'?'pit':result.verb==='push'||result.verb==='attack'?'boost':'lock');
  active.results.push(result);
  playFrame(result,previous,'practice',()=>{
    if(match!==active)return;
    telemetry(result.entrants[0]); tower(result);
    if(result.sector===CALL_COUNT){showFinish(true);return;}
    const before=previous?.entrants[0]??active.entrants?.[0]??initialState(),after=result.entrants[0];
    const recovered=after.energy-before.energy;
    const worn=after.tyre<35&&before.tyre>=35;
    audio.cue(result.sector===SECTORS.length?'lap':worn?'wear':recovered>0&&result.verb!=='pit'?'recovery':'sector');
    const feedback=result.fallback?'Low charge · Conserve used instead.':
      result.verb==='blocked'?'Attack covered · Charge spent without the bonus.':
      result.verb==='pit'?'Pit complete · Fresh tyres fitted.':
      worn?'Tyres worn · Expect less pace until you pit.':
      result.verb==='attack'?'Attack landed · Open line.':
      result.verb==='cover'?'Cover used · Charge spent on defence.':
      result.verb==='push'?`Push complete · ${PUSH_COST} energy spent.`:
      recovered>0?`Charge recovered · +${recovered} energy.`:'';
    ready();$('race-feedback').textContent=feedback;$('sector-name').focus({preventScroll:true});
  });
}


function recordLocalResult(){
  if(match.recorded)return;
  const result=latest();
  localHistory=appendHistory(localHistory,{challenge:match.challenge??null,outcome:result.leader<0?'tie':result.leader===0?'won':'lost',at:Date.now(),calls:match.results.map(step=>step.calls[0])});
  historySaved=saveHistory(localHistory);match.recorded=true;
}
function addNotebookButton(){
  const button=document.createElement('button');button.className='secondary';button.textContent='Race notebook';button.onclick=showNotebook;
  $('result').querySelector('.hero-actions').append(button);
}
function showChallengeFinish(announce){
  const challenge=currentChallenge(),result=latest(),cleared=challengeOutcome(challenge.id,result);
  recordLocalResult();
  $('race-feedback').textContent='';audio.setPhase('finish');
  if(announce)audio.cue(cleared?'win':'loss');
  $('result').innerHTML=`<div class="meta">HARBOUR CHALLENGE / LOCAL ONLY</div><h2 class="challenge-title" tabindex="-1">${cleared?'Challenge cleared':'Try another call'}</h2><p class="finish-margin">${challenge.title}</p><p class="debrief">${cleared?challenge.success:challenge.failure}</p>${localHistory.cleared.length===CHALLENGES.length?'<p class="harbour-badge">Harbour strategist</p>':''}<div class="hero-actions"><button class="primary" id="again">Retry challenge</button><button class="secondary" id="watch">Watch replay</button></div>`;
  addNotebookButton();
  $('again').onclick=()=>startHarbourChallenge(challenge.id);$('watch').onclick=watchReplay;
  $('result').hidden=false;$('result').querySelector('h2').focus({preventScroll:true});
  $('exit-replay').hidden=true;lockControls(false);$('online-actions').hidden=true;
  setPhase('CHALLENGE COMPLETE',historySaved?'Local result · no effect on race performance.':'Local result · storage unavailable; notebook lasts this session only.');
  tower(result);paintFrame(stay(result));
}
function startHarbourChallenge(id){
  openRace(createChallenge(id));ready();$('sector-name').tabIndex=-1;$('sector-name').focus();
}
function showNotebook(){
  showModal(`<div class="micro">DEBRIEF / LOCAL ONLY</div><h2 id="modal-title" tabindex="-1">Race notebook</h2><section class="harbour-challenges" aria-labelledby="challenges-title"><h3 id="challenges-title">Harbour Challenges</h3><p>Short, authored decisions using Practice rules. Always optional; retry freely.</p>${CHALLENGES.map(challenge=>`<article><div class="challenge-heading"><h4>${challenge.title}</h4><span data-challenge-status="${localHistory.cleared.includes(challenge.id)?'cleared':'open'}">${localHistory.cleared.includes(challenge.id)?'Cleared':`${challenge.calls} call${challenge.calls===1?'':'s'}`}</span></div><p>${challenge.description}</p><button class="secondary" data-challenge="${challenge.id}">Start ${challenge.title}</button></article>`).join('')}<p class="harbour-milestone">${localHistory.cleared.length===CHALLENGES.length?'<b class="harbour-badge">Harbour strategist</b> · both challenges cleared.':`${localHistory.cleared.length}/${CHALLENGES.length} cleared · earn the Harbour strategist notebook badge.`} Cosmetic only. Nothing here locks Practice or Garage.</p></section><section class="local-history" aria-labelledby="history-title"><h3 id="history-title">Recent local races</h3><p>Last ${HISTORY_LIMIT} finishes · Practice and challenges only. No wallet data.</p><ol id="local-races"></ol><p id="history-empty" ${localHistory.races.length?'hidden':''}>No local races yet.</p><p id="history-storage" role="status">${historySaved?'Saved on this device only.':'Storage unavailable; this notebook lasts this session only.'}</p><button class="utility" id="clear-history" ${localHistory.races.length||localHistory.cleared.length?'':'disabled'}>Clear local record</button><small>Removes recent races and challenge clear marks, not your Garage look.</small></section>`);
  for(const button of buttons('[data-challenge]'))button.onclick=()=>startHarbourChallenge(button.dataset.challenge);
  $('local-races').replaceChildren(...localHistory.races.map(race=>{
    const item=document.createElement('li'),heading=document.createElement('b'),details=document.createElement('span'),when=document.createElement('time');
    const challenge=CHALLENGES.find(value=>value.id===race.challenge);
    heading.textContent=`${challenge?.title??'Practice'} · ${race.outcome==='tie'?'Dead heat':challenge?(race.outcome==='won'?'Cleared':'Not cleared'):(race.outcome==='won'?'Won':'Lost')}`;
    details.textContent=race.calls.map(call=>orderNames[call]).join(' · ');
    const date=new Date(race.at);when.dateTime=date.toISOString();when.textContent=date.toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
    item.append(heading,details,when);return item;
  }));
  $('clear-history').onclick=()=>{
    localHistory={version:1,races:[],cleared:[]};historySaved=saveHistory(localHistory);showNotebook();
    $('history-storage').textContent=historySaved?'Local record cleared. Garage look unchanged.':'Record cleared for this session; browser storage is unavailable.';
  };
  $('modal-title').focus({preventScroll:true});
}

$('home').onclick=home;
$('practice').onclick=startPractice;
$('notebook').onclick=showNotebook;
practiceConditions.onchange=applyPresentation;
$('garage').onclick=async()=>{
  try{
    const {mountGarage}=await import('./garage.js');
    if(match||$('modal').open)return;
    garage??=mountGarage($('app'),{initialLook:playerLook,reducedMotion:reduced,onApply:look=>{playerLook=look;applyPresentation();}});
    $('paddock-note').hidden=true;
    await garage.open();
  }catch{
    $('paddock-note').textContent='Garage could not open. You can still race.';
    $('paddock-note').hidden=false;
  }
};
$('close').onclick=closeModal;
$('rules').onclick=()=>showModal(`<div class="micro">PIT WALL BRIEFING</div><h2 id="modal-title">How to play</h2><p>Two laps. Lowest total time wins. You make the calls; the cars do the driving.</p><ol><li><b>Push</b> spends ${PUSH_COST} energy for pace. <b>Conserve</b> saves tyres and recharges most at Breakwater. <b>Pit</b> trades time for fresh tyres and +12 energy.</li><li>At <b>Lighthouse Bend</b>, <b>Attack</b> (${ATTACK_COST} energy) is faster than Push against an open line. <b>Cover</b> (${COVER_COST} energy) denies the Attack bonus, but costs energy even if the rival holds back. Unaffordable calls fall back to Conserve.</li><li><b>Practice</b> plays one sector at a time. In <b>Confidential Duel</b> you seal two calls together; the contract adjudicates both cars and verifies a coarse classification at each window. Exact rival reserves and calls are not broadcast.</li></ol><p>Use 1–3 to select a call, or 4–5 in the pressure zone. Then lock your call or seal your completed plan.</p>`);
$('lock').onclick=()=>{ if(!match||$('lock').disabled)return; if(match.mode==='practice')practiceCall(); else match.submit?.(); };
$('exit-replay').onclick=()=>{cancelPlayback();changeCamera('control');showFinish();};
function choose(value){if(calls.find(b=>Number(b.dataset.call)===value)?.hidden)return;if(match?.mode==='duel')match.pick(value);else select(value);audio.cue('select');}
for(const b of calls)b.onclick=()=>choose(Number(b.dataset.call));
for(const b of slots)b.onclick=()=>match?.focusSlot?.(Number(b.dataset.slot));
for(const b of cameras)b.onclick=()=>changeCamera(b.dataset.camera);
window.addEventListener('keydown',e=>{
  if(e.repeat||e.ctrlKey||e.altKey||e.metaKey||!match||$('modal').open||soundSettings.open||$('controls').hidden||e.target.matches?.('input,textarea,[contenteditable=true]'))return;
  const value=({1:ACTION.push,2:ACTION.conserve,3:ACTION.pit,4:ACTION.attack,5:ACTION.cover})[e.key]; if(value!==undefined){choose(value);e.preventDefault();}
});
$('solo').onclick=()=>openPaddock('solo');
$('duel').onclick=()=>openPaddock('duel');
function openPaddock(kind){
  const ticket=++lobbyGeneration;
  const solo=kind==='solo', title=solo?'Single Player':'Multiplayer';
  showModal(`<h2 id="modal-title">${title}</h2><p role="status">Checking deployment configuration…</p>`);
  import('./duel-client.js').then(client=>{
    if(ticket!==lobbyGeneration||!$('modal').open)return;
    if(!client.deployment){showModal(`<div class="micro">ETHEREUM SEPOLIA</div><h2 id="modal-title">${title}</h2><p>This build does not have a configured Sepolia race contract. Wallet-free practice is available.</p><p>This project is not audited, endorsed or operated by Zama. Use at your own risk.</p><div class="dialog-actions"><button class="primary" id="modal-practice">Play Practice</button></div>`);$('modal-practice').onclick=startPractice;return;}
    renderLobby(client,ticket,kind,title);
  }).catch(()=>{if(ticket===lobbyGeneration&&$('modal').open)showModal(`<h2 id="modal-title">${title}</h2><p>Could not load the wallet module. Reload to try again, or play practice.</p>`);});
}
$('modal').addEventListener('close',()=>{lobbyGeneration++;lobbySession?.dispose();lobbySession=null;});

function renderLobby(client,ticket,kind,title){
  const solo=kind==='solo';
  const description=solo?'One wallet. The contract locks the rival’s encrypted plan before you make a call.':'Two wallets. Each driver seals their plan before either can see the result.';
  const opponent=solo?'':'<label for="rival">Opponent’s Sepolia wallet address</label><input id="rival" maxlength="42" required autocomplete="off" spellcheck="false">';
  showModal(`<div class="micro">ETHEREUM SEPOLIA / TESTNET</div><h2 id="modal-title">${title}</h2><p>${description}</p><p>Use a separate testnet wallet. Race actions require approvals and test ETH. Wallet addresses and timing are public, and standings can give clues.</p><p>This project is not audited, endorsed or operated by Zama. Use at your own risk.</p><div class="dialog-actions"><button class="primary" id="wallet">Connect Sepolia wallet</button></div><div id="lobby" hidden><p id="wallet-label"></p><form id="create-race">${opponent}<div class="dialog-actions"><button class="primary">${solo?'Start Solo Race':'Create Invite'}</button></div></form><form id="open-race"><label for="race-id">Race ID</label><input id="race-id" inputmode="numeric" maxlength="78" required><div class="dialog-actions"><button class="secondary">${solo?'Resume Race':'Open Race'}</button></div></form></div><p class="feedback" id="feedback" role="status"></p>`);
  const feedback=text=>{if(ticket===lobbyGeneration&&$('modal').open)$('feedback').textContent=text;};
  const invite=new URL(location.href).searchParams.get('race');
  try {if(invite)$('race-id').value=String(parseRaceId(invite));}catch{feedback('The link does not contain a valid race ID.');}
  $('wallet').onclick=async()=>{
    $('wallet').disabled=true; feedback('Confirm the connection in your wallet.');
    try{
      const session=await client.connectDuel(window.ethereum,()=>{
        if(match?.session===session){home(); $(solo?'solo':'duel').focus();}
        if(lobbySession===session){lobbySession=null;if($('modal').open){$('wallet').hidden=false;$('wallet').disabled=false;$('lobby').hidden=true;feedback('Wallet changed. Connect the correct account again.');$('wallet').focus();}}
      });
      if(ticket!==lobbyGeneration||!$('modal').open){session.dispose();return;}
      lobbySession=session; $('lobby').hidden=false;
      $('wallet').hidden=true;
      $('wallet-label').textContent=`Connected: ${session.address.slice(0,8)}…${session.address.slice(-6)}`;
      feedback(solo?'Start a new confidential solo race, or resume by race ID.':'Create an invite for a named rival, or open a race by ID.');
      if(invite)$('race-id').focus();else $('create-race').querySelector('input,button').focus();
    }catch(err){if(ticket===lobbyGeneration&&$('modal').open){$('wallet').hidden=false;$('wallet').disabled=false;feedback(client.errorMessage(err));}}
  };
  let busy=false;
  async function enter(create){
    const session=lobbySession;if(!session||busy)return;
    busy=true;
    for(const b of buttons('#lobby button'))b.disabled=true;
    try{
      feedback(create?'Confirm race creation in your wallet.':'Reading the current race from Sepolia.');
      const sent=()=>feedback('Creation sent. Waiting for the receipt…');
      const raceId=create?(solo?await session.createSolo(sent):await session.create($('rival').value.trim(),sent)):parseRaceId($('race-id').value);
      if(ticket!==lobbyGeneration||!$('modal').open)return;
      if(create)$('race-id').value=String(raceId);
      const snapshot=await session.read(raceId);
      if(ticket!==lobbyGeneration||!$('modal').open||lobbySession!==session)return;
      if(snapshot.kind!==kind)throw new Error(`This race belongs to ${snapshot.kind==='solo'?'Single Player':'Multiplayer'}. Open it from that mode.`);
      lobbySession=null;
      startDuel(session,snapshot,client.errorMessage);
    }catch(err){feedback(client.errorMessage(err));}
    finally{busy=false;if(ticket===lobbyGeneration&&$('modal').open)for(const b of buttons('#lobby button'))b.disabled=false;}
  }
  $('open-race').onsubmit=e=>{e.preventDefault();enter(false);};
  $('create-race').onsubmit=e=>{e.preventDefault();enter(true);};
}

function startDuel(session,initial,describeError){
  let latestSnapshot=initial,poll,reading=false,busy=false,playing=false,done=false;
  let privateFor=-1,notice='',privateValue=null,controlsKey='',planWindow=-1,plan=[],slot=0;
  const solo=initial.kind==='solo';
  const active={mode:'duel',kind:initial.kind,seat:initial.seat,session,results:[],planReady:()=>validPlan(plan,latestSnapshot.state.sector),submit:()=>perform('submit',[...plan]),pick(value){plan[slot]=value;if(slot===0&&plan[1]===undefined)focusSlot(1);else focusSlot(slot);},focusSlot,dispose(){clearTimeout(poll);session.dispose();}};
  const raceId=initial.raceId;
  const link=new URL(location.pathname,location.origin);link.searchParams.set('race',String(raceId));link.searchParams.set('mode',initial.kind);
  history.replaceState(null,'',link);
  openRace(active);
  const unlock=$('telemetry-unlock');
  unlock.onclick=()=>perform('telemetry');

  function focusSlot(index){
    slot=index;
    for(const [i,b] of slots.entries()){
      const sector=latestSnapshot.state.sector*PLAN_SIZE+i;
      const call=orderNames[plan[i]]??'Choose';
      const title=`${i+1} · ${SECTORS[sector%SECTORS.length]} · ${call}`;
      if(b.textContent!==title)b.textContent=title;
      b.setAttribute('aria-pressed',String(i===index));
    }
    setSector(latestSnapshot.state.sector*PLAN_SIZE+slot);
    select(plan[slot]);
  }

  function button(label,fn,primary=false){
    const b=document.createElement('button'); b.type='button'; b.className=primary?'primary':'utility'; b.textContent=label; b.onclick=fn; return b;
  }
  function render(){
    if(match!==active||playing||done)return;
    const {state:s,actions}=latestSnapshot;
    const canCall=actions.includes('submit')&&!busy&&!session.pending();
    if(planWindow!==s.sector){planWindow=s.sector;plan=Array(PLAN_SIZE);slot=0;}
    lockControls(canCall);
    if(canCall)focusSlot(slot);else setSector(s.sector*PLAN_SIZE);
    const panel=$('online-actions');
    const title={0:'INVITE / RACE '+raceId,1:`WINDOW ${s.sector+1}/${WINDOW_COUNT} · ${canCall?'YOUR PLAN':'SEALED PLANS'}`,2:'BOTH PLANS SEALED · VERIFY RESULT',3:'CHEQUERED FLAG',4:'RACE ABORTED'}[s.phase];
    const details=busy?'The race is waiting for this action.':session.pending()?'Transaction pending. Check your wallet or sync the race.':
      s.phase===phase.aborted?'The deadline passed. No winner was declared.':s.phase===phase.lobby?(actions.includes('join')?'Accept the invite to take your seat.':actions.includes('abort')?'Invitation timed out. Either seat can close it.':'Share the race link with your invited opponent.'):
      s.phase===phase.reveal?(solo?'The rival’s sealed plan and yours have been evaluated. Publish the standings with Zama’s proof.':'Either racer can publish the coarse result. The contract checks Zama’s proof.'):actions.includes('abort')?'The window expired with a plan missing.':
      canCall?(solo?'The rival’s plan is locked. Choose both calls, then seal your plan.':'Choose one call per sector. Seal both together in one wallet transaction.'):(solo?'Waiting for the confirmed solo race state.':'Your plan is sealed. Waiting for the other car.');
    const copy=notice||details;
    if($('phase-title').textContent!==title||$('status').textContent!==copy)setPhase(title,copy);
    const cap=s.phase===phase.active?s.sector:s.phase===phase.finished?CALL_COUNT:-1;
    const locked=cap>0&&privateFor!==cap;
    telemetry(privateFor===cap?privateValue:(cap===0?initialState():null),locked);
    unlock.hidden=!locked;
    unlock.disabled=busy||!!session.pending();
    const key=[s.phase,s.sector,actions.join(' '),busy,!!session.pending(),privateFor].join(':');
    if(key===controlsKey)return;controlsKey=key;
    const list=[];
    for(const [name,label] of [['join','Join race'],['publish','Verify & publish'],['abort','Close expired race']]){
      if(actions.includes(name)&&!busy&&!session.pending())list.push(button(label,()=>perform(name),true));
    }
    if(s.phase===phase.lobby&&active.seat===0&&!busy)list.push(button('Copy invite',async()=>{
      try {await navigator.clipboard.writeText(link.href);notice='Invite copied. Only the named wallet can join.';render();}
      catch {showModal('<h2 id="modal-title">Race invite</h2><p>Copy this link and send it to the invited racer.</p><label for="invite-link">Invite URL</label><input readonly id="invite-link">');const input=$('invite-link');input.value=link.href;input.select();}
    }));

    if(!busy)list.push(button('Sync',()=>refresh(true)));
    panel.replaceChildren(...list);panel.hidden=!list.length;
    panel.classList.toggle('separate',canCall);
  }
  function apply(snapshot,animate=true,announce=false){
    const earlier=active.results;
    latestSnapshot=snapshot;
    const next=snapshot.results;
    if(animate&&next.length===earlier.length+1&&earlier.every((r,i)=>r.leader===next[i].leader&&r.band===next[i].band)){
      playing=true;lockControls(false);unlock.hidden=true;telemetry(null);
      const result=next.at(-1);
      setSector(result.sector-result.span);
      setPhase(`WINDOW ${result.sector/PLAN_SIZE}/${WINDOW_COUNT} · VERIFIED`,'Standings verified on Sepolia. The two-sector playback illustrates the published result.');
      const panel=$('online-actions');
      const finish=()=>{
        if(match!==active||!playing)return;
        playing=false;if(result.sector!==CALL_COUNT)audio.cue('sector');apply(snapshot,false,true);
      };
      const skip=button('Skip playback',()=>{
        if(match!==active||!playing)return;
        cancelPlayback();finish();
        if(!done)$('sector-name').focus({preventScroll:true});
      });
      panel.replaceChildren(...(reduced?[]:[skip]));panel.hidden=reduced;
      panel.classList.add('separate');
      playFrame(result,earlier.at(-1),'duel',finish);
      return;
    }
    active.results=next;tower(latest());paintFrame(stay(latest()));
    if(snapshot.state.phase===phase.finished){done=true;showFinish(announce);return;}
    render();
  }
  async function refresh(manual=false,animate=true){
    if(match!==active||reading||playing||done||(!manual&&busy))return;
    reading=true;
    try {
      const snapshot=await session.read(raceId,latestSnapshot);
      if(match!==active)return;
      if(manual)notice='';
      apply(snapshot,animate);
    }catch(err){if(match===active){notice=describeError(err);render();}}
    finally{reading=false;}
  }
  async function perform(name,selected){
    if(busy||playing||done||match!==active)return;
    busy=true;notice='';const snapshot=latestSnapshot;render();
    try{
      if(name==='telemetry'){
        notice='Requesting your private telemetry from Zama…';render();
        const value=await session.telemetry(snapshot);
        if(match!==active)return;
        privateFor=snapshot.state.sector;privateValue=value;notice='';
      }else{
        const stages={encrypt:'Encrypting both calls with Zama…',proof:'Waiting for Zama’s public result proof…',wallet:'Confirm this action in your wallet.',receipt:'Transaction sent. Waiting for Sepolia inclusion…'};
        await session.action(name,snapshot,selected,undefined,stage=>{if(match===active){notice=stages[stage];render();}});
        if(match===active)notice='';
      }
    }catch(err){if(match===active)notice=describeError(err);}
    finally{
      busy=false;
      if(match===active){render();await refresh(false);}
    }
  }
  async function tick(){await refresh();if(match===active&&!done)poll=setTimeout(tick,document.hidden?10000:2500);}
  apply(initial,false); poll=setTimeout(tick,2500);
  if(!done){$('sector-name').tabIndex=-1;$('sector-name').focus({preventScroll:true});}
}

// Invite links pre-fill the race ID. They never connect or send a transaction.
const resume=new URL(location.href).searchParams;
if(resume.has('race'))openPaddock(resumeKind(resume.get('mode')));
loadScene();
