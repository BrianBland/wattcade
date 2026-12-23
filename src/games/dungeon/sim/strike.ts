// Strike (button A) follows the weapon in hand: four shapes across the ten weapon families, sized by the weapon's
// steady output so it is worth about the same with any of them. Pure and deterministic; sim.ts applies the hits.
import { ELEMENT_COLORS, weaponScore, type Element, type Weapon, type WeaponStyle } from './loot';

/** spin = blades all around you, pierce = one long line, blast = a wide cone, burst = goes off on the target. */
export type StrikeShape = 'spin' | 'pierce' | 'blast' | 'burst';
export const STRIKE_SHAPE: Record<WeaponStyle, StrikeShape> = {
  axe: 'spin', star: 'spin', knife: 'spin',
  arrow: 'pierce', spear: 'pierce',
  pellet: 'blast', flame: 'blast',
  bolt: 'burst', spark: 'burst', orb: 'burst',
};
export const STRIKE_NAMES: Record<StrikeShape, string> = { spin: 'Spin', pierce: 'Pierce', blast: 'Blast', burst: 'Burst' };
/** Strike's colour is the weapon's element; plain steel strikes gold so it never looks dull. */
export const STRIKE_COLORS: Record<Element, string> = { ...ELEMENT_COLORS, normal: '#ffd84a' };

/** Sizes in tiles, angles in radians. */
export interface StrikeCfg {
  spinRadius: number;
  pierceLen: number; pierceHalf: number;
  blastLen: number; blastHalf: number;
  burstRange: number; burstRadius: number;
}
export interface StrikeFoe { x: number; y: number; r: number }
export interface StrikeAim<T> {
  /** Everyone hit; the enemy it was aimed at comes first. */
  hits: T[];
  angle: number;
  /** Where the hit spreads from: the hero, or the target for a burst. */
  cx: number; cy: number;
}

/** What one shot interval of steady fire is worth with this weapon (chain, blast and pierce included; shrine
 *  upgrades are left out because the hero's own damage already counts them, and unique tricks don't fire here). */
export function strikePower(w: Weapon): number {
  return weaponScore({ ...w, plus: 0, unique: undefined }) / 10;
}

/** How close an enemy's edge must be for Strike to fire. `widen` is the skill tree's size bonus (1 = none). */
export function strikeReach(shape: StrikeShape, c: StrikeCfg, widen = 1): number {
  return shape === 'spin' ? c.spinRadius * widen : shape === 'pierce' ? c.pierceLen : shape === 'blast' ? c.blastLen : c.burstRange;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Aim a Strike from (hx, hy) at `prefer` when it is in reach, else at the nearest enemy, and list who it hits.
 * Null when nobody is in reach (the button stays dark and the charge is kept).
 */
export function aimStrike<T extends StrikeFoe>(shape: StrikeShape, c: StrikeCfg, hx: number, hy: number, pool: readonly T[], prefer: T | null = null, widen = 1): StrikeAim<T> | null {
  const reach = strikeReach(shape, c, widen), gap = (e: T) => Math.hypot(e.x - hx, e.y - hy) - e.r;
  let target: T | null = null, best = reach;
  for (const e of pool) { const d = gap(e); if (d < best) { best = d; target = e; } }
  if (prefer && pool.includes(prefer) && gap(prefer) < reach) target = prefer;
  if (!target) return null;
  const angle = Math.atan2(target.y - hy, target.x - hx), ux = Math.cos(angle), uy = Math.sin(angle);
  const cx = shape === 'burst' ? target.x : hx, cy = shape === 'burst' ? target.y : hy;
  const inside = (e: T): boolean => {
    const dx = e.x - cx, dy = e.y - cy, d = Math.hypot(dx, dy);
    if (shape === 'spin') return d < c.spinRadius * widen + e.r;
    if (shape === 'burst') return d < c.burstRadius * widen + e.r;
    if (shape === 'pierce') {
      const along = dx * ux + dy * uy, off = Math.abs(dx * uy - dy * ux), half = c.pierceHalf * widen;
      return along > -e.r && along < c.pierceLen + e.r && off < half + e.r;
    }
    if (d < e.r + 0.5) return true; // toe to toe: a cone can't miss
    const half = Math.min(Math.PI, c.blastHalf * widen);
    return d < c.blastLen + e.r && Math.abs(wrap(Math.atan2(dy, dx) - angle)) < half + Math.asin(Math.min(1, e.r / d));
  };
  const hits = [target];
  for (const e of pool) if (e !== target && inside(e)) hits.push(e);
  return { hits, angle, cx, cy };
}
