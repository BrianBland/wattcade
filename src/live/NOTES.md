# Live updates (src/live)

Ride a game and take new versions of it as they land on main, without reloading: no Bluetooth reconnect, no lost run.

**Publish** (`.github/workflows/live.yml`, every push to main, no CI wait): `LIVE_BASE=<version URL> vite build` turns each
`src/games/<id>/index.ts` into an entry chunk (`scripts/live/vitePlugin.ts`) and writes `live/build.json` with content hashes
of each game's sim side (static imports, tunable defaults blanked), renderer side (what `loadRenderer` pulls in) and the shell
(everything else). `scripts/live/manifest.ts` adds each game's tunable defaults (headless 2-min run) and `snapshotFormat`,
writes `live/manifest.json`, and appends the version to `live/feed.json` (last 60). Uploaded twice: alias `c-<sha8>` (the
version) and alias `live` (the feed). `public/_headers` makes it all CORS-readable from the prod origin.

**Checks**: each feed version carries `checks` (pass / fail / pending) from CI on main (`scripts/live/checks.ts`: a later
green run covers commits whose own run was cancelled; a main-guard revert fails the reverted commit). live.yml also runs
after every CI run on main to republish the feed with the result. `pendingFor`/`shellPending` never offer a failed
version (its changes count toward the next good one); the chip and Versions list mark unchecked and failed ones.

**Client** (Settings → Live updates, per profile): `client.ts` polls the feed every 20 s (revalidating, so an unchanged
feed is an empty 304 and isn't parsed again; one full download if that fails) and `import()`s a version's game chunk from
its URL (absolute base, so chunks/assets/workers resolve there; module workers get a same-origin blob shim).
Each game has three layers pinned per profile in localStorage (`store.ts`): sim, render, tuning (null = built-in).
- tuning: `TuningRegistry.applyDefaults` moves untouched tunables at once; rider overrides stay.
- art: same sim, the version's renderer; only when `snapshotFormat` matches the running sim. `shell/game/liveSwap.ts` builds
  it in a hidden layer while the running one keeps drawing, and GameHost trades the two between two frames. A version that
  breaks or isn't ready in 3 min is dropped, and the rider keeps the picture they have.
  Both are in memory for that long, so only the games in `ROOM_FOR_TWO` get this. Each was checked for: nothing sent to the
  ride and no sound started while hidden (but for Spin-Fu, whose `prepare` replays the last ones, as it always did);
  `unmount()` leaves the other copy alone; and at most about 200 MB more at the peak than unmounting first,
  gone 30 s later (Chromium and WebKit; Spin-Fu's old picture can stay until the next garbage collection). Check the same
  before adding one. The others unmount first and show nothing until the new one can
  draw: Dynamo (over 1 GB more, and its `mount` holds the ride), Seaside (not checked yet), and any renderer that follows a sim swap.
- logic: pinned; a game with `GameSim.checkpoint()` hands over mid-ride when it returns state (Dynamo: in the Garage,
  between runs): the save is backed up, `session.swapSim(mod, state)` starts the new sim with `{resume: state}`, and the
  renderer follows if its pin or `snapshotFormat` needs it. Games without checkpoints take it on the next start.
  "Skip logic" leaves the sim where it is (skipped hash kept).
- shell changes: flagged in the tray; they need a reload (not offered mid-ride). With no game updates waiting, the
  "app update" chip has a ✕ that hides the notice until the page reloads.
`feed.ts` holds the pure rules (`planApply`, `pendingFor`, `gameHistory`); `host.ts` applies them to a running game;
`ui.tsx` is the chip (top right while riding) and the pause menu's Versions list (rollback, "Built-in copy", save backups).
When the sim layer changes between starts, the game's save is backed up first (last 5); "Restore next start" brings one back.

**Rules for game code**: balance numbers belong in tunables (a default-only change is a tuning change); bump
`GameModule.snapshotFormat` when a snapshot change would break a renderer from the other side. A version's game chunk
carries its own copies of shared code; only `audio/sfx` and `audio/voices` forward to the page (`shared.ts`, matching
`SHARED_MODULES`), so other module-level state isn't shared with the shell.

**Cross-origin art**: `requestCorsFrom(base)` makes images and media from version origins load with CORS, else a
version's renderer taints its canvases and getImageData throws ("The operation is insecure" in Safari).
**Deploys vs open pages**: deploy.yml keeps 10 days of earlier hashed `dist/assets` (`scripts/deploy/keepAssets.ts`), and
`keepRenderersLoadable` (main.tsx) falls back to the running build's own copy at `c-<sha8>` when a renderer chunk 404s.

**Known limits**: public-dir assets referenced with literal `/path` (Scrapjet's `/scrapjet/`) still load from prod;
`BASE_URL` ones load from the version. Only Dynamo has a checkpoint so far. After each publish CI runs
`scripts/live/smoke.ts`: headless Chrome on the live origin imports every game chunk and its renderer cross-origin. `LIVE_DEBUG=1` adds `live/shell-modules.json` for hash debugging.

Tests: `client.test.ts` (polling), art swaps in `src/shell/screens/GameHost.swap.test.tsx`, `feed.test.ts`, `store.test.ts`, `build.test.ts`, `src/core/tuningLive.test.ts`, swapSim in `src/core/core.test.ts`,
Garage checkpoint in `src/games/towerdefense/test/sim.test.ts`.
