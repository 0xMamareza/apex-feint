const { expect } = require('chai');
const { ethers, fhevm } = require('hardhat');
const { FhevmType } = require('@fhevm/hardhat-plugin');
const fs = require('node:fs');
const path = require('node:path');
const GAS = 6000000n;

describe('Pair-proof binding, lifecycle and privacy (official local mock only)', function () {
  let game, host, guest, outsider, address, acl;
  beforeEach(async function () {
    expect(fhevm.isMock).to.equal(true);
    [host, guest, outsider] = await ethers.getSigners();
    game = await (await ethers.getContractFactory('ApexFeint')).deploy();
    await game.waitForDeployment(); address = await game.getAddress();
    const config = await fhevm.getCoprocessorConfig(address);
    acl = new ethers.Contract(config.ACLAddress, ['event Allowed(address indexed caller,address indexed account,bytes32 handle)',
      'event AllowedForDecryption(address indexed caller,bytes32[] handlesList)', 'function isAllowed(bytes32,address) view returns(bool)',
      'function isAllowedForDecryption(bytes32) view returns(bool)'], ethers.provider);
  });
  async function start(id = 1) { await game.createRace(guest.address); await game.connect(guest).joinRace(id); }
  async function encrypt(signer, orders = [1, 0]) { return fhevm.createEncryptedInput(address, signer.address).add8(orders[0]).add8(orders[1]).encrypt(); }
  function send(signer, p, w = 0, id = 1, gasLimit = GAS) { return game.connect(signer).submitPlan(id, w, p.handles[0], p.handles[1], p.inputProof, { gasLimit }); }
  async function submit(signer, orders = [1, 0], w = 0, id = 1) { return send(signer, await encrypt(signer, orders), w, id); }
  async function reveal(id = 1) {
    const r = await game.getRace(id), p = await fhevm.publicDecrypt([r.resultHandle]);
    return { value: Number(ethers.AbiCoder.defaultAbiCoder().decode(['uint8'], p.abiEncodedClearValues)[0]), proof: p.decryptionProof };
  }
  async function slot(id, seat, offset) {
    const coder = ethers.AbiCoder.defaultAbiCoder(), inner = ethers.keccak256(coder.encode(['uint256', 'uint256'], [id, 1]));
    return ethers.provider.getStorage(address, BigInt(ethers.keccak256(coder.encode(['uint256', 'bytes32'], [seat, inner]))) + BigInt(offset));
  }
  function grants(receipt, name) { return receipt.logs.filter(l => l.address.toLowerCase() === acl.target.toLowerCase()).map(l => acl.interface.parseLog(l)).filter(e => e?.name === name); }
  async function lock(w = 0, id = 1) { await submit(host, [1, 0], w, id); await submit(guest, [2, 0], w, id); return reveal(id); }

  it('validates invitations, named joins, unknown races and resource callers', async function () {
    await expect(game.createRace(ethers.ZeroAddress)).to.be.revertedWithCustomError(game, 'InvalidOpponent');
    await expect(game.createRace(host.address)).to.be.revertedWithCustomError(game, 'InvalidOpponent');
    await expect(game.createRace(guest.address)).to.emit(game, 'RaceCreated').withArgs(1, host.address, guest.address);
    await expect(game.connect(outsider).joinRace(1)).to.be.revertedWithCustomError(game, 'NotOpponent');
    await expect(game.connect(guest).joinRace(1)).to.emit(game, 'RaceJoined').withArgs(1);
    await expect(game.connect(guest).joinRace(1)).to.be.revertedWithCustomError(game, 'WrongPhase');
    const r = await game.getRace(1); expect(r.host).to.equal(host.address); expect(r.opponent).to.equal(guest.address);
    expect(r.phase).to.equal(1); expect(r.sector).to.equal(0); expect(r.submitted).to.equal(0); expect(await game.TURN_TIMEOUT()).to.equal(1800);
    for (const action of [() => game.getRace(0), () => game.joinRace(99), () => game.abortRace(99)]) await expect(action()).to.be.revertedWithCustomError(game, 'UnknownRace');
    await expect(game.connect(outsider).getOwnResources(1)).to.be.revertedWithCustomError(game, 'NotPlayer');
  });
  it('checks both independent packed imports and atomically preserves the first lock when the second import fails', async function () {
    await start(); const hp = await encrypt(host, [1, 2]), gp = await encrypt(guest, [2, 1]);
    await expect(send(outsider, hp)).to.be.revertedWithCustomError(game, 'NotPlayer');
    await expect(send(host, hp, 1)).to.be.revertedWithCustomError(game, 'StaleSector');
    await expect(send(host, { ...hp, inputProof: '0x' })).to.be.reverted; await expect(send(guest, hp)).to.be.reverted;
    await send(host, hp); const before = await game.getRace(1), h0 = await slot(1, 0, 3), h1 = await slot(1, 0, 4);
    expect(h0).to.equal(ethers.hexlify(hp.handles[0])); expect(h1).to.equal(ethers.hexlify(hp.handles[1]));
    await expect(submit(host)).to.be.revertedWithCustomError(game, 'AlreadySubmitted');
    const other = await encrypt(guest, [0, 0]);
    await expect(send(guest, { ...gp, handles: [gp.handles[0], other.handles[1]] })).to.be.reverted;
    expect(await game.getRace(1)).to.deep.equal(before); expect(await slot(1, 0, 3)).to.equal(h0); expect(await slot(1, 0, 4)).to.equal(h1);
    expect(await slot(1, 1, 3)).to.equal(ethers.ZeroHash); expect(await slot(1, 1, 4)).to.equal(ethers.ZeroHash);
    await expect(send(guest, { ...gp, handles: [hp.handles[0], gp.handles[1]] })).to.be.reverted;
    await send(guest, gp); expect((await game.getRace(1)).phase).to.equal(2);
    await expect(submit(guest)).to.be.revertedWithCustomError(game, 'WrongPhase');
    const p = await reveal(); await game.publishResult(1, 0, p.value, p.proof);
    await expect(send(host, hp, 0)).to.be.revertedWithCustomError(game, 'StaleSector');
    await send(host, hp, 1); expect((await game.getRace(1)).submitted).to.equal(1); // explicit current-window reuse is allowed
  });
  it('binds proofs to the contract and validates the second handle type', async function () {
    await start(); const other = await (await ethers.getContractFactory('ApexFeint')).deploy();
    await other.waitForDeployment(); await other.createRace(guest.address); await other.connect(guest).joinRace(1);
    const hp = await encrypt(host);
    await expect(other.submitPlan(1, 0, hp.handles[0], hp.handles[1], hp.inputProof, { gasLimit: GAS })).to.be.reverted;
    const bad = await fhevm.createEncryptedInput(address, host.address).add8(1).add16(2).encrypt();
    await expect(send(host, bad)).to.be.reverted; expect((await game.getRace(1)).submitted).to.equal(0);
  });
  it('grants only final own resources and a single coarse output, never intermediate or cumulative outputs', async function () {
    await start(); const hp = await encrypt(host, [1, 2]), gp = await encrypt(guest, [0, 1]);
    const first = await (await send(host, hp)).wait(); expect(grants(first, 'AllowedForDecryption')).to.have.length(0);
    expect(fhevm.parseCoprocessorEvents(first.logs).filter(e => e.eventName === 'VerifyInput')).to.have.length(2);
    expect(grants(first, 'Allowed').filter(e => [host.address, guest.address].includes(e.args.account))).to.have.length(0);
    expect((await game.getRace(1)).resultHandle).to.equal(ethers.ZeroHash);
    const initial = await game.getOwnResources(1); expect(await fhevm.userDecryptEuint(FhevmType.euint8, initial.tire, address, host)).to.equal(68);
    const receipt = await (await send(guest, gp)).wait(), r = await game.getRace(1), pub = grants(receipt, 'AllowedForDecryption');
    expect(pub).to.have.length(1); expect([...pub[0].args.handlesList]).to.deep.equal([r.resultHandle]);
    const a = await game.getOwnResources(1), b = await game.connect(guest).getOwnResources(1);
    expect(grants(receipt, 'Allowed').filter(e => [host.address, guest.address].includes(e.args.account)).map(e => [e.args.account, e.args.handle])).to.have.deep.members([
      [host.address, a.tire], [host.address, a.energy], [guest.address, b.tire], [guest.address, b.energy]]);
    const handles = [...new Set(fhevm.parseCoprocessorEvents(receipt.logs).map(e => e.args.result).filter(Boolean))];
    expect(handles.length).to.be.greaterThan(80);
    for (const handle of handles) {
      expect(await acl.isAllowedForDecryption(handle)).to.equal(handle === r.resultHandle);
      if (![a.tire, a.energy, ...hp.handles.map(h => ethers.hexlify(h))].includes(handle)) expect(await acl.isAllowed(handle, host.address)).to.equal(false);
      if (![b.tire, b.energy, ...gp.handles.map(h => ethers.hexlify(h))].includes(handle)) expect(await acl.isAllowed(handle, guest.address)).to.equal(false);
    }
    for (const [seat, signer, own, other] of [[0, host, a, guest], [1, guest, b, host]]) {
      for (const handle of [own.tire, own.energy]) {
        expect(await fhevm.userDecryptEuint(FhevmType.euint8, handle, address, signer)).to.be.a('bigint');
        for (const wallet of [other, outsider]) await expect(fhevm.userDecryptEuint(FhevmType.euint8, handle, address, wallet)).to.be.rejected;
        await expect(fhevm.publicDecrypt([handle])).to.be.rejected;
      }
      const total = await slot(1, seat, 2);
      for (const wallet of [host, guest, outsider]) await expect(fhevm.userDecryptEuint(FhevmType.euint16, total, address, wallet)).to.be.rejected;
      await expect(fhevm.publicDecrypt([total])).to.be.rejected;
      expect(await slot(1, seat, 3)).to.equal(ethers.ZeroHash); expect(await slot(1, seat, 4)).to.equal(ethers.ZeroHash);
    }
    for (const handle of [...hp.handles, ...gp.handles]) await expect(fhevm.publicDecrypt([handle])).to.be.rejected;
  });
  it('keeps retired-code inputs, role predicates and intermediate reserves inaccessible to both wallets', async function () {
    await start();
    const pa = [1, 0, 0, 1, 1, 5], pb = [0, 0, 3, 1, 2, 5];
    for (let w = 0; w < 3; w++) {
      const hp = await encrypt(host, pa.slice(w * 2, w * 2 + 2)), gp = await encrypt(guest, pb.slice(w * 2, w * 2 + 2));
      await send(host, hp, w);
      const receipt = await (await send(guest, gp, w)).wait();
      const r = await game.getRace(1), a = await game.getOwnResources(1), b = await game.connect(guest).getOwnResources(1);
      if (w === 2) {
        expect(grants(receipt, 'AllowedForDecryption')).to.have.length(1);
        for (const handle of [...new Set(fhevm.parseCoprocessorEvents(receipt.logs).map(e => e.args.result).filter(Boolean))]) {
          expect(await acl.isAllowedForDecryption(handle)).to.equal(handle === r.resultHandle);
          for (const [signer, own, inputs] of [[host, a, hp], [guest, b, gp]]) {
            if (![own.tire, own.energy, ...inputs.handles.map(h => ethers.hexlify(h))].includes(handle))
              expect(await acl.isAllowed(handle, signer.address)).to.equal(false);
          }
        }
      }
      const p = await reveal(); await game.publishResult(1, w, p.value, p.proof);
    }
  });
  it('rejects forged, altered, stale-window, duplicate, prior-handle and other-race result proofs', async function () {
    await start(); const p = await lock();
    await expect(game.publishResult(1, 0, p.value, '0x')).to.be.reverted;
    await expect(game.publishResult(1, 0, p.value === 0 ? 5 : 0, p.proof)).to.be.reverted;
    await expect(game.publishResult(1, 1, p.value, p.proof)).to.be.revertedWithCustomError(game, 'StaleSector');
    await expect(game.connect(outsider).publishResult(1, 0, p.value, p.proof)).to.emit(game, 'SectorPublished').withArgs(1, 0, p.value % 4, Math.floor(p.value / 4), false);
    const next = await game.getRace(1); expect(next.sector).to.equal(1); expect(next.submitted).to.equal(0); expect(next.resultHandle).to.equal(ethers.ZeroHash);
    await expect(game.publishResult(1, 0, p.value, p.proof)).to.be.revertedWithCustomError(game, 'WrongPhase');
    await lock(1); await expect(game.publishResult(1, 1, p.value, p.proof)).to.be.reverted;
    await start(2); const another = await lock(0, 2);
    await expect(game.publishResult(2, 0, p.value, p.proof)).to.be.reverted; expect((await game.getRace(2)).phase).to.equal(2);
    await game.connect(outsider).publishResult(2, 0, another.value, another.proof);
  });
  it('aborts expired invitations/incomplete windows without extending the timer or revealing either order', async function () {
    await game.createRace(guest.address); const lobby = await game.getRace(1);
    await expect(game.abortRace(1)).to.be.revertedWithCustomError(game, 'NotExpired');
    await ethers.provider.send('evm_setNextBlockTimestamp', [Number(lobby.deadline)]);
    await expect(game.connect(guest).joinRace(1)).to.be.revertedWithCustomError(game, 'DeadlinePassed');
    await expect(game.connect(outsider).abortRace(1)).to.emit(game, 'RaceAborted').withArgs(1, 0, 0);
    await start(2); const initial = await game.getRace(2), hp = await encrypt(host, [3, 4]);
    await send(host, hp, 0, 2); expect((await game.getRace(2)).deadline).to.equal(initial.deadline);
    const gp = await encrypt(guest); await ethers.provider.send('evm_setNextBlockTimestamp', [Number(initial.deadline)]);
    await expect(send(guest, gp, 0, 2)).to.be.revertedWithCustomError(game, 'DeadlinePassed'); expect((await game.getRace(2)).submitted).to.equal(1);
    await expect(game.abortRace(2)).to.emit(game, 'RaceAborted').withArgs(2, 0, 1);
    const aborted = await game.getRace(2); expect(aborted.phase).to.equal(4); expect(aborted.deadline).to.equal(0);
    expect(aborted.leader).to.equal(0); expect(aborted.gapBucket).to.equal(0); expect(aborted.resultHandle).to.equal(ethers.ZeroHash);
    expect(await slot(2, 0, 3)).to.equal(ethers.ZeroHash); expect(await slot(2, 0, 4)).to.equal(ethers.ZeroHash);
    for (const h of hp.handles) await expect(fhevm.publicDecrypt([h])).to.be.rejected;
    await expect(send(guest, gp, 0, 2)).to.be.revertedWithCustomError(game, 'WrongPhase');
  });
  it('keeps known outputs permissionlessly publishable indefinitely and cannot abort them', async function () {
    await start(); const p = await lock(), pending = await game.getRace(1); expect(pending.deadline).to.equal(0);
    await ethers.provider.send('evm_increaseTime', [36000]); await expect(game.abortRace(1)).to.be.revertedWithCustomError(game, 'WrongPhase');
    await game.connect(outsider).publishResult(1, 0, p.value, p.proof);
    const active = await game.getRace(1), latest = await ethers.provider.getBlock('latest'); expect(active.deadline).to.equal(latest.timestamp + 1800);
    await ethers.provider.send('evm_setNextBlockTimestamp', [Number(active.deadline)]); await game.abortRace(1);
    expect((await game.getRace(1)).leader).to.equal(0); expect((await fhevm.publicDecrypt([pending.resultHandle])).decryptionProof).not.to.equal('0x');
  });
  it('reproduces stale first-seat estimates and preserves the first lock on OOG before a capped successful retry', async function () {
    await start(); const hp = await encrypt(host, [1, 2]), gp = await encrypt(guest, [0, 1]);
    const [hostEstimate, guestEstimate] = await Promise.all([game.submitPlan.estimateGas(1, 0, hp.handles[0], hp.handles[1], hp.inputProof),
      game.connect(guest).submitPlan.estimateGas(1, 0, gp.handles[0], gp.handles[1], gp.inputProof)]);
    await send(host, hp); const before = await game.getRace(1); let error;
    try { await (await send(guest, gp, 0, 1, guestEstimate)).wait(); } catch (e) { error = e; }
    expect(error, 'stale low gas must fail').not.to.equal(undefined);
    const failedReceipt = await ethers.provider.getTransactionReceipt(error.transactionHash);
    const trace = await ethers.provider.send('debug_traceTransaction', [error.transactionHash, { disableMemory: true, disableStack: true, disableStorage: true }]);
    const gasErrors = trace.structLogs.filter(s => s.error);
    expect(failedReceipt.status).to.equal(0);
    expect(gasErrors.some(s => JSON.stringify(s.error).includes('OutOfGas'))).to.equal(true);
    expect(await game.getRace(1)).to.deep.equal(before); expect(await slot(1, 0, 3)).to.equal(ethers.hexlify(hp.handles[0])); expect(await slot(1, 1, 3)).to.equal(ethers.ZeroHash);
    const receipt = await (await send(guest, gp)).wait(); expect(receipt.gasUsed).to.be.greaterThan(guestEstimate); expect(receipt.gasUsed).to.be.lessThan(GAS);
    expect((await game.getRace(1)).phase).to.equal(2);
    fs.writeFileSync(path.join(__dirname, '../reports/pressure-gas-race.json'), JSON.stringify({ network: 'hardhat-official-mock-only',
      hostEstimate: Number(hostEstimate), guestEstimate: Number(guestEstimate), secondGasUsed: Number(receipt.gasUsed), explicitPlanGasLimit: Number(GAS),
      failedReceipt: failedReceipt.toJSON(), gasErrors,
      secondReceipt: receipt.toJSON(), hcu: fhevm.computeTransactionHCU(receipt) }, null, 2) + '\n');
  });
});
