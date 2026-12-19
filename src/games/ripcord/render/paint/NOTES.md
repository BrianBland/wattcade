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

## Cost
- Headless Chromium (SwiftShader), 1180x820, px 3, GPU flushed: back + front 0.6–0.8 ms/frame across districts
  (`window.__bench(n)` in `dev/ripcord-world.html`).

## Harness
`/dev/ripcord-world.html?district=foundry&speed=8&u=30&px=3&prog=0.5&manual=1` scrolls a sample level (local fake until
Run's level lands); `window.__advance(ms)` for strip captures.
