# games/kit — shared canvas helpers for game renderers

Renderer-only: sims must not import kit.

- `threeFx.ts` (Three.js renderer-only; never imported by sims): `fogRangeForDistance` moves a linear `Fog` out as the camera pulls back, so portrait views keep their contrast.
- `warmScene.ts` (Three.js renderer-only): `warmScene(roots, draw, opts)` warms every program a scene needs (shown and hidden objects, shadow and post variants) by calling the game's own `draw` once with nothing on, then once per `programKey` group with only that group showing (`material.visible`; a hidden object's parents opened for its draw with lights that are off kept off, frustum culling off), a draw or two per frame within `budgetMs`. `withoutDrawing(renderer, frame)` runs a render with draws off so lazily built objects exist first (pass the renderer instance: three defines `render` per instance). Use it from `prepare()` (games/AGENTS.md). `warmScene` waits a frame before its first draw (the caller's build had that one).
- `sliced.ts` (renderer-only, no three): a setup written as a generator (`Work<T>`, `yield` between pieces, `yield*` to nest and return results) runs a slice per frame with `await sliced(work, { cancelled })` (default 6 ms budget) or all at once with `finish(work)`; both may run the same generator (a finished one stays finished). `nextFrame()` is the shared rAF-or-50 ms wait. Used by Lighthouse/Starfighter/Spin-Fu/Cloud Cup world builds, Seaside's view/sets/voxel meshing (`addGridWork`), Watershed's outer land, TD's crowd and skins, Dungeon's audio buffers.
- `dispose.ts`: `disposeTree(...roots)` frees everything under the roots once (geometry, materials, their textures, instance buffers).
- `canvasTexture.ts`: `canvasTexture(w, h, draw, srgb?)` and `softDot(stops)`; both null in Node or when Safari is out of canvas memory.
- `canvas.ts`: `makeCanvas`, `release` and `CanvasCache` (LRU that releases what it evicts). `text.ts`: `wrapText`, `ellipsize`. `fonts.ts`: `loadFace` (one load per family and weight); faces used by more than one game are in `fonts/`.
- `burst.ts`: one short synth voice into a node you pass (claim the voice first). `sinHash.ts`: scatter hash for drawing only.
- `hudCorner.ts`: `cornerLift(insets, H, x, w)` is how far to raise content near the bottom edge so it clears the shell's corner pause mark (0 when they don't meet). Pure, tested.
