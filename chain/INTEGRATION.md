# APEX FEINT — contract/frontend interface

**Scope:** the technical verification and benchmarks below use Zama's official local Hardhat FHE mock. For the existing Sepolia deployment and independently verified live races, see the [project README](../README.md#confidential-race-cadence). Generated reports and historical experiment archives are not part of this source distribution; the checked-in mock baseline inputs are retained so the current verification can be rerun.

Compiled ABI: `chain/abi/ApexFeint.json` (JSON ABI array, importable by viem/ethers). Source: `chain/contracts/ApexFeint.sol`. Six sectors are batched into **three zero-based decision windows 0–2**. The historical tuple/event field `sector` now means **window**, not track sector. Window 0 runs sectors 0/1; window 1 runs 2/3; window 2 runs 4/5. Neither time nor reserves reset at the lap line.

## Final deterministic rules

Both drivers start at tire **68**, energy **66**, encrypted cumulative ticks **0**. Lower total wins. Public base ticks by leg (`sector % 3`): **[210, 235, 220]** on each lap.

- **0 / Conserve:** pre-action tire penalty `(100 - tire)` plus **36** if tire `<35`; add base + penalty + **18** ticks; tire `max(0,tire-8)`; recharge **[18, 32, 24]**, capped at **100**.
- **1 / Push:** if energy is at least **34**, add base + pre-action penalty minus **[45, 30, 40]** ticks by leg. The final sector (5) saves **54** ticks instead of 40; tire `max(0,tire-29)`; energy `energy-34`. Otherwise apply Conserve in full. No encrypted predicate is publicly revealed.
- **2 / Pit:** add base + **76** ticks, **without** the pre-action tire penalty; tire **100**; energy `min(100,energy+12)`.
- **3 / Attack, Lighthouse only (sectors 2 and 5):** requires pre-sector energy **>=38**, otherwise Conserve in full. Uses **38 energy**, **29 tires** (floor zero). Costs base + pre-action tire penalty **minus 62 ticks** (minus **76** on sector 5) unless the opponent selected a valid funded Cover; then costs base + penalty **plus 8**. Both funded Attacks receive the unobstructed bonus.
- **4 / Cover, Lighthouse only:** requires pre-sector energy **>=18**, otherwise Conserve in full. Uses **18 energy**, **15 tires** (floor zero); costs base + pre-action penalty **plus 10**, attacked or not. Both wallets may choose either role. Validity is snapshotted for **both seats before either changes**; arrival order cannot affect it.
- **Radio is not included in this candidate. Codes 5..255 apply Conserve in full at every sector**, including both Lighthouses. Offer only 0..4 in the frontend. The prior final-only Radio behavior is retired, not an alias to Attack or Cover. Existing 0..4 rules are unchanged; 3/4 still Conserve outside Lighthouse.
- Moving the same contingency to the first Lighthouse adds no strategy: all nine reachable opening pairs leave **at least 44 energy**, above its Attack threshold of 38. All **405 first-Radio scripts × 64 rivals = 25,920** comparisons exactly match explicit Attack, including resources, cumulative totals and output history. The terminal variant weakly dominated Attack and added **6.00% final HCU** without lasting reserve consequences. Keep explicit Attack/Cover/Conserve instead of another control. Counterfactual model and preserved real final-Radio benchmark are below.
- Resources use `euint8`; cumulative ticks and intermediate tick arithmetic use `euint16`. Each plan has **two independent `externalEuint8` imports using the same combined contract-and-sender-bound input proof**. Neither action is plaintext calldata.

## ABI calls and canonical flow

```text
createRace(address opponent) -> uint256 raceId              // host wallet; emits RaceCreated
createSoloRace() -> uint256 raceId                          // host wallet; Active immediately; no join
joinRace(uint256 raceId)                                    // named opponent only
submitPlan(uint256 raceId,uint8 expectedWindow,bytes32 first,bytes32 second,bytes inputProof)
publishResult(uint256 raceId,uint8 expectedWindow,uint8 result,bytes decryptionProof)
abortRace(uint256 raceId)                                    // anyone; expired missing-input races only
getRace(uint256 raceId) -> Race
getOwnResources(uint256 raceId) -> (bytes32 tire,bytes32 energy) // call from player's address
raceCount() -> uint256
TURN_TIMEOUT() -> uint64                                     // 1800 seconds
CALL_COUNT() -> uint8                                         // 6; client verifies on connect
WINDOW_COUNT() -> uint8                                       // 3; client verifies on connect
confidentialProtocolId() -> uint256                           // inherited official network config
```

`getRace` returns the tuple, in this order:

```text
(address host,address opponent,uint8 phase,uint8 sector,uint8 submitted,
 uint64 deadline,uint8 leader,uint8 gapBucket,bytes32 resultHandle)
```

Phase enum: **0 Lobby**, **1 Active**, **2 AwaitingReveal**, **3 Finished**, **4 Aborted**.
Submission bitmask: **0 none**, **1 host**, **2 opponent**, **3 both**. In solo, Active always has **0** (rival already sealed), and AwaitingReveal/Finished have **3** (host plus pre-locked rival). No artificial bot `OrderSubmitted` or `RaceJoined` event is emitted. One immutable two-action plan per human seat per window, no replacement. `expectedWindow` rejects delayed/stale transactions. A player may intentionally reuse their own proven input with an explicitly current window; this is not a stale-transaction bypass. `submitOrder` and standalone `resolveSector` are **removed**, not deprecated aliases.

1. For PvP the host supplies the specific nonzero opponent address; parse `RaceCreated` from the receipt, never guess `raceCount` under concurrency.
2. Opponent joins before deadline. Each wallet creates **one** encrypted input builder for the exact contract and its own address: `.add8(first).add8(second).encrypt()`. Submit both handles **in sector order**, with that single proof and the current window. Do not pack the two calls into one integer or generate two unrelated proofs.
3. First accepted submission locks its pair only. Second accepted submission, by **either** seat, atomically runs **both sectors for both drivers**, updates final private reserves, creates one coarse handle and enters AwaitingReveal. No resolver transaction, intermediate decryption, frontend scoring, or backend authority exists. A reverted second transaction leaves the first seat and timer intact.
4. After the second receipt, read the current `resultHandle` (not a cached pre-transaction handle). Request public decryption of **this handle only**. Pending/failed relayer responses are retryable, not wins or losses.
5. Decode the SDK's `abiEncodedClearValues` as exactly one ABI `uint8`; send `publishResult(raceId, expectedWindow, result, decryptionProof)`. `FHE.checkSignatures` binds the value/proof to the stored handle. Anyone may relay. An SDK response alone does not finalize the contract.
6. Read back `getRace`. Published windows 0/1 advance with a cleared mask/handle and fresh deadline; **window 2 alone finishes**. In Active/AwaitingReveal, leader/bucket remain the last published cumulative result (initially 0), not a newly verified result. An ideal complete match is create + join + three times (two plans + publish): **11 transactions**, before retries.

### Encrypted single-player: the same resolver and proof path

**Mode is determined only by `getRace().opponent === address(0)`.** The Race tuple, existing events/errors, normalized action codes, reserve amounts and result codes are unchanged. Compiler export now has **34 ABI entries / 13 functions**; all 33 pre-solo entries are snapshot-tested unchanged.

1. Host calls **`createSoloRace()` with no arguments, zero ETH value**. Parse `RaceCreated(raceId, host, address(0))`. The receipt already establishes Active, window 0, submitted 0 and a fresh 30-minute deadline. **Do not call `joinRace`**. There is no rival wallet or operator submission.
2. Creation draws **three encrypted `euint8` values with `FHE.randEuint8(4)`** for style, correlated variation, and final call. The fixed `FHE.select` path maps them into the table below. All six encrypted rival actions are persisted and contract-authorized before creation returns. No caller-supplied seed, public randomness, external service, post-creation RNG, plan setter or reroll for that race exists.
3. Host uses the **same `submitPlan`** builder/arguments/proof and current window as PvP. That one host lock loads the already sealed rival pair and atomically resolves both sectors. It emits `OrderSubmitted(..., seat=0)` then `SectorResolved`; AwaitingReveal has mask 3 and deadline 0. No second submission or resolver write is needed.
4. Public-decrypt **only** the current coarse `resultHandle`, then call the same permissionless, proof-checked **`publishResult`**. Read back chain state. Windows 0/1 return Active with mask 0/fresh deadline; window 2 finishes. Ideal path: **1 create + 3 × (1 host plan + 1 verified publication) = 7 successful transactions**. This is a count, not a latency or wallet-fee guarantee.

| Style / draw 0 | Variation 0 | Variation 1 | Variation 2 | Variation 3 |
|---|---|---|---|---|
| 0 / Undercut | `12320` | `12120` | `12012` | `12001` |
| 1 / Early service | `20312` | `20412` | `20112` | `20321` |
| 2 / Cover service | `12420` | `12400` | `12402` | `12201` |
| 3 / Alternate charge | `12010` | `12102` | `12300` | `12021` |

Each string is **sectors 0..4 in order**. Append final call **[0,1,3,4][draw 2]**; draw 1 selects the variation column. This gives **64 unique, equally likely complete plans**. `test/rival-profiles.cjs` is the frontend/reference fixture; the contract table is independently checked against all 16 actual sampled prefix combinations and all four endings. Every authored resource-consuming action is funded in all 64 plans. The rival never uses Radio, reacts to host inputs, or adapts after creation.

Exhaustive fixed-plan comparison covers **2,025 legal host plans × 64 rivals**. The baseline's four unconditional sweep scripts become **zero**; no fixed script is unbeaten. The strongest remains `123203`: **61 wins, 1 tie, 2 losses / 64**, so this is not proof of robust difficulty against an expert or adaptive policy. Three styles share opening `12` and one uses `20`; the style/variation remain sealed, with no public style cue. These authored prefixes improve aggregate ambiguity at every publication window **without changing or suppressing mid-race feedback**. See the finite-model limits below.

Only the contract receives ACL access to rival plans and updated tire/energy/total handles. No rival getter or zero-address wallet permission exists; even a simulated `from: address(0)` resource read is rejected. Random/intermediate handles are scanned in ACL tests. **Public initial 68/66 constants can reuse handles already authorized to a previous PvP player**; they are not secret telemetry. Host final reserves and the coarse result keep the same exposure as PvP.

Solidity storage and official coprocessor operation logs expose **handles and operation metadata, not encrypted draw/action plaintext**. The official host's `FheRandBounded` event includes a protocol field named `seed`; APEX adds no seed event/getter or random-value decryption. Do not market protocol metadata as invisible. The production SDK randomness guarantee is distinct from this plaintext-backed local mock. See the fetched official guide and evidence in [local upgrade verification](INTEGRATION.md#local-upgrade-verification).

On reconnect, Active + solo + mask 0 means **host decision needed**, not waiting for a rival. AwaitingReveal means **proof fetch/publication needed**; last leader/bucket are still the last published output. Finish/result visuals may use only verified coarse outputs, never pretend to reveal or exactly infer a rival action/reserve. A new race has fresh handles and independent draws; it may coincidentally choose the same plan. Creating new races is allowed, but cannot edit/reseed/retry a selection inside an existing race.

### Submission gas: budget for either arrival order

Use an explicit **6,000,000 gas limit on both players' `submitPlan` transactions** as a conservative **local candidate**, not as a verified Sepolia setting. Both players can estimate while the window is empty; whichever mines second executes the much heavier two-sector circuit. Do not use the first-seat estimate or decide gas solely from a previously read mask. Tests reproduce this exact race, trace an actual OutOfGas, verify rollback preserves the first lock, then succeed with the explicit cap.

Worst observed PvP pair-proof second receipt: **2,697,842 gas** across **339 measured second submits**; solo worst plan **2,655,121 gas**, creation **1,855,207 gas** in the retained run. The empty-window estimate was **305,875 gas**, versus **2,182,738** for the measured window-0 second path. The explicit local cap stays **6,000,000**. Proof size/signers, deployed host version, EVM pricing, block/transaction caps and network charges need **live tuning before enabling writes**. Gas is not HCU; increasing gas cannot bypass HCU limits.

## Local upgrade verification

Run **`node scripts/verify.cjs`** from `chain/` with the already installed pinned dependencies (allow over four minutes on this Windows host). It force-compiles, runs **99 tests**, exports the unchanged **34-entry ABI**, binds source hashes and receipts, and regenerates balance/comparison evidence. No dependency, production debug getter, resource seeding, new output or wallet ACL was added. Gate red/green evidence: `reports/disclosure-{red,green}.log`, `prefix-contract-red.log`, `drop-radio-{red,green}.log`; the final complete pass is `reports/tests.log` and `verification.json`.

- Source SHA-256: original baseline **`79dd085f8be4c26aa4e7e48d0773ca10c9745289ddb6277f8c4166ea7bc4d1c4`**; current candidate **`58405185101da9debadaf4311cf9af4cc62bfe5e3ba3ff72bd3c5723da37c14c`**. Baseline source/compiler/artifact/receipts remain under `reports/upgrade-baseline/`. The rejected final-Radio candidate **`20fa67ad8513aae8d90dc98086ec48d8d6af5ce09eae6d4506b36de493f121b0`**, all its reports/receipts, compiler artifact/build-info and source harness are preserved under **`reports/rejected-final-radio/`**; its failing inference policy is not the current recommendation. Current source/tool/test hashes are in `reports/upgrade-comparison.json`.
- `test/UpgradeBenchmark.cjs` reuses the actual source-bound baseline artifact and current compiler artifact in the same disposable process: **58 successful receipts**, solo and both PvP arrival orders, in `reports/upgrade-benchmark.json`. HCU and depth are **identical to baseline in all three resolver windows**. `radio-arrival-receipts.json` retains its historical filename, but now compares ordinary code 0 and **retired code 5** (both Conserve), in both arrival orders; final circuit HCU/depth are equal. No fabricated receipts or storage rewrites are used.
- Current worst resolution: **10,805,632 HCU / 1,677,000 depth**. Runtime **13,403 bytes**, versus baseline **12,864** and rejected Radio **13,802**. Removing Radio removes its **648,192 HCU / 6.00%** final-window overhead. These are actual local mock measurements, not live latency, fees or network acceptance.
- Shared-opening correlated rival creation costs **3,315,984 HCU / 408,000 depth**, compared with baseline **1,554,960 / 243,000** and rejected rival **3,536,112 / 408,000**. Matched creation gas is **1,855,207**, versus baseline **1,215,354**. This extra creation cost buys the sealed authored table; it is not hidden in a new transaction or resolver circuit.
- **Local aggregate disclosure gate passes:** for uniform rival draws, condition on each known fixed host plan and the full published coarse-result prefix. At windows 0/1/2, mean remaining candidates improve **40.889 → 45.333**, **17.148 → 25.881**, **11.776 → 19.828**; mean remaining bits improve **5.195 → 5.369**, **3.784 → 4.287**, **2.922 → 3.479**. Singleton rates remain **0 / 0** early, and fall **6.162% → 3.212%** at the finish. Each window enumerates **129,600** observations. The verifier fails on any worse mean candidates, mean bits or singleton rate, or any sweep/unbeaten script.
- **Limits:** this is a finite, aggregate model, **not a confidentiality proof**, a per-host/per-observation guarantee, a test of adaptive strategies, or proof of human difficulty. Some observations still identify a rival plan. The same leader/gap remains deliberately public in all windows; we did not suppress early feedback, add cues, grant ACLs or claim cryptographic security from these averages. `reports/radio-first-evaluation.json` and `node scripts/evaluate-radio-first.cjs` reproduce the first-Lighthouse counterfactual; no encrypted first-Radio variant was implemented or claimed.

Raw per-plan wins/losses, per-style counts and posterior comparisons are in `reports/rival-balance.json`; recompute with **`node scripts/analyze-balance.cjs`**. Historical final-Radio margins remain in `reports/rejected-final-radio/rival-balance.json`. Both modes retain the exact **7/11 successful-write cadence**, two encrypted bytes/one sender-bound proof, immutable first lock, immutable six-call rival, verified publication and end-of-window-only own-resource ACLs. This resolves the bounded chain gate, **not browser integration, the overall local release, Sepolia or public launch**.

### Coarse signed gap

`result = leader + 4*gapBucket`.

- leader **0** = tie, **1** = host ahead/winner, **2** = opponent ahead/winner.
- gapBucket **0** = exactly 0 ticks; **1** = 1..39; **2** = 40..89; **3** = >=90 ticks.
- Valid results: **0, 5, 6, 9, 10, 13, 14**. There is no exact public tick gap/time. Use leader for the sign; do not invent exact seconds or label ticks milliseconds.
- `SectorPublished(raceId, sector, leader, gapBucket, finished)` is the proof-verified broadcast event. `SectorResolved` is only a pending public-decryption handle. `RaceAborted` is **not** a tie or scored result.

### Exact events (names/types/indexing preserved)

```solidity
event RaceCreated(uint256 indexed raceId, address indexed host, address indexed opponent);
event RaceJoined(uint256 indexed raceId);
event OrderSubmitted(uint256 indexed raceId, uint8 indexed sector, uint8 seat);
event SectorResolved(uint256 indexed raceId, uint8 indexed sector, bytes32 resultHandle);
event SectorPublished(uint256 indexed raceId, uint8 indexed sector, uint8 leader, uint8 gapBucket, bool finished);
event RaceAborted(uint256 indexed raceId, uint8 indexed sector, uint8 submitted);
// Existing inherited FHE library event, emitted on successful proof verification:
event PublicDecryptionVerified(bytes32[] handlesList, bytes abiEncodedCleartexts);
```

Every `sector` above is the **window 0..2**. Each successful first plan emits one `OrderSubmitted`; the second emits `OrderSubmitted` followed by one `SectorResolved`. No `SectorPublished` occurs until KMS proof publication. Existing custom error name `StaleSector` is retained for stale **windows**; `MissingOrders` is retained in the ABI but no longer used.

## Confidentiality and wallet UX

- `getOwnResources` is sender-restricted and returns **handles**, not numbers. For viem use the connected account in the read; for ethers connect its signer. User-decrypt only these two handles with the wallet's explicit EIP-712 authorization.
- Updated **end-of-window** tire/energy handles have ACL access only for the contract and that human seat's wallet; solo rival resources remain contract-only. **Intermediate first-sector reserves are not granted to either wallet**, including via low-level FHE operation handles in logs. Public user-independent decryption is denied. Initial 68/66 are public constants; identical initial handles may be shared across seats and races, so do not claim initial values are secret.
- Cumulative ticks are contract-only: neither seat gets decryption permission. Orders are never made publicly decryptable. There is no resource or cumulative plaintext event, callback, admin override, or trusted scoring server.
- Solidity private storage does not hide handles; ACL security was checked against handles read directly from storage, not merely against missing getters.
- This is not information-theoretic strategy secrecy. Public addresses, timing, masks, the finite action set, the published rival table, chosen actions known to their author, initial constants and coarse outputs permit deductions; players can share their own resources/signatures. The local mock is plaintext-backed test infrastructure, not production encryption. Only solo rival selection uses randomness. No wagering, escrow, token minting or ranking is included.

## Deadlines and reconnect

Lobby and each fresh input **window** last **30 minutes**. Submission/join at `block.timestamp >= deadline` is too late. One player's plan never extends the other's deadline. An expired Lobby or Active window with fewer than two submissions can be aborted without publishing any plan or winner; prior leader/bucket are cleared. Previously published coarse output cannot be erased.

There is no externally observable fully-locked Active phase: the second plan resolves atomically before its transaction ends. AwaitingReveal has no game deadline (`deadline=0`); anyone may retry/relay the proof, and abort is disabled. Protocol-wide relayer/KMS unavailability may stall this phase; there is no client-scoring fallback. Finished races stay immutable when another race is created. Reconnect from chain state; a new duel requires a new race ID.

Storage layout preserves mapping slots 0/1, `raceCount` slot 2, the entire Race tuple, and Seat offsets 0=tire, 1=energy, 2=total, 3=first order. The second order is appended at Seat offset 4; the private six-handle `rivalPlans` mapping is appended at slot 3. No upgrade/migration mechanism is introduced.

## Integration guardrails

- No deployed address is supplied. Disable real-network writes until a separately approved Sepolia deployment is verified, use chain ID **11155111**, and compare its bytecode/source/ABI and official protocol config.
- Do not use the local mock API or deterministic reference model as a live Sepolia authority.
- Reread race ID, account, chain, phase and window after wallet/network changes. Refresh on duplicate/stale custom errors; never guess the next window. Verify both `CALL_COUNT()==6` and `WINDOW_COUNT()==3`.
- Suggested user-facing failures: `NotPlayer`, `NotOpponent`, `WrongPhase`, `StaleSector`, `AlreadySubmitted`, `DeadlinePassed`, `NotExpired`, `UnknownRace`. Signature/input-proof errors fail closed. No frontend files were changed by the chain implementation.
