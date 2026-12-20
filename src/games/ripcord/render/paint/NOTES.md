# RIPCORD painter (render/paint)

The v4 cyber-metal world in pixel art: a low-resolution stage scaled up nearest-neighbour, deep parallax from plates
split out of the rider's Midjourney art, level solids baked per chunk, per-frame light, fog and weather. Owner: the
Paint workstream.

## How Run uses it
```ts
const stage = createPixelStage();             // render/paint/stage.ts
const painter = createPainter({ motion });    // render/paint/index.ts; await painter.ready() in Renderer.ready()
// each frame
if (stage.resize(cssW, cssH, px, insets.bottom)) painter.resize(stage.stage);
const g = stage.begin(), v = stage.view(frame.camera);
painter.back(g, frame, state, v.toScreen);    // sky, plates, shafts, play band, level, props, light pools
/* actors: hero, foes, effects in the same g (u = v.u art px per unit) */
painter.front(g, frame, state, v.toScreen);   // ground fog, weather, foreground, grade (nothing additive)
stage.present(ctx, 0, 0, cssW, cssH, frame.camera); // nearest-neighbour upscale with shake + roll; HUD on top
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
  shows the old bake scaled while the new one bakes at 3 ms per frame. Only a room that scrolls in unbaked (a seek,
  the first frame) bakes all at once.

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
| Red Quarter | Night Market | market: magenta neon | market (MJ 07, no god: a cavern) | shanty stacks, neon, lanterns |
| Foundry | Bone Foundry | foundry: sodium orange, embers | foundry (god spine far, MJ 16 mid) | pipes, girders, furnace mouths |
| Ossuary | Scrapyard | ossuary: rust/khaki, ash | scrapyard (Grok, god skull) | junk towers, magnet cranes |
| Clockwork cathedral | The Heart | cathedral: crimson/violet biomech | heart (MJ 17 far + mid, indoor) | arcades, organ pipes, pods |
| Daybreak | Daybreak | daybreak: pale smog dawn | roofs | roofs strip |
Red belongs to the hero, blood and danger: every grade but the Heart's turns saturated reds to the district hue
(`redTo`, values.ts), and `paint.test.ts` fails if a non-Heart look carries red.

## Art
- `tools/ripcord-art/paint.py` (uv) turns the originals in the gitignored Art Lab study
  (`dev/art-lab/studies/ripcord/v4/paint/`: `astra/`, `astra2/` = Midjourney splits, `grok/`) into `art/*.webp` +
  `manifest.json`: far plates 560 px tall, mid 430, the roofs near strip 380 (the 2-px grid's needs), lossy WebP with
  hard alpha, each with a 56–64 colour palette taken at the 3-px size; a 12-tile 36 px atlas. ~660 KiB. Run it with
  `--src <study dir>`; shared keying helpers in `tools/ripcord-art/key.py`.
- Runtime (`art.ts` + pure `plates.ts`): each plate is read back once, area-resampled (premultiplied) to the stage's
  size, hard-cut, snapped to its palette through an ordered 4x4 dither (spread 0.1 far, 0.06 mid: wide enough that
  smooth fog never shows contours) and graded per district (`gradePixels`). Cached per (layer, set, district, size)
  and warmed a plate per frame under the bake budget (`warmStep`). Plates stay crisp at any px.
- The dead god: outdoor far plates mark his chest (`god`); the far plate is rebuilt crisp at 1 + 0.3·step in
  `GOD_STEPS` 3 steps of ride progress, anchored so he looms closer each third of the ride.
- Mid plates walk ping-pong with random turns; the Heart's mid is a wall (no open sky above it).
- Faces use the tile atlas (plate, diamond, pipes, concrete, corrugated, mesh; bone/vertebrae/veins/membrane in the
  Heart), gradient-mapped to the look; neon grout, veins and hazard paint keep their own light (`GLOW` in tiles.ts).

## Play band (iter-3 review #1, "violet on a violet cathedral")
- `band.ts`: before the level is blitted, the backdrop behind the actor tier is mixed toward the district's dark
  (`look.abyss`) so the hero and foes read as light and colour on dark; the sky, the god and the plates above keep
  their glow. `bandProfile` gives the band's core top per stage column: `BAND_H` 2.1 u over every platform top in
  view, `BAND_SIDE` 0.6 u past its ends, slope-limited (`BAND_SLOPE` 0.35 px/px) so a ledge's band ramps gently
  down to the floor's; walls and pillars rising out of the view raise nothing. A flat core plus a `BAND_FADE` 3 u
  fade in six levels with ordered-dither seams (`fadeFill`), two fills per run, no stage read-back. (v4: the old
  1.25 slope with three checker-seamed levels drew nested octagons over bright skies.) Strength per district in `values.ts` `BAND` (cathedral plates 0.6, others
  0.4–0.5); a cathedral plate set always uses the cathedral strength.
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
- **Value structure** (review #7, `values.ts`): each depth has its own value range, graded once per sheet at load
  (`warmPlates()` in ready()): far plate = the brightest band (sky glow in the district's air, accents kept),
  mid plate = a dark, greyer city (lo 0.02, hi ~0.36), near silhouettes near-black with sky rim and haze on their upper
  reaches, the stage darkest (every face's tile ramp pulled 42 % toward the abyss, `FACE` in solids.ts, so texture
  survives). Haze is the district's air, never pink: a lighter veil of the far air over the horizon (0.3) separates
  the mid city from the far plate, a darker mid-air bank sits at the mid plate's foot, ground mist mixes the mid air
  with the look's fog; the soft-light grade is 0.14. Targets measure ~60–70 % of pixels under 20 % luma;
  the frames now sit at 50–90 %. Per-district tweaks live in `values.ts` TWEAK.
- Windows are the city's: apartment grids behind blinds, vertical neon signs, holo billboards with the cult's skull
  sigil; window spill is capped at 1.8 u. Stained glass survives only in the Heart's temple. Maglev cars are dark
  freight with barred crate bays over a cyan strip, floating on levitation pods (no wheels).
- **Light split with Impact (agreed)**: the rig draws the hero's rim light (no backlight disc since iter 3); Paint
  draws the environment (all pixel pools, behind the actors): a warm pool on the surface under his feet and a small light (≤ 1 u, 0.22 s) on the stage
  behind a victim at `hero.x + strike.reach`, only when one of the strike's victims is in `frame.foes` (none on air;
  Impact's silhouette flash is the hit). Flame-carrying breakables (`FoePlace.prop` candelabra / lantern / reliquary)
  get the static candles' hot-core light behind them in the district's lamp colour (`PROP_LIGHT`), flickering, flaring
  over 0.08 s of `reactionS` when broken and dying over 0.4 s. Nothing additive is drawn over actors.
- **Static props never look like breakables**: Run's breakables are urn, candelabra, crate, reliquary, skull stack,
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
- (v3 numbers; v4 grid measurement above.) Headless Chromium (SwiftShader), 1180x820, px 3, u 36, GPU flushed, 900 frames at 14 u/s
  (`window.__bench(n)` in `dev/ripcord-world.html`, which also reports the worst frame): back + front 0.95–1.3 ms
  mean, worst frame 2.8–4.2 ms across districts (iter 3: 0.64–0.68 / 2.4–4.0). The band is ~0.45 ms of that on
  SwiftShader (CPU fills of ~3 x 60k px); a light pool or fade sprite is built once per (colour, size). A chunk is 2.6–3.4 ms of bake in all;
  the heaviest single step is a train car (~1.4 ms, its glass panes). Plate grading is ~14 sheets once in ready().
  Per-pixel work goes through ImageData (`kit.pixels`), and the tile atlas is read back once, never per tile.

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
area. iPad estimate (throttled numbers as the proxy, not measured on a device): px 3 ~3–4 ms of the 16.7 ms frame for
the painter, px 2 ~5–7 ms with 10–14 ms bake spikes. Verdict: keep px 3; the plates are already shipped at the 2-px
grid's size and resample at load, so a later switch is a Run tunable (`run/tune.ts` PX) plus a device check.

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
