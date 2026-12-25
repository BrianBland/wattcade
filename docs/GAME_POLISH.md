# Game polish loop & audit lenses

A repeatable loop for improving one game at a time on trunk, and the shared game-dev vocabulary to audit it with.
**Rules** live in the AGENTS guides (root, `src/games/`, `src/shell/`, `src/audio/`); this file is the *lens*.
A term is listed only where it maps onto Wattcade: single player, a laggy BLE trainer + Zwift Ride + HR strap,
iPad WebKit/WebGL2, a sweating rider 2–3 m away who is pedaling for 20–60 minutes.

## The loop (one game per agent, small commits, ship the same day)
1. **Pick.** Bias toward the game polished least recently:
   `for g in src/games/*/; do echo "$(git log -1 --format=%cs -- $g/sim $g/render) $(basename $g)"; done | sort | head -5`
   and read its `NOTES.md` `## Polish log` (start from its backlog). One agent per game at a time.
2. **Look before you judge.** Read `NOTES.md` and check cross-game imports (`grep -rn "games/<id>" src/ --exclude-dir=<id>`) before changing shared helper signatures; run `npm run sim -- --all --game <id>` (use `--scenario <pattern>` while iterating on one scenario) plus `npm run sim -- --game <id> --script <idle|intervals|sprints> --minutes 10 --seed 1` (scenarios cover ERG-only); capture the renderer with `node scripts/capture-polish.mjs --game <id> --out /tmp/<id>-polish` (supports `--shot 'name:script:sec:{"key":val}'`, `--profile JSON`, `--param key=val`, `--reduced-motion`, `--advance-frames N`, or `--url /dev/<id>.html?...`; shoots both 1180×820 and 820×1180 with a 92 px shell HUD guide bar) across: pre-ride menu (if any), first 10 s, first minute, a climax, a setback, and a live toast/recap transition. Inspect every image.
3. **Audit** with the lenses below. One line per finding: `lens: what the rider sees → change (impact H/M/L, cost S/M/L)`.
   Skip lenses that don't apply; don't pad.
4. **Choose 1–3 changes** a rider would feel in the first 5 minutes. Prefer, in order: broken/unfair/illegible >
   feel & responsiveness > clarity of the core loop > new content. One systemic fix beats many local patches.
5. **Ship each as its own commit** (`feat(<scope>): <player-facing description>`): numbers in `ctx.tuning`, bigger
   reworks behind an off-by-default check, a test that fails without the change (with a positive baseline), before/after
   captures written to an ignored dir and inspected. `npm run check:fast`, then push per root `AGENTS.md`.
6. **Log & learn.** Replace the game's `## Polish log` in `NOTES.md` (≤ 10 lines: date, lenses audited, shipped, top-3
   backlog, anything needing a real-device pass). Promote a lesson into an AGENTS guide only when it applies to ≥ 2
   games or would have prevented the bug — one concrete line naming the helper/test — and trim what it supersedes.
   Extract a reusable helper into `src/core/` (sim-safe) or `src/games/kit/` (renderer-only) in its own commit.

## Lenses

### Feel — input → response
- **Forgiveness windows:** input buffering (a press up to ~150 ms early still counts), coyote time (a little late still
  counts), corner/ledge correction, lane/target magnetism (aim assist). BLE adds 30–100 ms to buttons and 1–3 s to
  power, so windows are wider than console norms. Tunable, not magic numbers.
- **Signal shaping:** paddle dead zones/response curves come from `InputHub` settings (don't re-implement); power
  gets smoothing + acceleration/deceleration curves + momentum so avatars have weight/heft without feeling laggy.
  Cadence leads power: drive immediate visuals from `bike.raw.cadence`.
- **Never lock input behind animation** (animation cancelling); acknowledge every press within a frame with sound +
  visual even when the sim effect lands later.
- **Animation principles:** anticipation, follow-through, overshoot, squash & stretch, easing (`core/feel.ts` springs).
  Drive wheels, cranks and legs from the real signal (no foot sliding — the cycling form of foot planting); prefer
  procedural animation to baked clips.
- **Impact:** hitstop, impact frame, trauma shake, feedback layering (sound + visual + trainer); all scaled by `motionScale`.
- **Camera:** frame-rate-independent damping (`damp()` in `core/feel.ts`), look-ahead along travel, play focus always
  above the HUD inset (test both landscape 1180×820 and portrait 820×1180, including climbs/banks and menus).
- **The trainer is the haptic channel:** a short `ResistanceEffect` with `ttl` (grade bump for cobbles, a landing)
  can be felt, but the mixer sends at most every 0.75 s and the flywheel lags ~1 s, so use ≥ 2 s effects, never as
  the only cue, and give ERG riders the audio/visual version.

### Fun & motivation
- **Core loop** (≤ 30 s: effort → visible consequence → reward) and **meta loop** (unlocks, collections, a town or
  roster that grows across rides). If you can't say each in one sentence, that's the finding.
- **Flow & pacing:** challenge follows the workout; difficulty curve with telegraphed spikes; **rubber-banding** moves
  game difficulty (spawns, timing, margins), never the rider's watt target.
- **Risk vs reward, meaningful choice, agency, expression** — expressed in effort (sprint now vs bank it), routes,
  builds, loadouts, cosmetics.
- **Variable reward** (bounded surprises, not a slot machine); **intrinsic before extrinsic** (mastery, curiosity,
  beauty before XP); a **mastery curve** with a skill ceiling worth a 10th ride.
- **Onboarding/FTUE:** teach by doing in the first 60 s; progressive disclosure of mechanics; the Coach for repeat
  mistakes; no walls of text.
- **World:** ambient life, points-of-interest density, landmarks/weenies, environmental storytelling, day-night or
  seasonal rhythm, collections/secrets, photo/postcard moments, **replayability** (seeds, shuffle bags, 45-min variety).
- **Social presence:** ghosts of past rides, personal bests, the rider's cosmetics in the world.

### Responsiveness & resilience
- **Perceived latency / input-to-photon:** press → first changed pixel within 2 frames; optimistic visuals while the
  sim catches up.
- **Treat bike data like a network peer:** render-interpolate between sim ticks, dead-reckon between sparse packets,
  bound extrapolation and ease to rest on dropout; schedule music-timed events against the audio clock (clock sync).
- **Graceful degradation:** no HR, no controller (touch only), ERG-only, no resistance, no audio/TTS, weak GPU —
  still playable and readable.
- **Loading:** `prepare()` prefetches assets and pre-compiles shaders, `ready()` gates the first frame, portals and
  curtains mask loads, pickers show placeholders/previews.
- **Debounce** commits with `PressGuard`; never debounce navigation.

### Interface (in-game)
- **Visual hierarchy:** one focal point; legible at 2–3 m; bold 1–2 word callouts; Gestalt grouping of related readouts.
- **Internal chrome clearance:** export shared constants for in-scene bars/tickers/shelves and assert foreground focal art clears both the outer shell HUD inset and internal chrome at landscape and portrait.
- **Hick's law:** few simultaneous choices, progressive disclosure. **Fitts's law:** ≥ 44 CSS px touch targets, bigger
  for in-ride touch.
- **Recognition over recall & consistency:** show the button glyph next to every action via honest `ControlHint`s;
  the same button means the same thing across games.
- **Diegetic UI and contextual prompts** over persistent text.
- **Wayfinding** in 3D worlds: landmarks first, then waypoints/markers, compass/minimap only if still lost.
- **Accessibility:** never colour alone (shape/icon too, colour-blind safe), motion comfort, a visual for every
  spoken callout, remapping via `InputHub`.

### Look — Three.js / Canvas on iPad
- **In scope:** linear workflow + sRGB output; tone mapping (ACES/AgX) and exposure per scene; colour grading through
  palette; emissive + bloom sparingly; hemisphere/IBL ambient; **one** directional shadow map fitted tightly to the
  play area (fix acne/peter-panning with `bias`/`normalBias`); blob/contact shadows for grounding; baked or vertex AO;
  rim/fresnel for silhouettes; bevelled edges that catch highlights; mipmaps + anisotropic filtering on ground
  textures; triplanar/detail maps/anti-tiling on large surfaces; decals and wear for storytelling; height fog and
  aerial perspective for depth (and to hide LOD pops); vertex-shader wind; instanced, seeded scattering with biome
  rules; props blended into terrain (nothing floating); alpha-test over sorted blending for foliage; dithering
  against banding; temporal stability (no z-fighting, shimmering thin geometry or specular aliasing).
- **Out of scope here (don't propose):** path/ray tracing, ReSTIR, BVH, DDGI/surfels/voxel GI, SSGI, SSR, virtual
  shadow maps, PCSS, full-res SSAO/GTAO, froxel fog/volumetric clouds, FFT ocean, POM/tessellation, SSS/clear coat/
  sheen/thin film, virtual texturing/geometry, mesh shaders, TAA/TAAU, motion blur, physical camera, root motion,
  motion matching, ragdoll, multiplayer netcode (prediction, rollback, authoritative servers).

### Performance
- **Frame budget:** judge by p99 / 1% lows and hitches, not average fps; sustain it for 45 minutes (thermal throttling).
- **Fill-rate first:** iPad at DPR 2 is usually fill-rate bound — overdraw from transparent particles and full-screen
  passes costs more than triangles; keep the renderer's `setPixelRatio` cap (2 at most).
- **Draw calls & state changes:** instancing/merging, shared materials; avoid shader permutations (every new
  material/define combo compiles a program = hitch) and pre-compile in `prepare()`.
- **LOD, impostors, distance culling** for far scenery; time-slice/amortize procedural generation across frames.
- **Memory:** allocation-free frames, pools, bounded caches, a GPU memory budget (iOS kills the tab or loses the WebGL
  context under pressure).
- **Large worlds:** rebase the origin / wrap coordinates and shader time in endless games so a 45-min ride never jitters.

### Audio
See `src/audio/AGENTS.md`: voice budget, organic jitter, adaptive music that follows effort and phase, stereo pan by
screen position, ambience beds per locale, audio LOD, Doppler on pass-bys, and a sound for every key event.

### Correctness & testing
- Determinism, fixed timestep, deterministic replay; invariants; **liveness** (phases always progress),
  **starvation** (directors visit every stage), no **deadlock/livelock** (e.g. waiting on a press or sprint that
  touch-only or ERG-only riders can't produce).
- **Idempotency & atomicity:** awards, achievements, saves and checkpoint/resume happen exactly once.
- **Race conditions:** async `prepare()`/asset loads that resolve after `unmount()`.
- Property/fuzz tests on pure curves and layout, golden tests on pure layout math, no vacuously true assertions,
  regression gates in `scenarios.ts`.

### Production
- **Kill switches / feature flags:** ship dark; the commit that turns it on deletes the old path.
- **A/B captures** for every visual and HUD/CSS change (CSS specificity bugs evade pure DOM/layout tests); **blind review** for subjective calls (a fresh reviewer compares unlabeled before/after captures); **reference matching / look development** on dev pages.
- **Telemetry & playtesting:** headless sims and `SessionRecorder` stats show where scripted riders fail or idle;
  list what only a real rider can judge under "device pass" in the polish log.
- **Bisecting & visual regression:** `main-guard` bisects red CI; captures catch what unit tests miss.
