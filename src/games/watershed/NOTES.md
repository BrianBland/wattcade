# watershed (ERG water-cycle game)
CONTRACT-REQUEST: none. `requires: { erg: true }` (arcade gate: `src/shell/services.ts#missingRequirement`).

## Sim (`sim/`, pure + deterministic)
- `terrain.ts`: 96×144 U valley (x across, y downstream, sea level 0), two rock ridges with saddles, lake + side basins.
- `water.ts` `Water`: particle water + erosion (splat depth grid, flow down `max(h,SEA)+pressure·w`, Beyer-style
  erosion with a brush, bedrock fade, thermal slump). `Emit` = spring(s) by share, or a rain disc/rectangle.
- `sky.ts` `Sky`: evaporation (sunlit patches), cloud drift + cloudlets, rain footprint, rain-per-column → `springs()`.
- `objectives.ts` `Jobs`: grist mill (heavy water), sawmill (fast water), Millbrook, fields, one `dam` (beaver/gate/log:
  raised terrain; health = height left above its baseline), levee, per-block objectives.
- `salmon.ts` `SalmonRun`: path up real channels; rows behind the school frozen, only forks 4..18 rows ahead follow
  steering; lane steering in the fish frame (right = lane −), intro hold, predators, charging bears, falls need `leapRpm`.
- `events.ts`: seeded geological event deck (quake/slide/volcano + rare meteor), heightfield edits to h and h0, `mat` grid.
- `levels.ts`: campaign, 8 `LEVELS` (goal + 2 bonus = 3 drops; `WARMUP` + workout; `LevelRun` judges `LevelMetrics`). Tools:
  `gate` (A: beaver dam on the saddle by the current, faster in band), `levee` (Millbrook ring, built in band between `surge`
  blocks), `logDam` (lowest ridge-1 crest). Save `levels: {id: drops}`, `lastLevel`. Picker: ◀▶ level, ▲▼ Free Ride length.
- `plan.ts`: `makePlan(20|30|45|60, skipWarmup?)` (pre-game menu; `PLAN` = 45 min, 16 blocks), each block with a `phase`, opt. `job`/`beavers`;
  menu Y/tap skips the warm-up (drops evaporate+cloud; rain starts from a `warmCloud`-size cloud).
- `sim.ts`: ERG effect `flow`; controls (◀▶/paddles steer; in river blocks they *turn the current's heading*: `turnLight`/`turnHeavy`
  (light water turns sharp, heavy wide), it runs across at `currentSide`·sin(head), pulls (`Emit.pull`) and pushes (`currentPush`)
  the water; idle, the heading eases back onto the river (`headRelax`); hoods kick the heading; Y view, Z landmark, A = gate only).
  Touch: hold a screen edge to steer; tap the cloud, current or school for the view, a ridge for the beaver crew's gate (`receive` `gate`/`view`).
  Boost = *cadence surge*: spin `surgeRpm` over your recent cadence (`surgeTau` follower), lasts while held (≤ `boostDuration`),
  re-arms after `boostCooldown` s settled; HUD meter shows the SURGE mark. Autopilot fakes surges (scripts can't).
  `flowLine.ts` traces where water goes (leaves along the heading); cues ring for the renderer;
  score; save `{rides, bestCarved, …}`; `opts.level` skips the picker. Mills sit by saddle crest height (not notch depth).
- `sky.ts` cloud phase: cloudlets blow down-valley at the cloud (`puffFall`), wander (`puffDrift`), often in pairs on opposite
  sides (`puffPair`); caught on 2D overlap (`catchK`·radius + `puffRadius`). Autopilot ≈ 80 %, hands-off ≈ 20 % (seed 1).

## Render (`render/`)
`renderer.ts` (drops as spray only, cameras per phase/view, cues → sound/popups), `camFit.ts` (overview fitted to the screen;
wide = sideways, spring left, HUD strip on top), `freeCam.ts` (pinch/drag/twist/wheel offset on the auto cam; double-tap resets;
`focusState`/`easeToward` fly to a landmark, close + tilted low), `landmarks.ts` (spring, mills, Millbrook, dam: Z cycles, or tap the place itself),
`terrainView.ts` (2× mesh; colour/normal per pixel from fine textures: colour alpha = fresh cuts, normal alpha = water depth → caustics;
baked `relief` AO; cliffs, cloud shadows, close-up grain), `waterView.ts`, `sea.ts` (GPU sea shaded by depth from land height textures),
`flora.ts` (crisp trees/rocks + leaf/rock shaders), `fields.ts`, `outerLand.ts` (hills, ranges, fence; *no land under the valley*: a static copy of h0 buried deep-cut rivers; rim sampled per cell;
the valley's last `RIM` cells blend into `landColor`, and the terrain skirt fills cut banks at the edge); low warm sun, fog scaled to camera distance, CSS vignette,
`skyLayer.ts` (cloud clears the highest ground under its footprint: `layout.ts#cloudAltitude`; cloudlets fly at the cloud's height
so screen overlap = sim overlap, one instanced mesh), `jobsLayer.ts` (+ `buildings.ts`: cottages, mills, dam sticks; chimney smoke), `eventsLayer.ts`, `creatures.ts` (no target markers;
bears walk/rear/swipe, eagles spiral/bank/dive with a water shadow; spray), `wildlife.ts` (articulated bear, eagle, beaver + pose fns), `riverbank.ts`, `scenery.ts`, `models.ts`, `hud.ts`, pure `layout.ts`, `upsample.ts` (tested).
## Tools
- `npm run snap:watershed -- --script spin --minutes 15 --every 5 [--autopilot]` → PNGs in `out/watershed/`.
- `/dev/watershed.html?script=grind&min=10&autopilot=1&inset=120[&level=dam-buster|&menu=1&progress={"first-spring":3}]`.
## Numbers (measured on seed 1, 46 min, testProfile FTP 200)
Autopilot: 6/8 objectives, ~80+ salmon home; clears all 8 levels. No steering: ~2 objectives, fails levels 2-8. ~0.4 ms/step.
## Gaps / next
- Salmon/sky/job params are constants, not ctx.tuning yet. Renderer cost (55k-vertex meshes, riverbank) unprofiled
  on iPad. Terrain maps upload ~440 KB at 10 Hz. Levels use the session's valley (a per-level seed needs a renderer rebuild).
- Achievement thresholds in `achievements.ts` (500 salmon, 200 harvests, 1,500 cloudlets, 3 rides ≥ 20 min; campaign: clear 1 / 3 drops / all 8).

## Polish log
- **2026-12-08 (Loop 2)** — Lenses audited: Interface, Look, Feel, Responsiveness, Performance, Correctness.
- **Shipped:** (1) Campaign HUD card clearance & 44 px Fitts landmark chips + honest `touchControls` (`[]` on tappable menu, `['left','right','a','y']` in play); (2) frame-0 valley forest seating, dry non-overlapping coastal farm placement, `unmount()` race fix & scratch-vector reuse in `EventsLayer`/`TerrainView`; (3) `fastCadence()` (`cadenceTau`) + tunable `boostDuration`/`boostCooldown`, `createTrauma()` + `damp()` + boost pulse + full `reducedMotion` parity.
- **Top-3 backlog:** (1) Expose `DEFAULT_SALMON`/`DEFAULT_SKY` constants in `ctx.tuning` + add live-update `checkpoint()`/`resume` at block boundaries; (2) soften the faint valley-edge height-texture seam in `sea.ts` / shadow frustum; (3) profile & budget 55k-vertex `TerrainView`/`WaterView` uploads and instanced `Riverbank` cost over 45 min on iPad.
- **Device pass:** Verify 44 px landmark chip tap ergonomics & virtual touch strip on iPad landscape/portrait, `fastCadence` waterfall-leap feel on real BLE trainer, and sustained 45-min thermal frame pacing.
