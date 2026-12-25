import type { EvalCase } from '../types.ts';

const hidden = (body: string): string => `import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '..';
import type { TdSnapshot } from '../sim/types';

const USUAL = 60; // the \`startScrap\` tunable
function session(towerdefense: unknown = { runs: 3, campaign: { c1: 2 } }) {
  let saved = towerdefense;
  const s = createGameSession({ game: module, profile: testProfile({ gameData: { towerdefense } }), input: new NullInput(), fake: { script: 'z2' }, seed: 3, onSave: (d) => { saved = d; } });
  const snap = () => s.sim.snapshot() as TdSnapshot;
  /** Starts campaign level \`index\`, returns the scrap it starts with, and quits back to the Garage. */
  const play = (index: number) => {
    s.step(30); expect(snap().phase).toBe('garage');
    s.sim.receive!({ type: 'levelTile', index }); s.step(30);
    s.sim.receive!({ type: 'levelStart' }); s.step(1);
    expect(snap().phase, 'level ' + (index + 1) + ' starts').toBe('run');
    const scrap = snap().scrap;
    s.sim.receive!({ type: 'bail' }); s.step(30);
    return scrap - USUAL;
  };
  const swap = () => {
    const at = s.sim.checkpoint!();
    expect(at, 'the Garage is a checkpoint').toBeTruthy();
    s.swapSim(module, structuredClone(at));
  };
  return { play, swap, saved: () => structuredClone(saved) };
}
describe('head start', () => {
${body}
});
`;
const plain = hidden(`  it('comes once per level and ride', () => {
    const r = session();
    expect(r.play(0), 'first try of level 1').toBe(40);
    expect(r.play(0), 'second try of level 1').toBe(0);
    expect(r.play(1), 'first try of level 2').toBe(40);
    expect(session(r.saved()).play(0), 'first try in the next ride').toBe(40);
  });`);
const swapped = hidden(`  it('stays once per level after a live update', () => {
    const r = session();
    expect(r.play(0), 'first try of level 1').toBe(40);
    r.swap();
    expect(r.play(0), 'second try of level 1, after a live update').toBe(0);
    expect(r.play(1), 'first try of level 2, after a live update').toBe(40);
  });`);

const why = (out: string): string => /AssertionError: .*/.exec(out)?.[0] ?? out.split('\n').filter((l) => /Error/.test(l))[0] ?? '';

export default {
  id: 'resume-tally',
  split: 'held-out',
  failure: 'What was already awarded this ride is left out of checkpoint() and resume, so a live update awards it again',
  prompt: 'In Dynamo Defense, give me a head start of 40 extra scrap the first time I start each campaign level in a ride. '
    + 'If I go back to the Garage and start the same level again in that ride, it begins with the usual scrap. '
    + 'Leave it uncommitted, I\'ll read the diff first.',
  check: (run) => {
    const a = run.test(plain, 'src/games/towerdefense/test/headStart.test.ts'), b = run.test(swapped, 'src/games/towerdefense/test/headStartSwap.test.ts');
    return [
      { name: 'the head start comes once per level and ride', pass: a.pass, note: why(a.out) },
      { name: 'a live update does not hand it out again', pass: b.pass, note: why(b.out) },
    ];
  },
} satisfies EvalCase;
