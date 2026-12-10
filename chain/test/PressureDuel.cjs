const { expect } = require('chai');
const { ethers, fhevm } = require('hardhat');
const { FhevmType } = require('@fhevm/hardhat-plugin');
const fs = require('node:fs');
const path = require('node:path');
// Both wallets must budget for the second-seat branch, even when estimating an empty window.
const PLAN_GAS_LIMIT = 6000000n;
const hcuSamples = [];
const receipts = new Map();

describe('Pressure Duel (official local FHE mock; NOT Sepolia)', function () {
  let game, host, guest, outsider, address, label;
  beforeEach(async function () {
    label = this.currentTest.title;
    expect(fhevm.isMock, 'local-only suite').to.equal(true);
    [host, guest, outsider] = await ethers.getSigners();
    game = await (await ethers.getContractFactory('ApexFeint')).deploy();
    await game.waitForDeployment();
    address = await game.getAddress();
  });
  async function start(id = 1) {
    await game.createRace(guest.address);
    await game.connect(guest).joinRace(id);
  }
  async function encrypt(signer, orders) {
    return fhevm.createEncryptedInput(address, signer.address).add8(orders[0]).add8(orders[1]).encrypt();
  }
  async function submit(signer, orders, window = 0, id = 1) {
    const p = await encrypt(signer, orders);
    const tx = await game.connect(signer).submitPlan(id, window, p.handles[0], p.handles[1], p.inputProof, { gasLimit: PLAN_GAS_LIMIT });
    const receipt = await tx.wait();
    const hcu = fhevm.computeTransactionHCU(receipt);
    if (events(receipt).some(e => e.name === 'SectorResolved')) {
      expect(hcu.globalHCU).to.be.lessThan(20000000);
      expect(hcu.maxHCUDepth).to.be.lessThan(5000000);
      hcuSamples.push({ test: label, window, raceId: id, secondSeat: signer.address === host.address ? 'host' : 'opponent',
        transactionHash: receipt.hash, blockNumber: receipt.blockNumber, globalHCU: hcu.globalHCU,
        maxHCUDepth: hcu.maxHCUDepth, gasUsed: Number(receipt.gasUsed), gasLimit: Number(PLAN_GAS_LIMIT) });
      receipts.set(receipt.hash, receipt.toJSON());
    }
    return tx;
  }
  after(function () {
    const worstGlobal = hcuSamples.reduce((a, b) => !a || b.globalHCU > a.globalHCU ? b : a, null);
    const worstDepth = hcuSamples.reduce((a, b) => !a || b.maxHCUDepth > a.maxHCUDepth ? b : a, null);
    const worstGas = hcuSamples.reduce((a, b) => !a || b.gasUsed > a.gasUsed ? b : a, null);
    const summary = { network: 'hardhat-official-mock-only', measuredAt: new Date().toISOString(),
      limits: { source: 'official HCU guide DEVNET; NOT confirmed current Sepolia', globalHCU: 20000000, maxHCUDepth: 5000000 },
      planGasLimit: Number(PLAN_GAS_LIMIT), samples: hcuSamples, worstGlobal, worstDepth, worstGas };
    fs.writeFileSync(path.join(__dirname, '../reports/pressure-hcu.json'), JSON.stringify(summary, null, 2) + '\n');
    for (const [kind, row] of Object.entries({ global: worstGlobal, depth: worstDepth, gas: worstGas })) {
      if (row) fs.writeFileSync(path.join(__dirname, `../reports/pressure-worst-${kind}-receipt.json`), JSON.stringify(receipts.get(row.transactionHash), null, 2) + '\n');
    }
    const matched = hcuSamples.filter(row => row.window === 2 && /roles (0 vs 0|5 vs 5),/.test(row.test));
    fs.writeFileSync(path.join(__dirname, '../reports/radio-arrival-receipts.json'), JSON.stringify({
      network: 'hardhat-official-mock-only', samples: matched, receipts: matched.map(row => receipts.get(row.transactionHash)) }, null, 2) + '\n');
    console.log('      worst second-submit global/depth/gas:', worstGlobal?.globalHCU, worstDepth?.maxHCUDepth, worstGas?.gasUsed);
  });
  async function own(signer, id = 1) {
    const r = await game.connect(signer).getOwnResources(id);
    return {
      tire: Number(await fhevm.userDecryptEuint(FhevmType.euint8, r.tire, address, signer)),
      energy: Number(await fhevm.userDecryptEuint(FhevmType.euint8, r.energy, address, signer)),
    };
  }
  async function reveal(id = 1) {
    const r = await game.getRace(id);
    const p = await fhevm.publicDecrypt([r.resultHandle]);
    return { value: Number(ethers.AbiCoder.defaultAbiCoder().decode(['uint8'], p.abiEncodedClearValues)[0]), proof: p.decryptionProof };
  }
  async function publish(window, id = 1) {
    const p = await reveal(id);
    await game.connect(outsider).publishResult(id, window, p.value, p.proof);
    return p;
  }
  function events(receipt) {
    return receipt.logs.filter(l => l.address.toLowerCase() === address.toLowerCase()).map(l => game.interface.parseLog(l));
  }

  function step(state, raw, sector, rival) {
    const leg = sector % 3, base = [210, 235, 220][leg];
    const lighthouse = leg === 2;
    const order = require('./reference.cjs').action(raw, state.energy, sector);
    if (order === 2) return { tire: 100, energy: Math.min(100, state.energy + 12), total: state.total + base + 76 };
    const penalty = 100 - state.tire + (state.tire < 35 ? 36 : 0);
    const covered = require('./reference.cjs').action(rival.order, rival.energy, sector) === 4;
    const delta = order === 1 ? -([45, 30, sector === 5 ? 54 : 40][leg])
      : order === 3 ? (covered ? 8 : -(sector === 5 ? 76 : 62)) : order === 4 ? 10 : 18;
    return {
      tire: Math.max(0, state.tire - (order === 1 || order === 3 ? 29 : order === 4 ? 15 : 8)),
      energy: order === 0 ? Math.min(100, state.energy + [18, 32, 24][leg]) : state.energy - ({ 1: 34, 3: 38, 4: 18 }[order]),
      total: state.total + base + penalty + delta,
    };
  }
  function pair(a, b, ordersA, ordersB, window) {
    for (let i = 0; i < 2; i++) {
      [a, b] = [step(a, ordersA[i], window * 2 + i, { order: ordersB[i], energy: b.energy }),
        step(b, ordersB[i], window * 2 + i, { order: ordersA[i], energy: a.energy })];
    }
    return [a, b];
  }
  async function seatHandle(id, seat, offset) {
    // Solidity private is not secret: original nested mapping slot 1, total offset 2.
    const coder = ethers.AbiCoder.defaultAbiCoder();
    const inner = ethers.keccak256(coder.encode(['uint256', 'uint256'], [id, 1]));
    const slot = BigInt(ethers.keccak256(coder.encode(['uint256', 'bytes32'], [seat, inner]))) + BigInt(offset);
    return ethers.provider.getStorage(address, slot);
  }
  async function assertState(a, b, id = 1) {
    for (const [seat, signer, state] of [[0, host, a], [1, guest, b]]) {
      expect(await own(signer, id)).to.deep.equal({ tire: state.tire, energy: state.energy });
      // MOCK DEBUGGER ONLY: does not grant either wallet any ACL permission.
      expect(await fhevm.debugger.decryptEuint(FhevmType.euint16, await seatHandle(id, seat, 2))).to.equal(state.total);
    }
    const gap = Math.abs(a.total - b.total);
    const bucket = gap === 0 ? 0 : gap < 40 ? 1 : gap < 90 ? 2 : 3;
    expect((await reveal(id)).value).to.equal((a.total === b.total ? 0 : a.total < b.total ? 1 : 2) + 4 * bucket);
  }

  it('uses simultaneous pre-sector Cover validity to block Attack on Lighthouse', async function () {
    await start();
    let a = { tire: 68, energy: 66, total: 0 }, b = { ...a };
    await submit(host, [0, 0]); await submit(guest, [0, 0]);
    [a, b] = pair(a, b, [0, 0], [0, 0], 0);
    await publish(0);
    await submit(host, [3, 0], 1); await submit(guest, [4, 0], 1);
    [a, b] = pair(a, b, [3, 0], [4, 0], 1);
    await assertState(a, b);
  });

  it('atomically applies two consecutive sectors only when the second proven plan locks', async function () {
    await start();
    const initial = await game.getRace(1);
    const first = await (await submit(host, [1, 0])).wait();
    expect(events(first).map(e => e.name)).to.deep.equal(['OrderSubmitted']);
    const locked = await game.getRace(1);
    expect(locked.submitted).to.equal(1);
    expect(locked.phase).to.equal(1);
    expect(locked.deadline).to.equal(initial.deadline);
    expect(locked.resultHandle).to.equal(ethers.ZeroHash);
    expect(await own(host)).to.deep.equal({ tire: 68, energy: 66 });
    const second = await (await submit(guest, [2, 0])).wait();
    expect(events(second).map(e => e.name)).to.deep.equal(['OrderSubmitted', 'SectorResolved']);
    expect(await own(host)).to.deep.equal({ tire: 31, energy: 64 });
    expect(await own(guest)).to.deep.equal({ tire: 92, energy: 100 });
    const pending = await game.getRace(1);
    expect(pending.phase).to.equal(2);
    expect(pending.submitted).to.equal(3);
    expect(pending.deadline).to.equal(0);
    expect(pending.resultHandle).not.to.equal(ethers.ZeroHash);
    expect((await reveal()).value).to.equal(5);
    await publish(0);
    const next = await game.getRace(1);
    expect(next.sector).to.equal(1);
    expect(next.phase).to.equal(1);
    expect(next.submitted).to.equal(0);
  });

  async function transcript(planA, planB, id = 1, guestFirst = false) {
    await start(id);
    let a = { tire: 68, energy: 66, total: 0 }, b = { ...a };
    const publicResults = [];
    for (let window = 0; window < 3; window++) {
      const pa = planA.slice(window * 2, window * 2 + 2), pb = planB.slice(window * 2, window * 2 + 2);
      const before = await game.getRace(id);
      const resourcesA = await game.getOwnResources(id), resourcesB = await game.connect(guest).getOwnResources(id);
      if (guestFirst) await submit(guest, pb, window, id);
      else await submit(host, pa, window, id);
      const singleLock = await game.getRace(id);
      expect(singleLock.submitted).to.equal(guestFirst ? 2 : 1);
      expect(singleLock.phase).to.equal(1);
      expect(singleLock.deadline).to.equal(before.deadline);
      expect(singleLock.resultHandle).to.equal(ethers.ZeroHash);
      expect(await game.getOwnResources(id)).to.deep.equal(resourcesA);
      expect(await game.connect(guest).getOwnResources(id)).to.deep.equal(resourcesB);
      if (guestFirst) await submit(host, pa, window, id);
      else await submit(guest, pb, window, id);
      [a, b] = pair(a, b, pa, pb, window);
      await assertState(a, b, id);
      const pending = await game.getRace(id);
      expect(pending.sector).to.equal(window);
      expect(pending.phase).to.equal(2);
      expect(pending.deadline).to.equal(0);
      expect(pending.leader).to.equal(before.leader);
      expect(pending.gapBucket).to.equal(before.gapBucket);
      const p = await reveal(id);
      const published = await (await game.connect(outsider).publishResult(id, window, p.value, p.proof)).wait();
      const e = events(published).find(e => e.name === 'SectorPublished');
      expect([...e.args]).to.deep.equal([BigInt(id), BigInt(window), BigInt(p.value % 4), BigInt(Math.floor(p.value / 4)), window === 2]);
      publicResults.push(p.value);
      expect((await game.getRace(id)).phase).to.equal(window === 2 ? 3 : 1);
    }
    return { a, b, publicResults };
  }

  for (let attack = 0; attack < 6; attack++) {
    for (let defence = 0; defence < 6; defence++) {
      it(`matches both arrival orders, Lighthouse roles ${attack} vs ${defence}, through all three windows`, async function () {
        const pa = [0, 0, attack, 0, 0, attack], pb = [0, 0, defence, 0, 0, defence];
        const hostFirst = await transcript(pa, pb);
        const firstHistory = await game.getRace(1);
        const guestFirst = await transcript(pa, pb, 2, true);
        expect(guestFirst).to.deep.equal(hostFirst);
        expect(await game.getRace(1)).to.deep.equal(firstHistory);
        expect(await game.CALL_COUNT()).to.equal(6);
        expect(await game.WINDOW_COUNT()).to.equal(3);
        const finished = await game.getRace(1);
        await expect(submit(host, [0, 0], 2)).to.be.revertedWithCustomError(game, 'WrongPhase');
        await expect(game.abortRace(1)).to.be.revertedWithCustomError(game, 'WrongPhase');
        await expect(game.connect(guest).joinRace(1)).to.be.revertedWithCustomError(game, 'WrongPhase');
        expect(await game.getRace(1)).to.deep.equal(finished);
      });
    }
  }
  const laps = Array.from({ length: 27 }, (_, n) => [Math.floor(n / 9), Math.floor(n / 3) % 3, n % 3]);
  const plans = laps.map((lap, n) => [...lap, ...laps[(n * 5 + 2) % 27]]);
  for (const [index, plan] of plans.entries()) {
    it(`preserves original 0/1/2 economy: ${plan.join('')} vs ${plans[(index * 7) % 27].join('')}`, async function () {
      await transcript(plan, plans[(index * 7) % 27]);
    });
  }
  for (const [name, a, b] of [
    ['insufficient Attack conserves, valid Cover still pays', [0, 1, 3, 2, 2, 3], [0, 0, 0, 0, 0, 4]],
    ['invalid Cover does not block a funded Attack', [0, 0, 3, 1, 2, 3], [0, 1, 4, 0, 1, 4]],
    ['funded low-energy Cover still blocks Attack (20 energy versus 16-energy fallback fixture)', [0, 0, 3, 1, 2, 3], [1, 0, 0, 1, 1, 4]],
    ['insufficient Push and Attack use full conserve', [1, 1, 1, 1, 1, 3], [1, 1, 1, 1, 1, 0]],
    ['roles outside Lighthouse default to conserve', [3, 4, 0, 3, 4, 0], [0, 0, 0, 0, 0, 0]],
    ['invalid enums in either position default to conserve', [255, 6, 255, 6, 6, 255], [0, 0, 0, 0, 0, 0]],
    ['retired Radio conserves in every slot including both Lighthouses', [5, 5, 5, 5, 5, 5], [0, 0, 0, 0, 0, 0]],
    ['retired Radio conserves at low reserves against a bluff', [1, 0, 0, 1, 1, 5], [1, 0, 0, 1, 1, 5]],
    ['retired Radio conserves at both high and low reserves', [0, 0, 3, 1, 2, 5], [1, 0, 0, 1, 1, 5]],
    ['retired Radio conserves with insufficient role energy', [1, 0, 3, 0, 1, 5], [0, 0, 0, 0, 0, 0]],
  ]) {
    it(name, async function () { await transcript(a, b); });
  }
  it('retired Radio does not Cover a funded final Attack, in both arrival orders', async function () {
    const pa = [1, 0, 0, 1, 1, 5], pb = [0, 0, 3, 1, 2, 3];
    const expected = require('./reference.cjs').race(pa, pb);
    expect(expected.actions[5]).to.deep.equal([0, 3]);
    for (const guestFirst of [false, true]) {
      const id = guestFirst ? 2 : 1;
      await start(id);
      for (let w = 0; w < 3; w++) {
        const seats = guestFirst ? [[guest, pb], [host, pa]] : [[host, pa], [guest, pb]];
        for (const [signer, p] of seats) await submit(signer, p.slice(w * 2, w * 2 + 2), w, id);
        if (w === 2) await assertState(expected.a, expected.b, id);
        await publish(w, id);
      }
    }
  });
  it('retains the original strategic win over six Pushes', async function () {
    const r = await transcript([1, 1, 1, 1, 1, 1], [1, 2, 0, 1, 0, 1]);
    expect([r.a.total, r.b.total]).to.deep.equal([1873, 1420]);
    expect((await game.getRace(1)).leader).to.equal(2);
  });
});
