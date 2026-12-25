// Value noise and its lattice hash. Terrain is built from these: any change here moves every island and valley.
/** Stable hash of up to three integers to [0, 1). */
export function hash3(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise inside one lattice cell: (xf, yf) into it, between its corners' hashes (y grows from a, b to
 *  c, d). Callers hash the corners themselves: passing the hash in as a function made every game's noise 3x slower. */
export function cellNoise(xf: number, yf: number, a: number, b: number, c: number, d: number): number {
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
