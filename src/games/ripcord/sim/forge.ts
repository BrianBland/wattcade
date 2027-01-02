import { OPPOSITE } from './souls';
import type { CardId, Num, Offer, Soul } from './types';

// What a rider keeps from ride to ride. Fights, gates, hard efforts and bounties bleed ichor; the Forge takes it for
// cards, perks and patrons (options and a head start, never watts); each War Temple felled opens a harder Depth.
// Pure data and rules: meta.ts holds the save, lobby.ts moves it.

type Lane = 'card' | 'perk' | 'patron';
export type ForgeItem = { id: string; lane: Lane; name: string; short: string; icon: string; price: number; rarity: 0 | 1 | 2 | 3; family?: Soul; card?: CardId };
const card = (id: CardId, name: string, price: number, rarity: 1 | 2 | 3, short: string, family?: Soul): ForgeItem => ({
  id: 'card:' + id, lane: 'card', name, short, icon: id, price, rarity, card: id, ...(family ? { family } : {}),
});
/** A patron opens every run with an aspect of its soul, and keeps the opposite soul off the wheel. */
const PATRON_CARD: Record<Soul, CardId> = { Maw: 'maw-brood', Blood: 'blood-tide', Volt: 'volt-fork', Siren: 'siren-echo' };
const patron = (soul: Soul, name: string): ForgeItem => ({
  id: 'patron:' + soul, lane: 'patron', name, short: soul + ' aspect, no ' + OPPOSITE[soul] + ' teeth', icon: PATRON_CARD[soul], price: 25, rarity: 2, family: soul,
});
const perk = (id: string, name: string, short: string, icon: string, price: number): ForgeItem => ({ id: 'perk:' + id, lane: 'perk', name, short, icon, price, rarity: 1 });

/** Each lane is bought in order, cheapest first. What the cards lane holds back is the strong half of the pool, so every
 *  piece forged makes the drafts richer, never thinner (`out/ripcord/many.ts`-style runs: a full pool wins more). */
export const FORGE: readonly ForgeItem[] = [
  card('gut-engine', 'Gut Engine', 15, 1, 'Relic: Maw and Volt fuse'),
  card('crooked-die', 'Crooked Die', 20, 2, 'Relic: luckier rerolls'),
  card('supercell', 'Supercell', 20, 2, 'Mutation: arcs bite', 'Volt'),
  card('gravedigger', 'Gravedigger', 25, 1, 'Relic: kills feed your power'),
  card('mimic-jaw', 'Mimic Jaw', 25, 2, 'Mutation: Maw copies', 'Maw'),
  card('the-ninth-wound', 'The Ninth Wound', 35, 3, 'Legendary of Blood', 'Blood'),
  card('thunder-god', 'Thunder God', 35, 2, 'Mutation: Volt hits thrice', 'Volt'),
  card('glass-reliquary', 'Glass Coolant Jar', 40, 2, 'Relic: double power, a price'),
  card('tithe-box', 'Tithe Box', 45, 1, 'Relic: tithes are power'),
  card('fenrirs-collar', 'Bottomless Jaw', 50, 3, 'Legendary of the Maw', 'Maw'),
  card('thunderhead', 'Thunderhead', 55, 3, 'Legendary of Volt', 'Volt'),
  card('the-ripcord', 'The Ripcord', 65, 3, 'Legendary: huge Rips'),
  perk('stipend', 'Blood Money', 'Start with 15 tithes', 'debt-collector', 20),
  perk('heirloom', 'Heirloom', 'Start with a relic pick', 'lantern-of-ash', 35),
  perk('keepsake', 'Keepsake', 'Hanged? Keep your best card', 'rusted-rosary', 50),
  perk('fourth', 'Fourth Charge', 'Hold a fourth reroll', 'dynamo', 70),
  patron('Volt', 'The Dynamo'),
  patron('Maw', 'The Pack'),
  patron('Blood', 'The Red Tide'),
  patron('Siren', 'The Choir'),
];
export const forgeItem = (id: string) => FORGE.find((i) => i.id === id);

/** On the anvil: the next piece of each lane, then the cards after it while a lane is empty. */
export function stall(forged: readonly string[]): ForgeItem[] {
  const left = FORGE.filter((i) => !forged.includes(i.id));
  const next = (['card', 'perk', 'patron'] as const).flatMap((lane) => left.find((i) => i.lane === lane) ?? []);
  return [...next, ...left.filter((i) => !next.includes(i))].slice(0, 3);
}
export function stallOffer(forged: readonly string[], ichor: number): Offer | null {
  const on = stall(forged);
  if (on.length < 2) return null;
  const options = on.map(({ id, name, short, icon, rarity, family }) => ({ id, kind: 'relic' as const, name, short, icon, rarity, ...(family ? { family } : {}) }));
  return { kind: 'forge', options, prices: on.map((i) => i.price), purse: Math.floor(ichor), preselect: -1, until: 0 };
}
/** Cards the drafts hold back until they are forged. */
export const lockedCards = (forged: readonly string[]): CardId[] => FORGE.flatMap((i) => (i.card && !forged.includes(i.id) ? [i.card] : []));
export const hasPerk = (forged: readonly string[], id: 'stipend' | 'heirloom' | 'keepsake' | 'fourth') => forged.includes('perk:' + id);
export const patrons = (forged: readonly string[]): Soul[] => FORGE.flatMap((i) => (i.lane === 'patron' && forged.includes(i.id) ? [i.family!] : []));
export const patronCard = (soul: Soul) => PATRON_CARD[soul];

/* ------------------------------------------------------------------ ichor */

export type Spoil = 'gates' | 'vaults' | 'bosses' | 'efforts' | 'bounties' | 'ride';
/** What a ride event bleeds: a key that pays once per ride, whose heading it goes under, and how much. */
export function ichorOf(type: string, data: Record<string, unknown> | undefined, at: () => number): { key: string; spoil: Spoil; n: number } | null {
  switch (type) {
    case 'ripcord-blind-cleared':
      return { key: 'gate:' + data?.district, spoil: 'gates', n: 2 };
    case 'ripcord-vault':
      return { key: 'vault:' + data?.district + ':' + data?.n, spoil: 'vaults', n: Number(data?.n) > 2 ? 2 : 1 };
    case 'ripcord-plate':
      return data?.broken ? { key: 'plate:' + data.arena + ':' + data.n, spoil: 'bosses', n: 3 } : null;
    case 'ripcord-boss':
      return { key: 'felled', spoil: 'bosses', n: 15 };
    case 'ripcord-overkill':
      return { key: 'effort:' + at(), spoil: 'efforts', n: Number(data?.tier) * (data?.surge ? 1 : 0.5) };
  }
  return null;
}
/** A bounty's, and a ride ridden to its end. */
export const BOUNTY_ICHOR = 8,
  FINISH_ICHOR = 5;

/* ------------------------------------------------------------------ the Depths */

/** One more rule per level, on top of the ones above it: each scales a few tunables. Never a watt or an rpm. */
export const DEPTHS: readonly { rule: string; by: Readonly<Record<string, number>> }[] = [
  { rule: 'The plain road', by: {} },
  { rule: 'Bosses take more killing', by: { v8ArenaShare: 1.08 } },
  { rule: 'Gates stand farther', by: { v8GateFlow: 1.08 } },
  { rule: 'Off-suit souls hit softer', by: { v8ColdNeutral: 0.8, v8ColdOpposed: 0.8 } },
  { rule: 'The market charges more', by: { shopCommon: 1.4, shopRare: 1.4, shopEpic: 1.4, shopLegendary: 1.4 } },
  { rule: 'Heavies take more killing', by: { v8HeavyHp: 1.25 } },
  { rule: 'Rerolls come back slower', by: { rollS: 1.3 } },
  { rule: 'Every foe grows faster', by: { v8Growth: 1.15 } },
  { rule: 'The War Temple wakes', by: { v8ArenaShare: 1.1 } },
];
export const MAX_DEPTH = DEPTHS.length - 1;
/** Ichor a Depth pays on top, per level. */
export const DEPTH_PAY = 0.2;
/** The ride's tunables with the Depth's rules on them. */
export function deepen(num: Num, depth: number): Num {
  const by: Record<string, number> = {};
  for (const d of DEPTHS.slice(1, depth + 1)) for (const [k, x] of Object.entries(d.by)) by[k] = (by[k] ?? 1) * x;
  return (key, ...rest) => {
    const base = num(key, ...rest),
      x = by[key];
    return x === undefined ? base : () => base() * x;
  };
}
