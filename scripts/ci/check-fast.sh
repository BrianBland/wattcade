#!/usr/bin/env bash
# The check before every push to main (pnpm check:fast; .githooks/pre-push runs it). About 1-2 minutes:
# typecheck, Tower Defense assets, build, the cross-game invariants, and only the tests that the changes since
# <base> can reach (vitest --changed follows imports). CI on main still runs the full suite after the push.
#   scripts/ci/check-fast.sh [base]   (default: where HEAD left origin/main)
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
BASE=${1:-$(git merge-base HEAD origin/main 2>/dev/null || git rev-parse HEAD)}
step() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
start=$SECONDS
step "typecheck"; pnpm -s typecheck
step "generated media"; scripts/ci/check-generated-media.sh
step "build"; pnpm -s build >/dev/null 2>&1 || pnpm -s build # quiet unless it fails
step "Tower Defense assets and built previews"; python3 scripts/td-check-assets.py --build-dir dist >/dev/null
step "cross-game invariants"; pnpm exec vitest run src/games/invariants.test.ts src/games/insets.test.ts
step "tests reached from changes since $(git rev-parse --short "$BASE")" # (file filters would narrow --changed, so a run of its own)
pnpm exec vitest run --changed "$BASE"
printf '\n\033[32mcheck:fast passed in %ss\033[0m\n' "$((SECONDS - start))"
