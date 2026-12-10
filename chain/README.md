# APEX FEINT — confidential solo and PvP contracts

Solidity implementation of the two-lap **Pressure Duel**, with a pre-locked encrypted single-player rival and confidential PvP: six calls in **three two-sector windows**. Solo completes in **7 successful writes**, PvP in **11**; both share `submitPlan` and proof-verified `publishResult`, with no separate resolver. The current [Sepolia deployment and live race receipts](../README.md#confidential-race-cadence) are documented separately from the local FHE mock results. See [INTEGRATION.md](INTEGRATION.md) for the contract rules, interface, and confidentiality limits.

## Reproduce locally

From the repository root:

```sh
cd chain
npm ci --no-fund --no-audit
npm run verify
```

Individual commands:

```sh
npm run compile
npm test
npm run export:abi
```

`verify` force-compiles Solidity, runs the complete test suite against the official Zama local mock, exports the ABI and checks the exported ABI against the compiler artifact. Actual output is retained in `reports/{compile,tests,abi-export}.log` and `reports/verification.json`. The tests deploy only to the disposable in-process Hardhat network. No local chain server is left running and no real wallet is used. Network access is needed for npm and the initial Solidity compiler download.

Windows: this workspace was exercised with native Windows Node and bounded subprocesses; run `node scripts/verify.cjs` directly if an outer command wrapper misclassifies npm as a watcher. Node 26.7.0 was the observed local runtime; the FHE plugin declares Node >=20.

## Pins and official provenance

- Solidity **0.8.27**, optimizer **800** runs, **viaIR**, EVM **Cancun**. `viaIR` avoids the compiler's stack-too-deep error in the encrypted update function. Deployed runtime bytecode size is recorded by verification.
- `@fhevm/solidity` **0.11.1**, `@fhevm/hardhat-plugin` **0.4.2**, `@fhevm/mock-utils` **0.4.2**, `@zama-fhe/relayer-sdk` **0.4.1**.
- Hardhat **2.30.0**, ethers **6.17.0**, hardhat-ethers **3.1.3**, chai-matchers **2.1.0**, chai **4.5.0**. All direct dependencies are exact pins; `package-lock.json` pins the transitive graph. Hardhat/ethers are within the official template and plugin's declared compatible ranges, not a Hardhat 3 migration.
- Official template examined at commit [`ec84e1aa1b0a3ef61d9795ef8bf367115b79272f`](https://github.com/zama-ai/fhevm-hardhat-template/tree/ec84e1aa1b0a3ef61d9795ef8bf367115b79272f): [package.json](https://github.com/zama-ai/fhevm-hardhat-template/blob/ec84e1aa1b0a3ef61d9795ef8bf367115b79272f/package.json), [config](https://github.com/zama-ai/fhevm-hardhat-template/blob/ec84e1aa1b0a3ef61d9795ef8bf367115b79272f/hardhat.config.ts), [FHECounter tests](https://github.com/zama-ai/fhevm-hardhat-template/blob/ec84e1aa1b0a3ef61d9795ef8bf367115b79272f/test/FHECounter.ts).
- Contract inherits `ZamaEthereumConfig` from the pinned official Solidity package. It selects the official Sepolia configuration automatically at chain **11155111**; no custom/oracle addresses replace it. Pinned package Sepolia addresses: ACL `0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D`, coprocessor `0x92C920834Ec8941d2C77D188936E1f7A6f49c127`, KMS verifier `0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A`. Sepolia confidential protocol ID **10001**. Recheck official deployment/configuration compatibility before any future deployment.

### Dependency security limitations

The plugin's exact peer dependency is the deprecated `@zama-fhe/relayer-sdk@0.4.1`; npm recommends its successor `@zama-fhe/sdk`. This chain test suite follows the official plugin's peer requirement. It does **not** prescribe that deprecated SDK as the new browser app's dependency.

`reports/npm-audit.json` retains the initial template-baseline audit. `reports/npm-audit-after-update.json` retains the later audit after compatible Hardhat/ethers updates. The later development-tool graph still reports **24** findings (**12 low, 3 moderate, 9 high, 0 critical**); updating those compatible direct packages did not clear the upstream advisories. Do not describe this workspace as dependency-audited/production-ready. No forced major transitive overrides or advisory suppression were applied. `reports/npm-audit-production.json` separately records the production-only graph; development-tool advisories still matter for development/CI and untrusted input. Keep this local tooling isolated, do not expose its RPC, and review supported upstream patches before public release.

## Current local gameplay candidate

`node scripts/verify.cjs` passes **99 tests**: all **36 ordinary/retired-code pairs in both arrival orders**, immutable/proof/ACL regressions, **2,025 host plans × 64 rivals**, and **58** source-bound baseline/candidate benchmark receipts. Production ABI stays **34 entries**, runtime **13,403 bytes**. Full local verification takes over four minutes on the measured host. No dependencies were installed and no real wallet/network writes were performed.

**Radio is dropped; 5–255 Conserve at every sector.** At the first Lighthouse, every reachable opening has at least **44 energy**, so the proposed contingency is exactly explicit Attack in **25,920** modeled comparisons. The terminal variant weakly dominated Attack and cost **6.00%** extra final HCU without a lasting reserve trade-off; its source-bound benchmark is preserved in `reports/rejected-final-radio/`. Current resolver HCU/depth match the original baseline in all three windows. Rival creation still costs more for its authored correlations: **3,315,984 HCU / 408,000 depth**. Exact rules, tables, hashes and receipts: [INTEGRATION.md → Local upgrade verification](INTEGRATION.md#local-upgrade-verification).

**The bounded local balance/disclosure gate passes, not the overall release.** Shared openings remove all sweeps/unbeaten scripts and improve aggregate remaining candidates, entropy and singleton rates at every window, without changing any result encoding, mid-race feedback, ACL or 7/11 cadence. Final singleton rate falls **6.162% → 3.212%**. The strongest fixed plan still wins **61/64**; this finite model is **not a confidentiality proof**, adaptive-policy test or expert-difficulty claim. Parent-owned frontend integration and separately approved live/public gates remain open.

## Historical pre-upgrade baseline

The following records the original pre-Radio implementation; its report filenames refer to the preserved **`reports/upgrade-baseline/`** archive. Current figures and rules above supersede these measurements.

The verification run completed **78 passing tests** (69 retained PvP regressions, 2 compatibility/cadence tests, 7 solo tests) and compiled **7 Solidity files** using the installed pinned Hardhat dependencies; no reinstall is claimed for this revision. Exact output is retained in `reports/verification.json` and adjacent logs. Runtime bytecode: **12,864 bytes**. ABI: **34 entries / 13 functions**. The sole new ABI entry is no-argument `createSoloRace() -> uint256 raceId`; all 33 pre-solo entries are snapshot-tested unchanged. There are no obsolete submit/standalone-resolve functions.

- PvP still requires a named nonzero opponent and join; invalid invitations, unauthorized calls and stale/duplicate plans fail closed. Solo uses only `opponent == address(0)` as its sentinel and starts Active with a fresh deadline; it never joins. `RaceCreated(..., address(0))` is the mode signal. Active mask 0 means the host must choose; AwaitingReveal/Finished mask 3 means the host and sealed rival are locked.
- Solo creation makes three bounded encrypted draws with official `FHE.randEuint8(4)` and `FHE.select`, then retains all six rival calls before any host plan. Four authored pairs per window give 64 possible plans. All 12 window options are checked against actual test-only decrypted local draws; funding/valid Lighthouse role placement is checked for all 64 plans. No public seed input, plan setter or post-creation bot RNG exists. Rival plans/updated resources and random/intermediate handles deny host/outsider/public/zero-address access; initial public constants are documented separately.
- Authentic pair-packed input proofs with **two independent imports**; empty/wrong-sender/wrong-contract proofs, mixed-proof second handles and wrong second-handle types rejected. Failed second imports preserve the earlier seat unchanged.
- The second lock atomically resolves both sectors for both drivers. Exactly one coarse public handle is granted, and only the four final private reserve handles receive wallet ACL permissions. Scanning low-level FHE operation handles checks intermediate state is not wallet/public decryptable. Stored cumulative handles deny both players and outsiders user decryption, and deny public decryption.
- Official local public-decrypt proof flow; altered values, empty proofs, another race's proof, prior window handle's proof and duplicate publication rejected.
- **25 complete role-pair scenarios**, each executed with **both submission arrival orders**, check all 0..4 interactions on both Lighthouse sectors against an independent test-only reference. **27 original-economy transcripts** retain all 0/1/2 openings with varied second laps; a separate fixture retains the mixed-strategy win over six Pushes. Targeted fixtures cover insufficient Attack, invalid/low-funded Cover, insufficient Push, invalid enums in both plan positions, off-Lighthouse sanitization, pit/caps, low tires, ties and final boosts. This is bounded coverage, not exhaustive six-call plan enumeration.
- One unextended timeout per window; expired missing-plan races abort without plaintext plans or a winner. AwaitingReveal remains proof-relayable without timeout/abort; finished history remains immutable across later races.
- **255 actual second-submit mock receipts** measured both consecutive steps together. Worst global HCU **10,805,632**, worst depth **1,677,000**, worst receipt gas **2,697,842**. Tests assert strict bounds below **20,000,000 global / 5,000,000 depth**. Those are current official **devnet guide** figures, **not confirmed current Sepolia limits**; see the sourced verification report.
- Solo retained 56 measured receipts, including creation and all three windows; worst creation **1,215,354 gas / 1,554,960 HCU / 243,000 depth**, worst plan **2,655,145 gas / 10,805,632 HCU / 1,677,000 depth**. Full 7-receipt solo and 11-receipt PvP transcripts are retained.
- Concurrent-estimate regression reproduces an actual traced OutOfGas and confirms first-lock rollback safety. Both wallets' tests explicitly cap plan transactions at **6,000,000 gas** (about 2.22x observed worst). This is a conservative **local candidate requiring live tuning**, not a fee quote or Sepolia execution guarantee.

The obsolete single-sector test source was preserved at `reports/legacy-six-sector-tests.cjs.txt`; its meaningful checks were adapted into `test/PressureDuel.cjs` and `test/Security.cjs`, rather than retaining tests for removed external functions.

This is functional local testing, not an external security audit, production FHE proof, browser wallet integration, Sepolia compatibility acceptance, load test or competition submission.

## For future deployments only

The existing `sepolia` Hardhat network entry has chain ID **11155111**, optional nonsecret `SEPOLIA_RPC_URL`, and `accounts: []`. There are **no keys, mnemonic, remote signer or public deploy script**. Tests explicitly fail outside mock mode. The normal commands above cannot send public deployment transactions.

After separate user approval and wallet-controlled setup:

1. Recheck official Zama Sepolia support and SDK/config version compatibility, and review the current dependency advisories. Re-run a clean `npm ci` and `npm run verify` from this exact lockfile.
2. Use a reviewed wallet-controlled deployment tool, on **Sepolia 11155111**, to deploy `ApexFeint` with **no constructor arguments**, **zero ETH value**, and bytecode from `artifacts/contracts/ApexFeint.sol/ApexFeint.json`. The compiler build-info under `artifacts/build-info` contains exact settings and sources for source verification. Do not paste private keys or seed phrases into chat, repo files, shell arguments or logs. Test ETH gas spending is a separate approved action.
3. Record deployment receipt/address/chain; read back code, `raceCount()==0`, `TURN_TIMEOUT()==1800`, `CALL_COUNT()==6`, `WINDOW_COUNT()==3`, and `confidentialProtocolId()==10001`. Verify exact compiler/optimizer/viaIR/Cancun source. Do not use any local test address as a public address. Read the actual deployed host HCU/gas limits before claiming network availability.
4. Configure the browser with the verified address and ABI. Exercise solo create → one host encrypted pair → verified publication (7 writes) and PvP create → join → both encrypted pairs → verified publication (11 writes), through **all three windows / six sectors**, including both PvP arrival orders, unauthorized wallets, reconnect, failed proof and timeout behaviour. Budget **both** submits for the heavy second path; tune the local 6,000,000 gas candidate against real receipts and applicable network caps/fees. Measure waits and handle protocol unavailability honestly.
5. Only after those separate gates may a public demo or competition submission claim end-to-end Sepolia functionality. Local mock tests do not satisfy that requirement.

The contract has no admin, upgrade path, withdrawal, financial wager, ERC token or backend-settable outcome. Missing-plan timeouts abort rather than invent a winner. Second-lock resolution is atomic; AwaitingReveal has no abort fallback. Protocol-wide unavailability may stall proof settlement, and earlier deliberately public information cannot be erased.
