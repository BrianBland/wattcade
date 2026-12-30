import type { V8View } from '../sim/v8';
import { ivory } from './art';
import { artOf, inked, mint, unitsOf, type Band } from './hudKit';
import type { Rect } from './layout';
import type { Win } from './reels';
import { IRON, STEEL, mix, plate, px } from './reelsArt';
import { colorOf } from './sigils';
import type { AskPart, Fight, Seal, pedalOf } from './v8View';

// The pixel art of ride and roll: the plates the numbers sit on, their gauges, a boss's bar, the word strip on every
// reel, the L plate and the embers that charge the Rite. What each read says is decided in v8View.ts and leanHud.ts
// lays it out; this file only draws it.

type G = CanvasRenderingContext2D;
/** Strain's one colour, on the reels' HEAVY and the L plate: no soul, button or toll wears it. */
export const HEAT = '#ff6a1f';

/** A dark plate over the world, its corners nicked and `rim` along its foot. */
export function backing(p: G, r: Win, rim: string, alpha = 0.8) {
  p.globalAlpha = alpha;
  px(p, r.x + 1, r.y, r.w - 2, r.h, IRON[0]);
  px(p, r.x, r.y + 1, 1, r.h - 2, IRON[0]);
  px(p, r.x + r.w - 1, r.y + 1, 1, r.h - 2, IRON[0]);
  p.globalAlpha = 1;
  px(p, r.x + 1, r.y + r.h - 1, r.w - 2, 1, rim);
}

/** Where `n` sits on a part's gauge, 0..1: half the ask at the left end, half as much again at the right. */
export function gaugeAt(a: Pick<AskPart, 'lo' | 'hi'>, n: number) {
  const mid = Math.max(1, a.lo ?? a.hi ?? 1);
  return Math.max(0, Math.min(1, (n / mid - 0.5) / 1));
}
/** A part's gauge: the window he should be in, lit, and a needle where he is. */
export function gaugeArt(p: G, r: Win, a: AskPart, c: string) {
  px(p, r.x, r.y, r.w, r.h, IRON[4]);
  const x0 = a.lo === null ? 0 : Math.round(gaugeAt(a, a.lo) * r.w),
    x1 = a.hi === null ? r.w : Math.round(gaugeAt(a, a.hi) * r.w);
  px(p, r.x + x0, r.y, Math.max(2, x1 - x0), r.h, a.move ? '#24584a' : '#3c9a78');
  px(p, r.x + x0, r.y, Math.max(2, x1 - x0), 1, mint);
  const nx = r.x + Math.min(r.w - 2, Math.round(gaugeAt(a, a.now) * r.w));
  px(p, nx - 1, r.y - 2, 4, r.h + 4, IRON[0]);
  px(p, nx, r.y - 1, 2, r.h + 2, c);
}

/** A window's bezel under a seal: [outer, inner, highlight]. */
export function sealRim(s: Seal): [string, string, string] {
  if (s.kind === 'hot') return s.live ? [mix(HEAT, IRON[0], 0.4), HEAT, '#ffc08a'] : [mix(HEAT, IRON[0], 0.6), mix(HEAT, IRON[0], 0.4), mix(HEAT, IRON[0], 0.25)];
  if (s.kind === 'cold') return [IRON[1], IRON[3], IRON[4]];
  return [mix(mint, IRON[0], 0.45), mix(mint, IRON[0], 0.15), mint];
}
/** The strip across a window's top that carries its word (BOOST, HEAVY, WEAK: leanHud.ts prints it): its ground and ink. */
export const sealInk = (s: Seal): [string, string] => (s.kind === 'hot' ? [HEAT, '#1a0600'] : s.kind === 'cold' ? [IRON[4], STEEL[3]] : [mint, '#04150d']);
export const SEAL_H = 11;
export function drawSeal(g: G, w: Win, s: Seal) {
  const c = sealInk(s)[0];
  px(g, w.x, w.y, w.w, SEAL_H, c);
  px(g, w.x, w.y, w.w, 1, mix(c, ivory, 0.45));
  px(g, w.x, w.y + SEAL_H, w.w, 1, IRON[0]);
}

/** A boss's bar: a cell per plate in its soul's colour. The live one empties as he is driven back; a missed one stays. */
export function fightArt(p: G, r: Win, f: Fight, t: number, motion: number) {
  const n = f.plates.length,
    gap = 3,
    w = Math.floor((r.w - gap * (n - 1)) / n);
  f.plates.forEach((pl, i) => {
    const x = r.x + i * (w + gap),
      c = colorOf(pl.suit),
      live = i === f.live;
    px(p, x - 1, r.y - 1, w + 2, r.h + 2, live && (!motion || Math.floor(t * 3) % 2 === 0) ? ivory : IRON[0]);
    px(p, x, r.y, w, r.h, '#1a1016');
    if (pl.state === 'broken') {
      // Snapped: two dull stubs with a gap between them.
      px(p, x, r.y + r.h - 2, Math.round(w * 0.4), 2, mix(c, IRON[0], 0.55));
      px(p, x + Math.round(w * 0.62), r.y + r.h - 2, Math.round(w * 0.38), 2, mix(c, IRON[0], 0.55));
      return;
    }
    const full = Math.round(w * (1 - pl.k));
    px(p, x, r.y, full, r.h, pl.state === 'missed' ? mix(c, IRON[1], 0.45) : c);
    px(p, x, r.y, full, 1, mix(c, ivory, 0.55));
    if (live && full > 1 && pl.k > 0) px(p, x + full - 1, r.y, 1, r.h, ivory);
  });
}

type Pedal = NonNullable<ReturnType<typeof pedalOf>>;
/** The L plate (art px): heat-rimmed while there is a load to drop, steel while it re-arms. */
export function pedalArt(p: G, r: Win, pedal: Pedal) {
  const c = pedal.word === 'Arm' ? STEEL[3] : HEAT;
  plate(p, r.x, r.y, r.w, r.h, pedal.word === 'Ease' ? '#2a1008' : IRON[2], c, mix(c, IRON[0], 0.6));
  keyArt(p, r.x + 3, r.y + 3, c);
}
/** A paddle's key cap, `KEY` art px square; its letter goes on crisp (keyText). */
const KEY = 11;
export function keyArt(p: G, x: number, y: number, c: string) {
  px(p, x, y, KEY, KEY, IRON[0]);
  px(p, x + 1, y + 1, KEY - 2, KEY - 2, c);
  px(p, x + 1, y + 1, KEY - 2, 1, mix(c, ivory, 0.5));
}
export function keyText(g: G, b: Band, x: number, y: number, letter: 'L' | 'R') {
  const c = unitsOf(b, x + KEY / 2, y + KEY / 2);
  inked(g, letter, c.x, c.y + 1, 17, IRON[0], 20, 'center', 0);
}
export function pedalText(g: G, b: Band, r: Rect, pedal: Pedal) {
  const a = artOf(b, r),
    at = unitsOf(b, a.x + 3 + KEY + 2, a.y + 3 + KEY / 2);
  keyText(g, b, a.x + 3, a.y + 3, 'L');
  inked(g, pedal.word, at.x, at.y + 1, 17, ivory, r.x + r.w - 5 - at.x, 'left');
  if (pedal.watts) inked(g, pedal.watts, r.x + r.w / 2, r.y + r.h * 0.72, 18, pedal.word === 'Ease' ? HEAT : mint, r.w - 8);
}

/** Work above the plan flows into the medallion: embers close on it, only while a load is being ridden. */
export function riteSparks(p: G, md: Win, v: V8View, t: number, motion: number) {
  const held = v.sockets.reduce((m, k) => Math.max(m, k.held), 0);
  if (!motion || held <= 0.05 || v.strain.applied <= 0 || v.rite >= 1) return;
  const cx = md.x + md.w / 2,
    cy = md.y + md.h / 2,
    R = Math.min(md.w, md.h) / 2;
  for (let k = 0; k < 7; k++) {
    const u = (t * 0.9 + k * 0.381) % 1,
      a = k * 2.4 + Math.floor(t * 0.9 + k * 0.381) * 1.7;
    const d = R * (1.05 - 0.6 * u);
    p.globalAlpha = held * Math.min(1, u * 4) * (1 - u * 0.3);
    px(p, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2, 2, u > 0.6 ? '#ffd0a0' : HEAT);
  }
  p.globalAlpha = 1;
}
