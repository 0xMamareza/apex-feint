# AF-01 / coastal circuit renderer

`createRaceScene(canvas, { reducedMotion = false } = {})` in `scene.js` creates one real Three.js WebGL renderer. Give the canvas a CSS width and height; a ResizeObserver sizes its drawing buffer. DPR is capped at 1.6. `dispose()` stops the animation loop, disconnects resize observation, and releases scene GPU resources. Do not mount two renderers onto the same canvas simultaneously.

```js
import { createRaceScene } from './scene/scene.js';
const view = createRaceScene(canvas, { reducedMotion });
view.setMode('race');
view.setCamera('control');
view.setFrame({ progress: [0.23, 0.206], lane: [-2.15, 2.15], speed: [.9, .86] });
// on unmount: view.dispose();
```

- Modes: `exhibition` (default, decorative scripted laps) and `race` (cars move **only** when the caller provides progress). No timers manufacture competitive progress. Reduced-motion exhibition is static.
- Cameras: `control` (steady elevated follow), `chase`, `trackside` (infield broadcast mounts), `map` (whole course, responsive fit), `auto` (optional broadcast shots; reduced motion uses control). Automatic shot time advances only with actual caller progress in race mode, never during a settlement/decision hold. Callers should still choose `control` during strategy decisions or settlement waits.
- Progress is in laps (fractional or cumulative); negatives and 1 wrap onto the exact same closed course. Lane values are lateral offsets in **metres**, clamped to ±3.5; default lanes are -2.15 / +2.15. Race speed telemetry is **normalized**, while exhibition speed is internally metres/second. Neither speed form advances race positions. Mechanical animation derives distance only from changing public progress; it stops when frames stop, and large jumps reset suspension rather than pretending to drive the missing route.
- `MAP_PATH` and `mapPoint(progress)` are exported by `track.js` (and re-exported by `scene.js`) for SVG `viewBox="0 0 220 140"`. The mesh and map use the same arc-length course; there is no separate illustrative route.
- `canvas.dataset.assetStatus` is `loading`, `ready`, `error`, or `disposed`. Other dataset fields expose camera/mode/progress and periodic renderer draw-call / triangle diagnostics.

## Artwork and budgets

`public/assets/af-01.glb` is an original fictional prototype authored in Blender 5.2.3 by `tools/art/build_prototype.py`. The script regenerates the GLB and the local Blender project. It uses nine self-authored PBR materials, no external textures/assets, no real manufacturer marks, and no online generation services. The same geometry receives cobalt/ivory and copper/ivory clearcoat liveries at runtime. `vehicle.js` partitions the original named wheel parts before batching the chassis by material; each car retains four independently rotating wheels and front steering pivots. Brighter forged rims make the dark spokes readable. Sprung-chassis roll, pitch, restrained road heave, and brake-light response live strictly on visual pivots. Number plates and headlight tarmac pools are self-authored canvas textures, not external artwork.

`environment.js`, `harbour.js`, `venue.js` and `venue-kit.js` author a **permanent night street circuit reclaimed from industrial docks**. The foundation is continuous dry land; the rejected island, mountains, sea, spray, boats and rock-embedded scenery are removed. A slate/steel/ivory material system separates asphalt, cool painted runoffs, engineered concrete, welded perimeter fencing and warm pit interiors. Nine open, numbered garage bays face a paved/marked pit lane and pit wall, with a glazed upper pavilion and spectator terrace. The dry infield has a service-road loop, marked parking, technical workshop, paddock club and race-control building. Their foundation footprints are explicit data and are checked against the unchanged racing corridor.

The lap retains its names and distinct silhouettes: **Harbour Straight** has the pit frontage and start gantry; **Breakwater** has a retained dock wall, crane yard and freight-shed sawtooth roofs; **Lighthouse Bend** has a compact grounded beacon beside the passing zone. Continuous distant industrial/city elevations close the horizon; there are no artificial hills. Spectators behind barriers, low LED ribbons, flags, crew stations and service vehicles supply human scale across all sectors. Ambient arms/flags/LEDs use only elapsed presentation time, never private game inputs. All scenery/lettering/textures are original procedural work; no downloaded art, new dependency or change to the authored car asset.

Repeated venue structures, curb tiles, people and LED elements are instanced. One directional light casts shadows; floodlight spill is textured geometry and three short-range, non-shadowing warm lights illuminate the garages. DPR and adaptive-quality selection stay in `scene.js`; adaptive-low disables dynamic shadows/beacon cone and throttles decorative updates. Reduced motion freezes arms/flags/LEDs/beacon and exhibition motion. `buildAtmosphere(scene)` still returns the established `uniforms.time` material API, but the material now belongs to the sky: **there is no water surface**. Existing public diagnostics and updater/count APIs are preserved.

### Dry dock venue verification

```sh
node --test src/scene/venue.test.mjs tests/scene-track.test.mjs src/scene/motion.test.mjs
node src/scene/verify-venue.mjs
```

The first command checks foundation clearances, upward-facing road strips, finite/instanced geometry, landmarks, reduced-motion ambient updates and unchanged track/vehicle-motion tests. The browser runner starts its own ephemeral loopback Vite server and isolated installed Chromium, clicks real controls to run a complete public renderer lap, captures elevated/chase views in every sector, verifies held race frames and pixel-identical reduced motion, then drives **actual Practice** through Push/lock and Pit/lock to the Lighthouse decision. It saves PNGs, a WebM and source-hashed `result.json` under `<system temp>/apex-dock-venue-proof/`, then closes only its own server/browser. It does not write `dist`, touch an existing preview, send wallet requests, commit, or deploy. Scratch evidence is temporary. This is development-candidate proof, not frozen-production, full-match, physical-device or final artistic acceptance. Chase uses the two-car midpoint and adds distance as the cars separate. The renderer regression requires both cars’ projected centres to leave bodywork and HUD space at each of the three sector fixtures; screenshots supplement this geometric check.

Regenerate from a fresh **background** Blender process, not the live editor:

```sh
blender --background --factory-startup --python tools/art/build_prototype.py
```

## Renderer-only proof harness

This intentionally does not alter root Vite configuration or the parent application:

```sh
node tools/art/serve-preview.mjs
node tools/art/verify-preview.mjs
node --test tests/scene-track.test.mjs
```

URL: `http://127.0.0.1:5179/tools/art/preview.html`. `?reduced` freezes decorative movement. Buttons exercise the public API through real browser input. The verifier uses the installed Chromium path (override `APEX_CHROMIUM` if needed), saves screenshots / a WebM / JSON under `<system temp>/apex-scene-proof`, and checks asset loading, static reduced motion, caller-driven race frames, exhibition motion, all five cameras, portrait layout, and teardown. Scratch evidence is disposable and may expire; the parent must copy selected evidence to its approved durable location if needed. This is renderer acceptance, **not** end-to-end application or on-chain acceptance.

## Audio integration (backward compatible)

`raceAudio(button)` in `src/audio.js` still returns `{ setPhase, cue }` and remains silent until the accessible Sound button is enabled. Existing `select`, `lock`, `pit` (including its original square-wave tool), `sector`, `lap` and `finish` cues remain supported. Grid/waiting has spacious pads; exhibition adds a restrained pulse; race adds bass/percussion and a brighter ostinato; finish resolves to a different chord sequence. UI cues duck the music. Engine harmonics, filtered road noise, harbour bed and crowd have separate gain paths through the master compressor. Muting stops scheduled one-shots; teardown stops persistent loops and closes the context.

Optional additive methods, no new required fields:

```js
audio.setMotion(frame); // call beside scene.setFrame(frame); normalized PUBLIC speed only
audio.setCrowd(.6);     // 0..1 public spectacle level, never private action/reserve data
audio.cue('crowd');     // explicit public crowd swell
audio.finish();         // alias of cue('finish'), not an outcome calculator
audio.dispose();
```

Old callers that only set phase still get the layered soundtrack and phase motor bed. With `setMotion`, public speed drives the motor/road mix and stale frames fade it after .35 s. Do not pass private telemetry, encrypted plans, or reserves into audio. Scene code never imports audio or game rules.

## Bounded overhaul regression

```sh
node --test src/scene/motion.test.mjs tests/scene-track.test.mjs
node tools/art/verify-harbour.mjs
```

The second command starts **its own ephemeral Vite port**, drives the actual scene/audio modules with an isolated Chromium context, verifies public progress holds, native wheel/steer/roll transforms, camera projections, static reduced motion, opt-in/native audio signal/mute, retained pit cue, arrangement changes and disposal, then closes only its own server/browser. It never writes `dist`, starts/stops a shared preview, or captures the parent's final screenshots. JSON/source hashes are saved under `<system temp>/apex-harbour-regression/result.json` (disposable scratch). A first run caught and fixed portrait chase framing.

Known limits: stylized original geometry rather than photorealism; suspension is visual rather than collision simulation; no crashes or external sky/HDR. Projected car centers and native transforms are not proof that scenery/HUD never occludes a car: the parent still owns final application screenshots, moving-shot review, UI integration and responsive acceptance. Native signal tests establish sound/mute, not perceived mix quality or LUFS; headphone/speaker listening, physical mobile performance and cross-browser acceptance remain untested.
