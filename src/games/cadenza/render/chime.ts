// In-key pickup chimes (pure, unit-tested): the chain climbs the song's own pentatonic scale instead of one fixed to C.

/** Tonic pitch class (0 = C) and mode of a Camelot key (`8B` = C major, `8A` = A minor); null if unparseable. */
export function camelotTonic(key: string | undefined): { pc: number; minor: boolean } | null {
  const m = /^(1[0-2]|[1-9])([AB])$/.exec((key ?? '').trim().toUpperCase());
  if (!m) return null;
  const major = (((7 * (Number(m[1]) - 8)) % 12) + 12) % 12; // each Camelot step is a fifth; 8B = C
  return m[2] === 'B' ? { pc: major, minor: false } : { pc: (major + 9) % 12, minor: true }; // nA = relative minor of nB
}

const MAJOR = [0, 2, 4, 7, 9], MINOR = [0, 3, 5, 7, 10];

/**
 * Pitch ratio for pickup `step` of a chain (the `coin` chime is tuned to C): the step-th note of the key's major or
 * minor pentatonic, the tonic folded to within a tritone of C so the chime keeps its register. No key: C major.
 */
export function chimeRatio(step: number, key?: string): number {
  const k = camelotTonic(key) ?? { pc: 0, minor: false };
  const scale = k.minor ? MINOR : MAJOR, i = ((Math.floor(step) % 5) + 5) % 5;
  const tonic = k.pc > 6 ? k.pc - 12 : k.pc;
  return 2 ** ((tonic + scale[i]) / 12);
}
