const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
// On Windows, Mocha and Hardhat can load the same plugin twice if cwd casing differs.
const root = fs.realpathSync.native(path.join(__dirname, '..'));
const reports = path.join(root, 'reports');
fs.mkdirSync(reports, { recursive: true });
const steps = [
  ['compile', ['node_modules/hardhat/internal/cli/cli.js', 'compile', '--force']],
  ['tests', ['node_modules/hardhat/internal/cli/cli.js', 'test']],
  ['abi-export', ['scripts/export-abi.cjs']],
];
const summary = { verifiedAt: new Date().toISOString(), node: process.version, network: 'hardhat-local-mock-only', steps: [] };
for (const [name, args] of steps) {
  const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 8 * 1024 * 1024 });
  const log = `${run.stdout || ''}\n${run.stderr || ''}${run.error ? `\n${run.error}` : ''}`;
  fs.writeFileSync(path.join(reports, `${name}.log`), log);
  process.stdout.write(log);
  summary.steps.push({ name, command: ['node', ...args].join(' '), status: run.status, error: run.error?.message });
  if (run.status !== 0) {
    fs.writeFileSync(path.join(reports, 'verification.json'), JSON.stringify(summary, null, 2) + '\n');
    process.exit(run.status || 1);
  }
}
const artifact = require('../artifacts/contracts/ApexFeint.sol/ApexFeint.json');
const exported = JSON.parse(fs.readFileSync(path.join(root, 'abi/ApexFeint.json'), 'utf8'));
if (JSON.stringify(exported) !== JSON.stringify(artifact.abi)) throw new Error('ABI export mismatch');
summary.runtimeBytecodeBytes = (artifact.deployedBytecode.length - 2) / 2;
summary.abiEntries = exported.length;
const functions = exported.filter(entry => entry.type === 'function').map(entry => entry.name);
if (functions.includes('submitOrder') || functions.includes('resolveSector') || !functions.includes('submitPlan') || !functions.includes('WINDOW_COUNT') || !functions.includes('createSoloRace')) throw new Error('Obsolete/non-batched ABI');
summary.testsPassed = Number(fs.readFileSync(path.join(reports, 'tests.log'), 'utf8').match(/(\d+) passing/)[1]);
summary.dependencies = Object.fromEntries(['@fhevm/solidity', '@fhevm/host-contracts', '@fhevm/hardhat-plugin', '@fhevm/mock-utils', '@zama-fhe/relayer-sdk', 'hardhat', 'ethers'].map(name => [name, require(path.join(root, 'node_modules', name, 'package.json')).version]));
const hcu = JSON.parse(fs.readFileSync(path.join(reports, 'pressure-hcu.json'), 'utf8'));
const gasRace = JSON.parse(fs.readFileSync(path.join(reports, 'pressure-gas-race.json'), 'utf8'));
if (![0, 1, 2].every(window => hcu.samples.some(sample => sample.window === window))) throw new Error('Missing window HCU evidence');
summary.secondSubmitSamples = hcu.samples.length;
summary.worstSecondSubmit = { globalHCU: hcu.worstGlobal.globalHCU, maxHCUDepth: hcu.worstDepth.maxHCUDepth, gasUsed: hcu.worstGas.gasUsed };
summary.explicitPlanGasLimit = hcu.planGasLimit;
summary.concurrentEstimateRegression = { firstPathEstimate: gasRace.guestEstimate, secondPathGasUsed: gasRace.secondGasUsed, outOfGasProven: gasRace.gasErrors.some(step => JSON.stringify(step.error).includes('OutOfGas')) };
const solo = JSON.parse(fs.readFileSync(path.join(reports, 'solo-hcu.json'), 'utf8'));
const coverage = JSON.parse(fs.readFileSync(path.join(reports, 'solo-option-coverage.json'), 'utf8'));
const soloTranscript = JSON.parse(fs.readFileSync(path.join(reports, 'solo-seven-receipts.json'), 'utf8'));
const pvpTranscript = JSON.parse(fs.readFileSync(path.join(reports, 'pvp-eleven-receipts.json'), 'utf8'));
for (const [transcript, count] of [[soloTranscript, 7], [pvpTranscript, 11]]) {
  if (transcript.count !== count || transcript.receipts.length !== count || !transcript.receipts.every(r => r.status === 1)) throw new Error('Incomplete successful receipt transcript');
}
if (!coverage.allOptionsCovered || ![0, 1, 2].every(w => new Set(coverage.fixtures.map(f => f.choices[w])).size === 4)) throw new Error('Missing rival option coverage');
if (![0, 1, 2].every(window => solo.samples.some(s => s.stage === 'plan' && s.window === window))) throw new Error('Missing solo window evidence');
for (const [kind, row] of Object.entries(solo.worst)) {
  const receipt = JSON.parse(fs.readFileSync(path.join(reports, `solo-worst-${kind}-receipt.json`), 'utf8'));
  if (receipt.hash !== row.transactionHash || Number(receipt.gasUsed) !== row.gasUsed) throw new Error('Solo worst receipt mismatch');
}
summary.solo = { samples: solo.samples.length, worst: Object.fromEntries(Object.entries(solo.worst).map(([key, row]) => [key, row[key]])),
  byStage: Object.fromEntries(Object.entries(solo.byStage).map(([stage, rows]) => [stage, Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, row[key]]))])),
  completeReceiptCount: soloTranscript.count, allTwelveDrawChoicesCovered: true, correlatedPrefixesCovered: coverage.correlatedPrefixesCovered, exhaustiveFundingPlans: coverage.exhaustiveFundingPlans };
summary.pvpCompleteReceiptCount = pvpTranscript.count;
summary.contractSHA256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root, 'contracts/ApexFeint.sol'))).digest('hex');
if (coverage.correlatedPrefixesCovered !== 16) throw new Error('Missing correlated rival prefix evidence');
const balance = JSON.parse(fs.readFileSync(path.join(reports, 'rival-balance.json'), 'utf8'));
if (balance.baseline.strictSweeps.length !== 4 || balance.ordinary.strictSweeps.length || balance.ordinary.unbeatenPlans.length) throw new Error('Rival sweep/unbeaten regression');
if (balance.ordinary.hostPlanCount !== 2025 || balance.ordinary.rivalPlanCount !== 64) throw new Error('Incomplete fixed-plan model');
for (let w = 0; w < 3; w++) {
  const before = balance.baseline.inference[w], after = balance.ordinary.inference[w];
  if (after.observations !== 129600 || after.meanCandidates < before.meanCandidates || after.meanRemainingBits < before.meanRemainingBits || after.singletonRate > before.singletonRate) throw new Error(`Disclosure gate regression in window ${w}`);
}
const radioFirst = JSON.parse(fs.readFileSync(path.join(reports, 'radio-first-evaluation.json'), 'utf8'));
if (!radioFirst.attackEquivalent || radioFirst.minimumPreLighthouseEnergy !== 44 || radioFirst.equivalentComparisons !== 25920) throw new Error('Incomplete first-Lighthouse Radio evaluation');
summary.rivalBalance = { localAggregateGatePassed: true, method: balance.method, ordinaryHostPlans: balance.ordinary.hostPlanCount,
  rivalPlans: balance.ordinary.rivalPlanCount, bestStaticPlan: balance.ordinary.best, strictSweeps: balance.ordinary.strictSweeps.length,
  unbeatenPlans: balance.ordinary.unbeatenPlans.length, inference: { baseline: balance.baseline.inference, ordinary: balance.ordinary.inference } };
summary.radioDecision = { shipped: false, code5: 'Conserve in every sector', firstLighthouse: radioFirst,
  rejectedBenchmark: 'rejected-final-radio/upgrade-benchmark.json', rejectedSourceSHA256: '20fa67ad8513aae8d90dc98086ec48d8d6af5ce09eae6d4506b36de493f121b0' };
const benchmark = JSON.parse(fs.readFileSync(path.join(reports, 'upgrade-benchmark.json'), 'utf8'));
if (benchmark.candidateContractSHA256 !== summary.contractSHA256 || benchmark.receipts.length !== benchmark.samples.length) throw new Error('Benchmark source/receipt mismatch');
for (const row of benchmark.samples) {
  const receipt = benchmark.receipts.find(r => r.hash === row.transactionHash);
  if (!receipt || receipt.status !== 1 || Number(receipt.gasUsed) !== row.gasUsed) throw new Error('Benchmark receipt not bound');
}
summary.upgradeBenchmarkReceiptCount = benchmark.receipts.length;
fs.writeFileSync(path.join(reports, 'verification.json'), JSON.stringify(summary, null, 2) + '\n');
const comparison = require('./compare-upgrade.cjs').compare();
console.log(JSON.stringify({ ...summary, upgradeComparison: { runtimeBytes: comparison.runtimeBytes, decision: comparison.decision } }, null, 2));
