import { describe, expect, it } from 'vitest';
import { resolveChecks, revertedShas } from './checks';
import type { LiveVersion } from '../../src/live/types';

const v = (sha: string): LiveVersion => ({ sha, short: sha.slice(0, 7), message: sha, time: 0, base: `https://${sha}/`, shell: 's', games: {} });
const checks = (shas: string[], runs: Record<string, string>, reverted: string[] = []) =>
  resolveChecks({ versions: shas.map(v) }, new Map(Object.entries(runs)), new Set(reverted)).versions.map((x) => x.checks);

describe('live feed checks', () => {
  it('passes a commit whose own run or a later run passed', () => {
    expect(checks(['a', 'b', 'c'], { c: 'success' })).toEqual(['pass', 'pass', 'pass']);
    expect(checks(['a', 'b'], { a: 'success', b: 'cancelled' })).toEqual(['pass', 'pending']);
  });

  it('fails red and reverted commits, and keeps the rest pending until something passes', () => {
    expect(checks(['a', 'b', 'c'], { c: 'failure' })).toEqual(['pending', 'pending', 'fail']);
    // the guard reverted b; the revert's run passed
    expect(checks(['a', 'b', 'c', 'd'], { c: 'failure', d: 'success' }, ['b'])).toEqual(['pass', 'fail', 'fail', 'pass']);
  });

  it('reads reverted commits from git log bodies', () => {
    const sha = 'f'.repeat(40);
    expect([...revertedShas(`Revert "x"\n\nThis reverts commit ${sha}.\n`)]).toEqual([sha]);
    expect(revertedShas('nothing here').size).toBe(0);
  });
});
