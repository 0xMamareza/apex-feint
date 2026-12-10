# Sepolia cadence: evidence and launch gate

## What the count means

| Flow | Create + join | Per race window | Successful on-chain writes |
| --- | ---: | --- | ---: |
| Night Session baseline | 2 | Six times: two locks, one resolve, one proof verification | 26 |
| Pressure Duel Multiplayer | 2 | Three times: two paired-plan locks (second schedules settlement), one proof verification | 11 |
| Pressure Duel Single Player | 1 | Three times: one paired-plan lock against the pre-locked rival, one proof verification | 7 |

A paired plan still has two decisions, but the next public classification is only available after both sectors. Both seats can prepare and submit concurrently; neither has to wait on the other’s receipt to sign. This is not a reduction in Sepolia’s block time. The race still waits for both locks, FHE computation and a publicly verifiable proof, then the publication receipt. There is no separate ACL transaction for this public result and no off-chain referee. A permissionless publisher could save players up to three wallet prompts, **not** eliminate the three proof-verification writes. The manual path works independently of a publisher. Don’t replace the final receipt with unverified relayer data.

## Timing evidence, not a guarantee

- [Ethereum consensus docs](https://ethereum.org/en/developers/docs/consensus-mechanisms/pos/) specify 12-second slots. A read-only Sepolia sample via `eth_getBlockByNumber` at block 12278302 (2026-12-05 21:32:50 UTC) found 18 gaps of 12 seconds and six of 24 seconds across 24 intervals, median 12 seconds. Block gaps do not measure wallet-to-receipt latency or finality. Faster or slower inclusion is possible, and wallet prompts and RPC detection add their own waits.
- [Zama’s coprocessor docs](https://docs.zama.org/protocol/protocol/overview/coprocessor.md) describe off-chain FHE computation; a Sepolia receipt alone does not establish that the ciphertext output or its proof is ready. [Zama’s HCU guide](https://docs.zama.org/protocol/solidity-guides/development-guide/hcu.md) distinguishes total work from sequential depth, and labels its published numerical limits devnet limits.
- [A Season 5 developer’s forum post](https://community.zama.org/t/season-5-a-smuggling-game-where-waved-through-cargo-is-never-revealed-two-questions-on-public-decryption/4776) self-reports 4.4–5.5 seconds for its round public-decryption request and 8.5 seconds for a final comparison request, separate from transaction inclusion. It also reports transient readiness delay immediately after a receipt. Those figures are not independent measurements, APEX FEINT results, or a protocol SLA. Circuit, relayer, RPC, and load differ.

### APEX FEINT Sepolia measurements

- The first complete Solo and two-wallet Multiplayer races used 7 and 11 successful transactions, respectively. Multiplayer settled with either wallet submitting second, and two windows had both plans included in the same block. Peak observed settlement used 5,090,580 gas against 6,000,000 signed; retain the requested gas headroom. Wallets can change a requested limit, so check the signed limit and fee, not just the app request.
- Two browser-cold input proofs took 24.404 s and 25.239 s; the two paired same-session requests took 15.498 s and 15.338 s. The public relayer HTTP submission/polling span across six synthetic requests was 3.295–3.784 s, not the entire encryption wait. This was an ordered desktop Chromium diagnostic, not a population benchmark or protocol SLA.
- A diagnostic moved 6.264 s of verified public-key setup ahead of the first input but did not prove an overall speedup. We removed speculative prefetch from the release candidate: the pinned SDK shares in-flight key downloads with foreground encryption, and the metadata stage does not honor the cancellation signal. The client keeps its original on-demand initialization and reuses the SDK within a connected session. No dummy encryption or extra request is added during planning.
- Once results are confirmed, players can skip the 5.5 s visual playback without a transaction. The recap and full replay remain available; animation speed is separate from network latency.

## Live release gate

1. Validate deployed bytecode, Sepolia configuration, FHE limits and second-plan gas headroom. Collect successful receipts in both arrival orders, including submissions estimated before either plan is mined; a first-plan gas estimate does not cover the second-plan settlement path.
2. Play a complete Single Player race and full Multiplayer races from two test wallets with concurrent submissions and both seat orderings. Time solo rival creation, browser encrypt/proof generation, wallet request-to-send, send-to-confirmation for each lock, settling receipt-to-public-proof (including retries), publication send-to-confirmation, and player-visible time. Track race duration both with and without setup, and include reconnect and expiry cases. Capture no ciphertexts, orders, keys, or telemetry in timing logs. Share sample size and dispersion; do not make a percentile claim from one race.
3. Confirm no standings are advanced until publication is verified. From the other seat and an uninvited wallet, check that only the published classification is visible; test unauthorized private-decryption attempts and proof replay against a wrong race/window. Test strategy inference from cumulative public outputs and observable timing separately from cryptographic and ACL checks.
4. Check the [official bounty announcement](https://www.zama.org/post/zama-developer-program-mainnet-season-5-confidential-gaming) and [submission form](https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming) again before publication. Local practice and FHE mocks are not a complete, verified Sepolia submission.
