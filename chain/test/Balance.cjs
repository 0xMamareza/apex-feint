const { expect } = require('chai');
const fs = require('node:fs');
const path = require('node:path');
const { PLANS } = require('./rival-profiles.cjs');
const { analyze } = require('../scripts/analyze-balance.cjs');
describe('Exhaustive independent rival balance (fixed plans only)', function () {
  it('removes all four unconditional sweeps and unbeaten scripts without worsening aggregate inference at any window', function () {
    const data = analyze();
    expect(new Set(PLANS.map(p => p.join(''))).size).to.equal(64);
    expect(data.baseline.hostPlanCount).to.equal(2025);
    expect(data.baseline.strictSweeps.map(r => r.plan)).to.deep.equal(['120121', '120123', '123203', '123213']);
    expect(data.ordinary.hostPlanCount).to.equal(2025);
    for (const candidate of [data.ordinary]) {
      expect(candidate.strictSweeps).to.have.length(0); expect(candidate.unbeatenPlans).to.have.length(0);
      expect(candidate.rows).to.have.length(candidate.hostPlanCount);
      expect(candidate.rows.every(r => r.wins + r.ties + r.losses === 64)).to.equal(true);
    }
    for (let w = 0; w < 3; w++) {
      const before = data.baseline.inference[w], after = data.ordinary.inference[w];
      expect(after.meanCandidates, `window ${w} candidate ambiguity`).to.be.at.least(before.meanCandidates);
      expect(after.meanRemainingBits, `window ${w} remaining entropy`).to.be.at.least(before.meanRemainingBits);
      expect(after.singletonRate, `window ${w} singleton inference`).to.be.at.most(before.singletonRate);
    }
    fs.writeFileSync(path.join(__dirname, '../reports/rival-balance.json'), JSON.stringify(data, null, 2) + '\n');
  });
});
