const { expect } = require('chai');
const { ethers, fhevm } = require('hardhat');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const baseline = require('../reports/upgrade-baseline/artifact.json');
const { race } = require('./reference.cjs');
const GAS = 6000000n;
describe('Source-bound baseline vs candidate receipts (local mock only)', function () {
  it('measures the actual compiled baseline and candidate in solo and both PvP arrival orders', async function () {
    expect(fhevm.isMock).to.equal(true);
    const source = fs.readFileSync(path.join(__dirname, '../reports/upgrade-baseline/ApexFeint.sol.txt'));
    const build = require('../reports/upgrade-baseline/build-info.json');
    const manifest = require('../reports/upgrade-baseline/verification.json');
    expect(crypto.createHash('sha256').update(source).digest('hex')).to.equal(manifest.contractSHA256);
    expect(build.input.sources['contracts/ApexFeint.sol'].content).to.equal(source.toString());
    expect('0x' + build.output.contracts['contracts/ApexFeint.sol'].ApexFeint.evm.bytecode.object).to.equal(baseline.bytecode);
    const [host, guest, relay] = await ethers.getSigners();
    const samples = [], receipts = [];
    const pa = [1,0,0,1,1,5], pb = [0,0,3,1,2,5];
    for (const version of ['baseline', 'candidate']) for (const mode of ['solo', 'host-first', 'guest-first']) {
      const factory = version === 'baseline' ? new ethers.ContractFactory(baseline.abi, baseline.bytecode, host) : await ethers.getContractFactory('ApexFeint');
      const game = await factory.deploy(); await game.waitForDeployment(); const address = await game.getAddress();
      async function record(tx, stage, window = null) {
        const r = await (await tx).wait(), hcu = fhevm.computeTransactionHCU(r);
        expect(r.status).to.equal(1); expect(hcu.globalHCU).to.be.lessThan(20000000); expect(hcu.maxHCUDepth).to.be.lessThan(5000000);
        samples.push({ version, mode, stage, window, transactionHash: r.hash, gasUsed: Number(r.gasUsed), globalHCU: hcu.globalHCU, maxHCUDepth: hcu.maxHCUDepth });
        receipts.push(r.toJSON());
      }
      if (mode === 'solo') await record(game.createSoloRace({ gasLimit: GAS }), 'create');
      else { await record(game.createRace(guest.address), 'create'); await record(game.connect(guest).joinRace(1), 'join'); }
      for (let w = 0; w < 3; w++) {
        const players = mode === 'solo' ? [[host,pa]] : mode === 'host-first' ? [[host,pa],[guest,pb]] : [[guest,pb],[host,pa]];
        for (const [index, [signer, plan]] of players.entries()) {
          const p = await fhevm.createEncryptedInput(address, signer.address).add8(plan[w * 2]).add8(plan[w * 2 + 1]).encrypt();
          await record(game.connect(signer).submitPlan(1,w,p.handles[0],p.handles[1],p.inputProof,{gasLimit:GAS}), index === players.length - 1 ? 'resolvePlan' : 'firstPlan', w);
        }
        const state = await game.getRace(1), p = await fhevm.publicDecrypt([state.resultHandle]);
        const value = Number(ethers.AbiCoder.defaultAbiCoder().decode(['uint8'],p.abiEncodedClearValues)[0]);
        if (w === 2 && mode !== 'solo') expect(value).to.equal(race(pa,pb,version === 'candidate').history[2]);
        await record(game.connect(relay).publishResult(1,w,value,p.decryptionProof), 'publish', w);
      }
      expect((await game.getRace(1)).phase).to.equal(3);
    }
    for (const mode of ['solo','host-first','guest-first']) for (const w of [0,1,2]) {
      const a = samples.find(r=>r.version==='baseline'&&r.mode===mode&&r.stage==='resolvePlan'&&r.window===w);
      const b = samples.find(r=>r.version==='candidate'&&r.mode===mode&&r.stage==='resolvePlan'&&r.window===w);
      expect(b.globalHCU).to.equal(a.globalHCU); // Radio removed: identical resolver circuit in every window.
      expect(b.maxHCUDepth).to.equal(a.maxHCUDepth);
    }
    fs.writeFileSync(path.join(__dirname, '../reports/upgrade-benchmark.json'), JSON.stringify({
      network: 'in-process-hardhat-official-mock-only', baselineContractSHA256: manifest.contractSHA256,
      candidateContractSHA256: crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../contracts/ApexFeint.sol'))).digest('hex'),
      samples, receipts }, null, 2) + '\n');
  });
});
