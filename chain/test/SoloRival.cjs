const { expect } = require('chai');
const { ethers, fhevm } = require('hardhat');
const { FhevmType } = require('@fhevm/hardhat-plugin');
const fs = require('node:fs');
const path = require('node:path');

// Public design table; actual selections are read only by the local mock debugger.
const { PLANS, PREFIXES, FINISHES, fromDraws } = require('./rival-profiles.cjs');
const GAS = 6000000n;
const samples = [], savedReceipts = new Map();

describe('Encrypted solo rival (official local mock; NOT Sepolia)', function () {
  let game, host, outsider, address, acl;
  beforeEach(async function () {
    expect(fhevm.isMock).to.equal(true);
    [host, outsider] = await ethers.getSigners();
    game = await (await ethers.getContractFactory('ApexFeint')).deploy();
    await game.waitForDeployment(); address = await game.getAddress();
    const config = await fhevm.getCoprocessorConfig(address);
    acl = new ethers.Contract(config.ACLAddress, ['event Allowed(address indexed caller,address indexed account,bytes32 handle)',
      'event AllowedForDecryption(address indexed caller,bytes32[] handlesList)', 'function isAllowed(bytes32,address) view returns(bool)',
      'function isAllowedForDecryption(bytes32) view returns(bool)'], ethers.provider);
  });
  function record(receipt, stage, window = null, raceId = 1) {
    const hcu = fhevm.computeTransactionHCU(receipt);
    expect(hcu.globalHCU).to.be.lessThan(20000000); expect(hcu.maxHCUDepth).to.be.lessThan(5000000);
    if (stage !== 'create') expect(fhevm.parseCoprocessorEvents(receipt.logs).filter(e => /Rand/.test(e.eventName))).to.have.length(0);
    samples.push({ mode: 'solo', stage, window, raceId, transactionHash: receipt.hash, blockNumber: receipt.blockNumber,
      globalHCU: hcu.globalHCU, maxHCUDepth: hcu.maxHCUDepth, gasUsed: Number(receipt.gasUsed) });
    savedReceipts.set(receipt.hash, receipt.toJSON());
    return receipt;
  }
  after(function () {
    const maxima = rows => Object.fromEntries(['globalHCU', 'maxHCUDepth', 'gasUsed'].map(key =>
      [key, rows.reduce((a, b) => !a || b[key] > a[key] ? b : a, null)]));
    const summary = { network: 'hardhat-official-mock-only', measuredAt: new Date().toISOString(),
      limits: { source: 'official HCU guide DEVNET; NOT confirmed current Sepolia', globalHCU: 20000000, maxHCUDepth: 5000000 },
      gasLimit: Number(GAS), samples, worst: maxima(samples), byStage: Object.fromEntries(['create', 'plan', 'publish'].map(stage =>
        [stage, maxima(samples.filter(s => s.stage === stage))])) };
    fs.writeFileSync(path.join(__dirname, '../reports/solo-hcu.json'), JSON.stringify(summary, null, 2) + '\n');
    for (const [kind, row] of Object.entries(summary.worst)) if (row)
      fs.writeFileSync(path.join(__dirname, `../reports/solo-worst-${kind}-receipt.json`), JSON.stringify(savedReceipts.get(row.transactionHash), null, 2) + '\n');
  });
  function events(receipt) {
    return receipt.logs.filter(l => l.address.toLowerCase() === address.toLowerCase()).map(l => game.interface.parseLog(l));
  }
  async function submit(orders, window = 0, id = 1, signer = host) {
    const p = await fhevm.createEncryptedInput(address, signer.address).add8(orders[0]).add8(orders[1]).encrypt();
    return game.connect(signer).submitPlan(id, window, p.handles[0], p.handles[1], p.inputProof, { gasLimit: GAS });
  }
  async function reveal(id = 1) {
    const r = await game.getRace(id), p = await fhevm.publicDecrypt([r.resultHandle]);
    return { value: Number(ethers.AbiCoder.defaultAbiCoder().decode(['uint8'], p.abiEncodedClearValues)[0]), proof: p.decryptionProof };
  }
  it('creates Active without a join and finishes with exactly seven successful receipts', async function () {
    const receipts = [record(await (await game.createSoloRace({ gasLimit: GAS })).wait(), 'create')];
    expect(events(receipts[0]).map(e => e.name)).to.deep.equal(['RaceCreated']);
    expect([...events(receipts[0])[0].args]).to.deep.equal([1n, host.address, ethers.ZeroAddress]);
    const initial = await game.getRace(1), block = await ethers.provider.getBlock(receipts[0].blockNumber);
    expect(initial.opponent).to.equal(ethers.ZeroAddress); expect(initial.phase).to.equal(1);
    expect(initial.submitted).to.equal(0); expect(initial.sector).to.equal(0); expect(initial.deadline).to.equal(block.timestamp + 1800);
    const draws = fhevm.parseCoprocessorEvents(receipts[0].logs).filter(e => e.eventName === 'FheRandBounded');
    expect(draws).to.have.length(3);
    for (const draw of draws) {
      expect(draw.args.upperBound).to.equal(4n);
      expect(await fhevm.debugger.decryptEuint(FhevmType.euint8, draw.args.result)).to.be.lessThan(4n);
    }
    await expect(game.connect(outsider).joinRace(1)).to.be.revertedWithCustomError(game, 'WrongPhase');
    for (let w = 0; w < 3; w++) {
      receipts.push(record(await (await submit([1, 0], w)).wait(), 'plan', w));
      expect(events(receipts.at(-1)).map(e => e.name)).to.deep.equal(['OrderSubmitted', 'SectorResolved']);
      const pending = await game.getRace(1);
      expect(pending.phase).to.equal(2); expect(pending.submitted).to.equal(3); expect(pending.deadline).to.equal(0);
      const p = await reveal();
      receipts.push(record(await (await game.connect(outsider).publishResult(1, w, p.value, p.proof)).wait(), 'publish', w));
      const state = await game.getRace(1);
      expect(state.phase).to.equal(w === 2 ? 3 : 1);
      if (w !== 2) { expect(state.submitted).to.equal(0); expect(state.sector).to.equal(w + 1); }
    }
    expect(receipts).to.have.length(7); expect(receipts.every(r => r.status === 1)).to.equal(true);
    expect(receipts.slice(1).flatMap(r => fhevm.parseCoprocessorEvents(r.logs)).filter(e => /Rand/.test(e.eventName))).to.have.length(0);
    fs.writeFileSync(path.join(__dirname, '../reports/solo-seven-receipts.json'), JSON.stringify({
      network: 'hardhat-official-mock-only', count: receipts.length, receipts: receipts.map(r => r.toJSON()) }, null, 2) + '\n');
    const finished = await game.getRace(1), oldPlans = await planHandles(1);
    await game.createSoloRace();
    expect(await game.raceCount()).to.equal(2); expect(await game.getRace(1)).to.deep.equal(finished);
    expect(await planHandles(1)).to.deep.equal(oldPlans);
    expect(await planHandles(2)).not.to.deep.equal(oldPlans);
    const fresh = await game.getRace(2), reserves = await game.getOwnResources(2);
    expect(fresh.phase).to.equal(1); expect(fresh.submitted).to.equal(0); expect(fresh.leader).to.equal(0); expect(fresh.resultHandle).to.equal(ethers.ZeroHash);
    expect(await fhevm.userDecryptEuint(FhevmType.euint8, reserves.tire, address, host)).to.equal(68);
    expect(await fhevm.userDecryptEuint(FhevmType.euint8, reserves.energy, address, host)).to.equal(66);
  });
  it('does not treat a zero-address eth_call as a rival player', async function () {
    await game.createSoloRace();
    await expect(ethers.provider.call({ to: address, from: ethers.ZeroAddress,
      data: game.interface.encodeFunctionData('getOwnResources', [1]) })).to.be.revertedWithCustomError(game, 'NotPlayer');
  });

  async function storageHandle(id, seat, offset) {
    const coder = ethers.AbiCoder.defaultAbiCoder(), inner = ethers.keccak256(coder.encode(['uint256', 'uint256'], [id, 1]));
    return ethers.provider.getStorage(address, BigInt(ethers.keccak256(coder.encode(['uint256', 'bytes32'], [seat, inner]))) + BigInt(offset));
  }
  async function planHandles(id) {
    const base = BigInt(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(['uint256', 'uint256'], [id, 3])));
    return Promise.all(Array.from({ length: 6 }, (_, i) => ethers.provider.getStorage(address, base + BigInt(i))));
  }
  function step(s, raw, sector, rival) {
    const leg = sector % 3, base = [210, 235, 220][leg];
    const order = require('./reference.cjs').action(raw, s.energy, sector);
    if (order === 2) return { tire: 100, energy: Math.min(100, s.energy + 12), total: s.total + base + 76 };
    const penalty = 100 - s.tire + (s.tire < 35 ? 36 : 0), covered = require('./reference.cjs').action(rival.order, rival.energy, sector) === 4;
    const delta = order === 1 ? -([45, 30, sector === 5 ? 54 : 40][leg])
      : order === 3 ? (covered ? 8 : -(sector === 5 ? 76 : 62)) : order === 4 ? 10 : 18;
    return { tire: Math.max(0, s.tire - (order === 1 || order === 3 ? 29 : order === 4 ? 15 : 8)),
      energy: order === 0 ? Math.min(100, s.energy + [18, 32, 24][leg]) : s.energy - ({ 1: 34, 3: 38, 4: 18 }[order]),
      total: s.total + base + penalty + delta };
  }
  it('funds every authored action across all 64 possible rival plans', function () {
    const plans = PLANS;
    expect(plans).to.have.length(64);
    for (const plan of plans) {
      let state = { tire: 68, energy: 66, total: 0 };
      for (let sector = 0; sector < 6; sector++) {
        const order = plan[sector];
        if (order === 1 || order === 3 || order === 4) expect(state.energy, `${plan} sector ${sector}`).to.be.at.least({ 1: 34, 3: 38, 4: 18 }[order]);
        if (order >= 3) expect(sector % 3).to.equal(2);
        state = step(state, order, sector, { order: 0, energy: 100 });
      }
    }
  });
  it('matches actual encrypted draws and every option to the deterministic reference without production debug getters', async function () {
    const covered = [new Set(), new Set(), new Set()], prefixes = new Set(), fixtures = [];
    // Sample genuine local-mock draws, never replace randomness or rewrite contract storage.
    // Fail explicitly at the bound rather than silently dropping an unseen option.
    for (let id = 1; id <= 192 && (prefixes.size !== 16 || covered.some(s => s.size !== 4)); id++) {
      const created = record(await (await game.createSoloRace({ gasLimit: GAS })).wait(), 'create', null, id);
      const draws = fhevm.parseCoprocessorEvents(created.logs).filter(e => e.eventName === 'FheRandBounded');
      expect(draws).to.have.length(3);
      // The pinned mock's event cursor is mutable: debugger decrypts must be serial.
      const choices = [];
      for (const draw of draws) choices.push(Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, draw.args.result)));
      const expected = require('./rival-profiles.cjs').fromDraws(choices);
      const handles = await planHandles(id);
      const actual = [];
      for (const h of handles) actual.push(Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, h)));
      expect(actual).to.deep.equal(expected);
      const key = choices.slice(0, 2).join(',');
      const needed = !prefixes.has(key) || choices.some((choice, w) => !covered[w].has(choice));
      prefixes.add(key);
      choices.forEach((choice, w) => covered[w].add(choice));
      if (!needed) continue;
      fixtures.push({ raceId: id, choices });
      let a = { tire: 68, energy: 66, total: 0 }, b = { ...a };
      // Exercise invalid values, role fallback, Attack/Cover, pit and Push against the sealed rival.
      const human = fixtures.length % 2 ? [1, 2, 4, 0, 0, 5] : [255, 3, 3, 1, 2, 5];
      for (let w = 0; w < 3; w++) {
        const before = await game.getRace(id);
        record(await (await submit(human.slice(w * 2, w * 2 + 2), w, id)).wait(), 'plan', w, id);
        for (let i = 0; i < 2; i++) {
          const sector = w * 2 + i;
          [a, b] = [step(a, human[sector], sector, { order: expected[sector], energy: b.energy }),
            step(b, expected[sector], sector, { order: human[sector], energy: a.energy })];
        }
        const resources = await game.getOwnResources(id);
        expect(await fhevm.userDecryptEuint(FhevmType.euint8, resources.tire, address, host)).to.equal(a.tire);
        expect(await fhevm.userDecryptEuint(FhevmType.euint8, resources.energy, address, host)).to.equal(a.energy);
        for (const [seat, state] of [[0, a], [1, b]]) for (const [offset, key, type] of [[0, 'tire', FhevmType.euint8], [1, 'energy', FhevmType.euint8], [2, 'total', FhevmType.euint16]])
          expect(await fhevm.debugger.decryptEuint(type, await storageHandle(id, seat, offset))).to.equal(state[key]);
        const pending = await game.getRace(id); expect(pending.leader).to.equal(before.leader); expect(pending.gapBucket).to.equal(before.gapBucket);
        const p = await reveal(id), gap = Math.abs(a.total - b.total);
        expect(p.value).to.equal((a.total === b.total ? 0 : a.total < b.total ? 1 : 2) + 4 * (gap === 0 ? 0 : gap < 40 ? 1 : gap < 90 ? 2 : 3));
        record(await (await game.connect(outsider).publishResult(id, w, p.value, p.proof)).wait(), 'publish', w, id);
        expect(await planHandles(id)).to.deep.equal(handles);
      }
      const finished = await game.getRace(id);
      await expect(submit([0, 0], 2, id)).to.be.revertedWithCustomError(game, 'WrongPhase');
      expect(await game.getRace(id)).to.deep.equal(finished);
    }
    expect(covered.map(s => [...s].sort())).to.deep.equal([[0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3]]);
    fs.writeFileSync(path.join(__dirname, '../reports/solo-option-coverage.json'), JSON.stringify({
      network: 'hardhat-official-mock-only', fixtures, prefixes: PREFIXES, finishes: FINISHES,
      correlatedPrefixesCovered: prefixes.size, allOptionsCovered: prefixes.size === 16, exhaustiveFundingPlans: 64 }, null, 2) + '\n');
  });

  it('keeps every random/intermediate/plan handle and rival telemetry private, including from address zero', async function () {
    const created = await (await game.createSoloRace()).wait();
    const initial = await game.getOwnResources(1), plans = await planHandles(1);
    async function check(receipt, permitted, result = ethers.ZeroHash) {
      const handles = [...new Set(fhevm.parseCoprocessorEvents(receipt.logs).map(e => e.args.result).filter(Boolean))];
      for (const h of handles) {
        expect(await acl.isAllowedForDecryption(h)).to.equal(h === result);
        expect(await acl.isAllowed(h, ethers.ZeroAddress)).to.equal(false);
        // Public 68/66 constants reuse host-wide handles; a prior PvP guest may already hold them.
        if (![initial.tire, initial.energy].includes(h)) expect(await acl.isAllowed(h, outsider.address)).to.equal(false);
        if (!permitted.includes(h)) expect(await acl.isAllowed(h, host.address)).to.equal(false);
      }
      const grants = receipt.logs.filter(l => l.address.toLowerCase() === acl.target.toLowerCase()).map(l => acl.interface.parseLog(l));
      for (const grant of grants.filter(e => e?.name === 'Allowed')) expect([address, host.address]).to.include(grant.args.account);
      expect(grants.filter(e => e?.name === 'Allowed' && e.args.account === ethers.ZeroAddress)).to.have.length(0);
      const pub = grants.filter(e => e?.name === 'AllowedForDecryption');
      expect(pub).to.have.length(result === ethers.ZeroHash ? 0 : 1);
      if (pub.length) expect([...pub[0].args.handlesList]).to.deep.equal([result]);
    }
    await check(created, [initial.tire, initial.energy]);
    const draws = fhevm.parseCoprocessorEvents(created.logs).filter(e => e.eventName === 'FheRandBounded');
    for (const h of [...plans, ...draws.map(d => d.args.result)]) {
      for (const signer of [host, outsider]) await expect(fhevm.userDecryptEuint(FhevmType.euint8, h, address, signer)).to.be.rejected;
      await expect(fhevm.publicDecrypt([h])).to.be.rejected;
    }
    for (let w = 0; w < 3; w++) {
      const p = await fhevm.createEncryptedInput(address, host.address).add8(5).add8(5).encrypt();
      const receipt = await (await game.submitPlan(1, w, p.handles[0], p.handles[1], p.inputProof, { gasLimit: GAS })).wait();
      const own = await game.getOwnResources(1), r = await game.getRace(1);
      await check(receipt, [own.tire, own.energy, ...p.handles.map(h => ethers.hexlify(h))], r.resultHandle);
      for (const offset of [0, 1, 2]) {
        const h = await storageHandle(1, 1, offset);
        expect(await acl.isAllowed(h, address)).to.equal(true);
        for (const signer of [host, outsider]) await expect(fhevm.userDecryptEuint(offset === 2 ? FhevmType.euint16 : FhevmType.euint8, h, address, signer)).to.be.rejected;
        await expect(fhevm.publicDecrypt([h])).to.be.rejected;
      }
      const output = await reveal(); await game.publishResult(1, w, output.value, output.proof);
    }
    await expect(game.connect(outsider).getOwnResources(1)).to.be.revertedWithCustomError(game, 'NotPlayer');
  });

  it('rejects unauthorized and malformed locks and stale/forged/cross-race publications without changing a sealed plan', async function () {
    await game.createSoloRace();
    const before = await game.getRace(1), plans = await planHandles(1);
    await expect(submit([0, 0], 0, 1, outsider)).to.be.revertedWithCustomError(game, 'NotPlayer');
    await expect(submit([0, 0], 1)).to.be.revertedWithCustomError(game, 'StaleSector');
    const p = await fhevm.createEncryptedInput(address, host.address).add8(1).add8(0).encrypt();
    await expect(game.submitPlan(1, 0, p.handles[0], p.handles[1], '0x', { gasLimit: GAS })).to.be.reverted;
    const other = await fhevm.createEncryptedInput(address, host.address).add8(2).add8(1).encrypt();
    await expect(game.submitPlan(1, 0, p.handles[0], other.handles[1], p.inputProof, { gasLimit: GAS })).to.be.reverted;
    expect(await game.getRace(1)).to.deep.equal(before); expect(await planHandles(1)).to.deep.equal(plans);
    await submit([0, 0]); const output = await reveal(), pending = await game.getRace(1);
    await expect(submit([0, 0])).to.be.revertedWithCustomError(game, 'WrongPhase');
    await expect(game.publishResult(1, 0, output.value, '0x')).to.be.reverted;
    await expect(game.publishResult(1, 0, output.value === 0 ? 5 : 0, output.proof)).to.be.reverted;
    await expect(game.publishResult(1, 1, output.value, output.proof)).to.be.revertedWithCustomError(game, 'StaleSector');
    expect(await game.getRace(1)).to.deep.equal(pending);
    await game.createSoloRace(); await submit([0, 0], 0, 2);
    await expect(game.publishResult(2, 0, output.value, output.proof)).to.be.reverted;
    expect(await game.getRace(1)).to.deep.equal(pending);
    await ethers.provider.send('evm_increaseTime', [36000]);
    await expect(game.abortRace(1)).to.be.revertedWithCustomError(game, 'WrongPhase');
    await expect(game.connect(outsider).publishResult(1, 0, output.value, output.proof)).to.emit(game, 'SectorPublished')
      .withArgs(1, 0, output.value % 4, Math.floor(output.value / 4), false);
    await expect(game.publishResult(1, 0, output.value, output.proof)).to.be.revertedWithCustomError(game, 'WrongPhase');
    await expect(submit([0, 0], 0)).to.be.revertedWithCustomError(game, 'StaleSector');
    await submit([0, 0], 1);
    await expect(game.publishResult(1, 1, output.value, output.proof)).to.be.reverted;
    expect(await planHandles(1)).to.deep.equal(plans);
  });

  it('aborts only expired missing-host windows, clears the score and keeps prior public proofs available', async function () {
    await game.createSoloRace(); const initial = await game.getRace(1), plans = await planHandles(1);
    await expect(game.abortRace(1)).to.be.revertedWithCustomError(game, 'NotExpired');
    await ethers.provider.send('evm_setNextBlockTimestamp', [Number(initial.deadline)]);
    await expect(submit([0, 0])).to.be.revertedWithCustomError(game, 'DeadlinePassed');
    await expect(game.connect(outsider).abortRace(1)).to.emit(game, 'RaceAborted').withArgs(1, 0, 0);
    const aborted = await game.getRace(1); expect(aborted.phase).to.equal(4); expect(aborted.deadline).to.equal(0); expect(aborted.resultHandle).to.equal(ethers.ZeroHash);
    await expect(submit([0, 0])).to.be.revertedWithCustomError(game, 'WrongPhase');
    expect(await planHandles(1)).to.deep.equal(plans);
    await game.createSoloRace(); await submit([0, 0], 0, 2); const pending = await game.getRace(2), output = await reveal(2);
    await game.connect(outsider).publishResult(2, 0, output.value, output.proof);
    const active = await game.getRace(2), block = await ethers.provider.getBlock('latest'); expect(active.deadline).to.equal(block.timestamp + 1800);
    await ethers.provider.send('evm_setNextBlockTimestamp', [Number(active.deadline)]);
    await expect(game.abortRace(2)).to.emit(game, 'RaceAborted').withArgs(2, 1, 0);
    const end = await game.getRace(2); expect(end.leader).to.equal(0); expect(end.gapBucket).to.equal(0);
    expect((await fhevm.publicDecrypt([pending.resultHandle])).decryptionProof).not.to.equal('0x');
    expect(await game.getRace(1)).to.deep.equal(aborted);
  });
});
