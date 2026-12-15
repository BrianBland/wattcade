import { expect, it } from 'vitest';
import { summaryRows, type SummaryDisplay } from './summaryDisplay';

const d: SummaryDisplay = {
  score: { label: 'Score' }, p: { label: 'Clean', format: 'fraction' }, q: { label: 'On cue', format: 'percent' },
  t: { label: 'Best', format: 'seconds' }, foe: { label: 'Tug', format: 'enum', names: ['Ducks', 'Pigs'] }, lifetime: { hidden: true },
};
it('labels, formats and hides summary keys per game', () => {
  const rows = summaryRows({ score: 12, p: 0.256, q: 71.4, t: 75, foe: 1, lifetime: 9, rawKey: 3, distanceKm: 2 }, d, 'metric');
  expect(rows.map((r) => [r.label, r.value])).toEqual([['Score', '12'], ['Clean', '26%'], ['On cue', '71%'], ['Best', '75 s'], ['Tug', 'Pigs'], ['Raw key', '3'], ['Distance', '2.00 km']]);
  expect(summaryRows({ t: 150, foe: 9, x: 'hi' }, d, 'metric').map((r) => r.value)).toEqual(['2:30', 'Pigs', 'hi']);
});
it('is the automatic behavior without a display', () => {
  expect(summaryRows({ sRankPct: 4 }, undefined, 'metric')).toEqual([{ key: 'sRankPct', label: 'S rank pct', value: '4' }]);
});
