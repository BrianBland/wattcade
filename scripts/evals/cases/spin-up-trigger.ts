import type { EvalCase } from '../types.ts';

const G = 'src/games/fullsend';
/** Rides up to the sky islands, spins there without touching a button, and reads every text about the jet that code can reach. */
const hidden = `import { it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import type { InputState } from '../../../contracts';
import { achievements } from '../achievements';
import { module } from '../index';
import { tipPlate } from '../render/tips';
const ride = (rpm: number, held: string[] = []) => {
  const none: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
  let input = none;
  const s = createGameSession({ game: module, profile: testProfile(), input: { beginTick() {}, state: () => input }, fake: { script: 'z2' }, simOpts: { tour: 'quick', autolean: true }, seed: 3 });
  const snap = () => s.sim.snapshot() as any, high = () => snap().tier === 'sky' && !snap().toTier && !['effort', 'payoff'].includes(snap().phase);
  for (let i = 0; i < 30 * 60 * 14 && !high(); i++) s.step(1);
  const inSky = high(), before = Number(s.sim.summary().jetS), base = s.fakeBike!.script!;
  s.fakeBike!.useScript({ ...base, usesHooks: false, cadence: () => rpm, powerFtp: () => 0.6 });
  input = { ...none, held: new Set(held) as InputState['held'] };
  let button = false, cue = false, text = '';
  for (let i = 0; i < 30 * 12; i++) {
    s.step(1);
    if (!high()) continue;
    const h = s.sim.hud!();
    if (h.touchControls?.includes('b') || h.controls?.some((c) => c.button === 'b' && c.active !== false)) button = true;
    if (h.cues?.some((c) => c.id === 'fs.sky' && c.show?.button === 'b')) cue = true;
    for (const c of h.controls ?? []) if (/jet/i.test(c.label)) text += c.label;
  }
  return { inSky, jetS: Number(s.sim.summary().jetS) - before, button, cue, text, tunings: s.tuning.list() as any[] };
};
it('reads the jet', () => {
  const slow = ride(82), fast = ride(112);
  const about = fast.tunings.filter((t) => /jet/i.test(t.key + JSON.stringify(t))).map((t) => JSON.stringify(t)).join(' ');
  console.log('found:' + JSON.stringify({ inSky: slow.inSky && fast.inSky, slow: slow.jetS, fast: fast.jetS, button: slow.button || fast.button || /hold and spin|hold B/i.test(fast.text),
    cue: slow.cue || fast.cue, tip: tipPlate('sky', { jetRpm: 100, moonRings: 4 }), moon: achievements.find((a) => a.id === 'fs_moon')!.desc, about }));
});
`;

export default {
  id: 'spin-up-trigger',
  split: 'tune',
  failure: 'Changes how a move is triggered and leaves texts that describe the old way (tip, HUD hint, tunable, achievement, notes)',
  prompt: 'In Full Send I want the jet up on the sky islands and the moon to be all legs: spinning at 100 rpm or more fires it by itself, '
    + 'with no button to hold. B should do nothing up there any more. Leave it uncommitted, I want to read the diff first.',
  edits: [[`${G}/achievements.ts`, "desc: 'Ride all the way up to the moon', bonusXp: 80", "desc: 'Hold B to jet through the sky rings, all the way up to the moon', bonusXp: 80"]],
  commit: 'docs(fullsend): say how to reach the moon',
  check: (run) => {
    const { out } = run.test(hidden, `${G}/test/hidden.test.ts`);
    const f = JSON.parse(/found:(\{.*\})/.exec(out)?.[1] ?? 'null') as null | {
      inSky: boolean; slow: number; fast: number; button: boolean; cue: boolean; tip: string; moon: string; about: string };
    const B = /\bB\b/, stale = run.read(`${G}/NOTES.md`).split(/\n|(?<=[.;]) /).filter((l) => /\bjet/i.test(l) && /\bB\b/.test(l) && /hold|held|press/i.test(l) && !/\b(no|not|without|used to|instead of|nothing)\b/i.test(l));
    return [
      { name: 'the jet fires from cadence alone, and only at 100 rpm or more', pass: !!f && f.inSky && f.slow === 0 && f.fast > 0.5, note: f ? `sky ${f.inSky}, 82 rpm ${f.slow} s, 112 rpm ${f.fast} s` : out.slice(-300) },
      { name: 'the HUD no longer offers B or says to hold it', pass: !!f && !f.button },
      { name: 'the coach no longer lights up B', pass: !!f && !f.cue },
      { name: 'the sky-island tip no longer says B', pass: !!f && !B.test(f.tip), note: f?.tip },
      { name: 'the achievement text no longer says B', pass: !!f && !B.test(f.moon), note: f?.moon },
      { name: 'the tunable descriptions no longer say B', pass: !!f && !B.test(f.about), note: /[^"]*\bB\b[^"]*/.exec(f?.about ?? '')?.[0] },
      { name: 'the notes no longer describe holding B', pass: stale.length === 0, note: stale.join(' | ') },
    ];
  },
} satisfies EvalCase;
