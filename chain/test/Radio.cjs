const { expect } = require('chai');
const fs = require('node:fs');
const path = require('node:path');
const { action } = require('./reference.cjs');
const { evaluateFirstRadio } = require('../scripts/evaluate-radio-first.cjs');
describe('Radio decision (finite reachable-state model, not confidentiality proof)', function () {
  it('finds first-Lighthouse contingency exactly redundant with Attack on every reachable opening', function () {
    const data = evaluateFirstRadio();
    expect(data.openings).to.have.length(9);
    expect(data.minimumPreLighthouseEnergy).to.equal(44);
    expect(data.attackEquivalent).to.equal(true);
    expect(data.radioScriptCount).to.equal(405);
    expect(data.rivalPlanCount).to.equal(64);
    expect(data.equivalentComparisons).to.equal(25920);
    fs.writeFileSync(path.join(__dirname, '../reports/radio-first-evaluation.json'), JSON.stringify(data, null, 2) + '\n');
  });
  it('treats every retired or unknown code as Conserve at all six sectors', function () {
    const unexpected = [];
    for (let code = 5; code <= 255; code++) for (let sector = 0; sector < 6; sector++) {
      for (const energy of [0,17,18,37,38,100]) if (action(code, energy, sector) !== 0) unexpected.push({ code, sector, energy });
    }
    expect(unexpected).to.deep.equal([]);
  });
});
