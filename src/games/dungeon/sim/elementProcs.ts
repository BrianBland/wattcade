// Pure, deterministic elemental combat proc helpers for Purgatour.
// Turns weapon elements (storm, frost, fire, venom, arcane) into visible, build-defining combat payoffs
// on crits, Strikes, and status-primed kills, with strict recursion/cap guards so balance stays tight.
import type { Element } from './loot';
import type { ArchetypeId } from './archetypes';

export interface ProcTarget {
  id: number;
  x: number;
  y: number;
  r: number;
  alive: boolean;
  kind: string;
  slowT: number;
  dotT: number;
  dotDps: number;
}

interface ChainResult {
  targets: ProcTarget[];
  pts: Array<{ x: number; y: number }>;
  dmgMult: number;
}

interface AreaProcResult {
  kind: 'frost' | 'fire' | 'venom' | 'arcane';
  color: string;
  radius: number;
  dmgMult: number;
  targets: ProcTarget[];
  pullTiles: number;
  applySlowS: number;
  applyDotS: number;
}

/**
 * Storm chain-lightning proc on crits or Strikes: finds up to `maxJumps` nearby enemies
 * within `jumpRange` tiles starting from `origin` (excluding `origin.id`). Pure.
 */
export function stormChainTargets(
  origin: ProcTarget,
  pool: readonly ProcTarget[],
  maxJumps = 2,
  jumpRange = 4.2,
): ChainResult {
  const visited = new Set<number>([origin.id]);
  const targets: ProcTarget[] = [];
  const pts: Array<{ x: number; y: number }> = [{ x: origin.x, y: origin.y }];
  let cx = origin.x, cy = origin.y;

  for (let jump = 0; jump < maxJumps; jump++) {
    let best: ProcTarget | null = null, bestD = jumpRange;
    for (const e of pool) {
      if (!e.alive || visited.has(e.id)) continue;
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (!best) break;
    visited.add(best.id);
    targets.push(best);
    pts.push({ x: best.x, y: best.y });
    cx = best.x; cy = best.y;
  }
  return { targets, pts, dmgMult: 0.45 };
}

const KILL_PROCS: Partial<Record<Element, Omit<AreaProcResult, 'targets' | 'pullTiles'> & { primedBy: 'slowT' | 'dotT' }>> = {
  frost: { kind: 'frost', primedBy: 'slowT', color: '#7ef2ff', radius: 2.4, dmgMult: 0.38, applySlowS: 1.4, applyDotS: 0 },
  fire: { kind: 'fire', primedBy: 'dotT', color: '#ff7a2a', radius: 2.1, dmgMult: 0.4, applySlowS: 0, applyDotS: 2.0 },
  venom: { kind: 'venom', primedBy: 'dotT', color: '#6dff6d', radius: 2.5, dmgMult: 0.22, applySlowS: 0, applyDotS: 3.0 },
};

/**
 * Status-primed kill burst (Frost shatter / Fire death ignition / Venom spore cloud).
 * Returns null if the slain enemy wasn't primed or element has no on-kill detonation. Pure.
 */
export function onKillElementProc(slain: ProcTarget, element: Element, pool: readonly ProcTarget[]): AreaProcResult | null {
  const p = KILL_PROCS[element];
  if (!p || slain[p.primedBy] <= 0) return null;
  const targets = pool.filter((e) => e.alive && e.id !== slain.id && Math.hypot(e.x - slain.x, e.y - slain.y) <= p.radius + e.r);
  return { ...p, targets, pullTiles: 0 };
}

/**
 * Arcane gravity pulse on crits or Strikes: gently tugs nearby non-boss foes inward and deals splash damage. Pure.
 */
export function arcanePulseProc(
  originX: number,
  originY: number,
  excludeId: number,
  pool: readonly ProcTarget[],
  radius = 2.8,
): AreaProcResult {
  return {
    kind: 'arcane',
    color: '#c77dff',
    radius,
    dmgMult: 0.3,
    targets: pool.filter((e) => e.alive && e.id !== excludeId && Math.hypot(e.x - originX, e.y - originY) <= radius + e.r),
    pullTiles: 0.45,
    applySlowS: 0,
    applyDotS: 0,
  };
}

interface ArchetypeStrikeStyle {
  color: string;
  knockbackMult: number;
  shardCount: number;
}

/** Distinct visual & tactical flavor for Rider Action A (Strike) per Hero Archetype. Pure. */
export const ARCHETYPE_STRIKE: Record<ArchetypeId, ArchetypeStrikeStyle> = {
  rouleur:  { color: '#66d9ff',  knockbackMult: 1.45, shardCount: 0 },
  puncheur: { color: '#ffe45e', knockbackMult: 1.0,  shardCount: 5 },
  grimpeur: { color: '#ff7a2a', knockbackMult: 1.25, shardCount: 0 },
};
