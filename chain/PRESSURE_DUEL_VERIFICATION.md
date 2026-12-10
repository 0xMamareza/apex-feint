# Pressure Duel — local contract verification

**Historical pre-upgrade evidence below.** The current shared-opening rival passes **99 tests**, the bounded aggregate balance/disclosure gate, and preserves the exact result encoding. Radio is dropped (5..255 Conserve everywhere). Current source hashes, **58** matched baseline/candidate receipts, **339** second-submit samples, costs and model limitations are in [INTEGRATION.md → Local upgrade verification](INTEGRATION.md#local-upgrade-verification). The rejected Radio benchmark is preserved in `reports/rejected-final-radio/`; historical original measurements below remain in `reports/upgrade-baseline/`. Neither archive is a current launch claim.

## Outcome and boundary

**78 combined local mock tests pass, including the 69 retained PvP regressions; no measured HCU/depth blocker against the documented devnet budget. Current Sepolia availability is unconfirmed.** Solo design/measurements: [local upgrade verification](INTEGRATION.md#local-upgrade-verification). Solidity compiles, the compiler ABI is exported, and both arrival orders complete the three-window match. No wallet, public deployment, network write, preview, commit, reset, or frontend edit was performed by this chain workstream.

Reproduce from `chain/` with **`node scripts/verify.cjs` in the foreground**. The runner canonicalizes Windows cwd casing, force-compiles, runs official Zama local mock tests, exports the ABI and checks it against the compiler artifact. Installed dependencies were reused, not reinstalled. Raw output: `reports/{compile,tests,abi-export}.log`; machine-readable result: `reports/verification.json`.

- Solidity 0.8.27, optimizer 800, viaIR, Cancun; runtime bytecode **12,864 bytes**.
- `@fhevm/solidity` 0.11.1; `@fhevm/host-contracts` 0.10.0; hardhat-plugin/mock-utils 0.4.2; local relayer-sdk 0.4.1; Hardhat 2.30.0; ethers 6.17.0.
- **34 ABI entries / 13 functions**. Added no-arg `createSoloRace() -> uint256 raceId`; all 33 pre-solo entries are snapshot-tested unchanged. The earlier batching added `submitPlan(uint256,uint8,bytes32,bytes32,bytes)` and `WINDOW_COUNT()`. Removed `submitOrder` and `resolveSector`. `publishResult(uint256,uint8,uint8,bytes)` selector and the Race tuple/event type signatures remain unchanged. The field historically called `sector` means **window 0..2**. Exact named ABI/events: [INTEGRATION.md](INTEGRATION.md).
- Original Race layout, mapping slots 0/1, raceCount slot 2 and first four Seat offsets retained; secondOrder appended at Seat offset 4.

## Confidential computation and tests

Two `.add8` calls share one builder/proof per player. `submitPlan` performs **two independent `FHE.fromExternal` calls**. The first accepted plan locks only; the second atomically processes window*2 and window*2+1 for both seats. Both pre-sector Cover predicates are encrypted and captured before either seat mutates. Only end-of-window own resources and one cumulative coarse result have decrypt permissions. There is no intermediate result or wallet-decryptable intermediate reserve, role-success output, or plaintext plan submission.

Observed test scope:

- One end-to-end atomic-window tracer failed first because `submitPlan` did not exist, then passed after batching; a Lighthouse tracer failed against Conserve-only behavior, then passed after encrypted simultaneous interaction was added.
- **25 role-pair scenarios**, each with **both complete-match arrival orders**, cover 0..4 against 0..4 on both Lighthouse sectors, comparing exact mock-debugger cumulative totals, private user-decrypted reserves and coarse output to an independent JS reference. Finished race state is checked before/after a later complete race and rejected mutations.
- **27 original 0/1/2 paired full transcripts** retain all three-action opening prefixes with varied second laps. Targeted extra transcripts cover invalid enums in both positions, roles outside Lighthouse, insufficient Push/Attack, Cover fallback at 16 energy, funded Cover at 20, funded Attack at 40, low tires, pits/caps and the final bonus. Original strategic regression remains **1873 vs 1420 ticks** (mixed plan beats six Pushes).
- Real official mock proof imports exercise wrong wallet/contract/type, empty proof, mixed second handle from another authentic proof, stale and duplicate calls. The second import's revert leaves the first seat, both resources, timer and mask unchanged; a capped retry succeeds.
- KMS public-decrypt tests reject forged/altered/duplicate, other-race and prior-window-handle proofs. Only window 2 publishes `finished=true`; ties and both leader directions are covered.
- ACL tests inspect real storage and low-level coprocessor operation handles, not just missing public getters. Exactly one `AllowedForDecryption` grant exists on second lock, none on first; wallet grants are exactly the four final resource handles. Intermediate operation handles are denied wallet/public access. Both players and outsider are denied cumulative tick decryption; opposing/outsider wallets and public decryption are denied updated resources. Original plans are not public-decryptable.
- Invitation and missing-plan deadlines are strict at `timestamp >= deadline`, first locks never extend them, abort clears pending orders and result without awarding a winner, and prior public output remains decryptable. AwaitingReveal cannot abort and anyone may relay its proof after an arbitrary wait.

The mock debugger reads exact test totals **only inside the local test runtime**; no production debug getter or new ACL grant was added. This is bounded circuit/reference coverage, not exhaustive enumeration, an external audit, or cryptographic/latency proof on a real network. Public metadata/coarse outputs and one's own chosen calls/reserves still permit deductions and collusion.

## HCU: both consecutive steps in one actual receipt

`fhevm.computeTransactionHCU(receipt)` accounts for the complete **second submit transaction**, including both players and both consecutive sectors, not just the Lighthouse or a single `_apply`. All **255 measured second submits** assert strict global/depth limits. The sampled circuit is fixed by the public window; encrypted action/energy branches are selected homomorphically.

| Window | Track sectors | Maximum global HCU | Maximum depth HCU | Maximum observed gas |
|---|---|---:|---:|---:|
| 0 | 0 + 1 | 8,299,376 | 1,567,000 | 2,182,762 |
| 1 | 2 + 3 | 10,805,632 | 1,622,000 | 2,697,842 |
| 2 | 4 + 5 | 10,805,632 | 1,677,000 | 2,695,004 |

The current official HCU guide explicitly describes **devnet** limits of **20,000,000 global HCU** and **5,000,000 depth HCU** per transaction.[1] Measured maxima leave **9,194,368 global** and **3,323,000 depth** below those numbers. This is **not confirmation of the current Sepolia limits**, host deployment/version, per-block availability, throughput, latency, or fees; no live host read or Sepolia execution was performed.

The installed pinned `@fhevm/host-contracts@0.10.0/contracts/HCULimit.sol` independently contains constants 20,000,000 / 5,000,000 (lines 50/54), reverting at **>=** either threshold (lines 1388–1449). Its per-transaction meter uses transient state and longest input-handle dependency depth. Tests therefore use strict `<` assertions. This pinned source is not proof the current Sepolia host runs that release.

Evidence:

- `reports/pressure-hcu.json`: every measured sample plus separately selected worst global, depth and gas rows, with real local transaction hashes/window/seat/block and explicit gas limit.
- `reports/pressure-worst-global-receipt.json`: worst-global receipt (also worst observed gas), including all logs. Its hash is mechanically cross-checked against `pressure-hcu.json.worstGlobal.transactionHash`; proof randomness changes hashes on rerun.
- `reports/pressure-worst-depth-receipt.json`: deepest complete-window receipt; its hash matches `pressure-hcu.json.worstDepth.transactionHash`.
- `reports/pressure-worst-gas-receipt.json`: separately retained maximum gas receipt.
- `reports/hcu-official.md`: actual current official Markdown retrieval; `reports/sources.json`: source/evidence ledger.

No solution was discarded or split into extra resolver transactions. The required two-step atomic solution passes the measured local budgets. If future actual host metering differs or exceeds a limit, that is a live acceptance blocker, not permission to claim availability or change cadence silently.

## Gas estimation race and explicit cap

**Use `gasLimit: 6_000_000n` for both seats' plan transactions as a local candidate.** Every normal plan test uses this explicit cap, regardless of the currently read mask. It is about **2.22x** the worst observed standard pair-proof receipt of **2,697,842 gas**. It is not a guaranteed bound for arbitrary proof lengths, signer counts or future host implementations, and it is not a fixed fee.

`test/Security.cjs` estimates both submissions while the window is empty. The guest sees **305,904 gas**. After the host locks, using that stale limit really fails; `debug_traceTransaction` captures **OutOfGas**, a status-0 receipt is retained, and all first-seat state is unchanged. The exact same guest pair/proof with the explicit cap succeeds, using **2,182,762 gas**, entering AwaitingReveal. This catches the parallel-wallet UX problem rather than relying on a hypothetical warning. Raw failure/success receipts, estimates, trace error summary and successful receipt HCU: `reports/pressure-gas-race.json`.

Pinned host inspection:

- `InputVerifier.sol:239–324` binds proof handles to user/contract/chain/type/index. It caches the combined proof **within the transaction** but still validates the second handle independently; first proof verification includes EIP-712 signature recovery and proof parsing.
- `FHEVMExecutor.sol:713–727` invokes verification, grants transient contract use and emits `VerifyInput` on each import. Both are present in the first lock's actual receipt.
- `HCULimit.sol:1388–1449` meters FHE complexity independently of EVM gas. There is **no HCU-to-gas conversion or fee quote** assumed here. The local receipt includes the actual installed mock host's EVM execution/log/storage costs, not real coprocessor wall time or relayer service charges.

Before enabling real writes, independently read the actual network/host transaction and block limits, verify SDK/config compatibility, measure genuine pair-proof first/second receipts for **all three windows and both arrival orders**, and tune the explicit cap and wallet fee ceilings against those results. Do not retry every failure automatically: reread phase/window/receipt and never replace authoritative proof settlement with client scoring. No live tuning or gas-fee guarantee is claimed.

## Files and remaining gates

Changed chain-only source/docs/runner: `contracts/ApexFeint.sol`, `scripts/verify.cjs`, `README.md`, `INTEGRATION.md`, this report. New active tests: `test/PressureDuel.cjs`, `test/Security.cjs`. Original obsolete single-sector test file was moved intact to `reports/legacy-six-sector-tests.cjs.txt`. ABI, compiler artifacts and verification/HCU/gas evidence were regenerated under `chain/`.

Still unverified: current Sepolia HCU/gas/deployment availability, real encrypted input/public-decryption service integration, browser wallet compatibility, chain latency/fees and external security audit. Existing pinned deprecated local SDK and previously recorded development-tool audit limitations were not changed or re-audited. No authorization for deployment, wallets or publishing is implied.

## Sources

[1] https://docs.zama.org/protocol/solidity-guides/development-guide/hcu.md — Official Zama HCU guide (devnet limits)
