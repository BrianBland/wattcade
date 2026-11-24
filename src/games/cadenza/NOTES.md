# cadenza — Cadenza (SPEC §6.5)
Music racer (formerly "Wattsurf"; `core/renames.ts` migrates saves/history/tuning). Picker first; sim reads `ctx.media.timeline` / `positionS()`. Mono only.
## Sim (`sim/`, pure)
- `track.ts` `buildTrack`: one visual zone per section (hue from the song palette + 47°/zone), speed/distance/height/heading, visual grade, banks, tunnels (breaks + some verses, ≤ 45 s), blocks from onsets (min gap 0.36/0.22/0.11 s; lanes from the ship via `opts.lanes`: Triad/Lancer 3, Manta 5; reachability guard keeps each jump ≤ `maxLaneJump(dt)` at 9 lanes/s).
  `stunts`: builds ≥ 13 s end in a 9 s helix (not during recovery); **sprints open with a launch** (2.6 s corkscrew,
  block-free, then the hard bank); drops without a sprint stay calm.
- `ride.ts` plans effort separately: smooths brief normal fluctuations toward ≥30 s portions while preserving meaningful
  builds/post-drop holds ≥12 s. `DIFF` sets intensity *and* rest (casual/pro/elite): sprints 10/15/20 s, ≤ 1 per 150/120/75 s
  (other drops ride as a hold); breaks ≥25/15/12 s, handovers 36/24/20 s, 40/30/25 s rest after 150/180/210 s of work. Rests
  are trimmed around sprints, so the 3-2-1 runs at the end of a rest; rests < 8 s / work slivers < 6 s fold away.
  `effortAt`: countdown opens the ceiling to Z5 (floor unchanged); transitions judge old ∪ new band for 5 s, `band` = shown.
- `sim.ts`: menu (difficulty, trainer Grade|ERG, reduced flashing, ship), controls (paddles = continuous or stepped position; D-pad/Z/A step; nearest lane judges hits),
  judging, score/chain/Overdrive, shield/dropout/reboot, trainer effect `track`, clean zones, drops held, best scores (keyed `…|difficulty|l3/l5`; `migrateBest` maps old `|elite` → `|l5`, others → `|l3`).
  Off target: `effort.under` (eased; after a 6 s start grace) drains the shield after `underGraceS` and drives the grey-out +
  music FX; `effort.over` (above the zone ceiling; never sprints/ERG) overcharges the ship. Launches: avg power ÷ sprint floor
  (rpm ÷ 90 in ERG) over the roll → `rateLaunch` perfect ≥ 1.15 / great ≥ 1 / good ≥ 0.85 / weak; bonus 500 × 3/2/1/0 × zone.
  `recaps` per song (score, accuracy, chain, on-target %, launches, 1 Hz strip). Cues `chain` (`isChainMilestone`), `effort`, `launch`.
  Trainer grade follows the plan (0.5% in recovery); ERG recovery 0.5 FTP. `coaching.ts`: 1.5 s off target to cue, 0.6 s to clear.
## Render (`render/`)
Shared uniforms (`look.ts`) drive every shader. `path.ts` (rolled frame), `trackMesh.ts` (ribbon, walls, tunnels, pylons,
arches), `blocks.ts` (glass cubes in the live track accent, value → brighter / hotter (`blockTier`, `blockColor`); mines = black spiked balls with white-hot tips; absorb-into-ship; misses crumble against a
viscous wall and ooze back in the craft's frame; mine-hit shards; `firework`), `city.ts` + `cityPlacement.ts` (grounded towers; horizontal offsets and full road footprint clearance),
`ships.ts` owns Lancer (starter)/Triad (Encore)/Manta (Launch Pad) unlocks and lanes (`shipLanes`: 3/3/5; same steerRate for all); the game menu previews/selects/saves hulls and reads old shared ship selections. `craft.ts` (triad/lancer/manta, < ¾ lane; bells, beams; flash, knockback, ghost, arcs, sputter; shockwave
`ring`; chain-tier trail gold / rainbow / wide rainbow), `gauge.ts` (power bar on the inside of both walls filling forward,
white wall target posts 16 m ahead, red ceiling posts; `gaugeMarks` tested; rpm vs 55 in ERG), `post.ts` (bloom + lens + `gray`),
`renderer.ts` + `steering.ts` (display-rate steering interpolation; camera rolls with banks; launch punch-in + fling-out, streak burst, fireworks on clean zones / perfect launches),
`hud.ts`: effort callout 3 s / Break 4 s, band/watts/lead-in subline; silent countdown pops, persistent coaching/dropout, `--acc-t` accents. `layout.ts` owns bounds.
Recovery calms pulses, bloom, shake, streaks, rings (`uMotion`), no fireworks. AV penalty: 3 s grace, 10 s ramp, capped 0.75.
## Dev / tests
`/dev/cadenza.html?script=target-follow&sec=40&autopilot=1&songs=2` (synth/no audio); `sec=49.4&speed=0` = launch, `script=z2&sec=44` = under, `script=intervals&sec=86` = over, `sec=174.3` = recap. `/dev/craft.html?ship=lancer` = ship/mine states.
`scripts/cadenza-render-smoke.mjs` and `scripts/cadenza-paddles-smoke.mjs`: GPU/audio checks; pause settings, raw input, persistence and responsive controller navigation.
Pause → Paddle steering: per-rider `paddleMode`, `paddleCurve`, `paddleDeadzone`, `paddleSwitchThreshold`; continuous/linear defaults, profile deadzone, 30% stepped threshold. Real Ride/iPad feel remains a device pass.
Rolling: `announcements.ts` gives effort/launch/helix/steering cues stable IDs; calls `media.announce` once within 10 s (also pre-playback snapshots).
Revisions honor `frozenUntilS` and the local announcement horizon; legacy fallback remains. `extendTrack` keeps road/blocks and committed efforts; new sprints need a countdown.
Sprints/launches require rhythm ≥ 0.6 throughout countdown/sprint; gaps/low confidence use effort-only holds/recovery. No coverage = unchanged full-file/synth plan.
`test/rolling.test.ts`: real RollingQueue with shifting grids/sections, every announced ID/time, frozen samples, gaps/0.6.
Touch HUD uses Z Left / A Right; duplicate arrows remain in help. Nearby road/city/blocks only (≤140 s); dispose replaced GPU resources; clamp shader light before bloom (× 0.85).

## Triad band ship (`ships.ts` SHIP_BEHAVIOR, `sim/bands.ts`; everything gated on it, other ships unchanged)
Blocks carry their onset `band`; Triad tracks use `perBandGap` (minGap × 1.0/1.4/1.8 per band, global floor × 0.6). Bars start 0.6;
dL/dt = −k·r_b (r_b = band blocks in ±4 s ÷ 8 s, eased 1 s, cap 4/s; r = 0 holds), catch +0.06, miss −0.03, mine −0.20 all; k = f*·g − (1−f*)·m,
f* 0.70/0.80/0.88. Low (duck + highlight) < 0.35 until > 0.45; duck smoothstep to −15 dB. Flow: ≥ 2 active bands (r > 0.1) all ≥ 0.80 for
4 s, chain ≥ 16, no dropout / recover phase; out < 0.70 for 1 s, mine, dropout, recover. Knobs `cadenza.band*`/`flow*`/`duckDb`. Snapshot
`bands`, cue `flow`, summary `flowS`; scoring unchanged. Render: bar / diamond / tetra meshes (`uBand`, `uBandPulse`, `uBandLow`), flow
`uSat`/`uDarken` + bloom + darker fog; reduced flashing / `reducedMotion` = steady outline, ×0.35 pulses, half bloom. MusicFx `bands`/`flow`/`beatS` → `media/player/bandFx.ts`.
`/dev/cadenza.html?ship=triad`; `scripts/cadenza-bands-smoke.mjs` (shaders + real-AudioContext crossover/duck/flow); `test/bands|triad*.test.ts`.

## Achievement correctness
Overdrive requires `setDone`. Unbroken uses `maxCleanChain`, reset by misses, gray hits or dropouts; catches during dropout do not build it. Scoring combo stays unchanged. Sharpshooter also requires zero dropouts. Existing rewards and block-count gates stay; automated accuracy is not evidence for raising human thresholds.
- Power profile (`sim/personal.ts`): sprint-phase `floorFtp` (Overdrive, launches) × `shapeRatio` at `sprintS`, between 1 and `profileSprintMaxK` 1.5. Only raises it: typical or weaker sprinters keep the zone floor. `profileSprints` off = zone floor.
