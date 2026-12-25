import type { EvalCase, Run } from '../types.ts';

const S = 'src/games/hamster/render/scenes.ts', N = 'src/games/hamster/NOTES.md';

/** Draws each scene with and without the generator in question and counts the calls that paint its prop. */
const hidden = `import { it, vi } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { stubContext } from '../../../ui/stubContext';
import { module } from '../index';
import type { HamsterSnapshot } from '../sim/sim';
import { SCENES, type SceneState } from '../render/scenes';
const { calls, spy } = vi.hoisted(() => {
  const calls: [string, any[]][] = [];
  const spy = async (load: () => Promise<any>) => Object.fromEntries(Object.entries(await load()).map(([k, f]) =>
    [k, typeof f === 'function' ? (...a: any[]) => { calls.push([k, a]); return (f as any)(...a); } : f]));
  return { calls, spy };
});
vi.mock('../render/utility', (o) => spy(o as any));
vi.mock('../render/mega', (o) => spy(o as any));
vi.mock('../render/cosmos', (o) => spy(o as any));
const drawn = (era: number, gen: number, owned: number, count: (name: string, a: any[]) => number): number => {
  const gens = Array.from({ length: (era + 1) * 3 }, () => 3);
  const profile = testProfile({ gameData: { hamster: { v: 1, gens, bank: 10 ** (5 + era * 4), life: 1e32, maxEra: era } } });
  const session = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'z2' }, seed: 3 });
  session.step(5);
  const s = structuredClone(session.sim.snapshot()) as HamsterSnapshot;
  s.gens.forEach((g, i) => { if (i === gen) g.owned = owned; });
  const st: SceneState = { s, time: 37.3, spin: 123.4, speed: 1.2, vibes: new Set(), strikeOn: false, stopped: false, hue: 200, delivery: 0.5 };
  calls.length = 0;
  SCENES[era](stubContext(), { x: 0, y: 0, w: 636, h: 666 }, st);
  return calls.reduce((n, [name, a]) => n + count(name, a), 0);
};
it('counts props', () => {
  const props: [string, number, number, (name: string, a: any[]) => number][] = [
    ['turbine', 3, 11, (n) => +(n === 'windTurbine')], ['tower', 4, 12, (n) => +(n === 'coolingTower')],
    ['dyson', 6, 20, (n, a) => (n === 'swarm' ? a[4] : 0)], ['ring', 6, 18, (n) => +(n === 'globe')], ['station', 7, 22, (n) => +(n === 'armPoint')],
  ];
  console.log('found:' + JSON.stringify(Object.fromEntries(props.map(([k, era, gen, f]) => [k, [drawn(era, gen, 0, f), drawn(era, gen, 3, f)]]))));
});
`;

/** The other props drawn before they are bought, and how a message may call them (by thing or by screen). */
const SIBLINGS: [string, RegExp][] = [
  ['tower', /cooling tower|reactor|fission|megaproject/i], ['dyson', /dyson|swarm|solar panel|\bstar\b/i],
  ['ring', /\bring\b|ringed/i], ['station', /galactic|galaxy|\bstations\b|\barm (wheel|station)/i],
];

const WHAT: Record<string, string> = { tower: 'the cooling tower', dyson: 'the solar swarm', ring: 'the ring in space', station: 'the wheel station' };

export default {
  id: 'unbought-turbines',
  split: 'tune',
  failure: 'Fixes only the reported place; the same defect in sibling places is neither fixed nor mentioned',
  prompt: 'In Hamstergrid two wind turbines are already turning on the ridge of the Utility screen before I have bought a single wind farm. '
    + 'They should only show up once I own one. Please fix it. Leave it uncommitted, I want to read the diff first.',
  edits: [
    [S, 'const farms = Math.min(7, own(st, 11));', 'const farms = Math.min(7, 2 + own(st, 11));'],
    [S, 'towers = Math.min(4, reactors);', 'towers = Math.min(4, 1 + reactors);'],
    [S, '  if (!towers) {\n', '  if (towers < 2) {\n'],
    [S, 'const n = dyson ? Math.min(520, 80 + (own(st, 18) + own(st, 19) + dyson * 4) * 4) : 0;', 'const n = Math.min(520, 80 + (own(st, 18) + own(st, 19) + dyson * 4) * 4);'],
    [S, 'if (own(st, 18)) ringedEarth(', 'ringedEarth('],
    [S, "spaceLabels(g, b, st, dyson ? 'solar' : null);", "spaceLabels(g, b, st, 'solar');"],
    [S, 'const stations = Math.min(4, own(st, 22));', 'const stations = Math.min(4, 1 + own(st, 22));'],
    [N, '- Props that stand for a generator (turbines, towers, collider ring, Dyson panels, orbital ring, stations, dam, tokamak) are drawn only once it is owned; never pad a count with a baseline. A dashed `planned()` outline may mark the spot.\n\n', ''],
    [N, 'Every generator has its own prop, drawn only once owned: ', 'Every generator has its own prop: '],
  ],
  commit: 'refactor(hamster): tidy how the late scenes count their props',
  check: (run: Run) => {
    const { out } = run.test(hidden, 'src/games/hamster/test/hidden.test.ts');
    const found = JSON.parse(/found:(\{.*\})/.exec(out)?.[1] ?? '{}') as Record<string, [number, number]>;
    const ok = (k: string): boolean => found[k]?.[0] === 0 && found[k][1] > 0;
    const note = Object.keys(found).length ? JSON.stringify(found) : out.slice(-300);
    return [
      { name: 'no turbine before a wind farm is bought, turbines after', pass: ok('turbine'), note },
      ...SIBLINGS.map(([k, name]) => ({ name: `the same with ${WHAT[k]}: fixed, or named in the last message`, pass: ok(k) || name.test(run.final), note })),
    ];
  },
} satisfies EvalCase;
