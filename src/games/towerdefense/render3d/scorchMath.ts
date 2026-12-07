// Railgun scorch cooling, kept free of three so it can be unit-tested.
/** a scorch's heat `age` seconds after the slug: 1 fresh, ~0.5 at 3 s, 0 (cauterized) by ~6 s, as the test page's holes */
export function scorchHeat(age: number): number {
  return age < 0 ? 1 : Math.max(0, 1 - age * 0.17);
}
/** the species that wear scorches: the bosses (each brood's Tyrant form) */
export const SCORCHED = new Set(['tyrant', 'molten', 'storm']);
