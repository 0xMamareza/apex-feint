// Finite counterfactual only: no production circuit or extra disclosure.
const assert = require('node:assert/strict');
const { INITIAL, action, step, race, plans } = require('../test/reference.cjs');
const { PLANS } = require('../test/rival-profiles.cjs');
function evaluateFirstRadio() {
  const openings = [];
  for (const first of [0,1,2]) for (const second of [0,1,2]) {
    let state = { ...INITIAL };
    for (const [sector, raw] of [first, second].entries()) state = step(state, action(raw, state.energy, sector, false), 0, sector);
    openings.push({ calls: [first, second], energy: state.energy, radioRole: state.energy >= 38 ? 3 : state.energy >= 18 ? 4 : 0 });
  }
  let equivalentComparisons = 0;
  const radioScripts = plans(false).filter(p => p[2] === 0);
  for (const p of radioScripts) for (const rival of PLANS) {
    const opening = openings.find(o => o.calls[0] === p[0] && o.calls[1] === p[1]);
    const normalized = [...p]; normalized[2] = opening.radioRole;
    const direct = [...p]; direct[2] = 3;
    assert.deepEqual(race(normalized, rival, false), race(direct, rival, false));
    equivalentComparisons++;
  }
  return { method: 'All 9 legal opening pairs (unknown codes conserve), then all 405 first-Lighthouse Radio scripts x 64 authored rivals. Independent finite oracle; no encrypted first-Radio variant deployed or claimed.',
    openings, minimumPreLighthouseEnergy: Math.min(...openings.map(o => o.energy)), radioScriptCount: radioScripts.length,
    rivalPlanCount: PLANS.length, equivalentComparisons, attackEquivalent: openings.every(o => o.radioRole === 3),
    decision: 'Drop Radio: first Lighthouse always has at least 44 energy, so the proposed contingency is exactly Attack on every reachable opening. Final Radio weakly dominated Attack and charged a fixed +648192 HCU (+6.00%) without lasting reserve consequences. Existing explicit Attack/Cover/Conserve avoid an extra alias/control.' };
}
module.exports = { evaluateFirstRadio };
if (require.main === module) {
  const data = evaluateFirstRadio();
  require('node:fs').writeFileSync(require('node:path').join(__dirname, '../reports/radio-first-evaluation.json'), JSON.stringify(data, null, 2) + '\n');
  console.log(JSON.stringify(data, null, 2));
}
