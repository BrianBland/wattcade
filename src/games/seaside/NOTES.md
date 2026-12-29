# Seaside — runtime, voxels, workout, fishing, Lou’s shop, Chapters 1, 2a, 2b, 3a–3c, ending, narrative, sound (#184–197)
~2 h story ride (#183); storyboard + media on unmerged PR #175. in `wipGames` (caution tape on its picker card) until all chapters land.
## Sim (`sim/`)
- `story.ts` 33 scenes; `types.ts` additive snapshot. `workout.ts` scene-mode effect per tick; all `seaside.*`.
- `graph.ts` plan / route / effort / checkpoints; `pace.ts` power⅓ × nudge. `sim.ts` menu → story, saves at chapters /
  long-scene checkpoints; events scene/chapter/save/storyEnd/trainer/pull/cast/bite/cue/….
- `pull.ts` 9 sprints; `fishing.ts`; `catalogue.ts`; `economy.ts` cents, Surf $40 / Deep $90, one bonus stop per shop.
- #195 title: Bodoni Moda 800 italic (OFL, `render/fonts/`); no credits (music: #197). #196 copy rules: `narrative.test.ts`.
- #190 `belly.ts`: wake (cadence → two blinks), parts (A in reach; ridden past = scooped up), `drillView` (layers off
  the effort plan; depth grows only while boring). Drills gate on the ERG target (held = on plan, idle only creeps).
- #192 `fan.ts`: glow = 1 − cooled + `heat` (creeps back out of the band, capped; blown off in it); then the eating
  (no band). Fan progress never drops below `effortFloor`. Magma eel: one 12 s pull, `magmaRunPeriodS` surges.
- #193 Drill II = the #190 drill with `GATE_LAYERS` spread over its two bores by plan time. `gate.ts`: `TILT_S`, the
  fall's beats (`fallView`: tip, black, dot → Earth), one `cue` event (`earth`) for the music pass.
- #194 `flight.ts`: `reentryView` beats off the sprint; wings: bank → `x`, ribbon × speed (never stops), `alignAt` lands.
## World (`world/`, pure, rebuilt per worker)
- Sparse 32³ voxels, AO/greedy meshing; WorldDef data. Corridors: fixed voxel size, `span(s)` = void crossings (terrain
  below kept), `start` = none before it. Streaming reprioritizes, prefetches, evicts after 8 s; atomic swaps + dissolve.
- Tiles are held as rectangles (`voxel/rects.ts`, 10 bytes each, not 4 vertices of 46); `mergeMeshData` writes the vertices
  out per cluster, normals as bytes and indices in 16 bits where they fit. The graded road keeps its vertices.
- #189 `coastLayout.ts` (`CH1`): grade-key elevation, pullouts, gorge, town, harbour, pier; `coastBuild.ts` structures.
- #190 `bellyLayout.ts` gut in u = −z: floor = belly grade integrated, 5 chambers, stomach wall holed on the drill axis.
  `bellyProps.ts` junk, boat, parts, drill rig, tunnel + a face per layer + cracks. Belly rails 2.5 / 1.5 m/s.
- `streaming.ts` picks tiles from up to six places a frame. Squares, road and prop stretches are made once and kept (key, job,
  route distance: they depend only on the world, about 6 MB for the whole coast road) until the scene's world is dropped.
- First land (`TileStreamer.first`, only with tile workers; also after a change of world): the whole view in big tiles before any
  other, then the full set in one swap as soon as it is all built, as ever. On screen is always one whole set or the other.
  `whenReady()` (captures) skips it. `lod.firstPath`: how near the island's cut road needs finer ones from the start.
- #191 `islandLayout.ts`: road spirals up (grades integrated), ground = f(radius); `islandBuild.ts` head + hall massif.
- #192 `cavernLayout.ts` in u = −z: stone passage → winding cave (floor = cavern grade integrated, rock warming with
  depth) → mouth → hall, bridge level 20 m over lava to the gate (#193 rides on along it). `cavern.ts` fills only the
  runs a column needs (floor slab, wall shell, ceiling; banks, cliffs, one lava layer, piers). Torch cages = scatter.
  #193: `GLYPH_STONES` (rocks, then columns; flat path-side face on the voxel grid), the gate panel + pilasters, the
  bore carved at `gateAxis`; `gateProps.ts` tunnel / faces / cracks in tunnel space (the set places them).
- `sunShadow.ts`: every tile worker holds up to `keep` baked shadow patches per level (2 MB for a fine one). The coast
  keeps 20 fine ones: no scene there sweeps one twice (16 is still enough). The island goes back to old ones: it needs 40.
## Render (`render/`)
- `renderer.ts`: one WorldView, `setWorld` coast / belly / island / cavern; dioramas; `FlightSet` (coast) for re-entry
  and the wings. `cavern.ts` torch flames/lights, eels (`LEAPS`), embers, line smoke, fan + eel; `gate.ts`: glowing
  glyph decals (`runes.ts`: ragged mixed-size lines, gaps packed with small glyphs), drill rig, tunnel, the Earth.
- The gate is made while the rider stands at the fan (`CavernSet.gateAhead`, about 2 ms a frame), and `drawAhead.ts` then
  draws it, and one of each kind in sight, in the light it brings, a thing a frame: more lights mean new shaders for all.
  New props go in `GateSet.build`, with a `yield` between pieces of a few ms. Arriving early finishes the rest at once.
- `morningShots.ts` (pure): `rideSpan` rails; `rideCam.ts` camera + bike heading (bars follow), `Leg`s into/out of stops; title rolls 200 m. #194 `flightShots.ts`: glide over the sea → cypress
  (`CYPRESS.clear`) → `rideCam(LAND_S)` = Sunset start; Sunset ends at `LIFT_S` (the hard right). #195 `endingShots.ts`:
  cliff path off the bend → over the road at `CLIFF.passS` (Lou's car under) → angel climb `SUNWARD`; `ending.ts` set.
- Land on the graphics chip holds no arrays (`uploadOnlyGeometry`): a lost context has them merged again from the cluster's
  tiles, for one frame. Don't read `attribute.array` on terrain: it merges every time (development builds warn).
- Shops: `ShopDiorama.tend` builds the next one in slices over its last 20 planned seconds of approach and sends it to the
  graphics chip mesh by mesh; `show` finishes at once whatever is missing. New props go in the `furnish*` generators, with a
  `yield` between pieces of a few ms. A shop is freed when the rider moves on.
- `worldView.ts`: eye / atmos / calm / roll / post (+ `shimmer` heat haze) per frame; streaming + dissolves on a wall
  clock; bar pitch from the view direction. `fishingRig.ts` shared rod; `traffic.ts`/`cars.ts`, `birds.ts`; HUD kit `pixelHud.ts` (bitmap font, pixel panels; the shop counter uses it too); `barsLight` dims the bars in dark sets; `shopView.ts` dioramas (+ seeds); `perf.ts` governor.
- The lobby's background load draws the saved place (`simOpts.skipMenu` in `prewarm.ts`), so its world is built behind the
  menu; a rider who picks another line there starts from nothing (`leaveMenu`). Called off, it stops at its next step (`stopLoading`).
- Sound (#197, `docs/seaside/AUDIO.md`): pure `soundMix.ts` (beds, voices, `SoundTicker`, `musicFor`); `sound.ts`, `music.ts` play it.
- Shaders: one per kind of voxel material (its cache key names what changes the shader's text; cube size is a uniform).
  `TerrainLOD` keeps the newest finished dissolve material of each: the last one disposed would take its shader along.
  Never use a material again for another patch: three.js draws in the order materials were made, and the picture changes.
## Verification (no media committed): typecheck, test, `npm run sim -- --game seaside --script z2 --minutes 150`
- `scripts/seaside-tour.ts` (3 stills per scene, rollers → angel), `scripts/seaside-{morning,belly,island,cavern,flight,ending,shop,sound}-review.ts`, `seaside-{bench,hitch,pops}.ts`, `/dev/seaside-play.html`. Frames are
  fill-bound (view capped at 1.5 px/CSS px). Swiftshader ms/frame: coast ≈ 250, belly ≈ 100, island 110–1100, cave ≈ 430, hall ≈ 290. iPad fps unmeasured.
- Power profile: fish and set-piece sprint targets = `personalShare(size)` (`profileShareMin/Max` 0.49–0.9) × your best for the pull length, clamped `profileFloorFtp`/`CeilFtp` 1.0–2.2, when there's a hard effort within `profileReach` 3×; else the 110–150 % FTP band. A typical curve gets the band back. `profileTargets` off = band.
