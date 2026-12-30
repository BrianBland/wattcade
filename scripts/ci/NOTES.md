# CI support

- `measure.py OUTPUT.json -- COMMAND [ARG ...]` runs one command on Linux, writes
  elapsed/child CPU/largest-child RSS and Actions identity, and preserves failure.
- CI uploads only these JSON receipts, including after a failed check. Upload is
  best effort; the command checks remain blocking and receipts also appear in logs.
- CI is two kinds of job side by side: `check` (x64: typecheck, media, build, assets) and `test (1..8)`, the full suite
  split over eight ARM machines. `shards.ts` splits the files by recorded time (`test-timings.json`) so the machines finish
  together, and the sequencer in `vitest.config.ts` starts the longest first. A stale or missing time only makes the split
  less even; no file is left out (`shards.test.ts`). Refresh the times when one machine runs well past the others:
  `update-timings.ts` (its header has the command).
- One file runs on one worker, so the longest file is the floor of CI's time. Give a long ride a file of its own.
- Ride once: a scenario's checks, the achievements it must earn (`unlocks`/`counts`) and anything else about that ride
  hang on one run (`scenarioTests`, `rideOnce` in `src/games/scenarioTests.ts`).
- Run `npm run typecheck`, `scripts/ci/check-generated-media.sh`, `npm run build`,
  `python3 scripts/td-check-assets.py --build-dir dist`
  and the full `npm test`. Validate workflows with actionlint.
- Measurement success, exit 7, missing command and SIGTERM were checked directly;
  ordering was checked for identity preservation, unknown files, cached failures,
  live timings, empty input and multiple projects.
- Dynamo's level pictures (`scripts/td-previews.ts`) take minutes to draw without a GPU, so only CI's `check` job draws a
  changed set, and caches it for Deploy. `TD_PREVIEWS=reuse` (Live, and main-guard unless the build is what failed) settles
  for the newest earlier pictures and draws only a level that has none; restore them with `reuse: 'true'` on `.github/actions/cache-td-previews`, which then saves nothing.
- Baselines, qualification limits and rollback: `../../docs/CI_AUDIT.md`.
- `check-fast.sh` (`npm run check:fast`; typecheck, build and invariants side by side): the pre-push check (`.githooks/pre-push`, installed by `npm ci` via
  `prepare`, only for pushes to main). `vitest --changed` reruns everything when package.json or test config change.
- `guard.sh` (main-guard.yml): on red CI on main, re-runs only what failed (typecheck/assets/build plus failing test
  files from the CI JSON reports, one per test machine), re-runs CI once if it doesn't reproduce, else bisects from the last green commit,
  reverts the first bad one on top of main, re-checks and pushes, then starts CI and Live (workflow-token pushes start
  nothing). Anything else files a `main-red` issue. Try it on local commits with `DRY_RUN=1 GUARD_BASE=<tip>`.
- CI on main doesn't cancel superseded runs (one waits, the rest fold into it); PR runs still cancel.
