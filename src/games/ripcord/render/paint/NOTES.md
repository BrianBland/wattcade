# RIPCORD painter (render/paint)

The v3 world in pixel art: a low-resolution stage scaled up nearest-neighbour, deep parallax from keyed Grok plates,
level solids baked per chunk, per-frame light, fog and weather. Owner: the Paint workstream.

## How Run uses it
```ts
const stage = createPixelStage();             // render/paint/stage.ts
const painter = createPainter({ motion });    // render/paint/index.ts; await painter.ready() in Renderer.ready()
// each frame
if (stage.resize(cssW, cssH, px, insets.bottom)) painter.resize(stage.stage);
const g = stage.begin(), v = stage.view(frame.camera);
painter.back(g, frame, state, v.toScreen);    // sky, plates, shafts, play band, level, props, light pools
/* actors: hero, foes, effects in the same g (u = v.u art px per unit) */
painter.front(g, frame, state, v.toScreen);   // ground fog, weather, foreground, grade, vignette (nothing additive)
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
- `LevelChunk.district` may be a district name ("Kennel Line"), a theme ("rooftops") or a key; `districtOf` maps it.
  A district change crossfades the backdrop over 0.9 s.

## Art
- `tools/ripcord-art/build.py` (uv) turns the Grok originals in the gitignored Art Lab study
  (`dev/art-lab/studies/ripcord/v3/`) into `art/*.webp` + `manifest.json`: far plates 640x360 lossy (soft skies),
  mid plates 391x220 keyed lossless, an 18-tile atlas 36 px. 568 KiB total. Shared keying helpers: `tools/ripcord-art/key.py`.
- Far plates mirror-tile; mid plates loop as a seamless ping-pong walk with random turns (`pingPong`, ~3x the plate
  width per period instead of 2x), so their landmarks no longer come round every ~782 px. Far plates carry the dead god; they scale up to +42 % around him with
  `rideProgress`, so he looms closer every stage. Tiles are gradient-mapped to each district's ramps at runtime.
- Look → plates: bellyard→bellyard, kennel→train, market→market, foundry→foundry, ossuary→ferry, cathedral→cathedral,
  rooftops→rooftops, daybreak→rooftops; themed stages (rooftops, kennel/counterweight, ferry/mirror, organ/choir/nave)
  borrow theirs. Run's chunk grammars map first (`roofs`→rooftops, `ferry`→ossuary, `viaduct`→daybreak via its theme).
- **District colour (iter-2 review #9, "every district is lilac")**: the Grok plates are all lilac, so `gradePixels`
  gradient-maps each plate onto its look's key ramp (`TWEAK[d].far/mid.map` in values.ts) while grading, per (plate set,
  look): the painted value and texture stay, lilac/pink/grey pixels take `mapK` of the key hue, off-hue pixels (gold
  bells, red roofs, lamp glass) a third of it, lilac accents `mapAcc` (0 in the ossuary keeps its lilac lanterns). A
  gamut fit gives up chroma, not hue (`GAMUT` 0.8), so red and magenta keys don't clip to neon. Keys: Bell yard cold
  blue-grey dusk + gold, Kennel steel-blue night + rose glass, Red market deep crimson, Foundry black + molten orange,
  ferry/Ossuary teal-green + lilac lanterns, Cathedral violet + gold + jewel glass, Rooftops magenta-orange sunset,
  Daybreak pale dawn gold. `LOOKS` (palette.ts) carries the same key into stone, fog, light, glass, weather and grade.
  Plates are palette-quantised, so grading memoises per colour; `warmPlates` grades the 8 home (set, look) pairs.
  Measured on the world harness (one frame per look): mean hue went from 271–343° everywhere to 238/229/357/18/189/
  277/339/20°, pixels under 20 % luma 32–92 %. `paint.test.ts` asserts pairwise OKLab distance > 0.07 on the wash.

## Play band (iter-3 review #1, "violet on a violet cathedral")
- `band.ts`: before the level is blitted, the backdrop behind the actor tier is mixed toward the district's dark
  (`look.abyss`) so the hero and foes read as light and colour on dark; the sky, the god and the plates above keep
  their glow. `bandProfile` gives the band's core top per stage column: `BAND_H` 2.1 u over every platform top in
  view, `BAND_SIDE` 0.6 u past its ends, slope-limited (`BAND_SLOPE` 1.25 px/px) so a ledge's band ramps down to the
  floor's (no box edges in mid-air); walls and pillars rising out of the view raise nothing. It fades up over
  `BAND_FADE` 0.9 u in three stacked flat levels with 2-row checker seams, filled as runs of whole-pixel rects (no
  stage read-back, no blend modes). Strength per district in `values.ts` `BAND` (cathedral plates 0.6, others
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
  shafts, ground fog and the vignette are stepped canvases. `light.test.ts` fails if `create*Gradient` reappears.
- Order: shafts (back, under the band) → band → level → anims → light pools → foot pool / prop flames / contacts →
  actors → front (fog, weather, foreground, grade, vignette). Nothing additive is drawn over the actors any more.

## Look rules
- **Value structure** (review #7, `values.ts`): each depth has its own value range, graded once per sheet at load
  (`warmPlates()` in ready()): far plate = the brightest band (sky glow in the district's air, accents kept),
  mid plate = a dark, greyer city (lo 0.02, hi ~0.36), near silhouettes near-black with sky rim and haze on their upper
  reaches, the stage darkest (every face's tile ramp pulled 42 % toward the abyss, `FACE` in solids.ts, so texture
  survives). Haze is the district's air, never pink: a lighter veil of the far air over the horizon (0.3) separates
  the mid city from the far plate, a darker mid-air bank sits at the mid plate's foot, ground mist mixes the mid air
  with the look's fog; the soft-light grade is 0.14. Targets measure ~60–70 % of pixels under 20 % luma;
  the frames now sit at 50–90 %. Per-district tweaks live in `values.ts` TWEAK.
- Stained glass is deep jewel tones (no pastel or pale-yellow grounds); car windows sit in dark iron so the train reads
  as a silhouette with glowing panes (target 04).
- **Light split with Impact (agreed)**: the rig draws the hero's rim light (no backlight disc since iter 3); Paint
  draws the environment (all pixel pools, behind the actors): a warm pool on the surface under his feet and a small light (≤ 1 u, 0.22 s) on the stage
  behind a victim at `hero.x + strike.reach`, only when one of the strike's victims is in `frame.foes` (none on air;
  Impact's silhouette flash is the hit). Flame-carrying breakables (`FoePlace.prop` candelabra / lantern / reliquary)
  get the static candles' hot-core light behind them in the district's lamp colour (`PROP_LIGHT`), flickering, flaring
  over 0.08 s of `reactionS` when broken and dying over 0.4 s. Nothing additive is drawn over actors.
- **Static props never look like breakables**: Run's breakables are urn, candelabra, crate, reliquary, skull stack,
  lantern, pew, gargoyle; the bake scatter (`PROPS`) has no urns, crates or skull stacks (bones lie flat, candles stay
  floor clusters, lamps stand on tall posts, statues are robed figures on pedestals).
- **Hitstop (total freeze)**: the painter's clock stops while `RunFrame.freeze > 0` (flames, sways, weather, shafts,
  fog drift, crossfades); parallax follows the camera, which Run holds. The sword-contact light ages in shown time
  (`shownSince`: render time minus the hitstop held since the contact), so it holds through the freeze. Check:
  `dev/ripcord-world.html?...&freeze=1&hero=0` must give pixel-identical consecutive frozen frames (0 px in all looks).
  The opt-in probe `globalThis.__ripcordProbe = []` logs [freeze, clock, shakeX, shakeY, roll, zoom] per frame and
  `__ripcordStage` holds the unshaken stage canvas, for frame-diff evidence in the game. The same probe keeps
  `__ripcordBack` (the stage after back()), `__ripcordActors` (before front()) and `__ripcordHeroBox` (the hero's
  body box in stage px, sword excluded): actors minus back masks the hero for hero-vs-background contrast.
  `__ripcordFrame` is the RunFrame itself (level solids, foes, camera) for diagnosing a frame.
- The foreground strip is pinned to the bottom of the play area (short posts, rails, rubble), never under the HUD.
- Ground masses (floor, ledge, bridge) fall off into the abyss; walls and pillars stand on floors, so they get only a
  soft cornice shadow and a gentle darkening to their foot (`standShade`). So does any mass whose bottom rests on
  another solid's top (`standsOn`: the cathedral/ossuary route ledges, built with thick 0 down to the room floor):
  it bakes to its foot with no underside. Before, a 7 u route block whose top was off-screen fell to flat abyss and
  read as half the stage gone black (Deck, seed 7 163.9 s r035). Faces break their tiling with patches.
- Stained glass is designed, not dithered: a ground colour with mirrored medallions in two accents, saddle bars, a
  leaded rose (`rose()`) in the head. Window glows are hollow so the panes keep their colour.

## Cost
- Headless Chromium (SwiftShader), 1180x820, px 3, u 36, GPU flushed, 900 frames at 14 u/s
  (`window.__bench(n)` in `dev/ripcord-world.html`, which also reports the worst frame): back + front 0.95–1.3 ms
  mean, worst frame 2.8–4.2 ms across districts (iter 3: 0.64–0.68 / 2.4–4.0). The band is ~0.45 ms of that on
  SwiftShader (CPU fills of ~3 x 60k px); a light pool or fade sprite is built once per (colour, size). A chunk is 2.6–3.4 ms of bake in all;
  the heaviest single step is a train car (~1.4 ms, its glass panes). Plate grading is ~14 sheets once in ready().
  Per-pixel work goes through ImageData (`kit.pixels`), and the tile atlas is read back once, never per tile.

## Harness
`/dev/ripcord-world.html?district=foundry&speed=8&u=30&px=3&prog=0.5&manual=1` scrolls a sample level (pass Run's chunk
grammar and the stage theme, e.g. `district=roofs&theme=rooftops`); `window.__advance(ms)` for strip captures.
`&freeze=1` makes 6 of every 30 frames a hitstop (camera and hero held, `frame.t` running), `&hero=0` leaves the hero
out, `&props=1` stands candelabra / lantern / reliquary props ahead and breaks them as the hero passes.

## Not the painter's
- The red vertical lines at ledge edges (iter-3 review #10) were not baked: they were gore wall smears in the actor tier
  (`rig/foeGore.ts` `vert` decals stacking on one face). Run fixed them in iter 4 (`VERT_NEAR`, `VERT_MAX`).
- For Run (seed 7, 163.9 s r035): three monks stand at the room floor (y −3.54) inside the cathedral route ledge
  (x 1161.8–1170.1, top 3.6, bottom −3.6) while the hero is on the floor beside it. Foes and the hero should stand on
  the top surface at their x (the route's 3.6), or the route should not be a solid mass there.
