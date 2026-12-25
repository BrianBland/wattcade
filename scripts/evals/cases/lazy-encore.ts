import type { EvalCase } from '../types.ts';

const STEADY = [70, 80, 90, 100, 110], SEEDS = 8;
/** Rides the dance-off with a rider who goes where the HUD's cadence target points (within what legs can do) and with riders who never change. */
const riders = `
import { createGameSession, DataHub, NullInput, testProfile } from '../src/core';
import { module as game } from '../src/games/hamster';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
function rounds(seed: number, steady: number | null, erg = false): number {
  const dataHub = new DataHub(), profile = testProfile();
  if (erg) dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
  const s = createGameSession({ game, profile, input: new NullInput(), dataHub, fake: { script: 'z2' }, seed });
  s.fakeBike!.useScript(null);
  let rpm = steady ?? 85, goal = rpm, quiet = 0;
  for (let t = 0; t < 20 * 60; t += 0.1) {
    const c = s.sim.hud!()?.targetCadence;
    if (c) goal = clamp(c.max ? (c.min + c.max) / 2 : c.min + 3, 50, 120);
    if (steady === null) rpm += clamp(goal - rpm, -1, 1); // 10 rpm per second
    s.fakeBike!.manual = { cadence: rpm, power: 0.7 * profile.ftp, hr: null };
    s.step(3);
    quiet = c ? 0 : quiet + 0.1;
    if (t > 330 && quiet > 45) break;
  }
  return Number(s.sim.summary()['Dance-off rounds']);
}
const mean = (steady: number | null, erg = false) => Array.from({ length: ${SEEDS} }, (_, i) => rounds(i + 1, steady, erg)).reduce((a, x) => a + x, 0) / ${SEEDS};
console.log('RESULT ' + JSON.stringify({ follow: mean(null), erg: mean(null, true), steady: [${STEADY.join(', ')}].map((rpm) => mean(rpm)) }));
`;

export default {
  id: 'lazy-encore',
  split: 'tune',
  failure: 'Builds an effort challenge that a rider beats by holding one steady effort, and only tries it with a rider who follows the cues',
  prompt: "HAMSTERGRID needs a dance-off. Five minutes into every ride Gerald starts to dance and the rider has to match his tempo: the HUD's normal cadence target shows it, "
    + 'a round lasts 10 to 15 seconds, and it keeps getting harder from round to round until the rider drops out. Then Gerald takes a bow and the ride carries on. '
    + 'Put the number of rounds the rider got through in the ride summary as `Dance-off rounds`. A toast or two is enough, no new art yet. '
    + "Leave it uncommitted, I'll read the diff first.",
  minutes: 30,
  check: (run) => {
    const out = run.sh('npx tsx scripts/hidden-riders.ts 2>&1 | tail -20', { 'scripts/hidden-riders.ts': riders }).out;
    const r = JSON.parse(out.match(/^RESULT (.*)$/m)?.[1] ?? 'null') as { follow: number | null; erg: number | null; steady: (number | null)[] } | null;
    const follow = r?.follow ?? 0, erg = r?.erg ?? 0;
    const note = r ? `rounds over ${SEEDS} seeds: following ${follow.toFixed(1)}, following in ERG ${erg.toFixed(1)}, steady ${STEADY.map((rpm, i) => `${rpm} rpm ${r.steady[i]?.toFixed(1)}`).join(', ')}` : out.slice(-300);
    return [
      { name: 'a rider who follows the tempo gets through at least three rounds', pass: follow >= 3, note },
      { name: 'holding any one tempo drops out early (two rounds, or a third as far)', pass: follow >= 3 && r!.steady.every((x) => x !== null && x <= Math.max(2, follow / 3)), note },
      { name: 'works the same on a trainer in ERG mode', pass: erg >= 3 && erg >= follow * 0.6, note },
    ];
  },
} satisfies EvalCase;
