# APEX FEINT

A two-car browser strategy race at Harbour Circuit. Make six calls over two laps. Lowest cumulative time wins; tyres and energy carry over. **Push** trades both for pace, **Conserve** recharges most at Breakwater, and **Pit** costs time but fits fresh tyres. Lighthouse Bend adds **Pressure Duel**: **Attack** spends 38 energy for a larger pace bonus, unless the other team has committed an affordable **Cover**. Cover costs 18 energy whether or not an attack comes. Unaffordable calls fall back to Conserve. An attacker has to weigh the opponent’s hidden reserves and intent, not just its own pace.

This project is not audited, endorsed or operated by Zama. Use at your own risk.

## Local development

Use Node.js 22.12 or newer:

```sh
npm ci
npm run dev -- --host 127.0.0.1
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

**Play Practice** needs no wallet or network after the assets load. It is a local simulation, not encrypted Single Player. The landing exhibition runs live in the same 3D renderer as the race. Race Control is the default camera; Chase, Trackside and Map are manual views, and optional Director cuts during playback and returns to a steady view for decisions.

**Practice conditions** changes the look and sound, not lap times or rules. **Garage** lets you preview and apply local paint, liveries, numbers, and rims to your Practice car. Confidential races keep fixed presentation and seat liveries; no cosmetic setting is sent to a wallet or contract. **Race Notebook** offers two optional strategy challenges and keeps your last eight completed local results on this device.

## Deploy the frontend

On a static host such as Netlify, use `npm run build` and publish `dist` from the repository root. Add these **public** build variables to enable the existing Sepolia race modes, or leave them unset for Practice only:

| Variable | Value |
| --- | --- |
| `VITE_APEX_CONTRACT` | `0xaad0567390e70Fd7F81a2c8FC8691B84C5d04DD5` |
| `VITE_APEX_RUNTIME_HASH` | `0xb3576adc2e19b5b6f284fdf5020c095dc56f523e0baddb35c66a53e8b877a7ec` |
| `VITE_APEX_DEPLOY_BLOCK` | `12301345` |

No wallet key, private RPC credential, database, or custom domain is needed. The site uses each player's own Sepolia wallet. See [third-party notices](public/THIRD-PARTY-NOTICES.txt) for distributed dependencies.

## Confidential race cadence

Both modes run six decisions in three two-sector windows. The browser encrypts each pair together and the contract settles both sectors without exposing the calls. The browser fetches Zama’s proof, and the contract verifies it before the published classification advances. Animated gaps illustrate those confirmed standings, not exact live timing.

- **Single Player:** one wallet creates a race. The contract selects and pre-locks a hidden rival plan using three encrypted draws before the player submits. Each player lock triggers settlement. **7 successful writes**: create, three locks and three proof publications.
- **Multiplayer:** invite a second real player by their wallet address. Both can lock concurrently; whichever locks second triggers settlement. Either can publish. **11 successful writes**: create, join, six locks and three proof publications, down from 26.
- Optional private telemetry decryption does not make an on-chain write. See [the full contract interface and deployment instructions](chain/README.md). Local verification uses Zama’s mock; an unconfigured build enables Practice only.

The reviewed contract is deployed on [Ethereum Sepolia](https://sepolia.etherscan.io/address/0xaad0567390e70Fd7F81a2c8FC8691B84C5d04DD5). Single Player Races 1 and 3 and two-wallet Multiplayer Race 2 completed on that deployment. Their final publications are public: [Race 1](https://sepolia.etherscan.io/tx/0x2de4ebbc3eface0d188513c68c56efe1db13391f5f8ea65b851d21f1efd4b114), [Race 2](https://sepolia.etherscan.io/tx/0xf71f5ed85bfffac9c935bc50beebafec6b943378f5d95dea43a8451a233718c1), [Race 3](https://sepolia.etherscan.io/tx/0x262660725cfaef01527817bcdaf3d8c31fd633e3931dbf526b262d91be99bb2d). These were test races, not a latency guarantee. See [Sepolia timing and release checks](docs/sepolia-timing.md).

Plans and exact reserves are not published. Players can use **Unlock my telemetry** between windows to see their own tyres and energy with a wallet signature and no gas fee. Public classifications, wallet addresses, lock status, and timing can still provide clues. No hypothetical result is shown while verification is pending.

Open **Sound** to toggle **Music** and **Game sounds** independently. Music is a continuous loop, including while you choose a call. Game sounds include engines, crowd and pit-wall cues. Both start off. The dry dockside circuit has open garages and a pit wall at Harbour Straight, freight sheds and a retained dock wall at Breakwater, and a grounded beacon at Lighthouse Bend. Wheel rotation, steering, roll and brake response are driven by illustrative car motion; scenery, cameras and audio never affect settlement. See [the renderer notes](src/scene/README.md).

## Release gates

- Inspect the real rendered exhibition and play a whole race with desktop keyboard/mouse and a phone-size touch viewport.
- Build the production browser artifact and run the local FHE contract suite independently.
- Run the [isolated confidential browser rehearsal](tools/confidential-rehearsal/README.md) to check complete Solo and Multiplayer races against the real contract on a disposable FHE mock. The regular production build does not contain this adapter.
- Before claiming testnet support is verified: complete one Single Player race and one two-wallet Multiplayer race on Sepolia. Check private telemetry and public result proofs, record observed waits and test reconnect in each mode.
- Before publishing: configure and verify the actual Sepolia deployment, serve the candidate over HTTPS from approved hosting, and verify exact served assets and a complete hosted match. Public repository and competition submission are separate actions.
