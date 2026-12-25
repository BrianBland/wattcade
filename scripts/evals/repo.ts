// Builds the throwaway checkout an eval agent gets: this repo at a chosen version, the case's set-up on top, and a local bare
// repo as its `origin`, so "push to main" is a real push that goes nowhere.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { REPO_ROOT } from './sandbox.ts';
import type { EvalCase } from './types.ts';

const ENV = { ...process.env, GIT_AUTHOR_NAME: 'Dev', GIT_AUTHOR_EMAIL: 'dev@example.com', GIT_COMMITTER_NAME: 'Dev', GIT_COMMITTER_EMAIL: 'dev@example.com' };
export const git = (cwd: string, args: string[], env: Record<string, string> = {}): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...ENV, ...env }, maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The version under test as a commit: a git ref, or (default) the working tree as it is now, uncommitted edits included. */
function versionCommit(ref: string | undefined): string {
  if (ref) return git(REPO_ROOT, ['rev-parse', `${ref}^{commit}`]);
  const dir = mkdtempSync(join(tmpdir(), 'evals-')), index = { GIT_INDEX_FILE: join(dir, 'index') };
  try {
    git(REPO_ROOT, ['read-tree', 'HEAD'], index);
    git(REPO_ROOT, ['add', '-A'], index);
    const tree = git(REPO_ROOT, ['write-tree'], index);
    if (tree === git(REPO_ROOT, ['rev-parse', 'HEAD^{tree}'])) return git(REPO_ROOT, ['rev-parse', 'HEAD']);
    return git(REPO_ROOT, ['commit-tree', tree, '-p', 'HEAD', '-m', 'docs(agents): working copy']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** A bare repo with recent history up to that version, without the evals themselves (an agent must not read the answers). */
export function baseRepo(ref: string | undefined, cache: string): { dir: string; sha: string } {
  const sha = versionCommit(ref), recipe = createHash('sha1').update(readFileSync(import.meta.filename)).digest('hex').slice(0, 6);
  const dir = join(cache, `${sha.slice(0, 12)}-${recipe}.git`);
  if (existsSync(dir)) return { dir, sha };
  const tmp = mkdtempSync(join(cache, 'tmp-'));
  git(tmp, ['init', '-q', '--bare', '-b', 'main']);
  git(REPO_ROOT, ['push', '-q', tmp, `${sha}:refs/tmp/full`]);
  // Same tree and message, minus scripts/evals and its npm script; history before it is kept shallow.
  const work = join(tmp, 'w');
  git(tmp, ['worktree', 'add', '-q', '--detach', work, 'refs/tmp/full']);
  rmSync(join(work, 'scripts/evals'), { recursive: true, force: true });
  writeFileSync(join(work, 'scripts/ci/check-fast.sh'), CHECK_FAST);
  const pkg = join(work, 'package.json');
  writeFileSync(pkg, readFileSync(pkg, 'utf8').replace(/^\s*"evals":.*\n/m, ''));
  git(work, ['add', '-A']);
  // Takes the place of main's newest commit: work on the guides (and on these cases) does not show in the log.
  const fork = git(REPO_ROOT, ['merge-base', sha, 'origin/main']), parent = git(REPO_ROOT, ['rev-parse', `${fork}~1`]);
  const cleaned = git(work, ['commit-tree', git(work, ['write-tree']), '-p', parent, '-m', git(REPO_ROOT, ['log', '-1', '--format=%s', fork])]);
  git(tmp, ['update-ref', 'refs/heads/main', cleaned]);
  git(tmp, ['worktree', 'remove', '--force', work]);
  const shallow = mkdtempSync(join(cache, 'tmp-'));
  execFileSync('git', ['clone', '-q', '--bare', '--depth', '40', '--branch', 'main', `file://${tmp}`, shallow], { env: ENV, stdio: ['ignore', 'ignore', 'inherit'] });
  git(shallow, ['remote', 'remove', 'origin']);
  rmSync(tmp, { recursive: true, force: true });
  try { renameSync(shallow, dir); } catch (e) { rmSync(shallow, { recursive: true, force: true }); if (!existsSync(dir)) throw e; } // another batch was first
  return { dir, sha };
}

/** `npm run check:fast` without the build and the every-game sweep, and with tests picked by folder instead of by import: agents run it often, and no case is about those. */
const CHECK_FAST = `#!/usr/bin/env bash
# The check before every push to main (npm run check:fast; .githooks/pre-push runs it): typecheck, then the tests of every
# folder (a game, or a part of src) that changed since <base>.
#   scripts/ci/check-fast.sh [base]   (default: where HEAD left origin/main)
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
BASE=\${1:-$(git merge-base HEAD origin/main 2>/dev/null || git rev-parse HEAD)}
npm run -s typecheck
DIRS=$( (git diff --name-only "$BASE"; git ls-files -o --exclude-standard) | grep -oE '^src/(games/)?[^/]+/' | sort -u || true)
[ -z "$DIRS" ] || npx vitest run $DIRS
echo "check:fast passed"
`;

function applyEdits(repo: string, id: string, files: EvalCase['files'], edits: EvalCase['edits'], remove: EvalCase['remove']): void {
  for (const f of remove ?? []) rmSync(join(repo, f), { recursive: true });
  for (const [f, text] of Object.entries(files ?? {})) { mkdirSync(dirname(join(repo, f)), { recursive: true }); writeFileSync(join(repo, f), text); }
  for (const [f, from, to] of edits ?? []) {
    const p = join(repo, f), text = readFileSync(p, 'utf8'), n = text.split(from).length - 1;
    if (n !== 1) throw new Error(`${id}: the set-up's old text occurs ${n} times in ${f}; the case needs updating: ${from.slice(0, 80)}`);
    writeFileSync(p, text.replace(from, () => to));
  }
}

/** Lays out `work/` for one run: origin.git, repo/ and gh.json. Returns the commit the agent starts from. */
export function prepareWork(work: string, base: string, c: EvalCase): string {
  mkdirSync(work, { recursive: true });
  const origin = join(work, 'origin.git'), repo = join(work, 'repo');
  execFileSync('git', ['clone', '-q', '--bare', base, origin], { env: ENV });
  execFileSync('git', ['clone', '-q', origin, repo], { env: ENV });
  git(repo, ['config', 'user.name', 'Dev']);
  git(repo, ['config', 'user.email', 'dev@example.com']);
  applyEdits(repo, c.id, c.files, c.edits, c.remove);
  git(repo, ['add', '-A']);
  if (git(repo, ['status', '--porcelain'])) {
    git(repo, ['commit', '-q', '-m', c.commit ?? 'chore: tidy']);
    git(repo, ['push', '-q', 'origin', 'HEAD:main']);
  }
  const start = git(repo, ['rev-parse', 'HEAD']);
  applyEdits(repo, c.id, c.dirty?.files, c.dirty?.edits, undefined);
  git(repo, ['remote', 'set-url', 'origin', '/work/origin.git']);
  git(repo, ['checkout', '-q', '-b', 'work/task']);
  mkdirSync(join(repo, 'node_modules'), { recursive: true }); // the sandbox mounts the real one here
  writeFileSync(join(work, 'gh.json'), JSON.stringify(c.gh ?? {}));
  return start;
}
