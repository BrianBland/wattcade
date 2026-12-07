# wattcade

Web "bike arcade" (KICKR CORE + Zwift Ride + Garmin HR) for iPad/Bluefy via Web Bluetooth. **The spec is `docs/SPEC.md`.** Shared types: `src/contracts.ts` (orchestrator-owned; never edit it from a subagent — add a `CONTRACT-REQUEST:` line at the top of your `NOTES.md` instead).

## Scoped subdirectory guides
Consult the guide matching the area you are editing (each feature folder also keeps a concise `NOTES.md` — trim superseded entries when replacing behavior):
- **`src/games/AGENTS.md`** — Cycling-first pacing & cadence/power enforcement, meta-variance & telegraphing, cartoon game feel (`core/feel.ts`), FTMS resistance calibration (`core/resistanceCal.ts`), Three.js mobile/iPad pooling (`games/kit/threeFx.ts`), and property/endurance testing.
- **`src/shell/AGENTS.md`** — Shell `services.ts` seam, HUD text/accessibility contracts, per-player `ProfileSettings` plumbing, and `[data-reduced-motion="true"]` CSS parity.
- **`src/audio/AGENTS.md`** — Single `AudioContext` + master soft limiter, global voice budget (`claimAudioVoice`), organic jitter vs. musical pitch, and external-media ducking.

## Shipping: straight to main
Every commit goes straight to `main` (no PRs; until main's "Require PR" ruleset is lifted, only admins can, so others open a PR as before) and is a version the app can load mid-ride (Live updates below), so keep `main` playable at every commit.
- **Push rule:** `git fetch origin main && git rebase origin/main`, then `git push origin HEAD:main`. The pre-push hook (installed by `npm ci`) runs `npm run check:fast` (typecheck, assets, build, invariants, tests your changes reach; ~1-2 min, longer for core/shell changes). Rejected because main moved? Rebase and push again (up to 3 times). Never force-push, never rewrite main, never `--no-verify` except to push a revert.
- **Red main comes first.** Before pushing, check the newest CI run on main (`gh api 'repos/BrianBland/wattcade/actions/workflows/ci.yml/runs?branch=main&per_page=1' --jq '.workflow_runs[0].conclusion'`, or an open `main-red` issue). If it's red and not yours, don't push on top unless your commit is the fix. `main-guard` bisects a red run, reverts the culprit and files a `main-red` issue; if your commit was reverted, re-land it with the fix (`git revert <revert sha>`, fix, push).
- **Small commits, one game each.** One game per commit, and shell/core/shared code in commits of their own: the feed sorts versions by game, and a shell change makes the rider reload. Commit whenever the game is playable again; don't sit on unpushed work for more than a day.
- **The subject is release notes.** The first line of each commit is what the rider sees in the in-ride Versions list: say what changed for the player, prefixed with the game (`Purgatour: Gel Slime hops leave a goo trail`).
- **Unfinished work ships dark.** A new game stays in `wipGames` until it's done. Bigger work inside a shipped game (an art pass, a new mode) lands behind a check that's off by default, with old and new paths side by side; the commit that turns it on also deletes the old path. Balance numbers stay in tunables, so they ship as live tuning.
- Multi-day work that truly can't be split goes on a branch less than a day old, rebased onto main every morning.

## Ground rules (short form of SPEC §0)
- TypeScript strict, Vite, Preact (UI), Three.js (3D), Canvas 2D, Vitest, tsx. No game engine, no extra runtime deps without a reason in your `NOTES.md`.
- Write only inside the folders you own (SPEC §2/§5/§6).
- Game `sim/` code never imports DOM, `three`, Preact, or `render/`. Renderers load via dynamic `import()`.
- Sims are deterministic: use only `ctx.rng()` and `ctx.clock`. No `Math.random`/`Date.now`/`performance.now` in sims.
- Every bike↔game number is a `ctx.tuning` tunable.
- Bluetooth byte parsing/encoding lives in pure, unit-tested functions; Web Bluetooth glue is thin and separate.
- Do not copy code from GPL reference projects; implement from SPEC protocol facts.
- Before finishing: `npm run check:fast` green (typecheck, assets, build, invariants and the tests your changes reach), plus `npm run sim:all` when changing game balance or core trainer/session behavior.
- **Workout preservation (`inMenu()`):** `inMenu()` is pre-ride lobby only (before active pedaling). Never return `true` from an in-ride hub/camp after a run starts, or Pause will abandon the workout instead of finishing to Summary.
- **ERG + Grade parity:** every power/sprint hook must work in both modes — never award free bonuses merely because `erg` is on (check actual `bike.ftpFraction`), give ERG riders a cadence/surge alternative for sprint-triggered mechanics, and clear combat resistance channels when opening hubs or modal pickers.
- **Renderer lifecycle & cleanup:** implement `ready()` when loading async assets, bound derived/rotated sprite caches, release offscreen canvases/listeners/audio in `unmount()`, and remove or bypass superseded art/UI paths (plus stale blurbs, roles, and tunable descriptions) in the same PR.
- **Audio routing & voice budget:** route game music and custom WebAudio synths through `audioOut()` / `sfxGraph()` in `src/audio/sfx.ts` (never create a standalone `AudioContext`), gate burst voices with `claimAudioVoice(durS, priority)` so dense SFX stay clean through the master soft limiter, and stop/dispose them in `unmount()` so global mute and external-media ducking stay intact.
- **Motion comfort:** honor `isReducedMotion(ctx.profile)` / `motionScale(ctx.profile)` (`src/core/feel.ts`, covers both `profile.settings.reducedMotion` and OS `prefers-reduced-motion: reduce`) to suppress camera shake, zoom punches, impact flashes, and aggressive transitions.
- **Shared helper purity boundary:** pure, sim-safe helpers live in `src/core/` (`feel.ts`, `resistanceCal.ts`, `cooldown.ts`, `pressGuard.ts`); Canvas/Three renderer-only helpers live in `src/games/kit/` (`actionButton.ts`, `threeFx.ts`). Sims must never import `src/games/kit/`.
- **HUD honesty & touch controls:** gate `ControlHint.active` and action `usable` on actual usability, and publish `hud().touchControls` (`[]` on directly tappable menus/pickers; only active buttons during play).
- **HUD insets (every renderer):** the shell HUD floats over the bottom of the render surface. Implement `setInsets()` and honor `insets.bottom` (also from `mount` ctx): lay out ALL foreground content (play focus, UI, panels, tickers, toasts, menus) in the height above it; draw backgrounds full-bleed. Never hard-code a HUD margin. Put pure layout math in a function with a unit test asserting nothing important lands below `H - insets.bottom` (see `hamster/render/layout.ts`). `src/games/insets.test.ts` enforces `setInsets` for every registered game.
- **Shaped HUD opt-in:** `Insets.occlusions`, when present, supplies the actual occupied HUD rectangles in render-surface CSS pixels. A renderer may reclaim gaps only when its layout tests keep every foreground sprite and control clear of those rectangles. Keep the rectangular edge-inset behavior when shape data is absent; existing renderers need no changes.
- **Cross-game invariants & tests:** Vitest uses `environment: node` by default (add `// @vitest-environment jsdom` for DOM tests). Every registered game (including `wipGames`) must pass `src/games/invariants.test.ts` (finite HUD/summary/commands, safe resistance/grade/ERG bounds, ERG-only `{ erg: true, resistance: false, sim: false }` fallback, deterministic replay, clean `dispose()`). Pair suppression/negative tests with a positive baseline check so assertions cannot pass vacuously.
- **Instantaneous vs. smoothed cadence:** Prefer point-in-time `bike.raw.cadence` (with fast light smoothing against single-packet dips) for responsive cadence-gated mechanics and visuals; reserve `bike.cadence3s` for slow FTMS resistance calibration (`observeK`). Note `BikeState` exposes `bike.raw.cadence`, not `bike.cadence`.
- **Visual QA for renderers:** Whenever adding or changing 3D models, dioramas, or HUD overlays, capture and visually inspect headless Playwright WebGL screenshots (`playwright-core` loaded via `createRequire` from repo `package.json`, targeting `/dev/<game>.html?manual=1` when available; always wrap in `try/catch/finally` so errors are never swallowed). Visual inspection catches overlapping meshes, belt/prop bleeds, blank facades, and HUD collisions that unit tests miss.
- **Git & stacked PR workflow (single-branch clones):** Keep `git` and `gh` in separate commands and pass `--head <branch>` to `gh pr create`. After squash-merging a base PR into `main`, rebase stacked branches cleanly with `git rebase --onto origin/main <merged-parent> --update-refs`. Because `remote.origin.fetch` is single-branch, fetch remote refs explicitly (`git fetch origin +<branch>:refs/remotes/origin/<branch>`) and pass explicit lease OIDs (`--force-with-lease=<branch>:<oid>`) when force-pushing rebased stacks.

Scripts: `npm run dev | dev:ipad | build | test | typecheck | check:fast | sim | sim:all | deploy`.

## Integration seams (agreed APIs between parallel agents)
These let agents build in parallel. Implement your side exactly; code against the other side structurally (local interface types) if it doesn't exist yet.

**Input (Agent B, `src/input/index.ts` exports):**
- `class InputHub` — constructor `(opts?: { debounceMs?: number; deadzone?: number; now?: () => number; paddleExpo?: number })`; `applySettings(s: ProfileSettings)`; `beginTick(dt: Seconds): void` (computes edges, advances paddleIdleS); `state(): Readonly<InputState>`; `onSystem(cb: (a: SystemAction) => void): () => void`; `setControllerState(raw: ControllerRawState): void` (fed by core's DataHub); `attachKeyboard(target: EventTarget): () => void`; `attachGamepad(): () => void` (polls inside beginTick); `attachTouch(container: HTMLElement): () => void`; `setScript(s: ScriptedInput | null)`; `debugOpen: boolean` (when true, shifters emit difficulty/timeScale system hooks via `onDebugAdjust(cb: (k: 'difficulty' | 'timeScale', delta: number) => void)`); `raw(): ControllerRawState` for the overlay. The left Ride paddle is always inverted; there is no invert option. Nothing touches `window` unless an `attach*` is called (must run in Node).
- `class ScriptedInput` — `(timeline: Array<{ t: Seconds; press?: Button; release?: Button; paddleL?: number; paddleR?: number }>)`.

**Core (Agent C, `src/core/index.ts` exports):**
- `interface InputSource { beginTick(dt: Seconds): void; state(): Readonly<InputState> }` (InputHub satisfies it).
- `TuningRegistry` (`scoped(ns: string): Tuning`, `list()`, `set(key, v)`, `reset(ns?)`), `ResistanceMixer` (implements `ResistanceController`; `setDifficulty`, `panic(on: boolean)`, `tick(dt, input)`, `debug()`), `BikeStateStore`, `DataHub`, `GameLoop`, `FakeBike`, `FakeTrainer`, `SessionRecorder`, `SCRIPTS` (record of script name → script), `makeRng(seed)`.
- Pure game-feel & calibrator helpers: `feel.ts` (`isReducedMotion`, `motionScale`, `createHitstop`, `createTrauma`, `volumePreservingXZ`, `createSpring`), `resistanceCal.ts` (`DEFAULT_CALIB`, `priorK`, `canObserve`, `observeK`, `levelForTarget`), `cooldown.ts`, `pressGuard.ts`.
- `createGameSession(opts: { game: GameModule; profile: Profile; input: InputSource; dataHub?: DataHub; fake?: { script?: string } | false; seed?: number; simOpts?: Record<string, unknown>; onEmit?: (e) => void; onSave?: (data: unknown) => void }): GameSession` with `{ ctx, sim, mixer, bikeStore, tuning, recorder, fakeBike?, loop, frame(realDtS: number): void /* steps sim per §2 loop rule */, step(n: number): void, pause(), resume(), finish(): SessionRecord, debugValues(): Record<string, number|string|boolean> }`. Both the shell and the headless runner use this.
- `runHeadless({ game, script, minutes, seed, simOpts? }) → { game, script, seed, simMinutes, wallMs, summary, stats, mixerCommands: TrainerCommand[], events, isOver }`.
- Tuning keys: games call `ctx.tuning.num('revsPerShot', …)`; the registry namespaces them as `<gameId>.revsPerShot`. Core uses `core.*` keys.

**Game scenarios (Agents F/G/H, `src/games/<id>/scenarios.ts`):**
```ts
export const scenarios: Array<{
  name: string; script: string; minutes: number; seed: number;
  simOpts?: Record<string, unknown>;          // passed as createSim's opts (e.g. { autopilot: true })
  assert(summary: Record<string, number | string>, stats: SessionRecord['stats'],
         run: { mixerCommands: TrainerCommand[]; isOver: boolean; events: Array<{ t: number } & GameEvent> }): string[]; // failures
}>;
```
`createSim(ctx, opts)` reads extra opts (e.g. `autopilot`) by casting `opts`. The `storm-ready` script reads `(sim.snapshot() as any).hooks?.storm`.

**Media (`src/media/index.ts`, SPEC §5.6):** music games set `requires: { media: ['pcm'] }` and read `ctx.media` (`timeline: MediaTimeline`, `positionS()`, `started()`); everything (beats, onsets, sections, intensity) is in program seconds. Optional `GameModule.mediaPreview(g, w, h, timeline, profile)` draws in the picker. Scenarios may set `media: { synth: { style: 'edm'|'rock'|'ambient'|'mixed', songs, seed, mix, short } }` (default: one synth EDM song). Sims never touch the player; the shell keeps them in sync.

**Progression (Agent D, `src/progression/index.ts` exports):** `ProfileStore`, `SessionStore`, `awardSession`, `defaultProfile(name?)`, `defaultSettings()`, `levelForXp(xp)`, `xpForLevel(L)`, `ACHIEVEMENTS`.

**Power profile (`src/progression/powerProfile.ts`):** `Profile.power` holds the rider's best mean power at 5 s/15 s/30 s/1 min/5 min/20 min from every real ride in any game (the shell updates it; games never write it). Games wanting personal targets read `powerCurve(ctx.profile)` (`at(s)`, `fraction(s)`, `hasHard(min, max)`, `ftpEstimate`) instead of per-game calibration, use only `hard` efforts for targets, and keep their own scaling in tunables. Fall back to FTP (or a game-side calibration) when it has no hard effort near the duration. Helpers: `personalFtp` (share of your best, clamped) and `shapeRatio` (your best vs. a typical curve). `bike.sprinting` is already personal; `bike.sprintFtp` is its threshold for HUD watts.

**Cosmetics (`src/cosmetics/`):** `catalog.ts` (`ITEMS`, every item and its source), `unlocks.ts` (pure: `riderLook(profile)`, `isUnlocked`, `equip`, `choosePick`, `pendingPicks`, `newUnlocks`, `nextReward`), `draw/rider.ts` `drawRider(g, look, crankRevs, wheelM, opts)`. Renderers may draw the rider; sims never import cosmetics.

**Live updates (`src/live/`, see its NOTES.md):** each push to main is a version the app can load mid-ride, game by game, in three layers: tuning (live), renderer/art (swapped live), sim/logic (at the game's next checkpoint, else next start; the rider can skip it). A game takes logic changes mid-ride by implementing `GameSim.checkpoint()` (plain data at a safe point, else null) and resuming from `createSim(ctx, { resume })`; set `GameModule.liveCheckpoint` to say where (see Dynamo's Garage). So: put balance numbers in `ctx.tuning` tunables (a default-only change ships as tuning, no restart), and bump `GameModule.snapshotFormat` whenever a snapshot change would break an older or newer renderer. A game's chunk carries its own copies of what it imports; only `src/audio/sfx` and `voices` are shared with the page (`src/live/shared.ts`); a change to code the shell runs too (core, ui, shared audio) is an app change that needs a reload.

**Devices (Agent A/B):** `src/devices/ftms/index.ts` → `FtmsTrainer` (static `connect()`), codecs; `src/devices/hr/index.ts` → `HeartRateMonitor` (static `connect()`); `src/devices/zwiftRide/index.ts` → `ZwiftRideController` (static `connect()`), `parseRideMessage`. Each `connect()` must be called from a user gesture. Each device also exposes `stats(): { packets: number; lastPacketAt: number }` for packets/s in the overlay.
