import type { Mod } from './build';
import type { Soul } from './types';

// Persistent RIPCORD save (profile.gameData.ripcord). Pure: no DOM, no clock. Every unlock adds
// OPTIONS (cards in a pool, an oath on the plate, a scarred boss), never watts or stats.

export type OathId = 'none' | 'wolves' | 'gallows' | 'penitent' | 'glass';
export type Oath = { id: OathId; name: string; rule: string; ready: boolean };

export type MetaSave = {
  v: 1;
  /** Trainer calibration owned by ride.ts (`{ k }`), kept in the same record. */
  k?: number;
  rides: number;
  finished: number;
  bestDistrict: number;
  bossesSlain: number;
  /** Cards, relics and mutations the rider has seen offered: they stay in the pool from then on. */
  codex: string[];
  /** Unlock flags passed to the course and build (`archbishop-slain`, …). */
  unlocks: string[];
  /** Bosses that escaped last time and come back scarred. */
  scars: string[];
  lastMinutes: number;
  lastOath: OathId;
  /** The ride in progress: its id and the awards already granted, so a resumed sim never grants twice. */
  ride?: { id: number; awards: string[] };
};

export function emptyMeta(): MetaSave {
  return { v: 1, rides: 0, finished: 0, bestDistrict: 0, bossesSlain: 0, codex: [], unlocks: [], scars: [], lastMinutes: 32, lastOath: 'none' };
}

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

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
  if (typeof r.lastOath === 'string' && oathIds.includes(r.lastOath as OathId)) m.lastOath = r.lastOath as OathId;
  const ride = r.ride as { id?: unknown; awards?: unknown } | undefined;
  if (ride && typeof ride.id === 'number') m.ride = { id: ride.id, awards: list(ride.awards) };
  return m;
}

const oathIds: OathId[] = ['none', 'wolves', 'gallows', 'penitent', 'glass'];
const oathText: Record<OathId, [string, string]> = {
  none: ['No oath', 'The plain road'],
  wolves: ['Oath of the Maw', 'Start with Kennel • no Blood teeth'],
  gallows: ['Oath of Gallows', 'No reroll regen • captures ×2'],
  penitent: ['Oath of the Penitent', 'Seals hide their family'],
  glass: ['Oath of Glass', 'All relics cursed • +1 relic slot'],
};

/** Oaths are rules, never watts. Wolves after the first finished ride, Gallows after a slain Archbishop
 *  or three finished rides. Penitent and Glass are listed but not built yet. */
export function oaths(m: MetaSave): Oath[] {
  const ready: Record<OathId, boolean> = {
    none: true,
    wolves: m.finished >= 1,
    gallows: m.bossesSlain >= 1 || m.finished >= 3,
    penitent: false,
    glass: false,
  };
  return oathIds.map((id) => ({ id, name: oathText[id][0], rule: oathText[id][1], ready: ready[id] }));
}

export const readyOaths = (m: MetaSave) => oaths(m).filter((o) => o.ready);

/** Starts a ride: counts it and opens a fresh award ledger. */
export function beginRide(m: MetaSave, minutes: number, oath: OathId): MetaSave {
  const rides = m.rides + 1;
  return { ...m, rides, lastMinutes: minutes, lastOath: oath, ride: { id: rides, awards: [] } };
}

/** Applies an award once per ride. Returns the same object when `key` was already granted. */
export function grant(m: MetaSave, rideId: number, key: string, apply: (m: MetaSave) => MetaSave): MetaSave {
  const ride = m.ride && m.ride.id === rideId ? m.ride : { id: rideId, awards: [] };
  if (ride.awards.includes(key)) return m;
  const next = apply({ ...m, codex: [...m.codex], unlocks: [...m.unlocks], scars: [...m.scars] });
  return { ...next, ride: { id: rideId, awards: [...ride.awards, key] } };
}

const add = (xs: string[], x: string) => (xs.includes(x) ? xs : [...xs, x]);

/** Ride events → award rules. Each is keyed so a resumed sim can replay its stream safely. */
export const awards = {
  slain: (boss: string) => (m: MetaSave) => ({
    ...m,
    bossesSlain: m.bossesSlain + 1,
    scars: m.scars.filter((s) => s !== boss),
    // First Archbishop kill unlocks Hubcap Halo (W1-B gates the card on this flag).
    unlocks: add(m.unlocks, boss + '-slain'),
  }),
  escaped: (boss: string) => (m: MetaSave) => ({ ...m, scars: add(m.scars, boss) }),
  district: (n: number) => (m: MetaSave) => ({ ...m, bestDistrict: Math.max(m.bestDistrict, n) }),
  finished: () => (m: MetaSave) => ({ ...m, finished: m.finished + 1 }),
};

/** New relics and mutations enter the pool on first sighting (idempotent, no ledger needed). */
export function sight(m: MetaSave, ids: readonly string[]): MetaSave {
  const fresh = ids.filter((id) => !m.codex.includes(id));
  return fresh.length ? { ...m, codex: [...m.codex, ...fresh] } : m;
}

/** Tome card ids (fusion tomes and Rites): they enter the codex only once read. */
export const isTomeId = (id: string) => id.startsWith('tome:') || id.startsWith('rite:');
/** Tomes in the codex: read in an earlier ride (at death or the ride's end); they can turn up again. */
export const codexTomes = (m: MetaSave) => m.codex.filter(isTomeId);

/** Unlock strings for buildCourse / createBuild: flags, oath and every card seen. */
export function unlockList(m: MetaSave, oath: OathId): string[] {
  return [...m.unlocks, ...(oath === 'none' ? [] : ['oath:' + oath]), ...m.codex.map((id) => 'seen:' + id)];
}

/** Arcade card line, e.g. "4 rides • War Temple slain ×1". */
export function progressLine(raw: unknown): string | null {
  const m = readMeta(raw);
  if (!m.rides) return null;
  const parts = [m.rides + (m.rides === 1 ? ' ride' : ' rides')];
  if (m.bossesSlain) parts.push('War Temple slain ×' + m.bossesSlain);
  else if (m.scars.length) parts.push('War Temple scarred');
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
