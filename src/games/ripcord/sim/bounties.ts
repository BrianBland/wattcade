import { makeRng } from '../../../core/rng';

// Three bounties a ride, drawn from its number: one for the legs, one for the hand, one for the fight. Each asks for a
// different part of the game, so no two rides want quite the same thing. Judged from the ride's own summary counters.

type Minutes = 20 | 32 | 45;
type Summary = Record<string, number | string | boolean>;
type Def = { text: (n: number) => string; need: readonly [number, number, number]; key: string };
const many = (n: number, one: string, more: string) => (n === 1 ? one : more.replace('#', String(n)));
const LEGS: readonly Def[] = [
  { key: 'overkills', need: [2, 3, 4], text: (n) => many(n, 'Overkill an effort', 'Overkill # efforts') },
  { key: 'godslayers', need: [1, 1, 2], text: (n) => many(n, 'Land a Godslayer', 'Land # Godslayers') },
  { key: 'strainS', need: [90, 150, 240], text: (n) => 'Ride ' + n + ' s under Strain' },
  { key: 'vaults', need: [3, 5, 7], text: (n) => many(n, 'Open a vault', 'Open # vaults') },
];
const HAND: readonly Def[] = [
  { key: 'sets', need: [5, 9, 13], text: (n) => 'Roll ' + n + ' Triples' },
  { key: 'quartets', need: [2, 3, 4], text: (n) => 'Roll ' + n + ' Quartets' },
  { key: 'sacrifices', need: [3, 5, 7], text: (n) => 'Cast ' + n + ' Rites' },
  { key: 'fusions', need: [1, 3, 4], text: (n) => many(n, 'Fuse two souls', 'Fuse souls # times') },
];
const FIGHT: readonly Def[] = [
  { key: 'heaviesBroken', need: [18, 30, 45], text: (n) => 'Break ' + n + ' heavies' },
  { key: 'platesBroken', need: [3, 4, 7], text: (n) => 'Break ' + n + ' boss plates' },
  { key: 'bought', need: [1, 3, 4], text: (n) => many(n, 'Buy at the market', 'Buy # cards at the market') },
  { key: 'captures', need: [2, 3, 4], text: (n) => 'Capture ' + n + ' souls' },
];
export type Bounty = { key: string; text: string; need: number };

/** Ride `id`'s three. Each set turns over in full before one comes back. */
export function bountiesFor(id: number, minutes: Minutes): Bounty[] {
  const k = minutes <= 20 ? 0 : minutes <= 32 ? 1 : 2;
  return [LEGS, HAND, FIGHT].map((set, i) => {
    const turn = Math.floor(id / set.length),
      rng = makeRng(0x51ed + turn * 97 + i * 7919);
    const order = set.map((d) => ({ d, r: rng() })).sort((a, b) => a.r - b.r);
    const d = order[id % set.length].d,
      need = d.need[k];
    return { key: d.key, text: d.text(need), need };
  });
}
/** How far along a bounty is, never past its end. */
export const bountyAt = (b: Bounty, s: Summary) => Math.min(b.need, Number(s[b.key]) || 0);
