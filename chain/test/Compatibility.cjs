const { expect } = require('chai');
const { ethers, fhevm, artifacts } = require('hardhat');
const fs = require('node:fs');
const path = require('node:path');
const baseline = require('./fixtures/pvp-abi.json');

// Snapshot is the actual pre-solo compiler ABI, not a reconstruction of selected methods.
describe('PvP compatibility and exact write cadence (local mock only)', function () {
  it('preserves all 33 existing ABI entries and adds only no-arg createSoloRace returning uint256', async function () {
    const { abi } = await artifacts.readArtifact('ApexFeint');
    const added = abi.filter(e => e.name === 'createSoloRace');
    expect(added).to.deep.equal([{ inputs: [], name: 'createSoloRace', outputs: [{ internalType: 'uint256', name: 'raceId', type: 'uint256' }], stateMutability: 'nonpayable', type: 'function' }]);
    expect(abi.filter(e => e.name !== 'createSoloRace')).to.deep.equal(baseline);
    expect(abi).to.have.length(34);
  });
  it('completes confidential PvP in exactly eleven successful receipts with no random rival', async function () {
    expect(fhevm.isMock).to.equal(true);
    const [host, guest, relay] = await ethers.getSigners();
    const game = await (await ethers.getContractFactory('ApexFeint')).deploy();
    await game.waitForDeployment(); const address = await game.getAddress();
    const receipts = [], samples = [];
    async function record(tx, stage, window = null) {
      const receipt = await (await tx).wait(); receipts.push(receipt);
      const hcu = fhevm.computeTransactionHCU(receipt);
      expect(hcu.globalHCU).to.be.lessThan(20000000); expect(hcu.maxHCUDepth).to.be.lessThan(5000000);
      expect(fhevm.parseCoprocessorEvents(receipt.logs).filter(e => /Rand/.test(e.eventName))).to.have.length(0);
      samples.push({ mode: 'pvp', stage, window, transactionHash: receipt.hash, blockNumber: receipt.blockNumber,
        gasUsed: Number(receipt.gasUsed), globalHCU: hcu.globalHCU, maxHCUDepth: hcu.maxHCUDepth });
    }
    await record(game.createRace(guest.address), 'create');
    await record(game.connect(guest).joinRace(1), 'join');
    for (let w = 0; w < 3; w++) {
      for (const [signer, pair] of [[host, [1, 0]], [guest, [2, 0]]]) {
        const p = await fhevm.createEncryptedInput(address, signer.address).add8(pair[0]).add8(pair[1]).encrypt();
        await record(game.connect(signer).submitPlan(1, w, p.handles[0], p.handles[1], p.inputProof, { gasLimit: 6000000n }), signer === host ? 'firstPlan' : 'secondPlan', w);
      }
      const r = await game.getRace(1), p = await fhevm.publicDecrypt([r.resultHandle]);
      const result = ethers.AbiCoder.defaultAbiCoder().decode(['uint8'], p.abiEncodedClearValues)[0];
      await record(game.connect(relay).publishResult(1, w, result, p.decryptionProof), 'publish', w);
    }
    expect(receipts).to.have.length(11); expect(receipts.every(r => r.status === 1)).to.equal(true);
    expect((await game.getRace(1)).phase).to.equal(3);
    fs.writeFileSync(path.join(__dirname, '../reports/pvp-eleven-receipts.json'), JSON.stringify({
      network: 'hardhat-official-mock-only', count: receipts.length, samples, receipts: receipts.map(r => r.toJSON()) }, null, 2) + '\n');
  });
});
