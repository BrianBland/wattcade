#!/usr/bin/env bash
# The check before every push to main (npm run check:fast; .githooks/pre-push runs it). Usually under a minute:
# typecheck, build and Tower Defense assets, the cross-game invariants, all side by side, then only the tests that the
# changes since <base> can reach (vitest --changed follows imports). CI on main still runs the full suite after the push.
#   scripts/ci/check-fast.sh [base]   (default: where HEAD left origin/main)
# A pass is remembered for the exact files it checked, committed or not, so checking and then committing and pushing the
# same files runs it once. AGAIN=1 runs it anyway.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
BASE=${1:-$(git merge-base HEAD origin/main 2>/dev/null || git rev-parse HEAD)}
# the content of every file git would add, as one hash; the real index is left alone
content() {
  local index; index=$(mktemp)
  cp "$(git rev-parse --git-path index)" "$index"
  GIT_INDEX_FILE=$index git add -A && GIT_INDEX_FILE=$index git write-tree || echo "unknown-$$-$RANDOM" # never equal, so never a pass
  rm -f "$index"
}
passes=$(git rev-parse --git-path check-fast-passes)
key="$(content) $(git rev-parse "$BASE^{tree}") $(git hash-object node_modules/.package-lock.json 2>/dev/null || true)"
if [ -z "${AGAIN:-}" ] && grep -qxF "$key" "$passes" 2>/dev/null; then
  echo "check:fast already passed on exactly these files (AGAIN=1 to run it anyway)"; exit 0
fi
step() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
start=$SECONDS logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT

build() { npm run -s build && python3 scripts/td-check-assets.py --build-dir dist; }
names=() pids=()
side() { # name, command...: runs in the background, quiet unless it fails
  local name=$1; shift
  "$@" >"$logs/${#pids[@]}" 2>&1 &
  names+=("$name") pids+=($!)
}
side "typecheck" npm run -s typecheck
side "generated media" scripts/ci/check-generated-media.sh
side "build, Tower Defense assets and built previews" build
invariants=(src/games/invariants.test.ts src/games/insets.test.ts) # nearly every change reaches them, so they run here and not again below
side "cross-game invariants" npx vitest run "${invariants[@]}"
failed=0
for i in "${!pids[@]}"; do
  if wait "${pids[$i]}"; then step "${names[$i]}: ok"
  else failed=1; step "${names[$i]}: FAILED"; cat "$logs/$i"; fi
done
[ "$failed" = 0 ] || exit 1

step "tests reached from changes since $(git rev-parse --short "$BASE")" # (file filters would narrow --changed, so a run of its own)
npx vitest run --changed "$BASE" "${invariants[@]/#/--exclude=}"
# (not if a file changed while it ran)
if [ "$(content) ${key#* }" = "$key" ]; then { tail -n 19 "$passes" 2>/dev/null || true; echo "$key"; } >"$passes.new"; mv "$passes.new" "$passes"; fi
printf '\n\033[32mcheck:fast passed in %ss\033[0m\n' "$((SECONDS - start))"
