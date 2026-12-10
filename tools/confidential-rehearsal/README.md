# Confidential browser rehearsal (local only)

From the repository root, with the root and `chain/` dependencies installed and full Chromium available. Run `npm run verify` from `chain/` first to generate the compiled artifact and mock verification report:

```bash
npm test
CI=1 node tools/confidential-rehearsal/run.mjs --out ../apex-feint-confidential-new-run
```

`--out` must be a **new directory outside this repository**. Use another unused name for subsequent runs. `--chromium C:/path/to/chrome.exe` or `APEX_CHROMIUM_PATH` overrides discovery of an already-installed Playwright full Chromium. No package/browser downloads occur. On the Windows Hermes terminal wrapper, run in the foreground with `CI=1`; the non-PTY background wrapper can fail before Node starts (`stdin is not a tty`).

## What runs

- An in-process Hardhat EVM and pinned official FHE mock, initialized through the official test task with **only** `bootstrap.cjs`. No RPC server, external endpoint, real wallet or secrets. The existing compiled artifact is required and bound to its Solidity source and `chain/reports/verification.json`; this runner does not compile or regenerate chain reports.
- The real app, renderer, `src/main.js`, `src/duel-client.js`, ethers transaction construction and receipt/history validation. No production source changes or game-state mutation.
- A separate minified Vite test build with exact aliases for four SDK entry points, scoped solely to `build.mjs`. The SDK seam delegates encryption, public decryption and guest telemetry decryption to the official mock. It does not invent handles, proofs, accepted receipts, telemetry or classification results. The local signer is handled by the mock helper, not a browser wallet prompt.
- A disposable EIP-1193 wallet for deterministic unlocked Hardhat accounts, injected into two isolated browser contexts. **The mock requires actual chain ID 31337; the labeled wallet facade reports 11155111 so the unchanged Sepolia client can run.** This is not a Sepolia deployment or proof of network interoperability. Transaction/receipt fields are passed through from Hardhat, not replaced with synthetic chain records.
- Loopback-only static server on an ephemeral port (never reserved port 5181). A persistent yellow banner labels every capture LOCAL FHE MOCK / NOT SEPOLIA. External browser requests are blocked and fail the run. Etherscan links are checked against local publication hashes but are **not opened** and are not live receipts.
- A separate normal production build and actual module-graph assertion: the test SDK must occur only in the test build, and the normal build must resolve the official SDK with no rehearsal modules. No mock flag or seam exists in normal application code/configuration. Shared `dist` is not overwritten.

## Verified acceptance

One complete Solo race (7 successful game writes) and one complete two-context PvP race (11), three two-sector publications each; winner, margin, event history and receipt links agree with the contract. The 18 receipts are read back and retained. The published chain report is source-bound and its 7/11 cadence is independently reproduced; its 99-test count is historical evidence, not this runner's test count.

Also exercised: wrong-chain refusal; declined creation with no race then retry; truly unmined plan and receipt wait; no window progression before required second plan/publication; Solo reload/resume; account-change invalidation, non-seat rejection and original-account reconnect; rejection of public decryption for every submitted input handle. The guest can unlock only their own tested window's reserves without a write; the mock denies public and peer decryption of those handles, and the UI clears stale reserves at the finish. This is not a broad cryptographic privacy audit: public timing, addresses and coarse standings remain inferential disclosures.

The runner hashes source, chain reports and shared `dist` before/after, collects browser console/page/network failures before navigation, and closes its own browser/server on completion. `summary.json`, `module-graphs.json`, `progress.jsonl`, `bridge.jsonl` and labeled screenshots remain in `--out`. Bridge diagnostics record method names, not plaintext plans or credentials. A 150-second watchdog bounds unexpected hangs; failed runs remain failed and retain their diagnostics.

## Limits

Not tested here: real Sepolia deployment/RPC/SDK/relayer interoperability, public-chain timing/finality, production browser SDK telemetry authorization, real wallet approvals, mobile wallets, physical devices or iOS Safari. Solo and the PvP host use 1366×900 desktop Chromium with reduced motion. The guest uses native Playwright taps in an emulated 360×800 touch context, with default motion, and replays all three windows before returning to the same classification without another write. This is local development evidence, not release approval. Vite's normal official-SDK build currently warns about bundle sizes, a `node:url` browser externalization and IIFE export naming; those warnings are retained in terminal output rather than suppressed.
