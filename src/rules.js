// Local practice rules only. Official duels never call drive() or settlePractice().
export const ACTION = Object.freeze({ conserve: 0, push: 1, pit: 2, attack: 3, cover: 4 });
export const SECTORS = Object.freeze(['Harbour Straight', 'Breakwater', 'Lighthouse Bend']);
export const LAPS = 2, CALL_COUNT = LAPS * SECTORS.length;
export const PLAN_SIZE = 2, WINDOW_COUNT = CALL_COUNT / PLAN_SIZE;
export const RECHARGE = Object.freeze([18,32,24]);
export const PUSH_COST = 34;
export const ATTACK_COST = 38, COVER_COST = 18;
const RIVAL_PREFIXES = ['12320','12120','12012','12001','20312','20412','20112','20321','12420','12400','12402','12201','12010','12102','12300','12021'];
const RIVAL_FINISHES = [ACTION.conserve,ACTION.push,ACTION.attack,ACTION.cover];
const BASE = [210,235,220], SAVING = [45,30,40];
export const pushSaving = sector => SAVING[sector % SECTORS.length] + (sector === CALL_COUNT - 1 ? 14 : 0);
const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
export const initialState = () => ({ tyre:68,energy:66,total:0 });
export const pressureZone = sector => sector % SECTORS.length === 2;
export const validCall = (value, sector) => Number.isInteger(sector) && sector>=0 && sector<CALL_COUNT && Number.isInteger(value) && value>=0 && value<=(pressureZone(sector)?ACTION.cover:ACTION.pit);
export const validPlan = (plan, window) => Number.isInteger(window)&&window>=0&&window<WINDOW_COUNT&&Array.isArray(plan)&&plan.length===PLAN_SIZE&&validCall(plan[0],window*PLAN_SIZE)&&validCall(plan[1],window*PLAN_SIZE+1);
export function drive({tyre,energy,total}, order, sector) {
  if (![0,1,2].includes(order) || !Number.isInteger(sector) || sector<0 || sector>=CALL_COUNT) throw new RangeError('Bad race call');
  const leg = sector % SECTORS.length, base = BASE[leg];
  if (order===ACTION.pit) return {tyre:100,energy:Math.min(100,energy+12),total:total+base+76};
  const push = order===ACTION.push && energy>=PUSH_COST;
  const delay = 100-tyre+(tyre<35?36:0);
  return {tyre:Math.max(0,tyre-(push?29:8)),energy:Math.min(100,energy+(push?-PUSH_COST:RECHARGE[leg])),total:total+base+delay+(push?-pushSaving(sector):18)};
}
export function standing([first,second]) {
  const delta = Math.abs(first-second);
  return {leader:delta===0?-1:first<second?0:1,band:delta===0?0:delta<40?1:delta<90?2:3};
}
function pressureDrive(state, order, sector, covered) {
  if(!validCall(order,sector))return {car:drive(state,ACTION.conserve,sector),verb:'conserve'};
  if(order<=ACTION.pit)return {car:drive(state,order,sector),verb:order===ACTION.push&&state.energy<PUSH_COST?'fallback':['conserve','push','pit'][order]};
  const attack=order===ACTION.attack, cost=attack?ATTACK_COST:COVER_COST;
  if(state.energy<cost)return {car:drive(state,ACTION.conserve,sector),verb:'fallback'};
  const adjustment=attack?(covered?8:(sector===CALL_COUNT-1?-76:-62)):10;
  const {tyre,energy,total}=state;
  return {car:{tyre:Math.max(0,tyre-(attack?29:15)),energy:energy-cost,total:total+BASE[sector%SECTORS.length]+100-tyre+(tyre<35?36:0)+adjustment},verb:attack?(covered?'blocked':'attack'):'cover'};
}
export function resolvePracticeSector(entrants, calls, sector){
  const step=entrants.map((car,seat)=>pressureDrive(car,calls[seat],sector,pressureZone(sector)&&calls[1-seat]===ACTION.cover&&entrants[1-seat].energy>=COVER_COST));
  const next=step.map(x=>x.car);
  return {sector:sector+1,entrants:next,calls,verb:step[0].verb,fallback:step[0].verb==='fallback',...standing(next.map(x=>x.total))};
}
export function settlePractice(previous, order, profile=0) {
  const round = previous?.sector ?? 0;
  const entrants = previous?.entrants ?? [initialState(),initialState()];
  // Each rival locks its own plan before the player makes any calls.
  if(!validCall(order,round)||round>=CALL_COUNT)throw new RangeError('Bad race call');
  // Open with a teachable cover; an odd stride visits every authored plan before repeating.
  const index=(32-15*profile)&63;
  const rival=round===CALL_COUNT-1?RIVAL_FINISHES[index%4]:Number(RIVAL_PREFIXES[index>>2][round]);
  return resolvePracticeSector(entrants,[order,rival],round);
}
export const signedBand = ({leader,band}) => leader<0?0:(leader===0?band:-band);
const smooth = p => p*p*(3-2*p);
const gap = .006; // Illustration distance per public band; never a measured lap time.
export function checkpointFrame(sector=0, band=0) {
  const centre = sector/SECTORS.length + (sector===CALL_COUNT?.020:0);
  return {progress:[centre+band*gap,centre-band*gap],lane:[-1.6,1.6],speed:[0,0]};
}
export function verifiedFrame({sector,leader,band,span=1}, elapsed, previousBand=0) {
  const p = clamp(elapsed,0,1);
  if(p===0)return checkpointFrame(sector-span,previousBand);
  const now = signedBand({leader,band});
  if(p===1)return checkpointFrame(sector,now);
  const travel=smooth(p), change=smooth(travel);
  const base=(sector-span+span*travel)/SECTORS.length+(sector===CALL_COUNT?.020*travel:0);
  const swing=gap*(previousBand*(1-change)+now*change);
  const pace=4*p*(1-p), difference=(now-previousBand)*.058*pace;
  // Split into visibly distinct lines around a lead change, without inventing an exact pass position.
  const stretch=now*previousBand<0?.65*Math.sin(Math.PI*p)**2:0;
  return {progress:[base+swing,base-swing],lane:[-1.6-stretch,1.6+stretch],speed:[clamp(pace+difference,0,1),clamp(pace-difference,0,1)]};
}
export function raceFrame(result,elapsed,previousBand=0) {
  const frame = verifiedFrame(result, elapsed, previousBand);
  // Practice explicitly knows the driver's resolved call. Never send these embellishments to verified playback.
  const p=clamp(elapsed,0,1);
  if(p===0||p===1)return frame;
  const motion=Math.sin(Math.PI*p)**2;
  if(result.verb==='attack'||result.verb==='blocked')frame.lane[0]-=.8*motion;
  if(result.verb==='pit')frame.lane[0]-=1.1*motion;
  if(result.calls?.[1]===ACTION.pit)frame.lane[1]+=1.1*motion;
  return frame;
}
