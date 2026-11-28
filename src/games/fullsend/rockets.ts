import type { Profile } from '../../contracts';

/**
 * The rocket bolted over the back wheel. Full Send owns these (like Cadenza's ships): each one is new art plus its own
 * exhaust, unlocked by a Full Send achievement on top of that achievement's shared Locker reward, and picked on the
 * setup sign. Drawn by `render/rockets.ts`.
 */
export const ROCKETS = [
  { id: 'red', name: 'Red Rocket', achievement: null, hint: 'Starter rocket' },
  { id: 'twin', name: 'Twin Boosters', achievement: 'fs_sky', hint: 'Island Hopper · reach the sky islands' },
  { id: 'firework', name: 'Firework', achievement: 'fs_flips', hint: 'Flip Factory · land 50 flips' },
  { id: 'magma', name: 'Magma Core', achievement: 'fs_matrix', hint: 'Bullet Time · 3 clean leaps in a ride' },
  { id: 'retro', name: 'Moon Rocket', achievement: 'fs_moon', hint: 'Moonshot · ride up to the moon' },
  { id: 'afterburner', name: 'Afterburner', achievement: 'fs_classic', hint: 'The Classic · finish the Classic tour' },
  { id: 'ion', name: 'Ion Drive', achievement: 'fs_golds', hint: 'Medal Rack · win 40 golds' },
] as const;
export type RocketId = typeof ROCKETS[number]['id'];
export const ROCKET_IDS = ROCKETS.map((r) => r.id) as RocketId[];
export const isRocket = (id: unknown): id is RocketId => ROCKET_IDS.includes(id as RocketId);

export const unlockedRockets = (p: Pick<Profile, 'achievements'>) => ROCKETS.filter((r) => !r.achievement || (p.achievements ?? []).includes(r.achievement));
/** The saved rocket if it's still unlocked, else the starter. */
export function selectedRocket(p: Pick<Profile, 'achievements'>, saved: unknown): RocketId {
  return unlockedRockets(p).find((r) => r.id === saved)?.id ?? 'red';
}
/** Unlocked rockets the rider hasn't seen on the setup sign yet (`seen` from the save). */
export const freshRockets = (p: Pick<Profile, 'achievements'>, seen: readonly string[] | undefined): RocketId[] =>
  unlockedRockets(p).filter((r) => r.achievement && !(seen ?? []).includes(r.id)).map((r) => r.id);
