// RIPCORD v3 Rite: what every rite layer draws with. One `Ctx` per frame: the stage context at identity (art px), the
// camera's view, the run frame (hero, foes, level), the render clock and the motion scale.
import type { View } from '../paint/stage';
import type { FoePlace, Level, RunFrame } from '../run/types';
import { floorUnder } from '../rig/foeGore';

export type G = CanvasRenderingContext2D;
/** The run frame fields the rite reads (`DirFrame` satisfies it). */
export type RiteFrame = Pick<RunFrame, 't' | 'hero' | 'level' | 'strikes' | 'freeze'> & {
  foes: readonly (FoePlace & { ally?: boolean })[];
  camera: RunFrame['camera'];
  boss?: { x: number; y: number };
};
export type Ctx = {
  g: G;
  v: View;
  /** Stage size and the play height above the HUD inset (art px). */
  W: number;
  H: number;
  ph: number;
  frame: RiteFrame;
  t: number;
  /** motionScale 0..1. */
  m: number;
};

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const ease = (k: number) => k * k * (3 - 2 * k);
export const easeOut = (k: number) => 1 - (1 - k) * (1 - k);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Stable hash in [0, 1). */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** World point → whole stage pixels. */
export const S = (v: View, x: number, y: number): [number, number] => {
  const [a, b] = v.toScreen(x, y);
  return [Math.round(a), Math.round(b)];
};
/** The standable top under (x, y) (y + `up` so a body standing on it still finds it), or null over a chasm. */
export const floorAt = (level: Level, x: number, y: number, up = 0.05) => floorUnder(level, x, y + up);
/** A placed foe (alive or dying) by sim id. */
export const foeById = (f: RiteFrame, id: number) => f.foes.find((p) => p.id === id);
/** Live hostile foes on the stage. */
export function liveFoes(c: Ctx) {
  const { v } = c;
  return c.frame.foes.filter((p) => p.reaction !== 'dead' && !p.ally && p.x > v.x0 - 0.5 && p.x < v.x1 + 0.5);
}
/** 0..1 how far a light lit `q` s ago has climbed: geometric over 0.2 s (six frames at 30 fps), so a light that
 *  triples a dark stage's mean brightens it ×1.2 a frame, inside the photosensitivity step. Every light that would pop
 *  on in one frame climbs in on it. */
export const rise = (q: number) => (q < 0 ? 0 : Math.min(1, (Math.pow(3, (q + 1 / 30) / 0.2) - 1) / 2));
/** Stepped alpha (full, two thirds, one third): fades stay crisp. */
export const step3 = (a: number) => (a > 0.7 ? 1 : a > 0.38 ? 0.66 : a > 0.05 ? 0.33 : 0);

export const SOUL: Record<string, { c: string; hi: string; lo: string; deep: string }> = {
  Maw: { c: '#ffd576', hi: '#fff1ce', lo: '#c98a2c', deep: '#6a3e10' },
  Blood: { c: '#ff4869', hi: '#ffc2cc', lo: '#b3122f', deep: '#5c0618' },
  Volt: { c: '#75f5fa', hi: '#ffffff', lo: '#2f8fc4', deep: '#12305a' },
  Siren: { c: '#dca4ff', hi: '#fff1ce', lo: '#8a5ac0', deep: '#3a2058' },
};
export const soulOf = (s: string | undefined) => SOUL[s ?? ''] ?? SOUL.Siren;
