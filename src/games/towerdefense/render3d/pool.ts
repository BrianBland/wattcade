// Crowd pool rules, kept free of three and the DOM so they can be unit-tested.
type Slot = { id: number; diedAt: number };
/** a pool member nobody uses: not walking and not a corpse still playing out its death (the world gives a dead alien
 *  id -1 and its death time; it goes back to the pool when the corpse expires, or when its species runs short) */
export function isFree(m: Slot) { return m.id < 0 && m.diedAt < 0; }
/** a member the crowd steps and poses each frame: the living, and corpses (their pieces fly, legs curl, eyes dim) */
export function isPosed(m: Slot) { return m.id >= 0 || m.diedAt >= 0; }
