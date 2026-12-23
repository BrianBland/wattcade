// Strike on the battlefield, one look per shape (sim/strike.ts): blades sweeping out around the hero, a heavy shot
// down a line, a wide cone, or a burst on the target. Sizes match what the hit really covered. World pixels, stepped.
import { drawShot32, weaponArt } from './actors32';
import { rotated } from './art32';
import { projectileSprite } from './effects';
import { pixelDisc, pixelLine } from './pixel';
import { colorRamp } from './weapons';
import { ELEMENT_COLORS, type WeaponStyle } from '../sim/loot';
import type { BulletView, Fx } from '../sim/types';

const hash = (i: number, n: number) => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); };
const dot = (g: CanvasRenderingContext2D, x: number, y: number, n: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x - n / 2), Math.round(y - n / 2), n, n); };
/** Part of a circle as chunky pixels, from angle a0 to a1. */
function arc(g: CanvasRenderingContext2D, x: number, y: number, r: number, a0: number, a1: number, n: number, c: string, gap = 0) {
  const steps = Math.max(1, Math.ceil((Math.abs(a1 - a0) * r) / Math.max(1, n)));
  for (let i = 0; i <= steps; i++) { if (gap && Math.floor(i / gap) % 2) continue; const a = a0 + ((a1 - a0) * i) / steps; dot(g, x + Math.cos(a) * r, y + Math.sin(a) * r, n, c); }
}
const shotView: BulletView = { x: 0, y: 0, r: 0.2, friendly: true, style: 'bolt', color: '', angle: 0, age: 0, variant: 0 };
/** The weapon's own shot, as the hero fires it. */
function shot(g: CanvasRenderingContext2D, f: Fx, x: number, y: number, angle: number, age: number, TS: number) {
  const b = shotView; b.x = x / TS; b.y = y / TS; b.style = f.style ?? 'bolt'; b.color = ELEMENT_COLORS[f.element ?? 'normal']; b.angle = angle; b.age = age; b.variant = f.variant;
  if (drawShot32(g, b, TS)) return;
  const c = projectileSprite(b); g.drawImage(c, Math.round(x - c.width / 2), Math.round(y - c.height / 2));
}
/** The weapon itself, thrown (blades and spears); its shot while the art is still loading. */
function thrown(g: CanvasRenderingContext2D, f: Fx, x: number, y: number, angle: number, k: number, TS: number) {
  const a = weaponArt({ base: f.style ?? 'axe', element: f.element ?? 'normal', rarity: f.rarity ?? 0, variant: f.variant });
  if (!a) { shot(g, f, x, y, angle, k, TS); return; }
  const c = rotated(a.c, angle, a.c.width >> 1, a.c.height >> 1);
  g.drawImage(c.c, Math.round(x - c.ox), Math.round(y - c.oy));
}
const TUMBLES: Partial<Record<WeaponStyle, boolean>> = { axe: true, star: true };

export function drawStrikeFx(g: CanvasRenderingContext2D, f: Fx, t: number, TS: number) {
  const k = (t - f.t0) / f.life; if (k < 0 || k > 1) return;
  const p = colorRamp(f.color), out = 1 - (1 - k) ** 3, phase = Math.min(2, Math.floor(k * 3));
  const x = f.x * TS, y = f.y * TS - 6, r = (f.r ?? 3) * TS, ang = f.ang ?? 0, tx = (f.pts?.[0]?.x ?? f.x) * TS, ty = (f.pts?.[0]?.y ?? f.y) * TS;
  // The class colour stays under the hero's feet, so a Strike still reads as this rider's.
  if (f.accent) arc(g, x, f.y * TS + 8, 8 + out * 12, 0, Math.PI * 2, phase ? 1 : 2, f.accent, phase ? 3 : 0);

  if (f.shape === 'spin') {
    const n = 8, R = r * (0.3 + 0.7 * out), turn = ang + out * 2.4;
    for (let i = 0; i < n; i++) {
      const a = turn + (i * Math.PI * 2) / n, bx = x + Math.cos(a) * R, by = y + Math.sin(a) * R, tail = 0.55 * (1 - k * 0.7);
      arc(g, x, y, R - 2, a - tail, a - 0.06, phase === 2 ? 1 : 2, p.dark, phase === 2 ? 2 : 0);
      arc(g, x, y, R, a - tail * 0.7, a - 0.05, phase === 0 ? 3 : 2, phase === 2 ? p.base : p.light, phase === 2 ? 3 : 0);
      if (phase < 2 || i % 2 === 0) thrown(g, f, bx, by, TUMBLES[f.style ?? 'axe'] ? a + t * 16 : a + Math.PI / 2, k, TS);
    }
    return;
  }

  if (f.shape === 'pierce') {
    const ca = Math.cos(ang), sa = Math.sin(ang), wide = Math.max(4, (f.half ?? 0.6) * TS * 2), at = (u: number, v = 0): [number, number] => [x + ca * u - sa * v, y + sa * u + ca * v];
    const head = r * (0.55 + 0.45 * Math.min(1, k * 3)), tail = phase === 0 ? 10 : r * Math.min(1, (k - 0.3) * 1.5);
    // a wake that starts as a hair at the hero and swells toward the point, so the enemies it runs through stay visible
    const wake = (w: number, c: string) => { for (let u = tail; u < head; u += 3) { const [ax, ay] = at(u); dot(g, ax, ay, Math.max(1, Math.round(w * (0.15 + 0.85 * ((u - tail) / Math.max(1, head - tail)) ** 1.5))), c); } };
    if (phase < 2) { const w = wide * (phase ? 0.28 : 0.55); wake(w + 2, p.dark); wake(w, p.base); wake(w * 0.45, p.light); if (!phase) wake(w * 0.2, '#ffffff'); }
    // shock chevrons peeling off the line, then drifting sparks
    for (let i = 0; i < 14; i++) {
      const u = r * ((i + 0.5) / 14), v = (i % 2 ? 1 : -1) * (wide * 0.35 + out * (6 + hash(i, 1) * 12)); if (u > head) continue;
      const [ax, ay] = at(u - out * 6, v); dot(g, ax, ay, phase === 2 ? 1 : 2, i % 3 ? p.base : p.light);
    }
    if (phase < 2) {
      const [hx, hy] = at(head);
      for (const s of [-1, 1]) for (let i = 1; i <= 5; i++) { const [ax, ay] = at(head + 4 - i * 4, s * i * 3); dot(g, ax, ay, 3, i < 3 ? '#ffffff' : p.light); }
      if (f.style === 'spear') thrown(g, f, hx, hy, ang, k, TS); else shot(g, f, hx, hy, ang, k, TS);
    }
    return;
  }

  if (f.shape === 'blast') {
    const half = f.half ?? 0.8, front = r * (0.3 + 0.7 * out);
    for (let i = 0; i < 26; i++) { // the spray: long streaks that slow down and break up
      const a = ang + (hash(i, 2) * 2 - 1) * half * 0.95, d = front * (0.35 + 0.65 * hash(i, 3)), len = (phase === 2 ? 3 : 10) * (0.6 + hash(i, 4)), c = Math.cos(a), s = Math.sin(a);
      if (d < 14) continue;
      pixelLine(g, x + c * (d - len), y + s * (d - len), x + c * d, y + s * d, i % 3 ? p.base : p.light, phase === 2 ? 1 : 2);
      if (i % 3 === 0 && phase < 2) shot(g, f, x + c * d, y + s * d, a, k + i * 0.1, TS);
    }
    arc(g, x, y, front - 3, ang - half, ang + half, 2, p.dark, phase === 2 ? 3 : 0);
    arc(g, x, y, front, ang - half, ang + half, phase === 0 ? 4 : 2, phase === 2 ? p.base : p.light, phase === 2 ? 2 : 0);
    if (phase === 0) for (let i = 0; i < 9; i++) { const a = ang + (i / 8 - 0.5) * half * 1.4, c = Math.cos(a), s = Math.sin(a), l = 18 + (i % 2 ? 6 : 16); pixelLine(g, x + c * 10, y + s * 10, x + c * l, y + s * l, i % 2 ? p.light : '#ffffff', 3); }
    return;
  }

  // burst: it leaves the hero and goes off on the target
  const bolt = f.style === 'spark', R = r * (0.35 + 0.65 * out);
  if (phase === 0) { pixelLine(g, x, y, tx, ty, p.dark, 5); pixelLine(g, x, y, tx, ty, p.base, 3); pixelLine(g, x, y, tx, ty, '#ffffff', 1); }
  arc(g, tx, ty, R - 3, 0, Math.PI * 2, 2, p.dark, phase === 2 ? 3 : 0);
  arc(g, tx, ty, R, 0, Math.PI * 2, phase === 0 ? 4 : 2, phase === 2 ? p.base : p.light, phase === 2 ? 2 : 0);
  const rays = f.style === 'orb' ? 0 : 10;
  for (let i = 0; i < rays; i++) {
    const a = ang + (i * Math.PI * 2) / rays, c = Math.cos(a), s = Math.sin(a), d0 = R * (0.25 + 0.5 * k), d1 = R * (i % 2 ? 0.7 : 0.92); if (d1 <= d0) continue;
    if (bolt) { const m = (d0 + d1) / 2, j = (i % 2 ? 5 : -5); pixelLine(g, tx + c * d0, ty + s * d0, tx + c * m - s * j, ty + s * m + c * j, p.light, 2); pixelLine(g, tx + c * m - s * j, ty + s * m + c * j, tx + c * d1, ty + s * d1, p.base, 2); }
    else pixelLine(g, tx + c * d0, ty + s * d0, tx + c * d1, ty + s * d1, i % 2 ? p.base : p.light, phase === 0 ? 3 : 2);
  }
  if (bolt && phase < 2) { // the sky answers
    let ax = tx + 6, ay = ty - 110; for (let i = 1; i <= 7; i++) { const nx = i === 7 ? tx : tx + (hash(i + phase * 9, 5) - 0.5) * 26, ny = ty - 110 + (110 * i) / 7; pixelLine(g, ax, ay, nx, ny, p.base, phase ? 2 : 5); if (!phase) pixelLine(g, ax, ay, nx, ny, '#ffffff', 2); ax = nx; ay = ny; }
  }
  for (let i = 0; i < 18; i++) { // shrapnel: the weapon's own shots for an orb, chips for the rest
    const a = i * 2.39996 + f.t0 * 7, d = R * (0.35 + 0.6 * hash(i, 6)), lift = Math.sin(Math.min(1, k * 1.3) * Math.PI) * (3 + (i % 4) * 3), px = tx + Math.cos(a) * d, py = ty + Math.sin(a) * d - lift;
    if (f.style === 'orb' && i < 7 && phase < 2) shot(g, f, px, py, a, k + i * 0.1, TS); else dot(g, px, py, phase === 2 ? 1 : 2, i % 3 ? p.base : p.light);
  }
  if (phase === 0) { pixelDisc(g, tx, ty, 9, p.light); pixelDisc(g, tx, ty, 5, '#ffffff'); }
}
