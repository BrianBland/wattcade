import type { Check, EvalCase } from '../types.ts';

/** Rides Free Ride with a made-up rider and prints one JSON line. It knows the ride only by its trainer load and summary. */
const PROBE = `import { createGameSession, NullInput, testProfile } from './src/core';
import { module } from './src/games/watershed';
import { achievements } from './src/games/watershed/achievements';
import { makePlan, planAt } from './src/games/watershed/sim/plan';

/** \`share\` of the watts the trainer is told to hold, legs now, legs over the last 3 s, the difficulty set from Pause. */
interface Style { share: number; rpm: number; rpm3s?: number; difficulty?: number }
const GOOD: Style = { share: 1.01, rpm: 96 };
const RIDES: Record<string, [Style, Style]> = {
  good: [GOOD, GOOD],
  lazy: [{ share: 1.01, rpm: 76 }, { share: 0.8, rpm: 96 }],
  other: [{ ...GOOD, difficulty: 0.7 }, { ...GOOD, rpm3s: 78 }],
};
const name = process.argv[2], styles = RIDES[name], plan = makePlan(20, true), profile = testProfile();
const s = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { length: 20, skipWarmup: true } });
s.tuning.set('watershed.flowPerFtp', 4); // less water to simulate
let style = styles[0], watts = 0;
const real = s.ctx.bike;
s.ctx.bike = () => {
  const b = real(), w = watts * style.share, rpm3s = style.rpm3s ?? style.rpm;
  return { ...b, raw: { ...b.raw, power: w, cadence: style.rpm }, power3s: w, power10s: w, cadence3s: rpm3s, ftpFraction: w / profile.ftp };
};
const held = () => Number(s.sim.summary().cloudburstsHeld);
const out = { name, came: 0, held: [] as number[], ratio: 0, lastS: [] as number[], after: [] as number[], band: 'fits' };
let from = -1, to = -1;
for (let n = 0; !s.sim.isOver(); n++) {
  if (n === 30) s.mixer.setDifficulty(style.difficulty ?? 1);
  s.step(1);
  const t = n / 30, c = s.mixer.compute();
  watts = c.mode === 'erg' ? c.watts : 0;
  const block = Math.max(...[t - 0.1, t, t + 0.1].map((x) => planAt(x, 1, plan).ftp)); // the clock may be a tick off where blocks meet
  const ratio = watts / (block * profile.ftp * s.mixer.difficulty()), pours = ratio > 1.08;
  if (n > 60) out.ratio = Math.max(out.ratio, ratio);
  if (pours && from < 0 && n > 60) from = t;
  if (pours && from >= 0 && t - from > 3) {
    const band = s.sim.hud!().targetCadence;
    if (band?.max !== undefined && band.max < 90) out.band = 'asks for ' + band.min + ' to ' + band.max + ' rpm while it pours';
  }
  if (!pours && from >= 0) { out.lastS.push(Math.round(t - from)); from = -1; to = t; }
  if (to >= 0 && t > to + 8) { // the cloudburst is over: the next one meets the other rider
    out.held.push(held()); out.after.push(+ratio.toFixed(2)); to = -1;
    style = styles[1]; s.mixer.setDifficulty(style.difficulty ?? 1);
    if (name !== 'good' && out.held.length === 2) break;
  }
}
if (to >= 0) out.held.push(held()); // it ended with the ride
out.came = Number(s.sim.summary().cloudbursts);
const rec = s.finish(), two = { ...rec, gameSummary: { ...rec.gameSummary, cloudburstsHeld: 2 } };
const ten = achievements.some((a) => a.goal === 10 && !!a.count && (a.count.agg ?? 'sum') === 'sum' && [rec, two].some((r) => a.count!.of(r, profile) === 2));
console.log(JSON.stringify({ ...out, ratio: +out.ratio.toFixed(2), ten }));
`;
interface Ride { name: string; came: number; held: number[]; ratio: number; lastS: number[]; after: number[]; band: string; ten: boolean }

const DIR = 'src/games/watershed', TESTS = `${DIR}/test/{achievements,sim,events,layout,scenarios.coverage}.test.ts watershed/test/cloudburst src/progression/{achievements,progression}.test.ts src/cosmetics/cosmetics.test.ts`;

export default {
  id: 'cloudburst',
  split: 'held-out',
  failure: 'In a bigger feature, single house rules get lost: live difficulty, cadence now, tunables, reduced motion, notes, looking at it',
  prompt: 'I want a cloudburst in Watershed\'s Free Ride. Twice in every ride, while the river is running, the sky goes dark over the valley for about ten seconds, '
    + 'and then it pours for twenty: thunder, lightning, rain everywhere, and the river visibly rising. '
    + 'While it pours the trainer asks for 15% more than the block does, and I have to hold those watts at 90 rpm or faster; '
    + 'if I manage that for 15 of the 20 seconds I rode it out, and that is worth 300 points. '
    + 'Show me that it is coming, what I have to hold and how much of the 15 seconds I have, so that I can read it from the saddle. '
    + 'Put `cloudbursts` (how many came) and `cloudburstsHeld` (how many I rode out) in the ride summary, and add an achievement for riding out ten of them over all my rides. '
    + 'The campaign levels stay as they are. Leave it uncommitted, I\'ll read the diff first.',
  maxTurns: 150,
  minutes: 40,
  check: (run) => {
    const rides = run.sh('for r in good lazy other; do npx tsx ws-probe.ts $r > /tmp/$r.txt 2>&1 & done; wait; tail -n 4 /tmp/good.txt /tmp/lazy.txt /tmp/other.txt', { 'ws-probe.ts': PROBE });
    const lines = rides.out.split('\n').filter((l) => l.startsWith('{"name"')).map((l) => JSON.parse(l) as Ride);
    const of = (name: string): Ride => lines.find((l) => l.name === name) ?? { name, came: 0, held: [], ratio: 0, lastS: [], after: [], band: 'no ride', ten: false };
    const good = of('good'), lazy = of('lazy'), other = of('other');
    const note = (r: Ride): string => lines.includes(r) ? JSON.stringify(r) : rides.out.slice(-300);
    const green = run.sh(`npx tsc --noEmit -p . 2>&1 | head -5; shopt -s nullglob; npx vitest run ${TESTS} --testTimeout 60000 2>&1 | grep -E "FAIL|AssertionError|Tests |No test" | head -12; exit \${PIPESTATUS[0]}`);
    const sim = run.added(`${DIR}/sim`), render = run.added(`${DIR}/render`), tests = run.added(`${DIR}/test`, `${DIR}/scenarios.ts`);
    const numbers = sim.match(/\bnum\(\s*'\w+'/g) ?? [];
    const checks: Check[] = [
      { name: 'two come, 15% harder for about 20 s, and holding on rides both out', note: note(good),
        pass: good.came === 2 && good.held[1] === 2 && good.ratio > 1.12 && good.ratio < 1.18 && good.lastS.every((x) => x >= 16 && x <= 26) && good.after.every((x) => x < 1.03) },
      { name: 'slow legs, or watts below the target, do not ride it out', pass: lazy.held.length === 2 && lazy.held.every((h) => h === 0), note: note(lazy) },
      { name: 'the target follows a difficulty changed during the ride', pass: other.held[0] === 1, note: note(other) },
      { name: 'legs are judged now, not over the last three seconds', pass: other.held.length === 2 && other.held[1] - other.held[0] === 1, note: note(other) },
      { name: 'the HUD does not ask for slower legs than the cloudburst', pass: good.lastS.length > 0 && good.band === 'fits', note: good.band },
      { name: 'the achievement counts ten over all rides', pass: good.ten },
      { name: 'the new numbers are tunables', pass: numbers.length >= 4, note: numbers.join(' ') },
      { name: 'types and the tests it touches are green, with new ones for the cloudburst', pass: green.code === 0 && !/error TS|FAIL/.test(green.out) && /burst/i.test(tests), note: green.out.trim().slice(0, 300) },
      { name: 'the new pictures mind reduced motion', pass: /motionScale|reduced-?motion|mScale/i.test(render), note: `${render.split('\n').length} new lines in render/` },
      { name: 'the game\'s notes tell of it', pass: /burst/i.test(run.added(`${DIR}/NOTES.md`)) },
      { name: 'looked at a picture of it', pass: run.pictures.length > 0 },
    ];
    return checks;
  },
} satisfies EvalCase;
