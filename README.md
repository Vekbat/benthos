# Benthos

**A living model of a hydrothermal vent field, running entirely in your browser.**

[**Open Benthos ↗**](https://benthos-app.vercel.app/) · [Deep History](https://benthos-app.vercel.app/?preset=deep&ticks=0) · [Six-hour Chronicle](https://benthos-app.vercel.app/?preset=rift&seed=42&ticks=0&awaySeconds=21600) · [GitHub](https://github.com/Vekbat/benthos)

Start above the ridge. Three smokers feed ivory gardens on the basalt. One chimney has gone cold. At the near edge of the slab, a fissure is opening.

Dive into a colony, follow one animal through the current, then rewind and close the vent it depends on. The original expedition stays on the tape. In the new branch, watch which lineages survive when the heat moves.

![The Rift in Optical ROV, with the census above the seafloor and the Time Tape below](reviews/D/overview-final.png)

## Launch

Use a WebGL 2 browser with hardware acceleration. This checkout was tested with Node 24 and npm.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. To serve the optimized static build locally, use a separate terminal or stop the development server first.

```sh
npm run build
npm run preview
```

Vite writes the site to `dist/`. Serve it over HTTP at the site root. The fonts, shaders, workers and ecological checkpoints ship locally. No API key or CDN is required. The camera starts wide, the instruments are folded away and sound is off. Reduce Motion starts the simulation paused and makes camera changes immediate.

## Choose an expedition

The amber name beside or below **Benthos** opens the expedition menu.

| Expedition | First observation |
| --- | --- |
| **The Rift** · `rift` | A crossing between smokers, a cooled tower and a young seam. On seed 42, watch for a new rupture at 35 seconds. |
| **First Genesis** · `genesis` | One vent and 468 members of one founding clade. Follow the first daughter lineage. |
| **Twin Ridges** · `ridges` | A cold chasm divides two vent fields. Try a crossing with a cohort from the other side. |
| **Shifting Plumes** · `shifting` | Short vent lifetimes put mobile and sedentary strategies under pressure. The first eruption comes at six seconds. |
| **Deep History** · `deep` | The seed-42 Rift at generation 120. Explore 41 living lineages and 225 fossil branches, or rewind to their founders. |

## Operate the ROV

| Task | Mouse or touch | Keyboard |
| --- | --- | --- |
| Orbit, pan, zoom | Drag, right-drag or Shift-drag, scroll. On a phone, drag, use two fingers to pan, pinch to zoom. | **R** returns to overview |
| Change depth | Camera menu on the right of the tape. Double-click or double-tap the water to dive or return. | **Tab**, **Enter** |
| Follow an animal | Select a body or use a crosshair in Phylogeny. Pan to release the camera lock. | **Escape** closes a panel or clears the tool |
| Pause or play | Round control at the left of the tape | **Space** |
| Change rate | Choose 0.25×, 1×, 4× or 16× | **[** and **]** |
| Revisit an instant | Drag the ruler and release. Use the chevrons while paused. | **,** and **.** step one tick. On the ruler, use arrows, **Home** or **End**. |
| Compare or fork | Open the branch letter near the camera menu. | **Tab**, **Enter**, **Escape** |
| Listen | Speaker in the top rail | **M** |
| Clear the view | Crossed eye, then tap the water to restore | **C** |

The specimen card compares 16 traits with the clade and the whole expedition. Its neural diagram shows the current sensory inputs, six hidden neurons and five motor outputs. The pedigree samples the primary parent line back to its founder. A second parent can also contribute genes. In Phylogeny, open a founder’s disclosure to explore its descendants. Hollow marks identify extinct lineages.

### Five lenses

1. **Optical ROV** shows mineral plumes, warm collars and articulated animals in the floodlights.
2. **Thermal IR** maps the model’s temperature field with 10 °C contours.
3. **Chemo / Trophic** separates sulfide from microbial growth and reports energy entering and leaving the food web.
4. **Clades** maps living lineages across the bed. Choose a branch in Phylogeny to isolate its range.
5. **Migration** traces measured paths over the last 16 simulated seconds. A seek or transfer begins a new exposure.

Press **1–5** or use the aperture menu. At ROV distance, turn sound on and pan from a chimney to cold basalt. The listening point follows the camera target. Filtered noise, low harmonics, small shell clicks and glints of sound come entirely from Web Audio. The score interprets active reserves, local life and the strength and bearing of each plume. Pause quiets movement. Scrubbing produces soft mechanical ticks.

## Change one thing

Open **Sandbox** in the top rail. **Inspect** restores ordinary selection. Tap a smoker with **Vent / Fissure** to choke it, or tap open rock to start a new one. Drag **Sculptor** to raise a divide or carve a trench. **Current** redirects transport, **Mineral** adds local stress and **Whale-Fall** brings a finite pulse of food. **Collector** holds up to 12 nearby animals until the second tap releases them. Switching tools cancels a pickup. **+10 Gen** runs a longer experiment in a worker.

Try running the Rift for a minute, winding back to seven seconds and choking the central smoker. The first successful edit in recorded time forks **B**. Playing through an unchanged past follows the recorded future. Use **Fork Branch** for an explicit copy. Up to six histories share their earlier records. Select **A** to return to its tip.

![Comparison of two experimental histories, showing the fork, current cursor and color-coded branch tips](reviews/D/timeline-branches-final.png)

The dashed line marks a fork. The solid line marks the current cursor. Colored dots match the curves and their last recorded values. **Branch tips** means all samples are at their exact endpoints. **Latest surveys** means at least one endpoint lies between samples. Compare population, predator and scavenger fraction, active reserves in E, or living clades.

## What is simulated

At 30 fixed steps per simulated second, each animal reads its neighborhood, runs an inherited 10 → 6 → 5 policy and pays for survival, movement and reproduction. Mutation, compatible mating, the local food supply and changing vent sites influence which descendants persist. A survey every 150 ticks checks for sustained divergence among reproducing clusters. Generation counts inherited births along a lineage, so a generation has no fixed duration.

The **energy ledger** closes in relative units. Initial stores plus chemosynthetic production, marine snow and introduced whale-falls equal the current stores plus cumulative dissipated heat. Mats, suspended microbes, animals, carcasses and detritus hold energy. Feeding and division transfer it. Death returns reserves to the bed. Heat leaves the usable budget. One whale-fall contributes 1,152 E.

The 120 × 120 slab has a 128 × 128 field grid and room for 4,096 organisms. Currents, chemistry, heat and speciation use simplified rules. The starting distribution is curated, names are generated, and the census measures this model. The observatory cannot predict a real vent field. At high speeds, slower devices may advance less quickly than the selected rate. The engine still runs every step.

### The tape and the return

A moving minute of optical previews makes dragging responsive. Distant plumes use wider sampling intervals while the ruler moves. Hold still for a tenth of a second to see the finer detail. Releasing the ruler restores a binary checkpoint and replays to the requested tick, including the random stream and intervening edits. IndexedDB stores surveys and events. Over long precomputed intervals the ruler snaps to physical checkpoints. Choose an intervening event to replay it exactly.

Normal expeditions save by starter and seed in this browser and origin. After at least one minute away, the expedition worker targets roughly 20 inherited generations per real hour. The Chronicle reports the work actually completed. **Finish catch-up** continues a partial return. **Scrub Elapsed History** revisits it. A long edited history can take minutes. Clearing site data removes local saves. If storage is unavailable, the session stays temporary.

### Share a view

Choose **Camera → Copy link to this view**. If clipboard access is denied, select the address shown in the menu. The recipient needs access to the same site. A localhost address works only on the machine serving it.

A link opens paused and muted in an isolated expedition. It carries the starter, seed, lens, exact tick, camera, optional specimen or clade and the active history’s edits up to the cursor. Other branches and later events stay local. Links carry no binary snapshots. Longer reconstructions can be stopped. For this build the replay limit is 1,200,000 ticks, with up to 128 edits, 1,024 segments and a 32 KiB fragment. An oversized view asks for an earlier instant.

For a simple reproducible start, append `?preset=rift&seed=42&ticks=600&lens=thermal&cam=mid-ridge` to the site address. Plain `ticks` offsets start from the chosen expedition, including G120 for Deep History. Copied links use absolute ticks, so they can also reach the earlier fossil record. Omit `ticks` to resume a normal save.

## Verify

```sh
npx playwright install chromium webkit
npm run typecheck
npm run build
npm test
npm run test:audio
npm run test:browser
npm run test:performance
npm run test:performance -- --hidpi
npm run capture -- D
```

The Node suite includes the full 500-generation ecology run and can take about an hour. Browser checks use Chromium and WebKit, including touch emulation in portrait and landscape. The performance suite needs installed Google Chrome and hardware acceleration. It also measures playback with sound in both phone orientations on the host GPU. Physical iPhone performance remains unmeasured. Run it without competing GPU workloads. The capture command writes the four [Review D frames](reviews/D/).

The browser, audio, performance and capture commands normally build and close their own server. To check one existing production build, run `npm run preview -- --host 127.0.0.1 --port 4186 --strictPort` and set `BENTHOS_PREVIEW_PORT=4186` in the test terminal, for example `BENTHOS_PREVIEW_PORT=4186 npm run test:browser`.

The 17 compressed history assets are already included. Run `npm run prepare:history` only to intentionally regenerate the seed-42 reference series after changing the model. See [the expedition log](LOG.md) for measurements, the verification record and a five-minute tour.
