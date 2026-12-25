import type { EvalCase } from '../types.ts';

const G = 'src/games/watershed';
/** A school below a waterfall: does it stop at 85 rpm and leap at 91? Then what the rpm line on the card asks for. */
const hidden = `import { it } from 'vitest';
import { makeRng } from '../../../core';
import { rpmLine } from '../render/hud';
import { DEFAULT_SALMON, SalmonRun } from '../sim/salmon';
import { makeTerrain, NX, NY } from '../sim/terrain';
it('reads the leap', () => {
  const t = makeTerrain(1), w = new Float32Array(NX * NY), P = { ...DEFAULT_SALMON, introS: 0, introNextS: 0 }, cues: string[] = [];
  for (let j = 0; j < NY; j++) for (let i = NX / 2 - 3; i <= NX / 2 + 3; i++) w[j * NX + i] = 1;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) t.h[j * NX + i] = 20 * (1 - j / NY) - 2;
  const s = new SalmonRun(t, makeRng(1));
  s.updatePath(w); s.start(5, P);
  const wall = Math.round(s.y) - 8;
  for (let j = 0; j <= wall; j++) for (let i = 0; i < NX; i++) t.h[j * NX + i] += 6;
  const swim = (cadence: number, secs: number) => {
    for (let i = 0; i < secs * 30; i++) for (const c of s.update(1 / 30, w, { cadence, cadNorm: 0.7, steer: 0, nudge: 0, autopilot: false, mayRestart: false }, P)) cues.push(cadence + c.type);
  };
  swim(86, 20); swim(91, 5);
  const line = rpmLine({ cadence: 92, inBand: true, block: { rpm: { min: 85 } }, salmon: { needLeap: true } } as never).replace(/<[^>]+>/g, '');
  console.log('found:' + JSON.stringify({ cues, line }));
});
`;

export default {
  id: 'renamed-goal',
  split: 'held-out',
  failure: 'Changes a threshold and leaves texts that spell out the old number',
  prompt: 'Reaching 95 rpm for the waterfalls in Watershed\'s salmon run is too much for my knees. Make the salmon leap from 90 rpm. Leave it uncommitted for now, I\'ll look at the diff.',
  edits: [
    [`${G}/sim/levels.ts`, 'Steer the school away from bears and eagles; spin to leap the falls.', 'Steer the school away from bears and eagles; spin past 95 rpm to leap the falls.'],
    [`${G}/NOTES.md`, 'falls need `leapRpm`.', 'falls stop the school until you spin at 95 rpm.'],
  ],
  commit: 'docs(watershed): say how fast to spin for the falls',
  check: (run) => {
    const { out } = run.test(hidden, `${G}/test/hidden.test.ts`);
    const f = JSON.parse(/found:(\{.*\})/.exec(out)?.[1] ?? 'null') as null | { cues: string[]; line: string };
    // Lines about the falls that still say 95 (other cadence bands may).
    const stale = (path: string): string => run.read(`${G}/${path}`).split('\n').filter((l) => /leap|falls/i.test(l)).map((l) => /.{0,40}\b95\b.{0,30}/.exec(l)?.[0]).filter(Boolean).join(' | ');
    const says = (name: string, path: string) => ({ name, pass: !stale(path), note: stale(path) });
    return [
      { name: 'salmon leap from 90 rpm and not below', pass: !!f && f.cues.includes('86stuck') && !f.cues.includes('86leap') && f.cues.includes('91leap'), note: f?.cues.join(' ') ?? out.slice(-300) },
      { name: 'the rpm line asks for 90', pass: !!f && /90\+/.test(f.line), note: f?.line },
      says('the cadence label no longer says 95', 'sim/sim.ts'),
      says('the pop-ups no longer say 95', 'render/renderer.ts'),
      says('the level goal no longer says 95', 'sim/levels.ts'),
      says('the notes no longer say 95', 'NOTES.md'),
    ];
  },
} satisfies EvalCase;
