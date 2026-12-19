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
- Chunks bake once (bounded LRU of 10 canvases, one bake ahead of the camera per frame) and release on dispose.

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
- Plates mirror-tile (seamless, no ghosting). Far plates carry the dead god; they scale up to +42 % around him with
  `rideProgress`, so he looms closer every stage. Tiles are gradient-mapped to each district's ramps at runtime.
- District → plates: bellyard→bellyard, kennel→train, market→market, foundry→foundry, ossuary→ferry, cathedral→cathedral,
  daybreak→rooftops; themed stages (rooftops, kennel/counterweight, ferry/mirror, organ/choir/nave) borrow theirs.

## Look rules
- Ground masses (floor, ledge, bridge) fall off into the abyss; walls and pillars stand on floors, so they get only a
  soft cornice shadow and a gentle darkening to their foot (`standShade`). Faces break their tiling with patches.
- Stained glass is designed, not dithered: a ground colour with mirrored medallions in two accents, saddle bars, a
  leaded rose (`rose()`) in the head. Window glows are hollow so the panes keep their colour.

## Cost
- Headless Chromium (SwiftShader), 1180x820, px 3, GPU flushed: back + front 0.8–1.2 ms/frame across districts
  (`window.__bench(n)` in `dev/ripcord-world.html`). Chunk bakes (real clock) 1.7–3 ms mean, 4–7 ms worst (train
  chunks); one bake per frame at most. Per-pixel work goes through ImageData (`kit.pixels`), and the tile atlas is
  read back once, never per tile. Time-slice bakes if iPad shows a hitch on chunk entry.

## Harness
`/dev/ripcord-world.html?district=foundry&speed=8&u=30&px=3&prog=0.5&manual=1` scrolls a sample level (local fake until
Run's level lands); `window.__advance(ms)` for strip captures.
