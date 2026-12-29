# RIPCORD painter (render/paint)

The cyber-metal world: the sky, the dead god and the district's Midjourney city plates at full resolution (v5), under
a low-resolution pixel stage scaled up nearest-neighbour that holds the near layer, level solids baked per chunk,
per-frame light, fog and weather. Owner: the Paint workstream.

## How Run uses it
```ts
const stage = createPixelStage();             // render/paint/stage.ts
const painter = createPainter({ motion });    // render/paint/index.ts; await painter.ready() in Renderer.ready(),
                                              // painter.prepare(snapshot) in Renderer.prepare() (its district's plates)
// each frame
if (stage.resize(cssW, cssH, px, insets.bottom)) painter.resize(stage.stage);
const g = stage.begin(), v = stage.view(frame.camera);
painter.back(g, frame, state, v.toScreen);    // sky, plates, shafts, play band, level, props, light pools
/* actors: hero, foes, effects in the same g (u = v.u art px per unit) */
painter.front(g, frame, state, v.toScreen);   // ground fog, weather, foreground, grade (nothing additive)
stage.present(ctx, 0, 0, frame.camera, { under: (g) => painter.under(g) });
// under() draws the hi-res backdrop first (same shake, roll and zoom punch; 1 unit = 1 art px), then the
// transparent-skied stage is upscaled over it nearest-neighbour; HUD on top
```
- **For Deck (reel tease)**: `painter.spot(g, x, y, r, k, c?)` after `front()` darkens the whole stage by k toward c
  (default black) except a pixel pool of radius r around (x, y) in stage px, whose edge steps in three dithered
  bands (one cached sprite + four rects), so the tease can dim the world to the hero's light without a drawn ellipse.
  E.g. `const [hx, hy] = v.toScreen(hero.x, hero.y + 0.6); painter.spot?.(g, hx, hy, v.u * 2.2, 0.45 * tease)`.
- `viewOf` snaps the world origin to whole art pixels; keep `zoom / px` an integer (u = art px per unit) so baked
  chunks blit 1:1 (non-integer u still works, scaled nearest-neighbour).
- The stage covers the HUD inset (backgrounds full-bleed); the camera centre is the middle of the play area above it.
- Chunks bake once (bounded LRU of 10 canvases) and release on dispose. Rooms up to 2.5 view widths ahead bake in the
  background as small steps (`bakeSteps`: one solid, window or prop pass each) under 1.5 ms per frame; a zoom step
  shows the old bake scaled while the new one bakes at 3 ms per frame. Only a room that scrolls in unbaked (a seek, a
  start from a checkpoint) bakes all at once.
- What every ride opens on (rooms, lights, fog, plates, the far Temple) is made in the lobby, a piece per frame
  (`render/opening.ts`, `painter.ahead`). It assumes today's layout and the Bell yard; `test/opening.test.ts` says so
  if either changes.

## Towers (`tower.ts`, 2026-12-21)
- A room with `LevelChunk.tower` is a building cut open: back wall, bays and doors behind him (`towerBack`), slab edges, rails and posts before him (`towerFront`), the stairs from `flights`. Five bays a floor (`run/tower.BAY`): a window on the district's plates, a lived-in bay in its look, or a lift door (`doorBays` keeps them off the stairs and the well). The roof has a stairhead with its own door, a tank and a neon board.
- `tower.down` puts the exit door and the blade sign on the right and tears the holes he drops through (`torn`); `tower.open` swaps walls for pylons, gratings and rails (`catwalks`), so the plates show through. `tower.hooks` hang under a crane (roof) or a pulley (shaft); the `'hook'` prop over a chasm is a crane block on two cables (`solids.ts`).
- Doors are baked shut; `drawDoors` paints the open ones each frame under the foes (`DirFrame.doors`, open for `DOOR_S`).
- `roomId` tells a tower from the same place without one: art baked before a restart must not stand in for it.
- Cost (whole renderer, 1180x820 DPR 1.5, software raster, seed 3, before / after): roofs 13.2 / 13.2 ms, kennels 14.9 / 15.9, market 15.2 / 15.9.
  Catwalks, cranes and cords against walled towers: no change (roofs 12.5 / 12.6, foundry 14.6 / 14.5, market 14.1 / 13.8, heart 14.8 / 14.5).

## Level data conventions (what the painter reads from `Feature`)
- window/door/banner/pipe/spikes/rail: (x, y) = bottom-left, w x h the size (rail: y = its height).
- chain/bell: (x, y) = the anchor, h = the length. A chain within reach of a `swing` hero is drawn to his hands.
- torch: (x, y) = the flame. gap: nothing is drawn (the abyss shows through).
- The look follows the sim stage's internal `districtName` (`level.stageAt(x)`, learned per stage index), never the
  stage theme or Run's chunk grammar: one look per district. `districtOf` maps a name, theme or key as a fallback.
  A district change crossfades the backdrop over 0.9 s.

## Districts (internal key → player name → look)
| `districtName` | player name | key | plates | near |
|---|---|---|---|---|
| Bell yard | Antenna Roofs | bellyard: teal rain, sodium windows | roofs (MJ 01) + shipped near strip | roofs strip |
| Kennel Line | Maglev Kennels | kennel: steel-blue, cyan strips | maglev (god ribcage far, MJ 15 mid) | guideway pylons, crate cars |
| Red Quarter | Night Market | market: Blood red, lanterns and ember over a wine-dark street | market (MJ 07, no god: a teal cavern) | shanty stacks, neon, red lanterns |
| Foundry | Bone Foundry | foundry: sodium orange, embers | foundry (MJ 16 hall + mj 04 god far, MJ 16 mid) | pipes, girders, furnace mouths |
| Ossuary | Scrapyard | ossuary: Siren violet floodlights, indigo storm | scrapyard (Astra v9, god skull wired with dishes) | junk towers, magnet cranes |
| Clockwork cathedral | The Heart | cathedral: crimson/violet biomech | heart (MJ 17 far + mid, indoor) | arcades, organ pipes, pods |
| Daybreak | Daybreak | daybreak: pale smog dawn | roofs | roofs strip |
**Colour (v9, the rider: "a bit monochrome… the approved concept art … had lots of color pops")**: measured, the concept
paintings are 20–50 % neutral steel with small bright lights from 3–5 hue families in air of two colours; our plates and
faces were one hue each (0–1 % neutral in four districts). So a district's suit colour is its lead light, not a tint over
everything:
- `Look.signs` (the lead first, then the colours that set it off, at least 3 hue families, none the hero's red),
  `Look.rooms` (lit windows: warm, cool, a rare one) and `Look.under` (the glow of the streets below); `stone`, `trim`,
  `mid` and `wood` are near-neutral. paint.test.ts holds both halves.
- `facade.ts` dresses every ground face, wall and raised block over its fall into the dark: lit rooms with someone at the
  glass, shops with awnings, stacked invented-glyph signs (`sign`: panel, tube, two-colour), screens, freight bays, furnace
  grates, dead broadcast sets, work lamps under each lip. `STREET` weights them per district. All baked: only the lights
  it returns cost anything per frame. Train cars carry lit passengers or barred cargo.
- The soft-light grade is 0.06 (`GRADE_K`, was 0.14) and the play band 0.27–0.32 (was 0.4–0.6): both pulled every light
  toward one hue. The hero reads as a dark figure with a lit rim against lit air, as in the paintings.
- The horizon Temple fades into the district's own fog (`giantHaze`).

**Red policy (v6, the rider: "pops of color like red would also really help")**: backdrops carry warm reds again
(lanterns, molten metal, signs, embers) a step warmer or darker than the hero's; bright saturated pure red stays the
hero's, blood's and danger's. The hero's reds (lining #c81c32/#f2404e, eyes #ff2a1a) are hue
345..9, saturation >= 0.6, value >= 0.74 (`HERO_RED` in hires.py, `heroRed` in paint.test.ts): no look colour and
no plate (the Heart included, at a 0.2 % allowance) may carry them. hires.py `warm_red` nudges plate reds +3 deg
and compresses the value of whatever is still in that band over 0.68 (the Heart: the value step only, `'dim'`).
Positive baselines: the Night Market's mid plate (its red neon and lanterns), the Foundry's plates (molten glow)
and the Heart keep > 2 % broad red; the Market's near layer hangs red paper lanterns (`Look.lantern`).

## Hi-res backdrops (v5, art brief "Hi-res Paint")
- **What is hi-res**: the far plate (sky, horizon city, the dead god), the veil of air over it, Rite's Afterimage sky
  layer (pixels, between far and mid) and the mid plate (the district's MJ city). `hires.ts` draws them in `under()`
  onto the renderer's canvas at its full resolution, smoothly placed in stage art px (sub-art-pixel parallax). The
  stage is transparent there (`createPixelStage` has alpha; `begin()` clears it).
- **What stays in the stage**: the near layer, level, props, light, actors, fog, weather, foreground, the god rays
  (Heart and Daybreak: smooth stage-res beams under the near layer; scaled additive beams at device res cost ~20 ms a
  frame under a 4x CPU throttle), plus a little air in
  front of the mid city (its foot's air bank at 0.12, drawn `destination-over` under the near layer; the drop into the
  dark from the horizon down; the foundry glow) and the play band. Over the hi-res plates these are smooth translucent fills from 1-px strips
  (`strip()`), never dithered (a checker reads badly over a crisp city). The colour grade runs on the stage's own
  pixels only (soft-light, then cut back to the stage's alpha with `destination-in` from a copy), since soft-light
  would wash the transparent sky; the plates are graded offline.
- **Art**: `tools/ripcord-art/hires.py` (uv) turns the gitignored study (`dev/art-lab/studies/ripcord/v4/paint/`:
  `astra/` mj 01 roofs + mj 04 god + mj 07 market, `astra2/` mj 15 maglev + mj 16 foundry + mj 17 heart, `grok/`
  scrapyard, and `../../v9/plates/` Astra's repaints of the Kennels, the Heart, the Scrapyard and the Foundry's mid with
  the paintings' own mix of lights: the first splits were painted in one hue each, which no grade can undo) into `art/hi/{far,mid}-<set>-<district>.webp` + `hi.json` (1120 px tall, WebP q70, ~2.8 MB for 14
  plates; each district loads only its pair, ~0.4 MB). The grade (v5b, "loosen the grade and haze") is per (set,
  district), a hue and value grade, never a quantize: far plates are de-hazed first (a dark-channel haze estimate on
  luma, so the fogged MJ splits get their silhouettes back), levels-stretched and given large-radius local contrast.
  Then neutral tones take the district's key ramp (`mapK` 0.2–0.55, ramps near neutral since v9) and anything with its own colour keeps it
  (`keepSat`): the warm smog sky against cyan and magenta neon on the Antenna Roofs, amber lanterns and teal lamps
  in the Night Market, teal ceiling lamps over the Foundry's orange. The key is each plate's dominant tone, never its
  only one. `wash` then lights the far plate's fog in two or three glows (teal over red in the Kennels, teal over magenta in
  the Market, crimson round the Heart's altar), by how much fog there is, so silhouettes stay dark in front. The god pasted
  into the Kennels lies behind the towers (`behind`). Reds follow the v6 red policy above (v5b turned them to amber, hot pink or orange per district, which left
  the Night Market magenta-on-magenta and the Foundry umber; the Market's grade now sits on a wine-dark street under
  a teal cavern, as MJ 07). Far plates carry a lit, detailed value range (to ~0.78), mid plates a
  darker one (to ~0.66) whose lit accents keep their glow. WebP's chroma subsampling can turn a seam into the hero's red,
  so `save_unred` decodes each file, darkens the pixels it shows in that band and saves again; `hi.json` records the
  broad `red` share and the `hero` share measured on the shipped files with paint.test.ts's rules. The maglev far plate
  is astra2's kennel city with mj 04's god hazed into it.
- **The Scrapyard has no MJ art**: v8 made it Siren turf, a yard of dead broadcast junk under violet floodlights, in two
  Astra plates (v9 repaints of the v8 pair, the same scene over neutral steel): the
  god's skull wired with masts and dishes over a violet horizon (far-1), and loudspeaker towers, dead screens and magnet
  cranes (keyed). hires.py `SCRAPYARD` lists the sources best first (v8 and older pairs stay as
  fallbacks). The skull is the landmark: the far plate draws at `scale` 0.74 (hi.json far `scale`, read by `farPlace`)
  so the whole skull sits between the top bar and the junk sea, which draws at `midScale` 0.68.
- **Cult colours (v8)**: a cult district's look, banners and tubes stay on its suit's hue, so the backdrop says which
  suit the stage demands; magenta is retired from the near layers (it read as Siren in the Blood district).
  The Bone Foundry's far plate is mj 16's indoor hall with mj 04's dead god lying in it (v5b, `paste` in
  hires.py SETS: hazed into the hall's smoke at its own height, lit orange from the molten floor by `under`), so the
  god is in view in every outdoor-or-hall district but the Market and the Heart, and looms with the ride
  (GOD_GROW) like the other god plates.
- **Framing (v5b, wide camera)**: the plates compose to Camera's seam, `RunFrame.framing` (`horizonOf`, hires.ts):
  `horizonY` (where the city band's foot stands, 2.4 u above the floor) and `groundY` (the settled floor line), in
  stage art px; without a framing (harness, tests) 0.4 and 0.71 of the play area. The mid plate's foot sits
  `MID_FOOT` 0.9 of the way from the horizon down to the floor and it is `MID_TALL` 1.02× the foot's height (0.55–0.95
  of the play area), so the whole skyline shows with the far city's lit air over and between its towers (v9; 0.55 and
  1.22 hid that air behind the mid city). A far plate without the god has its foot 0.1 under
  the floor (its skyline shows between the mid towers); the god's far plate keeps his chest at 0.27. The drop into
  the dark (and the foundry's floor glow) starts at the floor line. Plates are sized to the screen (play-area
  height), not to world units, so the wider camera shows more world in front of the same composition.
- **Lower levels (v6, "backgrounds cut off, with a blank space under them", portrait)**: under the mid plate's foot
  the city goes on down (`depthPlan`, hires.ts) instead of a flat base fill: the plate's rows `DEPTH_ROW` 0.42..1
  again, walked shifted 0.37 period per band, each band baked once opaque at device size over the plate's base and
  faded toward `look.abyss` (`DEPTH_DARK` 0.42 -> 0.66 -> 0.82), down to `DEPTH_TAIL` 0.34 of the play area under the
  floor line, then a `DEPTH_FADE` into flat abyss (the stage's own drop into the dark covers it). hires.test.ts
  checks every district and Daybreak at 1180x820, 820x1180, 390x844, 844x390 and 1366x1024 both ways, with Camera's
  framing and the fallback, at five camera heights: sky top never cut, the far plate behind the mid's opaque base,
  roofs in view, plate art past the floor line. Cost within noise (4x throttle, 1180x820 DPR 2).
- **Loading**: per district. `ready()` loads the Antenna Roofs (every ride starts there), `prepare(snapshot)` the
  snapshot's district, then `prefetchAll()` pulls every plate's bytes into the HTTP cache one at a time. A district
  change waits up to 2.5 s for the new plates to decode (it usually finds them cached), then crossfades (0.9 s: the
  old hi-res plates under the new ones at k; the stage's two near layers at 1-k and k); after the wait it fades to
  the look's flat stage sky. At most 3 districts stay decoded and 4 scaled plates cached (the district and the one fading out: ~50 MB at DPR 2);
  `dispose()` releases images and canvases.
- **Per frame**: each plate is pre-scaled once (high quality) to its device size (`scaledOf`) and copied 1:1 at whole
  device px with the transform reset (no filtering), mirrored copies end to end (far) or the ping-pong walk's segments
  (mid, `pingPong`). It is rebuilt when the device scale settles somewhere new (20 frames: not for a zoom punch, which
  draws the cached copy scaled) and every 0.5 % of growth as the god's far plate looms (GOD_GROW 0.3, continuous with
  ride progress, no more steps). The veil is baked into the far plate's scaled copy.
- **Pixel-stage art** (`tools/ripcord-art/paint.py`): the roofs' near strip (one flat ink at runtime, art.ts) and
  the 12-tile 36 px atlas.

## Play band (iter-3 review #1, "violet on a violet cathedral"; v5: a smooth fade over the hi-res plates)
- `band.ts`: before the level is blitted, the backdrop behind the actor tier is mixed toward the district's dark
  (`look.abyss`) so the hero and foes read as light and colour on dark; the sky, the god and the plates above keep
  their glow. `bandProfile` gives the band's core top per stage column: `BAND_H` 2.1 u over every platform top in
  view, `BAND_SIDE` 0.6 u past its ends, slope-limited (`BAND_SLOPE` 0.35 px/px) so a ledge's band ramps gently
  down to the floor's; walls and pillars rising out of the view raise nothing. A flat core plus a `BAND_FADE` 3 u
  fade in six levels with ordered-dither seams (`fadeFill`), two fills per run, no stage read-back. (v4: the old
  1.25 slope with three checker-seamed levels drew nested octagons over bright skies.) Strength per district in `values.ts` `BAND` (cathedral plates 0.32, others
  0.27–0.3 since v9); a cathedral plate set always uses the cathedral strength.
- Run's camera keeps the hero's body around `FOCUS_AT` 0.6 of the play band and suggested a screen-fraction band
  (0.4–0.85). The painter's band follows the platforms instead (the same zone whenever the hero is on or near a
  surface, and it doesn't darken open sky over a chasm). An airborne hero 3+ u up (rooftop leaps, 260 s) sits above it.
- Lights whose source sits inside the band (candles on a platform, a lamp behind the hero) are dimmed with it
  (`band.dim`, 1 − 0.7·a), so they don't relight what it darkened.
- Measured (contrast probe below, seed 7 + seed 3 + rand20 moments): the background behind the hero went from OKLab
  L 0.26–0.50 to ~0.22–0.31; see `out/ripcord/v3-evidence/paint4/README.md` for the table.

## Pixel light (iter-3 review #6, "stacked flat light discs"; cohesion)
- `light.ts`: every light, haze and fade is a few FLAT bands with a 1–2 px ordered-dither seam (`quantize`), baked
  at its final pixel size and blitted 1:1. Pools (`poolCanvas`): 3 bands for flames (a pale hot core), 2 faint ones
  for window spill; the outer band dissolves into ordered dither, so no light ends in a flat disc. Flame pools are
  half the old glow radius (a row of candles no longer merges into one cloud); window spill is `max(w, h)·0.7 + 0.5`.
- Gradients: `fadeFill` (a cached 64 px stepped-fade pattern) replaces every canvas gradient: backdrop veils and
  banks, the near layer's haze, the faces' fall into the abyss and stand shade, crag/support/deck shading. God rays,
  shafts and ground fog are stepped canvases (the vignette is gone: its rings read as circles; MJ 01 has none). `light.test.ts` fails if `create*Gradient` reappears.
- Order: shafts (back, under the band) → band → level → anims → light pools → foot pool / prop flames / contacts →
  actors → front (fog, weather, foreground, grade). Nothing additive is drawn over the actors any more.

## Look rules
- **Value structure** (review #7; v5b: depth from value and silhouette, not fog): each depth has its own value
  range: far plate = the brightest, most detailed band (accents kept, de-hazed), mid plate = a darker city whose lit accents keep their glow (both graded offline in
  hires.py since v5; `values.ts` keeps the air colours, band strengths and the near strip's grade), near silhouettes near-black with sky rim and haze on their upper
  reaches, the stage darkest (every face's tile ramp pulled 42 % toward the abyss, `FACE` in solids.ts, so texture
  survives). Haze is a whisper of the district's air, never pink: a veil of the far air over the horizon (`VEIL` 0.07,
  was 0.26), a 0.12 mid-air bank at the mid plate's foot (was 0.35), ground mist capped at 0.2 (was 0.3) mixing the
  mid air with the look's fog; the soft-light grade is 0.06. Targets measure ~60–70 % of pixels under 20 % luma;
  the frames now sit at 50–90 %. Per-district plate keys live in hires.py KEYS.
- Windows are the city's: apartment grids behind blinds, glyph signs, holo billboards (a skyline, a signal, the dead
  god's skull); window spill is capped at 1.8 u. Stained glass survives only in the Heart's temple. Maglev cars are
  freight with barred crate bays or a lit passenger band over a strip in the district's lead, floating on levitation pods (no wheels).
- **Light split with Impact (agreed)**: the rig draws the hero's rim light (no backlight disc since iter 3); Paint
  draws the environment (all pixel pools, behind the actors): a warm pool on the surface under his feet and a small light (≤ 1 u, 0.22 s) on the stage
  behind a victim at `hero.x + strike.reach`, only when one of the strike's victims is in `frame.foes` (none on air;
  Impact's silhouette flash is the hit). Flame-carrying breakables (`FoePlace.prop` candelabra / lantern / reliquary)
  get the static candles' hot-core light behind them in the district's lamp colour (`PROP_LIGHT`), flickering, flaring
  over 0.08 s of `reactionS` when broken and dying over 0.4 s. Nothing additive is drawn over actors.
- **Static props never look like breakables** (v9 adds a vending machine to the scatter): Run's breakables are urn, candelabra, crate, reliquary, skull stack,
  lantern, pew, gargoyle; the bake scatter (`PROPS`) is cables, bollards, oil drums, floor vents, A-frame signs, junk
  heaps, ingots, lamp posts (the Heart: candle clusters, cult statues, lecterns, flat bones), never a box or an urn.
- Anims: caged sodium lamps (torches; real flames only in the Heart), candle variants 0 wax (Heart), 1 pod breath,
  2/5 neon stutter (rare, a few pixels), 3 breaker LED, 4 mast beacon; hanging loudspeakers (bells in the Heart);
  banners carry the skull sigil; doors are roll-up shutters (wood in the Heart).
- **Hitstop (total freeze)**: the painter's clock stops while `RunFrame.freeze > 0` (flames, sways, weather, shafts,
  fog drift, crossfades); parallax follows the camera, which Run holds. The sword-contact light ages in shown time
  (`shownSince`: render time minus the hitstop held since the contact), so it holds through the freeze. Check:
  `dev/ripcord-world.html?...&freeze=1&hero=0` must give pixel-identical consecutive frozen frames (0 px in all looks).
  The opt-in probe `globalThis.__ripcordProbe = []` logs [freeze, clock, shakeX, shakeY, roll, zoom] per frame and
  `__ripcordStage` holds the unshaken stage canvas, for frame-diff evidence in the game. The same probe keeps
  `__ripcordBack` (the stage after back()), `__ripcordActors` (before front()) and `__ripcordHeroBox` (the hero's
  body box in stage px, sword excluded): actors minus back masks the hero for hero-vs-background contrast.
  `__ripcordFrame` is the RunFrame itself (level solids, foes, camera) for diagnosing a frame.
- The foreground strip is pinned to the bottom of the play area (a scrap bank, bollards, guard rails, junk, cables;
  ribs and tendrils in the Heart), never under the HUD.
- Ground masses (floor, ledge, bridge) fall off into the abyss; walls and pillars stand on floors, so they get only a
  soft cornice shadow and a gentle darkening to their foot (`standShade`). So does any mass whose bottom rests on
  another solid's top (`standsOn`: the cathedral/ossuary route ledges, built with thick 0 down to the room floor):
  it bakes to its foot with no underside. Before, a 7 u route block whose top was off-screen fell to flat abyss and
  read as half the stage gone black (Deck, seed 7 163.9 s r035). Faces break their tiling with patches.

## Cost
- v5b (wide camera, 1180x820 DPR 2, 4x CPU throttle, whole renderer, 7 ride moments, headless on a loaded box; runs
  alternated): Camera's zoom-out alone (81df8a4a) 68–74 ms mean / 88–97 p95; with the v5b paint 55–57 / 70–72 (the
  mid plate now covers ~0.7 of the play area instead of 1.12). The far copy then stops at the top of the mid plate's
  solid base (`solid` in hi.json, `hidden` in drawHi; the base fill covers the rest) and the mid copy starts at its
  first opaque row (`top`): 57–59 → 50–52 mean, 70–73 → 58–62 p95, pixel-identical frames. Skipped during a
  crossfade (alpha < 1), when the far must show through.
- v5 hi-res backdrop, whole renderer (sim excluded), real ride moments (seed 7, follow-cue, 32 min: 0/540/1440 s),
  1180x820 at DPR 2, canvas capped at DPR 1.5 (1770x1230), headless Chromium (software raster) on a loaded dev box,
  main and this build measured back to back: main 4.9 ms mean / 5.9 p95, hi-res 8.8 / 10.5. The extra ~3.9 ms is the
  far and mid plates' two full-screen 1:1 copies (~1.8 + 1.2 ms on a CPU canvas; a GPU canvas composites them almost
  free); bilinear scaling the 2000-px sources per frame cost 7.7 ms and a canvas gradient band 3 ms, hence the
  pre-scaled copies and stage-side strips. A plate's rebuild (resize, every 0.5 % of god growth) is a one-frame
  ~5 ms spike. See the v5 evidence README for the throttled numbers.
- (v3) painter back + front 0.95–1.3 ms mean in `window.__bench(n)` (`dev/ripcord-world.html`); a chunk is 2.6–3.4 ms
  of bake in all, the heaviest step a train car (~1.4 ms). Per-pixel work goes through ImageData (`kit.pixels`).

## 2-px vs 3-px grid (v4 measurement; PX stays 3, no stage.ts change)
`window.__bench(240)` x2 after a 2 s warm-up, 1180x820, hero off, same screen scale (px 3 u 30 vs px 2 u 45),
painter back + front only (present and actors excluded), headless Chromium on the dev box:
| district | px 3 mean | px 2 mean | 4x CPU throttle px 3 | px 2 | throttled worst px 3 / px 2 |
|---|---|---|---|---|---|
| Antenna Roofs | 0.66 ms | 1.20 ms | 3.7 ms | 5.2 ms | 8.2 / 9.8 ms |
| Maglev Kennels | 0.56 | 1.07 | | | |
| Bone Foundry | 0.75–0.87 | 1.44–1.53 | 3.3–3.9 | 6.1–6.8 | 14.3 / 12.0 |
| The Heart | 0.67 | 1.27 | | | |
The 2-px stage has 2.24x the pixels (590x410 vs 394x274) and costs ~1.8x (throttled ~1.5x); chunk bakes scale with
area. Verdict: keep px 3 (v4; the far and mid plates no longer depend on it since v5).

## Blind gate dressing (seam for Run)
Run draws the gate (`render/run/crash.ts`: shutter, hazard pylons, toll cracks, lamp, noose, debris). Paint adds the
counter and ward glyphs: `drawGateDress(g, box, dress, show, m)` from `render/paint/gate.ts`, called by Run for an
intact gate after its shutter panel and before the noose, with `box = { L, R, T, B, lintel, pylon }` in stage px (the
values crash.ts already computes) and `dress = { dealt, toll, ward, state }` from `snapshot.stakes.blind`. It draws
"dealt/toll" in LED digits on a plate on the lintel (just what is owed on a narrow gate; " x2" for a doubling ward;
amber open, green cleared, red 1.5 Hz blink when failed, steady with motion 0) and the warded soul's glyph in its
neon down the pylons (one glyph on the shutter when the pylons are 2 px), struck through for `cancel`; chevrons
when there is no ward. Layout is pure and tested (`gateLayout`, gate.test.ts). Not wired yet: Run's call.

## Harness
`/dev/ripcord-world.html?district=foundry&speed=8&u=30&px=3&prog=0.5&manual=1` scrolls a sample level (pass Run's chunk
grammar and the stage theme, e.g. `district=roofs&theme=rooftops`); `window.__advance(ms)` for strip captures.
`&freeze=1` makes 6 of every 30 frames a hitstop (camera and hero held, `frame.t` running), `&hero=0` leaves the hero
out, `&props=1` stands candelabra / lantern / reliquary props ahead and breaks them as the hero passes, `&level=0`
shows the backdrop alone.

## Not the painter's
- The red vertical lines at ledge edges (iter-3 review #10) were not baked: they were gore wall smears in the actor tier
  (`rig/foeGore.ts` `vert` decals stacking on one face). Run fixed them in iter 4 (`VERT_NEAR`, `VERT_MAX`).
- For Run (seed 7, 163.9 s r035): three monks stand at the room floor (y −3.54) inside the cathedral route ledge
  (x 1161.8–1170.1, top 3.6, bottom −3.6) while the hero is on the floor beside it. Foes and the hero should stand on
  the top surface at their x (the route's 3.6), or the route should not be a solid mass there.
