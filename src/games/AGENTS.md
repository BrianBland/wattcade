# Games — Design, Game Feel, 3D Performance & Testing Guide

Follow root `AGENTS.md` first (sim purity, determinism, `inMenu()`, ERG parity, HUD insets, live checkpoints). This guide captures lessons specific to building and polishing cycling arcade games under `src/games/`.

## 1. Cycling-First Game Design & Pacing
- **Make target cadence/power real, not decorative:** If a wave or stage calls for a specific cadence band, tune encounter counts, spacing, and scoring/ceilings so matching the band actually matters (e.g., fewer simultaneous hitters for rhythmic bands, or a tempo ceiling that rejects frantic over-spinning until a frenzy phase).
- **Diegetic friction, never "Game Over":** Under-pacing or over-spinning should trigger lively, legible diegetic setbacks (jamming, slipping, visor splatter, comedy dogpiles, snout bounces) that motivate correction without interrupting or ending the rider's workout.
- **Meta-variance & telegraphed sub-phases:** Avoid making every round structurally identical. Mix pacing archetypes (steady recovery, bonus gold rushes, mid-wave speed-ups, mega-target climaxes, rhythm-gated Act 1 → uncapped Feeding Frenzy Act 2). Whenever cadence or effort is about to spike, **telegraph it clearly in advance** (e.g., 4-beat visual/audio count-in) so the rider can ramp smoothly without accidentally failing the previous band.
- **Progressive FTUE pacing:** Start sessions with simpler, readable patterns before introducing compound twists or high-intensity sprints.
- **FTMS Resistance vs. ERG:** When a mechanic requires hitting *both* a cadence band and an effort target (where ERG would lock watts regardless of RPM), drive FTMS `resistance` mode via `src/core/resistanceCal.ts` (`priorK`, `canObserve`, `observeK`, `levelForTarget`) and persist learned calibration in `profile.gameData.<id>`. Always fall back cleanly when `capabilities.resistance === false` (ERG-only trainers).
- **2–3 meter legibility:** Riders view Wattcade on an iPad on a stand/handlebars while sweating. Prefer bold 1–2 word action callouts, strong figure-ground silhouettes, and diegetic cues on world objects over dense text. Never rely on color alone — pair hue with shape/icon/label (`▲`/`★`/`⚡`, arrows, checkmarks).

## 2. Game Feel & Cartoon Animation
- **Squash, stretch, anticipation & overshoot:** Use `createSpring()` + `volumePreservingXZ()` (`sx = sz = 1/sqrt(sy)`) from `src/core/feel.ts` on drops, hops, landings, chomps, and impacts so characters and props feel elastic rather than rigid.
- **Layered feedback on heavy climaxes:** Combine brief hitstop (`createHitstop()`, ~40–80 ms), quadratic camera trauma (`createTrauma()`), short 1–2 frame anime impact flashes, weapon-matched VFX, and layered sound + subtle pitch jitter.
- **Honor `reducedMotion` everywhere:** Multiply camera shake, zoom punches, and screen/impact flashes by `motionScale(ctx.profile)` (or gate with `isReducedMotion(ctx.profile)` from `src/core/feel.ts`) so both the per-rider toggle and OS `prefers-reduced-motion: reduce` work automatically.
- **Clean transition state hygiene:** Explicitly hide/park active weapons, projectiles, and temporary FX during curtains, level swaps, or between-round transitions so nothing floats on-screen in dead space. Animate/drop the rider cleanly into the active play area as the stage opens.
- **Living worlds & micro-motivation:** Reward flow with reactive ambient props (monitors, fauna, lights reacting to fever/alerts), mid-run personal-best celebrations, and occasional discoverable secrets/collections persisted in `profile.gameData.<id>`.

## 3. 3D Rendering & iPad Thermal Discipline (Three.js)
- **Allocation-free hot loops:** Never allocate `new THREE.BufferGeometry()`, `new THREE.Material()`, or `new THREE.Vector3()` inside per-frame `draw()`/`update()` loops. Cache geometries and reuse pooled meshes via `createMeshPool<TKey>()` in `src/games/kit/threeFx.ts` (never imported by `sim/`) and reuse module-level scratch vectors/matrices to protect iPad 1% low frame times.
- **Thermal-safe renderer defaults & shader pre-warm:** Use `configureThreeRenderer()` (`maxDpr: 2`, `PCFSoftShadowMap`, opt-in `ACESFilmicToneMapping`) and pre-compile shaders with `renderer.compileAsync` in `prepare()` so the first hit or scene change never stutters.
- **Grounded readability:** Couple contact shadows to object elevation/squash and verify 3D staging, framing, and HUD clearance visually (e.g., headless Playwright captures across key phases) when changing scenes or animations.

## 4. Testing & Systems Correctness
- **Cross-game invariant gate:** Every game registered in `src/games/registry.ts` (including `wipGames`) is swept by `src/games/invariants.test.ts` across `idle`, `intervals`, `sprints`, and an ERG-only trainer (`{ erg: true, resistance: false, sim: false }` — note `TrainerCapabilities` has no `grade` field).
- **Property/fuzz & endurance tests:** Beyond unit tests and `scenarios.ts`, fuzz pairings/modes across extreme scripts and run a multi-minute endurance loop asserting zero `NaN`, bounded entity/particle/debris arrays (no unbounded growth), and strict liveness (rounds/waves always progress).
- **No vacuously true tests:** When testing suppression or safety caps (e.g., `reducedMotion`, `shakeScale = 0`, jam penalties, cadence ceilings), assert a positive baseline first so the test actually proves the mechanism fired and was then suppressed.
