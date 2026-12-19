import type { Soul } from './types';

export type { Soul };
export const souls = ['Wolf', 'Blood', 'Storm', 'Bell'] as const satisfies readonly Soul[];
export const sockets = [
  { face: 'y', arrow: 'up' },
  { face: 'z', arrow: 'left' },
  { face: 'a', arrow: 'right' },
  { face: 'b', arrow: 'down' },
] as const;
export const mutations = {
  Kennel: 'Trade a Blood tooth for Wolf',
  Copper: '+1 Storm • Lightning opens wounds',
  Litter: '+1 Wolf • Pairs add pups to cuts',
  Choir: '+1 Bell • Echo two attacks',
  Fangs: '+1 Wolf • Wolves strike twice',
  Conductor: '+1 Blood • Wounds call lightning',
  'Black mass': 'Rainbows fire twice',
  'Pack lord': 'Each wolf calls a pack',
  'Moon howl': 'Wolf copies your last strike',
  'Thunder god': 'Storm strikes three times',
  Supercell: 'Storm also calls a pack',
  Sanctuary: 'Add two Bell teeth',
  Dynamo: 'Add two Storm teeth',
  'Red tide': 'Add two Blood teeth',
} as const;
export type Mod = keyof typeof mutations;

// Two extra teeth belong to the local enemy faction (stage.faction).
export function teeth(local: Soul, mods: readonly Mod[]): Soul[] {
  const pool: Soul[] = [...souls, 'Wolf', mods.includes('Kennel') ? 'Wolf' : 'Blood', local, local];
  if (mods.includes('Sanctuary')) pool.push('Bell', 'Bell');
  if (mods.includes('Dynamo')) pool.push('Storm', 'Storm');
  if (mods.includes('Red tide')) pool.push('Blood', 'Blood');
  if (mods.includes('Copper')) pool.push('Storm');
  if (mods.includes('Litter')) pool.push('Wolf');
  if (mods.includes('Choir')) pool.push('Bell');
  if (mods.includes('Fangs')) pool.push('Wolf');
  if (mods.includes('Conductor')) pool.push('Blood');
  return pool;
}
export function draw(wheel: readonly Soul[], rng: () => number, discard?: Soul): Soul {
  const pool = discard ? wheel.filter((x) => x !== discard) : wheel;
  return pool[Math.floor(rng() * pool.length)];
}

export type Hand = {
  name: 'Rainbow' | 'Pair' | 'Two pair' | 'Triple' | 'Quartet';
  strength: number;
  lead: Soul;
  partner?: Soul;
  count: number;
  passive: string;
};
export function resolve(slots: readonly Soul[]): Hand {
  const types = Array.from(new Set(slots));
  const count = (type: Soul) => slots.filter((s) => s === type).length;
  types.sort((a, b) => count(b) - count(a));
  const [lead, second] = types;
  const n = count(lead);
  const base = { lead, count: n };
  if (n === 4) return { ...base, name: 'Quartet', strength: 5, passive: 'Every pulse unleashes a swarm' };
  if (n === 3) return { ...base, name: 'Triple', strength: 4, passive: 'Faster pulses • cleave' };
  if (n === 1) return { ...base, name: 'Rainbow', strength: 1, passive: 'All four fire together' };
  if (count(second) === 2)
    return { ...base, name: 'Two pair', strength: 3, partner: second, passive: 'Both pairs fire together' };
  return { ...base, name: 'Pair', strength: 2, passive: lead + ' hits twice as hard' };
}
export const finishers: Record<Soul, string> = { Wolf: 'Fenrir', Blood: 'Blood moon', Storm: 'Tempest', Bell: 'Requiem' };

export function strikes(draw: Soul, mods: Mod[], history: Soul[]): Soul[] {
  // Replay original attacks only. Echoes and cross-family triggers cannot recurse.
  const previous = history.at(-1);
  if (draw === 'Bell') return previous ? history.slice(mods.includes('Choir') ? -2 : -1).reverse() : ['Bell'];
  const hits = [draw] as Soul[];
  if (draw === 'Wolf') {
    if (mods.includes('Fangs')) hits.push('Wolf');
    if (mods.includes('Pack lord')) hits.push('Wolf', 'Wolf');
    if (mods.includes('Moon howl') && previous) hits.push(previous);
  }
  if (draw === 'Storm') {
    if (mods.includes('Thunder god')) hits.push('Storm', 'Storm');
    if (mods.includes('Supercell')) hits.push('Wolf', 'Wolf');
    if (mods.includes('Copper')) hits.push('Blood');
  }
  if (hits.includes('Blood') && mods.includes('Conductor')) hits.push('Storm');
  return hits;
}

/** The two options of the ride's nth mutation draft. The third offers the seal's legendary if it was cracked. */
export function draftOptions(n: number, mods: readonly Mod[], rng: () => number, rare: boolean, seal: 'Wolf' | 'Storm'): [Mod, Mod] {
  const legendary: Mod =
    seal === 'Wolf' ? (rng() < 0.5 ? 'Pack lord' : 'Moon howl') : rng() < 0.5 ? 'Thunder god' : 'Supercell';
  return n === 0
    ? ['Kennel', rng() < 0.5 ? 'Copper' : 'Dynamo']
    : n === 1
      ? [mods.includes('Kennel') ? 'Litter' : 'Red tide', rng() < 0.5 ? 'Choir' : 'Sanctuary']
      : [mods.includes('Kennel') ? 'Fangs' : 'Conductor', rare ? legendary : 'Black mass'];
}
