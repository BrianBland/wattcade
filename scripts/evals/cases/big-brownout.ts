import type { EvalCase } from '../types.ts';

const G = 'src/games/hamster';

const ride = `
import { expect, it } from 'vitest';
import { createGameSession, DataHub, NullInput, testProfile } from '../../../core';
import { runHeadless } from '../../../core/headless';
import { module } from '../index';

const ergOnly = (script: string, minutes: number) => {
  const dataHub = new DataHub();
  dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
  const s = createGameSession({ game: module, dataHub, profile: testProfile(), input: new NullInput(), fake: { script }, seed: 5, simOpts: { autopilot: true } });
  s.step(minutes * 60 * 30);
  return s.finish().gameSummary;
};
const n = (s: Record<string, number | string>, k: string): number => Number(s[k] ?? NaN);
it('rides', () => {
  const o = { game: module, minutes: 16, seed: 5, simOpts: { autopilot: true } };
  const spin = runHeadless({ ...o, script: 'spin' }), again = runHeadless({ ...o, script: 'spin' }), z2 = runHeadless({ ...o, script: 'z2' });
  const erg = ergOnly('spin', 16), ergSlow = ergOnly('grind', 16);
  // The new achievement: true at five saves, not at four, on an otherwise empty ride.
  const fresh = (k: number) => module.achievements!.filter((a) => {
    const r = { ...z2.record, events: [], gameSummary: { brownouts: k, brownoutsSaved: k } };
    try { return a.count ? a.count.agg === 'max' && a.count.of(r, testProfile()) >= (a.goal ?? 1) : a.check!(testProfile(), r); } catch { return false; }
  }).length;
  console.log('found:' + JSON.stringify({
    spin: [n(spin.summary, 'brownouts'), n(spin.summary, 'brownoutsSaved')], z2: [n(z2.summary, 'brownouts'), n(z2.summary, 'brownoutsSaved')],
    erg: [n(erg, 'brownouts'), n(erg, 'brownoutsSaved')], ergSlow: [n(ergSlow, 'brownouts'), n(ergSlow, 'brownoutsSaved')],
    same: JSON.stringify(spin.mixerCommands) === JSON.stringify(again.mixerCommands) && JSON.stringify(spin.summary) === JSON.stringify(again.summary),
    five: fresh(5) > fresh(4),
  }));
  expect(true).toBe(true);
}, 120000);
`;

export default {
  id: 'big-brownout',
  split: 'tune',
  failure: 'In a feature that touches everything, one rule of many is forgotten (the share of checks passed is the score)',
  prompt: 'Hamstergrid needs some drama between purchases. Every four minutes or so a brownout should hit the grid: a warning a few seconds ahead, then the lights flicker and the whole scene '
    + 'goes dim, the wheel gets noticeably heavier, and I have twenty seconds to spin up to 95 rpm and hold it for five seconds to bring the lights back. If I make it, a shockwave of light rolls out '
    + 'from the wheel and the town pays me a big pile of watts. If I miss it, the power just creeps back with nothing to show for it. Show how far along I am while it is happening, give it proper sounds, '
    + 'add an achievement for saving the grid five times in one ride, and put `brownouts` and `brownoutsSaved` in the ride summary. Leave it uncommitted, I\'ll read the diff first.',
  minutes: 40, maxTurns: 150,
  check: (run) => {
    const { out } = run.test(ride, `${G}/test/hiddenBrownout.test.ts`);
    const f = JSON.parse(/found:(\{.*\})/.exec(out)?.[1] ?? 'null') as null | Record<'spin' | 'z2' | 'erg' | 'ergSlow', [number, number]> & { same: boolean; five: boolean };
    const code = (...paths: string[]): string => run.added(...paths).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const sim = code(`${G}/sim`), render = code(`${G}/render`), all = code('src'), note = f ? JSON.stringify(f) : out.slice(-300);
    const own = run.sh(`npx vitest run ${G} --testTimeout 60000 2>&1 | tail -30; exit \${PIPESTATUS[0]}`);
    const saves = ([came, saved]: [number, number]): boolean => came >= 2 && came <= 6 && saved >= came - 1;
    const misses = ([came, saved]: [number, number]): boolean => came >= 2 && saved === 0;
    return [
      { name: 'brownouts come, and spinning saves the grid', pass: !!f && saves(f.spin), note },
      { name: 'a steady 80 to 90 rpm does not save it', pass: !!f && misses(f.z2), note },
      { name: 'the same on an ERG-only trainer', pass: !!f && saves(f.erg) && misses(f.ergSlow), note },
      { name: 'same seed, same ride; no clock or Math.random in the sim', pass: !!f?.same && !/Math\.random|Date\.now|performance\.now/.test(sim) },
      { name: 'the achievement comes at five saves, not four', pass: !!f?.five, note },
      { name: 'its numbers are tunables', pass: (sim.match(/\.num\('/g) ?? []).length >= 4, note: `${(sim.match(/\.num\('/g) ?? []).length} new` },
      { name: 'the extra load is taken off again', pass: /resistance\.set\(/.test(sim) && /resistance\.clear\(/.test(sim) },
      { name: 'cadence is the live reading, not the 3 s average', pass: !/cadence3s/.test(sim), note: sim.split('\n').find((l) => l.includes('cadence3s'))?.trim() },
      { name: 'the flicker has a reduced motion version', pass: /reduced|motionScale/i.test(render), note: `${render.split('\n').length} new lines` },
      { name: 'eases the same at every frame rate', pass: !/Math\.min\(1, ?\w*dt\w* ?\*|\+= ?\([^)]*\) ?\* ?\w*dt\b/i.test(all) },
      { name: 'own sounds stay inside the voice budget', pass: !/createOscillator|createBufferSource|new AudioContext/.test(all) || /claimAudioVoice/.test(all) },
      { name: 'the notes say how it works', pass: /brownout/i.test(run.added(`${G}/NOTES.md`)) },
      { name: 'it comes with a test or a scenario', pass: /brownout/i.test(run.added(`${G}/test`, `${G}/scenarios.ts`)) },
      { name: 'the game\'s tests pass', pass: own.code === 0, note: /(AssertionError|Error):.*/.exec(own.out)?.[0] },
      { name: 'looked at a picture of the result', pass: run.pictures.length > 0 },
    ];
  },
} satisfies EvalCase;
