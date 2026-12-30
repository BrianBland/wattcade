# core (Agent C)
CONTRACT-REQUEST: none.
## API (`src/core/index.ts`)
makeRng, SimClock, TuningRegistry, BikeStateStore, ResistanceMixer, DataHub, GameLoop, FakeBike, FakeTrainer,
SCRIPTS, InputSource, TimelineInput/NullInput (scripted input for headless),
createGameSession, runHeadless, testProfile (FTP 200 / maxHr 185 / 75 kg).
- `createGameSession` per AGENTS.md. Extras: optional `tuningRegistry` opt; calls optional input `bindTuning(registry, gameId)` after sim creation; session also exposes `dataHub`, `clock`, `loop`, `commands` (all mixer commands sent).
  Fake bike is on when `fake` is truthy, or when `fake` is undefined and no `dataHub` was passed. `fake:false` = real devices only.
  `pause()` = loop pause + mixer.panic(true) (sends sim/0 immediately); `resume()` reverses.
- Step order: clock.advance -> input.beginTick -> fakeBike.tick -> bikeStore.tick -> mixer.tick -> sim.update -> recorder.tick.
- For lateral steering, `leftPaddleX(input)` in `inputs.ts` and `input.paddleR` both give signed X, positive right. Compare magnitudes only to select the stronger paddle.
- Recorder integrates power only on recorded ticks and receives each tick's new sprint count; shared bike totals from earlier games or idle time never enter a session's kJ/sprints (or its XP).
- `frame()` timeScale is forced to 1x when `dataHub.hasRealDevices()` (trainer/hr/controller flags; fake does not count).
- DataHub: `new DataHub(store?)`, `.store`, `attachTrainer/attachHr/attachController(dev, {setControllerState})` (each returns detach),
  `sendCommand`, `capabilities()`. A trainer with kind 'fake' sets `connected.fake`, not `.trainer`.
  Fake HR does not set `connected.hr`; effortZone 'auto' uses HR whenever fresh (<5 s).
- Mixer: rate limit (750 ms) uses sim time (== real time at 1x). `compute()` = unthrottled command; `debug()` = {activeEffects, chosenMode, lastCommand, lastResult, difficulty, gear, gearsEnabled, panic}.
  Mixer owns native gears (1..24, start 12) or fallback gears (1..11, neutral 6) from pressed shift buttons when virtual gears are enabled; store.gear mirrors it.
  With no effects the mixer sends sim grade 0 (+gear offset).
- Zone boundaries (power, as fraction of FTP): <.55, <.76, <.91, <1.06, <1.21, <=1.5, >1.5.
- TuningRegistry: keys `<ns>.<key>`; `core.sprintFtp`, `core.gearStepPct` use ns `core`. localStorage persistence only when `window` exists
  (override with `{storage}`); `set/reset/list/get/onChange`.
- Scripts: `{name, cadence(t), powerFtp?(t, {hooks, seed}), usesHooks?, input?}`; power is FTP fraction; script power overrides the trainer model in sim/resistance modes, but ERG always wins (2 s time constant toward target; cadence 0 -> 0 W).
  `storm-ready` reads `snapshot().hooks.storm`. `mash` is a stateless hash of (2 s slot, seed).
- FakeBike manual mode (no script): `fakeBike.manual = {cadence, power|null, hr|null}`; `useScript(name|null)`.
- `session.idle(realDt)`: steps input/fake bike/bike store/mixer but not the sim, clock or recorder; returns presses (game intros).
- ERG low-cadence relief: mixer opt `cadence()` (session passes `cadence3s`); tunables `core.ergReliefRpm/ergReliefFloor/ergReliefRecoverS`; `debug().ergRelief`.
- Cadence scripts: `grind`, `spin`, `cadence-follow` (reads `hooks.cadence`); `Script.cadence(t, env)` gets `{hooks, seed}`.
- `mixer.rampIn(s = core.rampInS 6)`: eases sim grade (×k), ERG (×0.5..1) and resistance (×k) in from neutral; lands exactly at the end.
## runHeadless / scripts/sim.ts
`runHeadless({game, script, minutes, seed, simOpts?, tuning?})` stops early if `sim.isOver()` (simMinutes = actual).
`npm run sim -- --game X --script Y --minutes N --seed S [--autopilot]` prints one JSON line (full mixerCommands).
`npm run sim:all` loads `src/games/<id>/scenarios.ts` for each registry game (missing -> skipped, note on stderr), prints one JSON line per
scenario (mixerCommands/events as counts, plus ok/failures), exits 1 on failure.
## Tests
`npx vitest run src/core` (zones, crank revs, sprints, mixer, TTL, ERG convergence, determinism, headless, tuning, loop).
## Gaps
No DataHub unit tests with real device mocks beyond fake; ControllerDevice adapter untested. No FIT export.
- `cooldown.ts` (pure, sim-safe): effort-scaled cooldowns — `refillRate(powerZone)` (Z1 = 1x up to Z5 = 3.2x), `startCooldown`/`tickCooldown`/`completeCooldown` (e.g. on a sprint)/`readyFrac`.
- `pressGuard.ts` (pure, sim-safe): `PressGuard` commit debounce (`pass(now, holdS?)`, `arm`, `reset`; default `COMMIT_GUARD_S` 0.15 s). A menu commit (buy/confirm/open/start/back) re-arms it; another inside the hold is a double tap or button bounce and is dropped. Sims pass sim seconds; never guard D-pad moves. The shell's shared instance is `shell/commitGuard.ts`.
- Native shifts send ratios independent of gradient, at once and alone: the hill goes out exactly as in a ride without shifts; capability/connection revision restores gearing on reconnect. Panic selects native gear 1; ERG remains watts-only.
- `feel.ts` (pure, sim-safe): motion-comfort helpers (`isReducedMotion(profile)`, `motionScale(profile)`) plus deterministic game-feel primitives (`createHitstop`, `createTrauma`, `volumePreservingXZ`, `createSpring`) and small maths (`clamp`, `lerp`, `ease`, `smoothstep`, `segDist`…).
- `noise.ts` (pure): lattice hash and smooth value noise; terrain depends on every bit. `color.ts` (pure): hex/RGB/HSL maths for canvas art.
- `resistanceCal.ts` (pure, sim-safe): reusable log-space FTMS resistance calibrator (`DEFAULT_CALIB`, `priorK`, `canObserve`, `observeK`, `levelForTarget`) for games targeting cadence + power without ERG.
- Sprint threshold (`BikeStateStore.sprintThreshold`, published as `BikeState.sprintFtp`): `core.sprintProfileShare` 0.62 × best 15 s from the power profile, clamped to `core.sprintProfileMinFtp`/`MaxFtp` 1.1–1.6, when it holds a hard 5 s–1 min; else flat `core.sprintFtp` 1.2. `core.sprintFromProfile` off = flat. A typical curve lands ≈ 1.18.
