const { race, plans, OLD_PLANS } = require('../test/reference.cjs');
const { NAMES, PLANS } = require('../test/rival-profiles.cjs');
function evaluate(hosts, rivals) {
  const rows = [], inference = Array.from({ length: 3 }, () => ({ observations: 0, singletonObservations: 0, candidateSum: 0, entropySum: 0, min: 64, max: 0 }));
  const profileWins = NAMES.map((name, i) => ({ name: rivals === OLD_PLANS ? `Baseline opening ${i}` : name, hostWins: 0, ties: 0, hostLosses: 0 }));
  for (const host of hosts) {
    let wins = 0, ties = 0;
    const groups = Array.from({ length: 3 }, () => new Map());
    for (const [index, rival] of rivals.entries()) {
      const r = race(host, rival), win = r.a.total < r.b.total, tie = r.a.total === r.b.total;
      wins += win; ties += tie;
      const profile = profileWins[Math.floor(index / 16)];
      if (profile) { profile.hostWins += win; profile.ties += tie; profile.hostLosses += !win && !tie; }
      for (let w = 0; w < 3; w++) {
        const key = r.history.slice(0, w + 1).join(',');
        groups[w].set(key, (groups[w].get(key) || 0) + 1);
      }
    }
    rows.push({ plan: host.join(''), wins, ties, losses: rivals.length - wins - ties });
    for (let w = 0; w < 3; w++) for (const n of groups[w].values()) {
      const m = inference[w];
      m.observations += n; m.singletonObservations += n === 1; m.candidateSum += n * n;
      m.entropySum += n * Math.log2(n); m.min = Math.min(m.min, n); m.max = Math.max(m.max, n);
    }
  }
  return { hostPlanCount: hosts.length, rivalPlanCount: rivals.length, strictSweeps: rows.filter(r => r.wins === rivals.length),
    unbeatenPlans: rows.filter(r => r.losses === 0), best: rows.reduce((a, b) => b.wins > a.wins ? b : a),
    profileWins, inference: inference.map((m, w) => ({ afterWindow: w, minCandidates: m.min, maxCandidates: m.max,
      meanCandidates: m.candidateSum / m.observations, meanRemainingBits: m.entropySum / m.observations,
      singletonObservations: m.singletonObservations, observations: m.observations, singletonRate: m.singletonObservations / m.observations })), rows };
}
function analyze() {
  return { method: 'All 2025 fixed legal six-call host plans x 64 uniform independent creation draws, conditioned on known host plan and the complete published result prefix. Own reserves are rival-independent and add no information. Aggregate model only: not adaptive policies, real-player difficulty, a per-observation guarantee or a confidentiality proof. Exact existing coarse output encoding is unchanged.',
    baseline: evaluate(plans(), OLD_PLANS), ordinary: evaluate(plans(), PLANS) };
}
module.exports = { analyze, evaluate };
if (require.main === module) {
  const fs = require('node:fs'), path = require('node:path'), data = analyze();
  fs.writeFileSync(path.join(__dirname, '../reports/rival-balance.json'), JSON.stringify(data, null, 2) + '\n');
  console.log(JSON.stringify(Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'method').map(([k, v]) => [k, { ...v, rows: undefined }])), null, 2));
}
