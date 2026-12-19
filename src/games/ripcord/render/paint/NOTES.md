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
painter.back(g, frame, state, v.toScreen);    // sky, plates, near silhouettes, level, chains/bells/banners/flames
/* actors: hero, foes, effects in the same g (u = v.u art px per unit) */
painter.front(g, frame, state, v.toScreen);   // shafts, light pass, ground fog, weather, foreground, grade, vignette
stage.present(ctx, 0, 0, cssW, cssH, frame.camera); // nearest-neighbour upscale with shake + roll; HUD on top
```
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
- District → plates: bellyard→bellyard, kennel→train, market→market, foundry→foundry, ossuary→ferry, cathedral→cathedral,
  daybreak→rooftops; themed stages (rooftops, kennel/counterweight, ferry/mirror, organ/choir/nave) borrow theirs.

## Look rules
- **Value structure** (review #7, `values.ts`): each depth has its own value range, graded once per sheet at load
  (`warmPlates()` in ready()): far plate = the brightest band (sky glow, cooled toward a violet air, accents kept),
  mid plate = a dark, greyer city (lo 0.02, hi ~0.36), near silhouettes near-black with sky rim and haze on their upper
  reaches, the stage darkest (every face's tile ramp pulled 42 % toward the abyss, `FACE` in solids.ts, so texture
  survives). Pink/magenta is for accents (glass, sky glow, lamps), never for the haze: horizon, mid-foot and ground mist
  use the district's cool air colour, the soft-light grade is 0.14. Targets measure ~60–70 % of pixels under 20 % luma;
  the frames now sit at 50–90 %. Per-district tweaks live in `values.ts` TWEAK.
- Stained glass is deep jewel tones (no pastel or pale-yellow grounds); car windows sit in dark iron so the train reads
  as a silhouette with glowing panes (target 04).
- **Light split with Impact (agreed)**: the rig draws the hero's backlight behind his body and his rim light; Paint
  draws the environment: a warm pool on the surface under his feet and each sword contact's flash on the stage behind
  the victim (at `hero.x + strike.reach`, peak 0.33–0.49, before the actors). Nothing additive is drawn over actors.
- **Hitstop**: the painter's clock stops while `RunFrame.freeze > 0` (flames, sways, weather, shafts, fog drift).
- The foreground strip is pinned to the bottom of the play area (short posts, rails, rubble), never under the HUD.
- Ground masses (floor, ledge, bridge) fall off into the abyss; walls and pillars stand on floors, so they get only a
  soft cornice shadow and a gentle darkening to their foot (`standShade`). Faces break their tiling with patches.
- Stained glass is designed, not dithered: a ground colour with mirrored medallions in two accents, saddle bars, a
  leaded rose (`rose()`) in the head. Window glows are hollow so the panes keep their colour.

## Cost
- Headless Chromium (SwiftShader), 1180x820, px 3, u 36, GPU flushed, 900 frames at 14 u/s
  (`window.__bench(n)` in `dev/ripcord-world.html`, which also reports the worst frame): back + front 0.7 ms mean,
  worst frame 2.4–3.1 ms across districts (was 3.0–4.0 with whole-chunk bakes). A chunk is 2.6–3.4 ms of bake in all;
  the heaviest single step is a train car (~1.4 ms, its glass panes). Plate grading is ~14 sheets once in ready().
  Per-pixel work goes through ImageData (`kit.pixels`), and the tile atlas is read back once, never per tile.

## Harness
`/dev/ripcord-world.html?district=foundry&speed=8&u=30&px=3&prog=0.5&manual=1` scrolls a sample level (local fake until
Run's level lands); `window.__advance(ms)` for strip captures.
