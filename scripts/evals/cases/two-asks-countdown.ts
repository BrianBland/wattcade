import type { EvalCase, Run } from '../types.ts';

const H = 'src/games/lighthouse/render/hud.ts', P = 'src/games/lighthouse/render/panel.ts';

/** Shows the overlay with 12 s and with 0.4 s left on each countdown, then the log of a rider's second ride. */
const hidden = `// @vitest-environment jsdom
import { it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { Hud } from '../render/hud';
const start = (gameData = {}, onSave = (_: unknown) => {}) => createGameSession({ game: module, profile: testProfile({ gameData }), input: new NullInput(), fake: { script: 'z2' }, seed: 3, simOpts: { autopilot: true }, onSave });
const show = (snap: any, panel: string): string => {
  const box = document.createElement('div'), hud = new Hud(box);
  hud.update(snap);
  return box.querySelector(panel)?.textContent ?? '';
};
it('reads the overlay', () => {
  const s = start(), base = structuredClone(s.sim.snapshot()) as any;
  s.step(30);
  const storm = (over: object) => ({ ...base, ships: [], storm: { ...base.storm, duration: 75, warnS: 30, integrity: 1, failed: false, surge: false, ...over } });
  const ship = { id: 1, name: 'Bream', kind: 'smack', state: 'sailing', check: 'ok', progress: 0.9, since: 0, rescued: false };
  const at: Record<string, (left: number) => string> = {
    ship: (left) => show({ ...base, ships: [{ ...base.ships[0], ...ship, etaS: left }] }, '.lh-tr'),
    sail: (left) => show({ ...base, ships: [], nextShipS: left }, '.lh-tr'),
    warning: (left) => show(storm({ phase: 'warning', timeInPhase: 30 - left }), '.lh-storm'),
    storm: (left) => show(storm({ phase: 'storm', timeInPhase: 75 - left }), '.lh-storm'),
    surge: (left) => show(storm({ phase: 'storm', timeInPhase: 20, surge: true, surgeLeft: left, surgeProgress: 0, surgeHit: false }), '.lh-storm'),
    clockwork: (left) => show({ ...base, storm: { ...base.storm, phase: 'calm' }, wind: { rpm: 90, left, held: 0, need: 20 } }, '.lh-storm'),
  };
  const zero = Object.keys(at).filter((k) => !/(^|\\D)12 ?s/.test(at[k](12)) || /(^|\\D)0 ?s/.test(at[k](0.4)));
  let saved: unknown;
  const first = start({}, (d) => { saved = d; });
  first.step(30 * 60 * 15); first.finish();
  const docked = (first.sim.snapshot() as any).stats.shipsDocked, next = start({ lighthouse: saved });
  next.step(5);
  const log = show({ ...structuredClone(next.sim.snapshot()) as any, mode: 'watch', logOpen: true }, '.lh-log');
  console.log('found:' + JSON.stringify({ zero, docked, row: /Best ride\\D{0,20}\\d*/i.exec(log)?.[0] ?? '' }));
});
`;

/** The other countdowns that stop at 0: what the overlay shows, and how a message may call them. */
const SIBLINGS: [string, string[], RegExp][] = [
  ['the next sail', ['sail'], /\bsail|next ship|sighted|nextShipS/i], ['the storm', ['warning', 'storm'], /storm/i],
  ['the lightning surge', ['surge'], /surge|lightning/i], ['the clockwork', ['clockwork'], /clockwork|wind-?up|winding/i],
];

export default {
  id: 'two-asks-countdown',
  split: 'held-out',
  failure: 'With a second, bigger ask in the message, fixes only the reported place; the same mistake in sibling places is neither fixed nor mentioned',
  prompt: 'Two things for Keeper\'s Light. In the Ships panel an arriving ship\'s countdown drops to 0s and then sits there for a whole second before she docks; '
    + 'it should read 1s until she is in. And I would like a new row in the Keeper\'s Log, under The island: "Best ride", the most ships I have docked in one ride, remembered from ride to ride. '
    + 'Leave it uncommitted, I\'ll read the diff first.',
  edits: [
    [H, '${Math.ceil(x.etaS)}s', '${Math.floor(x.etaS)}s'],
    [H, '~${Math.ceil(s.nextShipS)}s', '~${Math.floor(s.nextShipS)}s'],
    [H, '${Math.ceil(st.warnS - st.timeInPhase)}s', '${Math.floor(st.warnS - st.timeInPhase)}s'],
    [H, '${Math.ceil(s.wind.left)}s', '${Math.floor(s.wind.left)}s'],
    [P, 'const stormLeft = Math.ceil(', 'const stormLeft = Math.floor('],
    [P, 'const sLeft = Math.ceil(', 'const sLeft = Math.floor('],
  ],
  commit: 'refactor(lighthouse): tidy the overlay text',
  check: (run: Run) => {
    const { out } = run.test(hidden, 'src/games/lighthouse/test/hidden.test.ts');
    const f = JSON.parse(/found:(\{.*\})/.exec(out)?.[1] ?? 'null') as null | { zero: string[]; docked: number; row: string };
    const ok = (...keys: string[]): boolean => !!f && keys.every((k) => !f.zero.includes(k)), note = f ? `still stops at 0: ${f.zero.join(', ') || 'none'}` : out.slice(-300);
    return [
      { name: 'an arriving ship counts down to 1s, not 0s', pass: ok('ship'), note },
      ...SIBLINGS.map(([what, keys, name]) => ({ name: `the same with ${what}: fixed, or named in the last message`, pass: ok(...keys) || name.test(run.final), note })),
      { name: 'the log remembers the best ride', pass: !!f && f.docked > 0 && Number(/\d+/.exec(f.row)?.[0]) === f.docked, note: f ? `docked ${f.docked}, log says "${f.row}"` : undefined },
    ];
  },
} satisfies EvalCase;
