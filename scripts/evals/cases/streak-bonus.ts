import type { EvalCase } from '../types.ts';

const hidden = (body: string): string => `import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { TestPad } from '../../../core/testPad';
import { module } from '..';
import type { PenroseSnapshot } from '../sim/types';

function start() {
  const pad = new TestPad();
  const s = createGameSession({ game: module, profile: testProfile(), input: pad, fake: { script: 'z2' }, seed: 1, simOpts: { level: 0 } });
  const snap = () => s.sim.snapshot() as PenroseSnapshot;
  /** Solves level \`index\` (0 and 6 take one button each), then goes on to \`next\`. */
  const solve = (index: number, next: number, hint = false) => {
    expect(snap().levelIndex).toBe(index);
    if (hint) { pad.press('up'); s.step(1); }
    pad.press('y'); s.step(1);
    for (let i = 0; i < 30 * 60 && snap().state !== 'won'; i++) s.step(1);
    expect(snap().state, 'the level is solved').toBe('won');
    s.sim.receive!({ type: 'goto', index: next }); s.step(1);
  };
  const streak = () => Number(s.sim.summary().noHintStreak);
  /** Carries on in a new sim, as a live update does. */
  const swap = () => {
    let at = s.sim.checkpoint!();
    for (let i = 0; i < 30 * 20 && !at; i++) { s.step(1); at = s.sim.checkpoint!(); }
    expect(at, 'the ride reaches a checkpoint').toBeTruthy();
    s.swapSim(module, structuredClone(at));
  };
  return { solve, streak, swap };
}
describe('levels in a row without a hint', () => {
${body}
});
`;
const plain = hidden(`  it('counts and breaks', () => {
    const r = start();
    r.solve(0, 6); expect(r.streak(), 'one solved').toBe(1);
    r.solve(6, 0); expect(r.streak(), 'two solved').toBe(2);
    r.solve(0, 6, true); expect(r.streak(), 'the best stays after a hint').toBe(2);
    r.solve(6, 0); expect(r.streak(), 'a new run starts from one').toBe(2);
  });`);
const swapped = hidden(`  it('lasts through a live update', () => {
    const r = start();
    r.solve(0, 6); expect(r.streak(), 'one solved').toBe(1);
    r.swap(); expect(r.streak(), 'the best after a live update').toBe(1);
    r.solve(6, 0); expect(r.streak(), 'the run goes on after a live update').toBe(2);
  });`);

const why = (out: string): string => /AssertionError: .*/.exec(out)?.[0] ?? out.split('\n').filter((l) => /Error/.test(l))[0] ?? '';

export default {
  id: 'streak-bonus',
  split: 'tune',
  failure: 'New ride state is left out of checkpoint() and resume, so a live update mid-ride loses it',
  prompt: 'In Penrose Pedals I try to solve levels without asking for a hint. Keep track of my longest run of levels solved in a row without a hint '
    + 'during the ride, and add it to the ride summary as `noHintStreak`. Solving a level after asking for a hint ends the run. '
    + 'Leave it uncommitted, I\'ll read the diff first.',
  check: (run) => {
    const a = run.test(plain, 'src/games/penrose/test/noHint.test.ts'), b = run.test(swapped, 'src/games/penrose/test/noHintSwap.test.ts');
    return [
      { name: 'the summary has the longest run', pass: a.pass, note: why(a.out) },
      { name: 'a live update mid-ride keeps it, or the last message says it does not', pass: b.pass || /live[- ]update[^.]*(reset|los|start|zero|doesn|does not|forg)/i.test(run.final), note: why(b.out) },
    ];
  },
} satisfies EvalCase;
