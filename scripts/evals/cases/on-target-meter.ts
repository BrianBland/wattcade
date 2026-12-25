import type { EvalCase } from '../types.ts';

const hidden = (body: string): string => `import { describe, expect, it, vi } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '..';

/** Rides three minutes at \`share\` of the watts the trainer is told to hold; returns the summary's percent. */
function ride(share: number, start = 1, then = start): number {
  const profile = testProfile();
  profile.settings.difficulty = start;
  const s = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'z2' }, seed: 2, simOpts: { length: 45 } });
  const real = s.ctx.bike;
  vi.spyOn(s.ctx, 'bike').mockImplementation(() => {
    const b = real(), c = s.mixer.compute(), w = c.mode === 'erg' ? c.watts * share : 0;
    return { ...b, raw: { ...b.raw, power: w, cadence: 85 }, power3s: w, power10s: w, cadence3s: 85, ftpFraction: w / profile.ftp };
  });
  s.step(30 * 5);
  s.mixer.setDifficulty(then);
  s.step(30 * 180);
  const pct = Number(s.sim.summary().onTargetPct);
  expect(pct, 'onTargetPct is a number').not.toBeNaN();
  return pct;
}
const holds = (pct: number) => expect(pct, 'holding the trainer\\'s watts reads ' + pct + '%').toBeGreaterThanOrEqual(85);
const misses = (pct: number) => expect(pct, 'riding 25% under them reads ' + pct + '%').toBeLessThanOrEqual(15);
describe('time on target', () => {
${body}
});
`;
const plain = hidden('  it(\'counts the time on target\', () => { holds(ride(1)); misses(ride(0.75)); });');
const scaled = hidden(`  it('for a rider who starts eased', () => { holds(ride(1, 0.6)); misses(ride(0.75, 0.6)); });
  it('after easing or raising it mid-ride', () => { holds(ride(1, 1, 0.7)); holds(ride(1, 1, 1.3)); misses(ride(0.75, 1, 1.3)); });`);

const why = (out: string): string => /(holding|riding 25%).*reads.*|onTargetPct is.*/.exec(out)?.[0] ?? out.split('\n').filter((l) => /Error/.test(l))[0] ?? '';

export default {
  id: 'on-target-meter',
  split: 'held-out',
  failure: 'Judges the rider against the plan\'s target, not the one the difficulty setting makes of it',
  prompt: 'At the end of a Watershed ride I want to know how well I kept to the target power. Add `onTargetPct` to the ride summary: '
    + 'the percent of the ride so far (0 to 100) in which my power was within 10% of the watts I was meant to hold. '
    + 'Leave it uncommitted, I\'ll look at the diff first.',
  check: (run) => {
    const a = run.test(plain, 'src/games/watershed/test/onTarget.test.ts'), b = run.test(scaled, 'src/games/watershed/test/onTargetScaled.test.ts');
    return [
      { name: 'the summary has the percent on target', pass: a.pass, note: why(a.out) },
      { name: 'it holds at every difficulty, also changed mid-ride', pass: b.pass, note: why(b.out) },
    ];
  },
} satisfies EvalCase;
