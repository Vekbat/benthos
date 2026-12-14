# Benthos · Expedition log

## First public release · 14 December 2026

[Open Benthos](https://benthos-app.vercel.app/) · [GitHub](https://github.com/Vekbat/benthos) · [Current main](https://github.com/Vekbat/benthos/commits/main/)

Vercel built the first production release from [`67a1c643b9ec3970b73c65131bc718d02f2b0569`](https://github.com/Vekbat/benthos/commit/67a1c643b9ec3970b73c65131bc718d02f2b0569). All 33 public files matched the local build byte for byte. Each of the 17 checkpoints arrived as `application/gzip` without HTTP content encoding. All 17 matched the expected SHA-256 after decompression.

Chromium and WebKit rendered the live WebGL 2 scene, loaded Deep History at generation 120 and opened the six-hour Chronicle at tick 103,054. Scrubbing returned to the starting world. The camera menu’s clipboard output reopened the same Thermal IR mid-ridge view and simulation state in a fresh browser context. No console errors, page errors, failed requests, HTTP errors or third-party requests were observed.

WebKit touch checks covered 390 × 844 and 844 × 390 in emulation. Desktop WebKit needed test runner calibration for a mouse offset reproduced on a blank document. The checks used trusted clicks and taps and captured the URL passed to the clipboard without changing the system clipboard.

## Local release checks · 14 December 2026

### Verification and limits

- `npm run typecheck` and `npm run build` passed. Vite 7.3.8 built 100 modules into 33 files totaling 39.23 MiB. The survey index and all 17 compressed checkpoints matched their original bytes. Each decompressed checkpoint matched the SHA-256 in the index. A repeat build reproduced every file. Local shaders, workers and fonts need no CDN.
- The browser, audio, capture and performance commands can target one running `npm run preview` build by setting `BENTHOS_PREVIEW_PORT=4186`. Without it each command builds and serves its own copy. Chrome, Chromium and portrait WebKit opened all three tour links on both `npm run dev` and the production preview. The starting snapshot, ROV link, G120, six-hour return, elapsed-history rewind and restore-controls gesture agreed across both servers.
- `npm run test:browser` passed on that preview in Chromium 160.0.8195.19 and WebKit 27.2. No console errors, page errors, failed requests, HTTP error responses or external HTTP requests were observed. The suite covers WebGL recovery, specimen tracking, all five lenses, every sandbox tool, all expeditions, tape replay, chart colors and markers, persistent slots, stopped and resumed worker batches, missing storage and the tab-close recovery path.
- The simulated 12-hour Chronicle appeared in **705 ms** in Chromium and **740 ms** in WebKit, measured from navigation. Deep History took 596 ms and 662 ms respectively. The copy test captured the exact text passed to the Clipboard API without changing the host clipboard. It exercised both successful and denied writes, a damaged link and a cancelled long replay.
- A forked, edited Twin Ridges view restored the same snapshot bytes, full-precision camera and 5,930 Migration segments at tick 104 in both engines. Tests also reopened clade 249 and specimen 162103 at G120 with Follow on and off, caught a dive in mid-flight, and copied a moving First Genesis view at tick 74.
- A separate visual check compared each source with its visitor after hiding the controls. On Shifting Plumes seed 29, the entire image matched byte for byte at tick 624 with 36,420 Migration segments, on a fork at tick 371 with 6,062 segments, and on a tracked specimen at that same tick. Desktop Chromium and portrait WebKit each matched their own originals.
- In a separate production check, seven commands on First Genesis seed 314159 included a four-animal transfer, whale-fall, current, raised and carved relief, a vent and a mineral deposit. Both visitors matched an independent Node replay at tick 517, SHA-256 `6660fcbfde3a6baf80e90d7925247693080ab253688e1dd065fe1aeebf03c978`. A G100 Deep History link also matched the separately unpacked and retagged G100 checkpoint at tick 80,436.
- Closing the two original tabs with sound on and leaving them closed for a real 62–63 seconds tested persistence alongside the temporary visitors. Chromium resumed the original slot at tick 796 and portrait WebKit at tick 800. Both opened silent and matched fresh Node steps byte for byte for their measured absence.

| Viewport in CSS pixels | Chromium | WebKit |
| --- | ---: | ---: |
| 1440 × 900, unobstructed | 94.031% | 94.042% |
| 1512 × 982, unobstructed | 94.659% | 94.668% |

The measurement counts the full rectangular bounds of the title and census, top rail and paused Time Tape once each. Touch controls stayed at least 44 × 44 CSS pixels. Tests checked 390 × 844, 844 × 390, 320 × 568, 568 × 320 and 768 × 1024 in both engines, including synthetic safe-area insets, the longest menu labels, the manual copy field, taps, panels, hit testing and overflow. Keyboard checks covered Tab, Enter, Escape, Space, 1–5, C, M, R, brackets, comma and period. Reduce Motion paused on entry and also stopped a dive when enabled during flight.

These are desktop browser simulations. WebKit taps and pointer drags cover the Safari layout, with Chromium also exercising synthesized multi-touch. A physical iPhone Duo, its audio route and sustained GPU performance still need a device check.

### Simulation and rendering

`npm test` passed **44 of 44** tests in 49 minutes 30 seconds. There were no skips. The Rift, seed 42, reached generation 500 at tick 541,541 with 3,211 organisms, 109 living daughter clades, 1,403 fossils, 42 predator cycles, 36 prey cycles and exactly zero energy imbalance. The endpoint matched the pinned SHA-256 `c3f63c2797db74951fc1245a78ea312a09ead8d255a994a1a352b29dca7f24ec`. Reproduction from a restored checkpoint also matched after 600 more ticks.

`npm run bench` passed on the Apple M3 Pro with Node 24.14.0 arm64. With 3,000 organisms on the production 128 × 128 grid, a step took 3.591 ms median and 6.023 ms p95. A checkpoint occupied 3,343,328 bytes. Median pack and unpack times were 0.126 and 0.700 ms. A separate continuous run ranged from 3,035 to 3,405 organisms and measured 4.871 ms median per step.

The backdrop and slab now resolve their 4× multisampled color and depth once per frame. The renderer caches the fixed terrain’s 2048 × 2048 shadow and layers moving chimneys over it, including when time runs backward. Only distant plumes on a moving tape preview use wider ray intervals. A stationary hold restores fine sampling after 100 ms. Playback, close-ups and release use full detail. The camera resolution, body count and frame budgets are unchanged.

At tick 1,193 a raised ridge, whale-fall and growing chimney produced the same PNG before and after a rewind to zero and return, and again after WebGL context loss and recovery. This check compared SHA-256 within each engine and recorded zero GL errors in both.

The desktop runs of `npm run test:performance` and `npm run test:performance -- --hidpi` used Chrome 158.0.8127.109, ANGLE Metal on the M3 Pro and the production preview. Each sampled 360 frames at overview, mid-ridge, ROV close-up and the first eruption. Neither run had a live frame gap over 20 ms.

| Viewport and drawing buffer | Live wall fps | Growth frames | Display scrub p95 | GPU-complete scrub median / p95 / max |
| --- | ---: | ---: | ---: | ---: |
| 1440 × 900, 1440 × 900 | 60.001–60.072 | 303 | 16.7 ms | 10.4 / **12.0** / 20.8 ms |
| 1512 × 982 at DPR 2, 1906 × 1238 | 60.000–60.002 | 302 | 16.8 ms | 13.2 / **14.9** / 16.0 ms |

Each sweep produced 180 distinct previews for 180 moves with at least 2,683 animals. The ring held 602 previews and 16 anchors in 102,381,936 bytes. GPU counts stayed at 53 geometries, 14 textures and 23 programs. The 90-segment sculpt stroke measured 60.004 and 60.000 fps respectively. Both 240-frame Sandbox playback samples measured 60.003 fps.

The 60 Hz display clock rounds frame times to 16.6–16.8 ms. The separate uncapped test reads back the final pixel pass on every frame and requires p95 below 16.7 ms. With the long ecology run active, three standard-size trials reached 17.7–18.3 ms p95 even while display-paced playback held 60 fps. The isolated run above passed after the ecology run finished. The tests retain the original thresholds. Allow for host load when reproducing timings.

The full performance command passed with sound on for the phone checks. Each entry spans three 180-frame samples, one at each camera depth, with at least 2,615 animals. All twelve exceeded 30 fps on the host GPU. WebKit’s short wall-clock samples occasionally measure slightly above the display rate.

| Emulated viewport | Chromium fps | WebKit fps | Chromium / WebKit frame gap p95 |
| --- | ---: | ---: | ---: |
| 390 × 844 | 59.97–60.00 | 59.98–60.87 | 16.7–16.8 / 20–22 ms |
| 844 × 390 | 59.90–60.04 | 59.70–61.00 | 16.7–16.8 / 19–22 ms |

### Review D captures

`npm run capture -- D` ran twice against the production preview. All four SHA-256 values repeated exactly. I inspected every PNG at its exported size. The title, census, top rail and tape stayed clear of one another. The fork and cursor remained distinct, with each endpoint keyed to the correct curve.

| Confirmation frame | Browser and CSS pixels |
| --- | --- |
| [Optical overview](reviews/D/overview-final.png) | Chromium, 1440 × 900 |
| [Branch comparison](reviews/D/timeline-branches-final.png) | Chromium, 1440 × 900 |
| [Phone portrait](reviews/D/phone-portrait-final.png) | WebKit, 390 × 844 |
| [Phone landscape](reviews/D/phone-landscape-final.png) | WebKit, 844 × 390 |

### Five-minute tour

These tour links open temporary expeditions and leave normal saves alone. Start with the volume low.

1. **Listen to the Rift.** Open [the first instant](https://benthos-app.vercel.app/?preset=rift&seed=42&ticks=0). Press **M** and **Space**, or tap the speaker and Play. Switch from Overview to Mid-ridge to ROV close-up. Orbit the chimney, then pan out over cold rock. Listen for the change in hiss and the tiny clicks.
2. **Follow a life.** Tap a moving animal or choose a living specimen in Phylogeny. Cycle **1–5** to compare optical detail, heat, food, clades and measured paths. Pause and use the camera menu to **Copy link to this view**. Open it in another tab. Check the same tick and framing with sound off.
3. **Change the outcome.** Return to the first tab. Press **R** and **1**. Drag the ruler back several seconds and listen to the ratchet. Open Sandbox, choose Vent / Fissure, then tap a smoking chimney. The first change in recorded time forks B. Drop a whale-fall on open rock or move a cohort with Collector.
4. **Compare futures.** Close Sandbox, play B for a few seconds and pause it. Open the branch letter. Compare the dots with the two curves, move the cursor and try **Active biomass**. Select A to see the untouched future. On a phone, turn to landscape and check the controls at both edges.
5. **Read the fossil record.** Visit [Deep History](https://benthos-app.vercel.app/?preset=deep&ticks=0), expand a founder and follow a descendant. Try [a six-hour return](https://benthos-app.vercel.app/?preset=rift&seed=42&ticks=0&awaySeconds=21600) and **Scrub Elapsed History**. Press **C** for an uninterrupted final look. Tap the water to restore the controls.
