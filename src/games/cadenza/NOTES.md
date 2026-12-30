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
- `sim.ts`: menu (difficulty, trainer Grade|ERG, reduced flashing, ship), controls (either paddle steers both ways in continuous and stepped modes, pull toward its side and push toward the other, stronger deflection wins, D-pad/Z/A step, nearest lane judges hits),
  judging, score/chain/Overdrive, shield/dropout/reboot, trainer effect `track`, clean zones, drops held, best scores (keyed `…|difficulty|l3/l5`; `migrateBest` maps old `|elite` → `|l5`, others → `|l3`).
  Off target: `effort.under` (eased; after a 6 s start grace) drains the shield after `underGraceS` and drives the grey-out +
  music FX; `effort.over` (above the zone ceiling; never sprints/ERG) overcharges the ship. Launches: avg power ÷ sprint floor
  (rpm ÷ 90 in ERG) over the roll → `rateLaunch` perfect ≥ 1.15 / great ≥ 1 / good ≥ 0.85 / weak; bonus 500 × 3/2/1/0 × zone.
  `recaps` per song (score, accuracy, chain, on-target %, launches, 1 Hz strip). Cues `chain` (`isChainMilestone`), `effort`, `launch`.
  Trainer grade follows the plan (0.5% in recovery); ERG recovery 0.5 FTP. `coaching.ts`: 1.5 s off target to cue, 0.6 s to clear.
- **Triad mixer (in development, tunable `mixer` off):** every block has a `band` (`assignBands`: onsets within ±40 ms;
  coincident ones go to the band least used over the last 8 blocks; rng-free). `mixer.ts`: low/mid/high meters drain
  0.035/s while their band plays (a block within 4 s), −0.06 per miss, +0.09 per catch; below `mixerLow` 0.25 the band
  fades out of the music (`MusicFx.bands` → media band split, LR4 at 250 Hz / 3.5 kHz). Perfect play bottoms near 0.7.
- **Art pass (in development, tunable `artPass` off; snapshot `art`, the renderer rebuilds on a flip):** `Blocks(…, banded)`
  = frosted band pickups (Art Lab pickups r5f1): low cube on the road (squashes on the beat), mid faceted orb at 1.5 m
  (swells with the mids), high needle at 2.6 m (spins, flicks with the highs); `BAND_COLORS` = zone palette at full
  saturation (low accent 2, mid accent, high accent → white); 1–5 white value beads orbit in the vertex shader. Shipped
  mine. Dev: `/dev/cadenza.html?autopilot=1&sec=30&tune=artPass:1,mixer:1`.
  `mixerRig.ts` (while `s.mixer`, Triad): left pod = low, top = mid, right pod = high; 12-segment VU ring per nozzle,
  band-coloured jet whose length is the meter; below the line the ring empties to a blinking red pip, the jet coughs
  grey, smoke puffs. Hides the shared exhaust (`Craft.setExhaust`), lives in `Craft.hull`.
  `stages.ts` (art pass): the world is picked per song, `STAGE_ORDER` eclipse / city / jaws (equal shares) from a per-set
  offset (`stageFor`); `city` = shipped `City`, which in the art pass gets VU windows (lit up to the band level, peak row), a build blackout spreading out from the ship (`uBuild`), every window + searchlights snapping up on the drop (`uFlash`/`uDrop`), and red aviation lights (mast tips + corner pairs every 25 m on ≥ 60 m towers) flashing on hats; tunable `cityStretch` (0 = static towers) to playtest the stretch; `eclipse` = backlit unlit skyline (towers stretch by band), black sun
  with a 40-bin circular spectrum, god rays + aurora on drops, red slit in builds, beacons / rain / stars on hats
  (scenery r1f1); `jaws` = floor + ceiling analyser bars, ceiling closes in the build and rips open on the drop, a
  speaker cone in the gap, a sky ring per kick (scenery r2f2). Shared uniforms added for them: `uHits` (per-band onset
  envelopes from `track.onsets`), `uDrop`, `uBuild`, `uFlash`.
  `obsidian.ts` (art pass, track r2f1) replaces `buildTrackMeshes`: black glass deck with etched lanes and a dim
  spectrogram of the song ahead (`bakeSpectrum`: 24 bins × 20 Hz over the window, a texture), shipped beat wave,
  phrase ripple, VU ladders on the shoulders, an iris portal per phrase that opens over the last ~110 m, speaker-cone
  ribs every 8 m in tunnels pumping on the kick. No walls / pylons / arches / tubes.
  Tunable `roadPulse` (in development, off): the road drawn from the song at each point's own time (`bakeOnsets`, 60 Hz
  RGBA: kick / snare / hat envelopes + bass), so a kick lands as the ship crosses it. Kick rungs across the lanes
  (flaring under the ship); hats widen the lane lines; VU cells with a white peak on the shoulders (lows left, highs
  right); the bass sheen ducks on the kick and breathes louder when calm, where the spectrogram also glows in the lanes.
  Structure (`uSect`: the next build and drop): the build's stretch blacks out (sheen, sky reflection, lane lines) and
  lays thin leading-edge rungs, orange going white-hot toward the drop (one extra fetch, build pixels only); the drop's
  phrase gate stays shut as a disc of hot VU cells filling rim-inward with the run-up (`uFill`), seen through fog from
  the build's start, and flares open over the last 30 m; the drop's stretch floods with accent, pumping on every kick.
  Replaces the beat ring. Prebuild bakes both textures in one step.
  `ribbons.ts` (art pass, ships r1f3 / r1f4): additive ribbons trailing the engines, drawn by a 40 Hz history of their
  band's hits (Lancer: lows + mids, plus round white sparks off both wing tips on each new hat; Manta: inner lows, outer
  hats in white). Lancer's nose is 20 % shorter ahead of the cockpit (4.2 m vs Triad 3.2 m) so it hides less road.
  Flag flip (after a ride test): Lancer becomes the starter and Triad takes Encore (unlocks swap, no grandfathering:
  riders flying Triad without Encore fall back to Lancer).
## Render (`render/`)
Shared uniforms (`look.ts`) drive every shader. `path.ts` (rolled frame; `frameAt` is Catmull-Rom between the 10 Hz samples and mesh builders take `rows()`, which subdivide to ≤ 3° of roll / heading, so launch rolls stay round; `test/path.test.ts` guards it, plus the eased visual slope at drop crests and roll across `extendTrack`), `trackMesh.ts` (ribbon, walls, tunnels, pylons,
arches), `blocks.ts` (glass cubes in the live track accent, value → brighter / hotter (`blockTier`, `blockColor`); mines = black spiked balls with white-hot tips; absorb-into-ship; misses crumble against a
viscous wall and ooze back in the craft's frame; mine-hit shards; `firework`), `city.ts` + `cityPlacement.ts` (grounded towers; horizontal offsets and full road footprint clearance),
`ships.ts` owns Triad/Lancer/Manta unlocks (Encore/Launch Pad) and lanes (`shipLanes`: 3/3/5; same steerRate for all); the game menu previews/selects/saves hulls and reads old shared ship selections. `craft.ts` (triad/lancer/manta, < ¾ lane; bells, beams; flash, knockback, ghost, arcs, sputter; spring punch scaled by `motionScale`; shockwave
`ring`; chain-tier trail gold / rainbow / wide rainbow), `gauge.ts` (power bar on the inside of both walls filling forward,
amber under / lime ok / red over; white wall target posts 16 m ahead, red ceiling posts, null ticks collapsed; `gaugeMarks` tested; fast-smoothed rpm vs `ergFloorRpm` in ERG), `post.ts` (bloom + lens + `gray`; the old chain, five full-screen passes) and `leanPost.ts` (tunable `leanPost`, in development: scene once into a half-float target, optional MSAA `msaa`, bloom from a 4-tap quarter-res prefilter through dual-filter down/up to 1/64, one final pass doing aberration, bloom, grey/tear, grain, vignette, ACES, sRGB and the screen flash; `renderScale` caps render pixels per CSS px and `renderScale.ts` drops it when about one frame in eight misses vsync and backs off climbs that fail (doubling waits), ~3.5–5× less GPU time than the old chain at iPad resolution on the desktop timer; with the profile's `debugStats` on, the HUD's bottom-left line shows mean fps, worst frame, pixel ratio and drawing-buffer size each second (dev page: `?stats=1`)),
`renderer.ts` + `camera.ts` + `steering.ts` (display-rate steering interpolation; climb/helix-safe chase camera; `createTrauma` + `motionScale` reduced-motion parity; launch punch-in + fling-out, tuned 3-2-1 countdown chimes, pickups climbing the song key's pentatonic (`chime.ts`, snapshot `song.key`), streak burst, fireworks on clean zones / perfect launches; art pass: `prepare` warms and keeps a few seconds of every per-window piece (each stage, road with an iris, pickups, gauge) so three never frees a shader program between windows: stage changes and first searchlights/irises compiled mid-ride before; the dev page calls `prepare` like the shell, `?noprep=1` skips it),
Art pass colour: `look.ts` `PALETTE` / `paletteRow` (curated accent pair + `uSky` per zone-hue sextant, eased 0.4 s, ±6° drift; green stays out of the world so the mint gauge rail owns "on target"); every horizon glow uses `uSky` alone; `gauge.ts` art rail (additive faint body, scrolling chevrons, bright top rail, white-hot lead); city drop = a lights-up front racing out at 380 m/s with a white-hot ring, towers beyond it still dark; lean `FINAL` grades (toe `c²/(c+toe)`, saturation, per-channel gain + lift from `STAGE_GRADE` — warm city, cool eclipse, punchy jaws, swapped at the dip through dark; multiplicative grain; edge-only aberration capped at 0.004). Portrait (`layout.narrow`): score | target share a row, one-line song, thin shield, view centred between top HUD and shell HUD, `portraitFovBoost` (+16° at 9:16). Launch rolls look 50 m further and 6 m higher (`solveChaseCamera`). Eclipse drop: anamorphic diamond-ring streak through the sun, `uSky` rim on the skyline crowns; obsidian deck calmer at drops plus one white drop ring racing ahead; far city windows fade to their average (`fwidth`, no moiré). Stage changes dip through dark (`stageFade`: 0.4 s out, 0.8 s back, lean `uFade`). Eclipse / jaws skies skip rays and aurora where they cannot show. City windows are measured in metres of the visible tower (`aAbove`), with varied bays and a meter per column pair; far towers take the sky's colour by elevation (`vEl`), roofs are dark lids with lit rims; art searchlights fan out from a narrow lamp. Jaws bars carry LED cells; the ship has a fresnel rim (`craft.ts` `RIM_FS`, `CraftState.rim`); catches spray white-hot sparks; the glass road mirrors `uSky` at grazing angles; speed streaks are tapered quads. Pickups, mines and beads draw only a window of track near the ship (`blocks.ts` `TrackWindow`, CPU masters copied to the front of the GPU arrays); the shard pool draws to its highest live shard. Art critique by Fable (2026-12-18, four rounds) ranked these.
`hud.ts`: effort callout 3 s / Break 4 s, band/watts/lead-in subline; 3-2-1 countdown pops, persistent coaching/dropout, zone card with the live value against the band (`187 / 152–212 W`, ERG `92 / 70+ rpm`; the shell's bar is off, so this is the only number on screen), dark backing scrims, ERG launch RPM prompt, `--acc-t` accents. `layout.ts` owns non-overlapping bounds (`pop` clear of `song`, `recap` clear of `callout`).
Recovery calms pulses, bloom, shake, streaks, rings (`uMotion`), no fireworks. AV penalty: 3 s grace, 10 s ramp, capped 0.75.
## Dev / tests
`/dev/cadenza.html?script=target-follow&sec=40&autopilot=1&songs=2` (synth/no audio); `sec=49.4&speed=0` = launch, `script=z2&sec=44` = under, `script=intervals&sec=86` = over, `sec=174.3` = recap. `/dev/craft.html?ship=lancer` = ship/mine states.
`scripts/cadenza-render-smoke.mjs` and `scripts/cadenza-paddles-smoke.mjs`: GPU/audio checks; pause settings, raw input, persistence and responsive controller navigation.
Pause → Paddle steering: per-rider `paddleMode`, `paddleCurve`, `paddleDeadzone`, `paddleSwitchThreshold`; continuous/linear defaults, profile deadzone, 30% stepped threshold. Real Ride/iPad feel remains a device pass.
Rolling: `announcements.ts` gives effort/launch/helix/steering cues stable IDs; calls `media.announce` once within 10 s (also pre-playback snapshots).
Revisions honor `frozenUntilS` and the local announcement horizon; legacy fallback remains. `extendTrack` keeps road/blocks and committed efforts; new sprints need a countdown.
Sprints/launches require rhythm ≥ 0.6 throughout countdown/sprint; gaps/low confidence use effort-only holds/recovery. No coverage = unchanged full-file/synth plan.
`test/rolling.test.ts`: real RollingQueue with shifting grids/sections, every announced ID/time, frozen samples, gaps/0.6.
Touch: the left and right of the screen are Z and A (`chrome.sides`); duplicate arrows remain in help. The launch meter lifts clear of the corner pause mark. Nearby road/city/blocks only (≤140 s); dispose replaced GPU resources only after the new window has drawn a frame (so shader programs are reused, not recompiled); skies draw after the opaque world (renderOrder 10, radius 1800 inside the far plane) so the depth test skips covered pixels; clamp shader light before bloom (× 0.85).

## Achievement correctness
Overdrive requires `setDone`. Unbroken uses `maxCleanChain`, reset by misses, gray hits or dropouts; catches during dropout do not build it. Scoring combo stays unchanged. Sharpshooter also requires zero dropouts. Existing rewards and block-count gates stay; automated accuracy is not evidence for raising human thresholds.
- Power profile (`sim/personal.ts`): sprint-phase `floorFtp` (Overdrive, launches) × `shapeRatio` at `sprintS`, between 1 and `profileSprintMaxK` 1.5. Only raises it: typical or weaker sprinters keep the zone floor. `profileSprints` off = zone floor.

## Polish log
- **2026-12-08** · Lenses: Camera/Insets, Look/Bloom, Interface (2–3 m legibility & collisions), Feel/ReducedMotion, ERG parity, Performance, Audio.
- **Shipped:** (1) Climb/helix-safe chase camera above HUD inset, tamed launch/climb bloom, amber under-power gauge, collapsed null-tick ghost posts, allocation-free frame updates & 30 s window gauge/recap retention; (2) Dedicated `pop` box clear of `song`, portrait `recap`/`callout` separation, dark HUD backing scrims, and full `motionScale`/`createTrauma` reduced-motion compliance; (3) Fast-smoothed `bike.raw.cadence` for 2.6 s ERG launches (`ergFloorRpm`/`ergLaunchRpm`/`ergCadenceSmoothS`) with `SPIN 90+ RPM!` HUD, tuned 3-2-1 countdown chimes, pentatonic block pickups, and elastic craft spring punch.
- **Backlog (top 3):** (1) Subtle audio/visual cue on missed colored blocks (without cluttering dense Elite runs); (3) Grounding shadow/warning ring beneath mines and cleaner non-interactive styling for the locked `Mode: Mono` menu row.
- **Device pass:** Verify Zwift Ride paddle feel, 3-2-1 countdown chime mix against external music on iPad/Bluefy, and ERG cadence spin-up timing on KICKR CORE.
