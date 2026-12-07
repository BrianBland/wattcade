# CI support

- `measure.py OUTPUT.json -- COMMAND [ARG ...]` runs one command on Linux, writes
  elapsed/child CPU/largest-child RSS and Actions identity, and preserves failure.
- CI uploads only these JSON receipts, including after a failed check. Upload is
  best effort; the command checks remain blocking and receipts also appear in logs.
- `test-timings.json` records long-file ordering hints and their hosted provenance.
  The sequencer in `vitest.config.ts` never removes tests; live timing/failure
  history takes precedence. Unknown files still run with isolation.
- Run `npm run typecheck`, `scripts/ci/check-generated-media.sh`, `npm run build`,
  `python3 scripts/td-check-assets.py --build-dir dist`
  and the full `npm test`. Validate workflows with actionlint.
- Measurement success, exit 7, missing command and SIGTERM were checked directly;
  ordering was checked for identity preservation, unknown files, cached failures,
  live timings, empty input and multiple projects.
- Baselines, qualification limits and rollback: `../../docs/CI_AUDIT.md`.
- `check-fast.sh` (`npm run check:fast`): the pre-push check (`.githooks/pre-push`, installed by `npm ci` via
  `prepare`, only for pushes to main). `vitest --changed` reruns everything when package.json or test config change.
- `guard.sh` (main-guard.yml): on red CI on main, re-runs only what failed (typecheck/assets/build plus failing test
  files from the CI JSON report), re-runs CI once if it doesn't reproduce, else bisects from the last green commit,
  reverts the first bad one on top of main, re-checks and pushes, then starts CI and Live (workflow-token pushes start
  nothing). Anything else files a `main-red` issue. Try it on local commits with `DRY_RUN=1 GUARD_BASE=<tip>`.
- CI on main doesn't cancel superseded runs (one waits, the rest fold into it); PR runs still cancel.
