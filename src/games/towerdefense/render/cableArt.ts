import type { Pt } from '../sim/road';
import { PAD_R } from '../sim/road';
import { cableRoadClear, cableRuns, cableRoutes, deckSides, onDeckSide, polyLength, sliceArc, along, type CableRun } from './cables';
import type { TdLevel } from '../sim/level';

/** What the cables show: off (dynamo stalled), low (under the towers' rated power), ok, over (overclocked: towers run
 *  faster on the extra watts), overdrive (sprinting). `amount` 0..1 says how far into low/over the rider is. */
export type PowerKind = 'off' | 'low' | 'ok' | 'over' | 'overdrive';
export interface PowerState { kind: PowerKind; amount: number }
/** The ok band around rated power (grid 1 = the towers' rated speed). */
export const POWER_OK_LOW = 0.9, POWER_OK_HIGH = 1.08;
export function powerState(grid: number, stalled: boolean, overdrive: boolean, maxBoost = 1.6): PowerState {
  if (overdrive && grid > 0) return { kind: 'overdrive', amount: 1 };
  if (stalled || grid <= 0) return { kind: 'off', amount: 1 };
  if (grid < POWER_OK_LOW) return { kind: 'low', amount: Math.min(1, (POWER_OK_LOW - grid) / (POWER_OK_LOW - 0.3)) };
  if (grid > POWER_OK_HIGH) return { kind: 'over', amount: Math.min(1, (grid - POWER_OK_HIGH) / Math.max(0.05, maxBoost - POWER_OK_HIGH)) };
  return { kind: 'ok', amount: 0 };
}
/** The socket lamp on each tower's cable: colour, brightness 0..1 at time t, and whether pulses run down the cable. */
export function lampLook(p: PowerState, t: number): { color: string; on: number; pulses: boolean } {
  switch (p.kind) {
    case 'ok': return { color: '#7dff9a', on: 0.55, pulses: false };
    case 'low': { const hz = 1.2 + 2.6 * p.amount; return { color: '#ffb020', on: Math.sin(t * hz * Math.PI * 2) > -0.2 ? 1 : 0.12, pulses: false }; }
    case 'off': return { color: '#ff4a3a', on: Math.sin(t * 2.5 * Math.PI * 2) > -0.5 ? 1 : 0.1, pulses: false };
    case 'over': return { color: '#7ff2ff', on: 0.85 + 0.15 * p.amount, pulses: true };
    case 'overdrive': return { color: '#ffd36a', on: 1, pulses: true };
  }
}

/** A run cut into the stretches on open ground and those clamped along a bridge deck's side (drawn above the deck). */
export interface CablePiece { pts: Pt[]; load: number; bridge: boolean }
export function splitAtBridges(run: CableRun, onBridge: (p: Pt) => boolean): CablePiece[] {
  const len = polyLength(run.pts), n = Math.max(2, Math.ceil(len / 0.25)), out: CablePiece[] = [];
  let from = 0, cur = onBridge(along(run.pts, len, 0.5 / n));
  for (let i = 1; i <= n; i++) {
    const b = i < n && onBridge(along(run.pts, len, (i + 0.5) / n));
    if (i === n || b !== cur) { const a = from * len / n, z = i * len / n; if (z - a > 0.05) out.push({ pts: sliceArc(run.pts, a, z), load: run.load, bridge: cur }); from = i; cur = b; }
  }
  return out;
}
/** Every run's pieces for a level and its built pads, plus the splice and socket spots. */
export function cablePlan(level: TdLevel, built: ReadonlySet<number>) {
  const sides = deckSides(level), clear = cableRoadClear(level);
  const runs = cableRuns(cableRoutes(level), built);
  const pieces = runs.flatMap((r) => splitAtBridges(r, (p) => onDeckSide(sides, p, clear)));
  const splices = runs.filter((r) => r.spliced).map((r) => ({ at: r.pts[0], dir: dirAt(r.pts, 0) }));
  // a socket where each built tower's cable enters its clearing; its lamp is drawn live
  const sockets = cableRoutes(level).filter((r) => built.has(r.pad)).map((r) => {
    const pad = level.pads[r.pad], f = Math.max(0, 1 - (PAD_R + 0.7) / r.length), at = along(r.pts, r.length, f);
    return { pad: r.pad, at, dir: Math.atan2(pad.y - at.y, pad.x - at.x) };
  });
  return { pieces, splices, sockets };
}
const dirAt = (pts: readonly Pt[], i: number) => { const a = pts[Math.min(i, pts.length - 2)], b = pts[Math.min(i, pts.length - 2) + 1]; return Math.atan2(b.y - a.y, b.x - a.x); };
