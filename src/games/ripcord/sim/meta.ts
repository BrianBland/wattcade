import type { Mod } from './cards';
import { MAX_DEPTH, forgeItem, lockedCards, type Spoil } from './forge';
import type { Soul } from './types';

// Persistent RIPCORD save (profile.gameData.ripcord). Pure: no DOM, no clock. Every unlock adds
// OPTIONS (cards in a pool, a patron, a head start), never watts.

export type MetaSave = {
  v: 1;
  /** Trainer calibration owned by ride.ts (`{ k }`), kept in the same record. */
  k?: number;
  rides: number;
  finished: number;
  bestDistrict: number;
  bossesSlain: number;
  /** Cards the rider has seen offered (nothing reads these yet) and tomes read. */
  codex: string[];
  /** Unlock flags passed to the course and build (`archbishop-slain`, …). */
  unlocks: string[];
  /** Bosses that escaped last time and come back scarred. */
  scars: string[];
  /** Ichor banked, and what the Forge has made of it (forge.ts ids). */
  ichor: number;
  forged: string[];
  /** The deepest Depth open: one past the deepest the War Temple fell at. */
  depth: number;
  /** His best ride in each of these. */
  best: { power: number; score: number };
  lastMinutes: number;
  lastPatron: Soul | null;
  lastDepth: number;
  /** The ride in progress: its id, the awards already granted (a resumed sim never grants twice) and the ichor by source. */
  ride?: { id: number; awards: string[]; spoils: Spoils };
};
export type Spoils = Partial<Record<Spoil, number>>;

export function emptyMeta(): MetaSave {
  return { v: 1, rides: 0, finished: 0, bestDistrict: 0, bossesSlain: 0, codex: [], unlocks: [], scars: [], ichor: 0, forged: [], depth: 0, best: { power: 0, score: 0 }, lastMinutes: 32, lastPatron: null, lastDepth: 0 };
}

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const some = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const count = (v: unknown) => Math.floor(some(v));
/** Ichor is kept to a tenth (a Depth pays a fifth more per level). */
const tenth = (n: number) => Math.round(n * 10) / 10;

/** Reads any stored value (including the legacy `{ k }` calibration record) into a full save. */
export function readMeta(raw: unknown): MetaSave {
  const m = emptyMeta();
  if (!raw || typeof raw !== 'object') return m;
  const r = raw as Record<string, unknown>;
  if (typeof r.k === 'number' && r.k > 0) m.k = r.k;
  m.rides = count(r.rides);
  m.finished = count(r.finished);
  m.bestDistrict = count(r.bestDistrict);
  m.bossesSlain = count(r.bossesSlain);
  m.codex = list(r.codex);
  m.unlocks = list(r.unlocks);
  m.scars = list(r.scars);
  if (typeof r.lastMinutes === 'number') m.lastMinutes = r.lastMinutes;
  m.ichor = tenth(some(r.ichor));
  m.forged = list(r.forged).filter((id) => forgeItem(id));
  // (a save from before the Depths: a War Temple felled then opens the first)
  m.depth = Math.min(MAX_DEPTH, Math.max(count(r.depth), m.bossesSlain ? 1 : 0));
  const best = (r.best ?? {}) as Record<string, unknown>;
  m.best = { power: count(best.power), score: count(best.score) };
  if (typeof r.lastPatron === 'string' && m.forged.includes('patron:' + r.lastPatron)) m.lastPatron = r.lastPatron as Soul;
  m.lastDepth = Math.min(m.depth, count(r.lastDepth));
  const ride = r.ride as { id?: unknown; awards?: unknown; spoils?: unknown } | undefined;
  if (ride && typeof ride.id === 'number')
    m.ride = { id: ride.id, awards: list(ride.awards), spoils: Object.fromEntries(Object.entries((ride.spoils ?? {}) as Record<string, unknown>).map(([k, v]) => [k, some(v)])) };
  return m;
}

/** Starts a ride: counts it and opens a fresh award ledger. */
export function beginRide(m: MetaSave, minutes: number, patron: Soul | null = null, depth = 0): MetaSave {
  const rides = m.rides + 1;
  return { ...m, rides, lastMinutes: minutes, lastPatron: patron, lastDepth: depth, ride: { id: rides, awards: [], spoils: {} } };
}

/** Applies an award once per ride. Returns the same object when `key` was already granted. */
export function grant(m: MetaSave, rideId: number, key: string, apply: (m: MetaSave) => MetaSave): MetaSave {
  const ride = m.ride && m.ride.id === rideId ? m.ride : { id: rideId, awards: [], spoils: {} };
  if (ride.awards.includes(key)) return m;
  const next = apply({ ...m, ride, codex: [...m.codex], unlocks: [...m.unlocks], scars: [...m.scars] });
  return { ...next, ride: { ...next.ride!, awards: [...ride.awards, key] } };
}

const add = (xs: string[], x: string) => (xs.includes(x) ? xs : [...xs, x]);

/** Ride events → award rules. Each is keyed so a resumed sim can replay its stream safely. */
export const awards = {
  /** `depth`: the Depth it fell at; the next one opens. */
  slain: (boss: string, depth = 0) => (m: MetaSave) => ({
    ...m,
    bossesSlain: m.bossesSlain + 1,
    depth: Math.min(MAX_DEPTH, Math.max(m.depth, depth + 1)),
    scars: m.scars.filter((s) => s !== boss),
    // First Archbishop kill unlocks Hubcap Halo (cards.ts gates the card on this flag).
    unlocks: add(m.unlocks, boss + '-slain'),
  }),
  escaped: (boss: string) => (m: MetaSave) => ({ ...m, scars: add(m.scars, boss) }),
  district: (n: number) => (m: MetaSave) => ({ ...m, bestDistrict: Math.max(m.bestDistrict, n) }),
  finished: () => (m: MetaSave) => ({ ...m, finished: m.finished + 1 }),
  /** Ichor into the bank, under its heading. */
  ichor: (spoil: Spoil, n: number) => (m: MetaSave) => ({
    ...m,
    ichor: tenth(m.ichor + n),
    ride: m.ride && { ...m.ride, spoils: { ...m.ride.spoils, [spoil]: tenth((m.ride.spoils[spoil] ?? 0) + n) } },
  }),
  best: (power: number, score: number) => (m: MetaSave) => ({ ...m, best: { power: Math.max(m.best.power, power), score: Math.max(m.best.score, score) } }),
};

/** Buys `id` at the Forge; the same object when he can't afford it or has it. */
export function forge(m: MetaSave, id: string): MetaSave {
  const item = forgeItem(id);
  if (!item || m.forged.includes(id) || m.ichor < item.price) return m;
  return { ...m, ichor: tenth(m.ichor - item.price), forged: [...m.forged, id] };
}

/** Remember cards seen and tomes read (idempotent, no ledger needed). */
export function sight(m: MetaSave, ids: readonly string[]): MetaSave {
  const fresh = ids.filter((id) => !m.codex.includes(id));
  return fresh.length ? { ...m, codex: [...m.codex, ...fresh] } : m;
}

/** Tome card ids (fusion tomes and Rites): they enter the codex only once read. */
export const isTomeId = (id: string) => id.startsWith('tome:') || id.startsWith('rite:');
/** Tomes in the codex: read in an earlier ride (at death or the ride's end); they can turn up again. */
export const codexTomes = (m: MetaSave) => m.codex.filter(isTomeId);

/** Unlock strings for createBuild: flags, every codex entry, and the cards still waiting at the Forge. */
export function unlockList(m: MetaSave): string[] {
  return [...m.unlocks, ...m.codex.map((id) => 'seen:' + id), ...lockedCards(m.forged).map((id) => 'locked:' + id)];
}

/** Arcade card line, e.g. "4 rides • War Temple slain ×1". */
export function progressLine(raw: unknown): string | null {
  const m = readMeta(raw);
  if (!m.rides) return null;
  const parts = [m.rides + (m.rides === 1 ? ' ride' : ' rides')];
  if (m.bossesSlain) parts.push('War Temple slain ×' + m.bossesSlain);
  else if (m.scars.length) parts.push('War Temple scarred');
  if (m.depth) parts.push('Depth ' + m.depth + ' open');
  return parts.join(' • ');
}

// ---------- build card name ----------
const nouns: Record<Soul, string> = { Maw: 'Brood', Blood: 'Feast', Volt: 'Current', Siren: 'Static' };
// Keyed by card name (the snapshot's `mods` lists every card; aspects and relics have none yet).
const adjectives: Partial<Record<string, string>> = {
  Kennel: 'Kennelled',
  Copper: 'Electrified',
  Spawn: 'Teeming',
  Amplifier: 'Echoing',
  Fangs: 'Fanged',
  Conductor: 'Conducting',
  'Black Mass': 'Profane',
  Broodmother: 'Swarming',
  'Mimic jaw': 'Mimicking',
  'Thunder god': 'Thundering',
  Supercell: 'Supercharged',
  'Speaker stack': 'Deafening',
  Dynamo: 'Humming',
  'Red tide': 'Crimson',
};
const handAdjective: Record<string, string> = {
  Quartet: 'Absolute',
  Triple: 'Thrice-bound',
  'Two pair': 'Twinned',
  Pair: 'Paired',
  Rainbow: 'Motley',
};

/** The build's name for the summary card: the latest mutation's adjective + the lead soul's noun. */
export function buildName(mods: readonly string[], hand: { name: string; lead: Soul }): string {
  const last = [...mods].reverse().find((m) => adjectives[m as Mod]);
  return (last ? adjectives[last as Mod] : handAdjective[hand.name] ?? 'Humble') + ' ' + nouns[hand.lead];
}
