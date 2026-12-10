const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.join(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(root, 'reports', p), 'utf8'));
function compare() {
  const baseline = read('upgrade-baseline/verification.json'), candidate = read('verification.json');
  const bp = read('upgrade-baseline/pvp-eleven-receipts.json'), cp = read('pvp-eleven-receipts.json');
  const bs = read('upgrade-baseline/solo-hcu.json'), cs = read('solo-hcu.json');
  const delta = (a, b) => Object.fromEntries(['globalHCU', 'maxHCUDepth', 'gasUsed'].map(k => [k, { baseline: a[k], candidate: b[k], delta: b[k] - a[k], percent: a[k] ? 100 * (b[k] - a[k]) / a[k] : null }]));
  const pvp = bp.samples.filter(r => r.stage === 'secondPlan').map(a => {
    const b = cp.samples.find(r => r.stage === a.stage && r.window === a.window);
    for (const [transcript, row] of [[bp, a], [cp, b]]) {
      const receipt = transcript.receipts.find(r => r.hash === row.transactionHash);
      if (!receipt || receipt.status !== 1 || Number(receipt.gasUsed) !== row.gasUsed) throw new Error('Unbound matched PvP receipt');
    }
    return { window: a.window, baselineTransaction: a.transactionHash, candidateTransaction: b.transactionHash, metrics: delta(a, b) };
  });
  const solo = ['create', 'plan'].flatMap(stage => (stage === 'create' ? [null] : [0,1,2]).map(window => {
    const a = bs.samples.find(r => r.raceId === 1 && r.stage === stage && r.window === window);
    const b = cs.samples.find(r => r.raceId === 1 && r.stage === stage && r.window === window);
    return { stage, window, baselineTransaction: a.transactionHash, candidateTransaction: b.transactionHash, metrics: delta(a,b) };
  }));
  const arrival = read('radio-arrival-receipts.json');
  if (arrival.samples.length !== 4 || new Set(arrival.samples.map(r => r.secondSeat)).size !== 2) throw new Error('Missing both arrival orders');
  if (new Set(arrival.samples.map(r => r.globalHCU)).size !== 1 || new Set(arrival.samples.map(r => r.maxHCUDepth)).size !== 1) throw new Error('Choice-dependent final circuit cost');
  for (const row of arrival.samples) {
    const receipt = arrival.receipts.find(r => r.hash === row.transactionHash);
    if (!receipt || receipt.status !== 1 || Number(receipt.gasUsed) !== row.gasUsed) throw new Error('Unbound arrival receipt');
  }
  const sources = ['contracts/ApexFeint.sol', 'hardhat.config.cjs', 'package-lock.json',
    ...fs.readdirSync(path.join(root, 'test')).filter(f => f.endsWith('.cjs')).map(f => 'test/' + f),
    ...fs.readdirSync(path.join(root, 'scripts')).filter(f => f.endsWith('.cjs')).map(f => 'scripts/' + f)];
  const report = { network: 'in-process-hardhat-official-mock-only', baselineContractSHA256: baseline.contractSHA256,
    candidateContractSHA256: candidate.contractSHA256, runtimeBytes: { baseline: baseline.runtimeBytecodeBytes, candidate: candidate.runtimeBytecodeBytes, delta: candidate.runtimeBytecodeBytes - baseline.runtimeBytecodeBytes },
    pvpMatchedSameCalls: pvp, soloMatchedSameHostCalls: solo, finalBothArrivalOrders: arrival.samples,
    baselineReceipts: 'upgrade-baseline/{pvp-eleven-receipts,solo-seven-receipts}.json', candidateReceipts: '{pvp-eleven-receipts,solo-seven-receipts,radio-arrival-receipts}.json',
    sourceSHA256: Object.fromEntries(sources.map(p => [p, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, p))).digest('hex')])),
    rejectedRadioEvidence: 'rejected-final-radio/{verification,upgrade-benchmark,upgrade-comparison}.json',
    decision: 'Local aggregate balance/disclosure gate passes with shared rival openings and unchanged result encoding, ACL and 7/11 writes. Drop Radio: first-Lighthouse variant is exactly Attack in all reachable openings; terminal variant added 6% final HCU without a lasting reserve trade-off. Codes 5..255 conserve. Strongest fixed plan still wins 61/64: no claim of expert difficulty, per-observation secrecy or cryptographic confidentiality proof. Browser integration, live validation and public release remain separate gates.' };
  fs.writeFileSync(path.join(root, 'reports/upgrade-comparison.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}
module.exports = { compare };
if (require.main === module) console.log(JSON.stringify(compare(), null, 2));
