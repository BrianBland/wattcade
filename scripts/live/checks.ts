// Mark each version in a live feed with how CI on main went for it (LiveVersion.checks), so the app never offers a
// version that failed. Run by live.yml after manifest.ts, on every publish and after every CI run on main.
//   pnpm tsx scripts/live/checks.ts dist/live/feed.json
// Env: GITHUB_REPOSITORY, GH_TOKEN (actions: read). Without them it leaves the feed alone.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import type { Checks, LiveFeed } from '../../src/live/types';

/** CI conclusion per commit on main: 'success' | 'failure' | anything else (cancelled, skipped, still running). */
export type CiRuns = Map<string, string>;

/**
 * pass: CI passed on this commit, or on a later main commit that contains it (a run cancelled by a newer push is
 * covered by the batch's run). fail: CI failed on it, or main-guard reverted it. pending: nothing known yet.
 */
export function resolveChecks(feed: LiveFeed, runs: CiRuns, reverted: Set<string>): LiveFeed {
  let laterPassed = false;
  const out: Checks[] = [];
  for (let i = feed.versions.length - 1; i >= 0; i--) {
    const { sha } = feed.versions[i];
    const ci = runs.get(sha);
    let c: Checks;
    if (reverted.has(sha) || ci === 'failure') c = 'fail';
    else if (ci === 'success' || laterPassed) c = 'pass';
    else c = 'pending';
    if (ci === 'success') laterPassed = true;
    out[i] = c;
  }
  return { versions: feed.versions.map((v, i) => ({ ...v, checks: out[i] })) };
}

/** Commits named by "This reverts commit <sha>." in recent history. */
export function revertedShas(log: string): Set<string> {
  return new Set([...log.matchAll(/This reverts commit ([0-9a-f]{40})/g)].map((m) => m[1]));
}

async function ciRuns(repo: string, token: string): Promise<CiRuns> {
  const runs: CiRuns = new Map();
  for (let page = 1; page <= 2; page++) {
    const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/ci.yml/runs?branch=main&per_page=100&page=${page}`,
      { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const body = await r.json() as { workflow_runs: Array<{ head_sha: string; event: string; status: string; conclusion: string | null }> };
    // newest first: keep each commit's latest completed run (a re-run that passed wins over the failure before it)
    for (const w of body.workflow_runs) {
      if (w.event === 'pull_request' || w.status !== 'completed' || runs.has(w.head_sha)) continue;
      if (w.conclusion === 'success' || w.conclusion === 'failure') runs.set(w.head_sha, w.conclusion);
    }
    if (body.workflow_runs.length < 100) break;
  }
  return runs;
}

async function main() {
  const path = process.argv[2] ?? 'dist/live/feed.json';
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GH_TOKEN;
  if (!repo || !token) { console.warn('live checks: no GITHUB_REPOSITORY/GH_TOKEN, feed left as is'); return; }
  const feed = JSON.parse(readFileSync(path, 'utf8')) as LiveFeed;
  let log = '';
  try { log = execFileSync('git', ['log', '-n', '300', '--format=%B', 'HEAD'], { encoding: 'utf8' }); } catch { /* shallow or no git: CI results only */ }
  const next = resolveChecks(feed, await ciRuns(repo, token), revertedShas(log));
  writeFileSync(path, JSON.stringify(next));
  const n = (c: Checks) => next.versions.filter((v) => v.checks === c).length;
  console.log(`live checks: ${n('pass')} pass, ${n('fail')} fail, ${n('pending')} pending`);
}

if (process.argv[1]?.endsWith('checks.ts')) main().catch((e) => { console.warn(`live checks: ${e instanceof Error ? e.message : e} (feed left as is)`); });
