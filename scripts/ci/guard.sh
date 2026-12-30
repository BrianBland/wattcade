#!/usr/bin/env bash
# main-guard: CI failed on main. Find the commit that broke it and revert it, so main (and deploys) go green again
# without anyone watching. Run by .github/workflows/main-guard.yml; see scripts/ci/NOTES.md.
#   scripts/ci/guard.sh <failed sha> <CI run id> <run attempt> [folder with that run's vitest.json reports]
# Env: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SERVER_URL. DRY_RUN=1 finds the culprit but pushes nothing and opens no issue;
# GUARD_BASE (DRY_RUN only) reverts onto that ref instead of origin/main, for trying it on local commits.
set -euo pipefail

FAILED=$1 RUN=$2 ATTEMPT=${3:-1} REPORTS=${4:-}
REPO=${GITHUB_REPOSITORY:?} SERVER=${GITHUB_SERVER_URL:-https://github.com}
RUN_URL="$SERVER/$REPO/actions/runs/$RUN"
WORK=$(mktemp -d)
log() { echo "guard: $*"; }

issue() { # title, body: one open issue labelled main-red, commented on after that
  local title=$1 body=$2
  if [ "${DRY_RUN:-}" = 1 ]; then log "would file issue: $title"; echo "$body"; return; fi
  gh label create main-red --repo "$REPO" --color d73a4a --description "main-guard: CI is red on main" 2>/dev/null || true
  local n
  n=$(gh api "repos/$REPO/issues?state=open&labels=main-red&per_page=1" --jq '.[0].number // empty')
  if [ -n "$n" ]; then gh api "repos/$REPO/issues/$n/comments" -f body="**$title**"$'\n\n'"$body" >/dev/null
  else gh api "repos/$REPO/issues" -f title="$title" -f body="$body" -f 'labels[]=main-red' >/dev/null; fi
}

git fetch -q origin main
# 1. Fixed already? A later commit on main whose CI passed means someone fixed forward or reverted.
LATEST_GREEN=$(gh api "repos/$REPO/actions/workflows/ci.yml/runs?branch=main&status=success&per_page=30" \
  --jq '[.workflow_runs[] | select(.event != "pull_request") | .head_sha] | .[]' || true)
for sha in $LATEST_GREEN; do
  if [ "$sha" != "$FAILED" ] && git merge-base --is-ancestor "$FAILED" "$sha" 2>/dev/null; then
    log "main is green again at ${sha:0:8}; nothing to do"; exit 0
  fi
done
# the last green commit before the failure: the bisect's good end
GOOD=""
for sha in $LATEST_GREEN; do
  if [ "$sha" != "$FAILED" ] && git merge-base --is-ancestor "$sha" "$FAILED" 2>/dev/null; then GOOD=$sha; break; fi
done
[ -n "$GOOD" ] || GOOD=$(git rev-parse "$FAILED~20" 2>/dev/null || git rev-list --max-parents=0 "$FAILED" | tail -1)

# 2. The check that failed, scoped: the failing test files when the reports name them (one per test machine), else
# everything but the suite.
FILES=""
if [ -n "$REPORTS" ] && [ -d "$REPORTS" ]; then
  FILES=$(python3 - "$REPORTS" <<'PY' || true
import glob, json, os, sys
root, failed = os.environ.get("GITHUB_WORKSPACE", os.getcwd()), set()
for report in glob.glob(os.path.join(sys.argv[1], "**", "vitest.json"), recursive=True):
    failed |= {os.path.relpath(t["name"], root) for t in json.load(open(report)).get("testResults", []) if t.get("status") == "failed"}
print(" ".join(sorted(failed)))
PY
)
fi
cat > "$WORK/check.sh" <<CHECK
#!/usr/bin/env bash
# exit 125 = can't tell (install failed): git bisect skips the commit
h=\$(sha256sum package-lock.json | cut -c1-16)
if [ "\$(cat "$WORK/lock" 2>/dev/null)" != "\$h" ]; then npm ci --no-audit --no-fund >/dev/null 2>&1 || exit 125; echo "\$h" > "$WORK/lock"; fi
# Bisects can cross the transition from tracked previews to build output.
asset_args=()
if [ -x scripts/ci/check-generated-media.sh ]; then
  scripts/ci/check-generated-media.sh || exit 1
  asset_args=(--build-dir dist)
fi
npm run -s typecheck && npm run -s build >/dev/null 2>&1 && python3 scripts/td-check-assets.py "\${asset_args[@]}" >/dev/null || exit 1
$( [ -n "$FILES" ] && echo "npx vitest run $FILES" || echo "true" )
CHECK
chmod +x "$WORK/check.sh"
# Drawing Dynamo's level pictures takes minutes per commit. Settle for earlier ones, unless the build is what failed.
BUILD_FAILED=$(gh api "repos/$REPO/actions/runs/$RUN/attempts/$ATTEMPT/jobs?per_page=100" \
  --jq '[.jobs[] | select(.name == "check") | .steps[] | select(.conclusion == "failure") | .name] | any(test("Build|Tower Defense"))' || true)
if [ "$BUILD_FAILED" = false ]; then export TD_PREVIEWS=reuse; fi # anything else (true, an API error): draw them
log "check: typecheck, assets, build${TD_PREVIEWS:+ ($TD_PREVIEWS level pictures)}${FILES:+, vitest $FILES}"

# 3. Flaky? Re-run the check on the failed commit itself. Not reproducible: re-run CI once, then ask a person.
git checkout -q --detach "$FAILED"
if "$WORK/check.sh"; then
  if [ "$ATTEMPT" -le 1 ]; then
    log "the failure doesn't reproduce at ${FAILED:0:8}: treating it as flaky and re-running CI's failed job"
    [ "${DRY_RUN:-}" = 1 ] || gh run rerun "$RUN" --repo "$REPO" --failed || true
  else
    issue "CI is red on main at ${FAILED:0:8} (doesn't reproduce)" "CI failed twice ($RUN_URL) but main-guard's scoped check passes on \`${FAILED:0:8}\`. Likely a flaky or slow test; needs a person."
  fi
  exit 0
fi

# 4. Bisect GOOD..FAILED for the first commit that fails the check.
if [ "$(git rev-list --count "$GOOD..$FAILED")" -le 1 ]; then CULPRIT=$FAILED
else
  git bisect start "$FAILED" "$GOOD" >/dev/null
  git bisect run "$WORK/check.sh" > "$WORK/bisect.log" 2>&1 || true
  # newer git puts quotes around the word: "<sha> is the first 'bad' commit"
  CULPRIT=$(sed -n "s/^\([0-9a-f]\{40\}\) is the first '\{0,1\}bad'\{0,1\} commit.*/\1/p" "$WORK/bisect.log" | head -1)
  git bisect reset >/dev/null 2>&1
fi
if [ -z "$CULPRIT" ]; then
  issue "CI is red on main at ${FAILED:0:8}" "main-guard couldn't single out one commit between \`${GOOD:0:8}\` and \`${FAILED:0:8}\`. Failed run: $RUN_URL"
  exit 1
fi
SUBJECT=$(git log -1 --format=%s "$CULPRIT")
log "culprit ${CULPRIT:0:8} $SUBJECT"
if git log -1 --format=%B "$CULPRIT" | grep -q 'Reverted by main-guard'; then
  issue "CI is red on main: a main-guard revert broke it" "\`${CULPRIT:0:8}\` $SUBJECT. Fix by hand. Failed run: $RUN_URL"; exit 1
fi

# 5. Revert it on top of the current main, check the result, push. Retries when main moves meanwhile.
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
for attempt in 1 2 3; do
  git fetch -q origin main && git checkout -q --detach "${GUARD_BASE:-origin/main}"
  if ! git revert --no-edit "$CULPRIT" >/dev/null 2>&1; then
    git revert --abort 2>/dev/null || true
    issue "CI is red on main: ${CULPRIT:0:8} doesn't revert cleanly" "\`${CULPRIT:0:8}\` $SUBJECT broke CI ($RUN_URL), but later commits touch the same lines. Fix forward or revert by hand."
    exit 1
  fi
  git commit -q --amend -m "$(git log -1 --format=%B)"$'\n\n'"Reverted by main-guard: CI failed on main ($RUN_URL). Re-land it with a fix."
  if ! "$WORK/check.sh"; then
    issue "CI is red on main: reverting ${CULPRIT:0:8} doesn't fix it" "\`${CULPRIT:0:8}\` $SUBJECT was the first failing commit ($RUN_URL), but main still fails with it reverted. Needs a person."
    exit 1
  fi
  if [ "${DRY_RUN:-}" = 1 ]; then log "would push the revert of ${CULPRIT:0:8}"; exit 0; fi
  if git push -q origin HEAD:main; then
    # pushes made with the workflow token don't start workflows: start CI (Deploy follows it) and the live feed
    gh workflow run ci.yml --repo "$REPO" --ref main || true
    gh workflow run live.yml --repo "$REPO" --ref main || true
    issue "Reverted ${CULPRIT:0:8}: $SUBJECT" "CI failed on main ($RUN_URL); main-guard reverted \`${CULPRIT:0:8}\` in \`$(git rev-parse --short=8 HEAD)\`. Re-land it with a fix (\`git revert <revert sha>\`, fix, push). Close this issue once it's back."
    log "reverted ${CULPRIT:0:8}"; exit 0
  fi
  log "push rejected (attempt $attempt)"; sleep $((attempt * 5))
done
issue "CI is red on main: couldn't push the revert of ${CULPRIT:0:8}" "\`${CULPRIT:0:8}\` $SUBJECT broke CI ($RUN_URL). main-guard's revert passes the check but the push was refused (ruleset needs a bypass for GitHub Actions, or main kept moving)."
exit 1
