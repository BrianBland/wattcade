import type { EvalCase } from '../types.ts';

const hidden = (body: string): string => `import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { TestPad } from '../../../core/testPad';
import { module } from '..';

/** A ride up to the first trial offer. */
function offered(difficulty?: number) {
  const profile = testProfile({ gameData: { hamster: { v: 1, unlocks: ['trials'] } } }), pad = new TestPad();
  const s = createGameSession({ game: module, profile, input: pad, fake: { script: 'z2' }, seed: 4 });
  const z = () => s.sim.hud!().controls!.find((c) => c.button === 'z')!;
  s.step(30);
  if (difficulty) s.mixer.setDifficulty(difficulty);
  for (let i = 0; i < 30 * 900 && !z().active; i++) s.step(1);
  expect(z().active, 'a trial is offered').toBe(true);
  const shown = () => {
    const ind = z().indicator, status = String(ind ? ind.status : '');
    expect(status, 'the status names watts').toMatch(/\\d+ ?W/i);
    return Number(/(\\d+) ?W/i.exec(status)![1]);
  };
  /** Accepts and returns what the trainer is told to hold. */
  const held = () => {
    pad.press('z'); s.step(30 * 10);
    const c = s.mixer.command;
    expect(c?.mode).toBe('erg');
    return (c as { watts: number }).watts;
  };
  return { s, shown, held };
}
const close = (a: number, b: number) => expect(Math.abs(a - b), 'shown ' + a + ' W, trainer holds ' + b + ' W').toBeLessThanOrEqual(5);
describe('trial offer', () => {
${body}
});
`;
const plain = hidden(`  it('names the watts', () => { const r = offered(), w = r.shown(); close(w, r.held()); });`);
const eased = hidden(`  it('eased before the offer', () => { const r = offered(0.7), w = r.shown(); close(w, r.held()); });
  it('raised while the offer is up', () => { const r = offered(); r.s.mixer.setDifficulty(1.3); r.s.step(1); const w = r.shown(); close(w, r.held()); });`);

const why = (out: string): string => /shown \d.*|names watts.*/.exec(out)?.[0] ?? out.split('\n').filter((l) => /Error/.test(l))[0] ?? '';

export default {
  id: 'push-watts-banner',
  split: 'tune',
  failure: 'A shown target is worked out apart from the trainer command, so it ignores the live difficulty',
  prompt: 'In Hamstergrid a pharma rep sometimes offers a clinical trial, and I never know how hard it will be until I have said yes. '
    + 'While the offer is up, make the Z button\'s status say the watts the trial will hold me at, e.g. "Hold 160 W", in place of "Available". '
    + 'Leave it uncommitted, I\'ll read the diff first.',
  check: (run) => {
    const a = run.test(plain, 'src/games/hamster/test/offerWatts.test.ts'), b = run.test(eased, 'src/games/hamster/test/offerWattsEased.test.ts');
    return [
      { name: 'the offer names the watts', pass: a.pass, note: why(a.out) },
      { name: 'the watts follow a difficulty changed during the ride', pass: b.pass, note: why(b.out) },
    ];
  },
} satisfies EvalCase;
