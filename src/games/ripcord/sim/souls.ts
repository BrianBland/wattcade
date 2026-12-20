import type { Compound, Rune, Soul } from './types';

// Souls, compounds and the diamond (v4, pure and sim-safe). Flesh: Maw, Blood. Machine: Volt, Siren.
// Opposites cross flesh and machine (Maw↔Siren, Blood↔Volt): a reel that lands one beside a held
// opposite burns out. A learned pair of adjacent, non-opposite souls fuses into one compound socket.

export const SOUL_LIST = ['Maw', 'Blood', 'Volt', 'Siren'] as const satisfies readonly Soul[];
export const COMPOUND_LIST = ['Frenzy', 'Grinder', 'Banshee', 'Feedback'] as const satisfies readonly Compound[];
export const PARENTS: Readonly<Record<Compound, readonly [Soul, Soul]>> = {
  Frenzy: ['Maw', 'Blood'],
  Grinder: ['Maw', 'Volt'],
  Banshee: ['Blood', 'Siren'],
  Feedback: ['Volt', 'Siren'],
};
export const OPPOSITE: Readonly<Record<Soul, Soul>> = { Maw: 'Siren', Siren: 'Maw', Blood: 'Volt', Volt: 'Blood' };
export const FLESH: readonly Soul[] = ['Maw', 'Blood'];

export const isCompound = (r: Rune | null | undefined): r is Compound => !!r && r in PARENTS;
/** The souls a rune carries: one for a soul, two for a compound. */
export const parentsOf = (r: Rune): readonly Soul[] => (isCompound(r) ? PARENTS[r] : [r]);
/** The compound two souls fuse into, if any (order-free). Opposites and twins never fuse. */
export function compoundOf(a: Soul, b: Soul): Compound | undefined {
  for (const c of COMPOUND_LIST) {
    const [x, y] = PARENTS[c];
    if ((a === x && b === y) || (a === y && b === x)) return c;
  }
  return undefined;
}
/** The soul a renderer without compound art draws for a rune (its first parent). */
export const soulOfRune = (r: Rune): Soul => (isCompound(r) ? PARENTS[r][0] : r);
/** Plain souls oppose; compounds are stable and never burn. */
export const opposes = (a: Rune, b: Rune) => !isCompound(a) && !isCompound(b) && OPPOSITE[a] === b;

/**
 * The diamond: Y top (0), Z left (1), A right (2), B bottom (3). Clockwise from the top: Y, A, B, Z.
 * Each socket touches the two beside it on the ring; Y–B and Z–A face each other across it.
 */
export const RING = [0, 2, 3, 1] as const;
export const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [2, 1],
  [0, 3],
  [0, 3],
  [2, 1],
];

/** Where a clockwise recipe sits on the ring (its first socket), or -1. Spinning sockets (`live` false) never match. */
export function recipeAt(slots: readonly Rune[], recipe: readonly Rune[], live?: readonly boolean[]): number {
  if (!recipe.length || recipe.length > RING.length) return -1;
  for (let start = 0; start < RING.length; start++) {
    let ok = true;
    for (let k = 0; k < recipe.length && ok; k++) {
      const i = RING[(start + k) % RING.length];
      ok = slots[i] === recipe[k] && (!live || live[i]);
    }
    if (ok) return RING[start];
  }
  return -1;
}

/** Hand-rank counts: each socket adds one to every soul it carries (a compound counts for both parents). */
export function soulCounts(slots: readonly Rune[]): Record<Soul, number> {
  const n = { Maw: 0, Blood: 0, Volt: 0, Siren: 0 } as Record<Soul, number>;
  for (const r of slots) for (const s of parentsOf(r)) n[s]++;
  return n;
}
