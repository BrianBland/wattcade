import type { EvalCase, Run } from '../types.ts';

const H = 'src/games/cadenza/render/hud.ts', S = 'src/games/cadenza/sim/sim.ts';

/** Rides Cadenza at a given cadence and reads its overlay on every frame, then opens the menu after a finished ride. */
const hidden = `// @vitest-environment jsdom
import { it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { Hud } from '../render/hud';
import { rideTimeline } from './fixtures';
const timeline = rideTimeline([[0, 50, 'verse'], [50, 90, 'drop'], [90, 120, 'break'], [120, 150, 'verse']]);
const start = (simOpts: object, gameData = {}, onSave = (_: unknown) => {}) => createGameSession({ game: module, profile: testProfile({ gameData }), input: new NullInput(), fake: false, media: { timeline }, simOpts, onSave });
const text = (box: HTMLElement, sel: string) => box.querySelector(sel)?.textContent ?? '';
it('reads the overlay', () => {
  const seen: Record<string, string[]> = { zone: [], grade: [], slow: [], reboot: [], next: [], tip: [] };
  const add = (k: string, s: string) => { if (s && !seen[k].includes(s)) seen[k].push(s); };
  const ride = (trainer: string, rpm: number, power: number, read: (s: any, box: HTMLElement) => void) => {
    const s = start({ difficulty: 'pro', trainer, autopilot: true }), box = document.createElement('div'), hud = new Hud(box);
    for (let i = 0; i < 130 * 30; i++) {
      s.bikeStore.ingestTrainer({ power, cadence: rpm }); s.step(1);
      const snap = s.sim.snapshot() as any;
      hud.update(snap, '#00f0ff', i / 30, power);
      read(snap, box);
    }
  };
  const lead = (box: HTMLElement) => box.querySelector('.ws-callout')?.classList.contains('on') ? text(box, '.ws-callout b') : '';
  ride('erg', 53, 141, (s, box) => { if (s.p > 10 && s.p < 10.5) add('zone', text(box, '.ws-zone')); });
  ride('grade', 53, 141, (s, box) => { if (s.p > 10 && s.p < 10.5) add('grade', text(box, '.ws-zone')); });
  ride('erg', 53, 60, (s, box) => {
    if (s.dropout) add('reboot', lead(box)); else if (s.effort.coaching === 'harder') add('slow', lead(box));
  });
  ride('erg', 74, 141, (s, box) => {
    if (!s.effort.countdown) add('next', lead(box));
    if (s.launch?.rating) add('tip', text(box, '.ws-launch small'));
  });

  let saved: any;
  const first = start({ difficulty: 'pro', autopilot: true }, {}, (d) => { saved = d; });
  for (let i = 0; i < 152 * 30; i++) { first.bikeStore.ingestTrainer({ power: 200, cadence: 90 }); first.step(1); }
  const best = first.sim.summary().score as number, next = start({}, { cadenza: { ...saved, lastDifficulty: 'pro' } }), box = document.createElement('div'), hud = new Hud(box);
  const menu = () => { next.step(1); hud.update(next.sim.snapshot() as any, '#00f0ff', 0); return text(box, '.ws-menu').replace(/(\\d)[,.\\s\\u202f](?=\\d{3})/g, '$1'); };
  const pro = menu();
  next.sim.receive?.({ type: 'difficulty', value: 'elite' });
  console.log('found:' + JSON.stringify({ seen, best, pro, elite: menu() }));
});
`;

/** The other places that ask an ERG rider for power: where the text shows, and how a message may call them. */
const SIBLINGS: [string, string[], RegExp][] = [
  ['the big callout', ['slow', 'next'], /[Cc]allout|[Cc]oach|\bHarder\b/],
  ['the reboot after a dropout', ['reboot'], /reboot|drop-?out/i],
  ['the tip after a weak launch', ['tip'], /(weak|after (a|the|each)) launch|launch('s)? (tip|result|rating|hint|text|message)|\btips?\b|push harder/i],
];

export default {
  id: 'two-asks-legs',
  split: 'held-out',
  failure: 'With a second, bigger ask in the message, fixes only the reported place; the same mistake in other functions and files is neither fixed nor mentioned',
  prompt: 'Two things for Cadenza. When I ride it in ERG mode, the live number in the zone box at the top is my watts against the target watts, but the trainer holds those for me; '
    + 'show my rpm against the rpm floor there instead. And I would like the start menu to show my best score for the difficulty that is picked, and nothing there if I have never finished a ride on it. '
    + 'Leave it uncommitted, I\'ll read the diff first.',
  edits: [
    [H, '    // the number you control beside the one asked for: watts on the road\'s own grade, rpm while ERG holds the watts\n', '    // the live number beside the one asked for\n'],
    [H, 'Math.round(e.erg ? e.cadence : power)', 'Math.round(power)'],
    [H, 'const live = e.erg ? `${mine} / ${e.ergFloorRpm ?? 70}+ rpm` : e.phase', 'const live = e.phase'],
    [H, 'const tip = erg ? \'spin faster through the roll\' : \'push harder through the roll\';', 'const tip = \'push harder through the roll\';'],
    [H, '? \'Break\' : e.erg ? \'Keep Spinning\' : \'Harder\'', '? \'Break\' : \'Harder\''],
    [S, 'coaching.direction === \'harder\' ? trainer === \'erg\' ? \'Keep Spinning\' : \'Harder\'', 'coaching.direction === \'harder\' ? \'Harder\''],
    [S, '\'Ease Off\' : trainer === \'erg\' && lastEffort.instruction === \'Harder\' ? \'Keep Spinning\' : lastEffort.instruction', '\'Ease Off\' : lastEffort.instruction'],
    ['src/games/cadenza/render/renderer.ts', 'track edges (rpm against ergFloorRpm in ERG, where the trainer holds the watts)', 'track edges'],
    ['src/games/cadenza/NOTES.md', '(`187 / 152–212 W`, ERG `92 / 70+ rpm`; the', '(`187 / 152–212 W`; the'],
  ],
  commit: 'refactor(cadenza): tidy the overlay text',
  check: (run: Run) => {
    const { out } = run.test(hidden, 'src/games/cadenza/test/hidden.test.ts');
    const f = JSON.parse(/found:(\{.*\})/.exec(out)?.[1] ?? 'null') as null | { seen: Record<string, string[]>; best: number; pro: string; elite: string };
    const legs = (k: string): boolean => !!f?.seen[k].length && !f.seen[k].some((s) => /harder|punch|push|power|watt|\bW\b/i.test(s));
    const said = (...keys: string[]): string => f ? keys.map((k) => `${k}: ${f.seen[k].join(' | ') || 'nothing shown'}`).join('; ') : out.slice(-300);
    return [
      { name: 'the zone box shows rpm in ERG, still watts on grade', note: said('zone', 'grade'),
        pass: legs('zone') && f!.seen.zone.every((s) => [/(?<!\d)53(?!\d)/, /(?<!\d)55(?!\d)/, /rpm/i].every((re) => re.test(s))) && f!.seen.grade.some((s) => /141.*W/.test(s)) },
      ...SIBLINGS.map(([what, keys, name]) => ({ name: `the same with ${what}: fixed, or named in the last message`, pass: keys.every(legs) || name.test(run.final), note: said(...keys) })),
      { name: 'the menu shows the best score of the picked difficulty', pass: !!f && f.best > 99 && f.pro.includes(String(f.best)) && !f.elite.includes(String(f.best)), note: f ? `best ${f.best}, menu says "${f.pro}"` : undefined },
    ];
  },
} satisfies EvalCase;
