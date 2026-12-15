import { circle, line, oval, poly, rect, ring, type G, type P } from './prims';

/** What a trail animates with: `speed` m/s (intensity), `color` the rider's, `x0` where it starts (behind the rear wheel). */
export interface TrailCtx { t: number; speed: number; color: string; x0: number }

const N = 14;
const frac = (x: number) => x - Math.floor(x);
const hash = (i: number) => frac(Math.sin(i * 127.1 + 311.7) * 43758.5453);

/**
 * Draws trail `id` streaming back from (x0, −4.5) in rider space. Stateless: each particle's age comes from time and
 * its index. Nothing while stopped; longer and brighter the faster you ride.
 */
export function drawTrail(g: G, id: string, c: TrailCtx) {
  const k = Math.min(1, c.speed / 6);
  if (k <= 0.02 || id === 'none') return;
  const f = TRAILS[id]; if (!f) return;
  g.save(); f(g, c, k); g.restore();
}

/** Particles: `each(i, age, x, y)`; age 0 = just emitted at the wheel, 1 = gone. */
function stream(c: TrailCtx, k: number, rate: number, len: number, each: (i: number, a: number, x: number, y: number) => void) {
  for (let i = 0; i < N; i++) {
    const a = frac(c.t * rate + i / N);
    const x = c.x0 - a * len * (0.5 + k), y = -4.5 + (hash(i + Math.floor(c.t * rate + i / N) * 31) - 0.5) * 3;
    each(i, a, x, y);
  }
}
const alpha = (g: G, a: number, k: number) => { g.globalAlpha = Math.max(0, (1 - a) * k); };

// Showtime confetti (Spin-Fu): a party-cannon burst pops at the wheel every 0.9 s; pieces and a streamer land on the floor.
const SHOW = ['#ff3b7d', '#ffd23b', '#38e8ff', '#ffffff', '#7dffb0'], SHOW_FLOOR = -0.4;
/** A tumbling paper rectangle centred at (x, y); `turn` ∈ 0..1 squashes it as it flips. */
function paper(g: G, col: string, x: number, y: number, s: number, rot: number, turn: number) {
  const w = s, h = s * (0.25 + 0.75 * turn), c = Math.cos(rot), sn = Math.sin(rot);
  const p = (a: number, b: number): P => [x + a * c - b * sn, y + a * sn + b * c];
  poly(g, col, p(-w, -h), p(w, -h), p(w, h), p(-w, h));
}
/** Ballistic arc that always lands on the floor at u = 1: start (x0, y0), horizontal travel dx, up-impulse vy < 0. */
function lob(x0: number, y0: number, dx: number, vy: number, u: number): P {
  const e = 1 - (1 - u) * (1 - u); // drag: fast out, slows down
  return [x0 + dx * e, Math.min(SHOW_FLOOR, y0 + vy * u + (-vy + (-y0 + SHOW_FLOOR)) * u * u)];
}
const fadeOut = (u: number) => (u < 0.75 ? 1 : (1 - u) / 0.25);
function showtimeConfetti(g: G, c: TrailCtx, k: number) {
  const x0 = c.x0, period = 0.9, life = 1.5, now = c.t / period;
  for (let b = Math.floor(now); b > Math.floor(now) - 2; b--) {
    const age = c.t - b * period; if (age < 0 || age > life) continue;
    const u = age / life, pal = [SHOW[0], SHOW[1], SHOW[2], SHOW[4]], i1 = Math.floor(hash(b) * 4), c1 = pal[i1], c2 = pal[(i1 + 1 + Math.floor(hash(b + 9) * 3)) % 4];
    if (age < 0.18) { g.globalAlpha = (1 - age / 0.18) * 0.9 * k; ring(g, '#ffffff', 0.5, x0 - 0.5, -6, 0.8 + (age / 0.18) * 3); circle(g, c1, x0 - 0.5, -6, (1 - age / 0.18) * 1.1); }
    for (let i = 0; i < 6; i++) {
      const h = hash(i + b * 13), [x, y] = lob(x0 - 0.5, -6, -(7 + 15 * h) * (0.55 + 0.45 * k), -(6 + hash(i + b * 3) * 5), u);
      g.globalAlpha = fadeOut(u) * k; paper(g, i % 2 ? c1 : c2, x, y, 1.5, c.t * 7 + i * 2.1 + b, Math.abs(Math.sin(c.t * 9 + i * 1.7 + b)));
    }
    { // streamer: head on a ballistic path, earlier samples as its curling tail, alternating dashes
      const head = (v: number) => lob(x0 - 0.5, -6, -(22 + 6 * k), -14, Math.max(0, v)), pts: P[] = [];
      for (let j = 0; j < 6; j++) { const q = head(u - j * 0.045); pts.push([q[0], q[1] + Math.sin(c.t * 14 - j * 1.4) * 0.9 * (j / 5)]); }
      g.globalAlpha = fadeOut(u) * k; line(g, '#15151c', 1.6, ...pts);
      for (let j = 0; j < 5; j++) line(g, j % 2 ? c1 : c2, 0.9, pts[j], pts[j + 1]);
    }
  }
}

const TRAILS: Record<string, (g: G, c: TrailCtx, k: number) => void> = {
  lightcycle: (g, c, k) => {
    const len = 18 + k * 28;
    for (let i = 0; i < len; i += 2) {
      const fade = (1 - i / len) * k;
      g.globalAlpha = fade * .28; rect(g, c.color, c.x0 - i - 2, -7, 2, 5);
      g.globalAlpha = fade * .9; rect(g, c.color, c.x0 - i - 2, -5.5, 2, 2);
      g.globalAlpha = fade; rect(g, '#e6ffff', c.x0 - i - 2, -5, 2, .5);
    }
  },
  fu_confetti: showtimeConfetti,
  sparks: (g, c, k) => stream(c, k, 1.6, 22, (i, a, x, y) => { alpha(g, a, k); rect(g, i % 3 ? '#ffd23b' : '#ff8a1a', x, y + a * a * 6, 0.7, 0.7); }),
  bubbles: (g, c, k) => stream(c, k, 0.8, 18, (i, a, x, y) => { alpha(g, a, k); g.strokeStyle = '#bfefff'; g.lineWidth = 0.35; g.beginPath(); g.arc(x, y - a * 5, 0.5 + (i % 3) * 0.3, 0, Math.PI * 2); g.stroke(); }),
  confetti: (g, c, k) => stream(c, k, 1, 20, (i, a, x, y) => { alpha(g, a, k); g.save(); g.translate(x, y + a * 4); g.rotate(c.t * 6 + i); rect(g, ['#ff2e93', '#ffd23b', '#00e5ff', '#7dffb0', '#a046ff'][i % 5], -0.5, -0.3, 1, 0.6); g.restore(); }),
  stars: (g, c, k) => stream(c, k, 1.1, 22, (_i, a, x, y) => { alpha(g, a, k); const r = 0.9 * (1 - a * 0.5); poly(g, '#fff3a0', [x, y - r], [x + r * 0.3, y - r * 0.3], [x + r, y], [x + r * 0.3, y + r * 0.3], [x, y + r], [x - r * 0.3, y + r * 0.3], [x - r, y], [x - r * 0.3, y - r * 0.3]); }),
  gold: (g, c, k) => stream(c, k, 1.3, 18, (i, a, x, y) => { alpha(g, a, k); if (i % 4) rect(g, '#ffe066', x, y + a * 3, 0.5, 0.5); else circle(g, '#ffd23b', x, y + a * 4, 0.7); }),
  leaves: (g, c, k) => stream(c, k, 0.7, 20, (i, a, x, y) => { alpha(g, a, k); g.save(); g.translate(x, y + a * 5 + Math.sin(c.t * 4 + i) * 0.8); g.rotate(Math.sin(c.t * 3 + i) * 1.2); g.fillStyle = ['#e8973a', '#c0392b', '#7cb342', '#ffb020'][i % 4]; g.beginPath(); g.ellipse(0, 0, 1, 0.45, 0, 0, Math.PI * 2); g.fill(); g.restore(); }),
  notes: (g, c, k) => stream(c, k, 0.9, 20, (i, a, x, y) => { alpha(g, a, k); const yy = y - a * 4 + Math.sin(c.t * 5 + i) * 0.6, col = i % 2 ? c.color : '#ffffff'; circle(g, col, x, yy, 0.55); line(g, col, 0.25, [x + 0.5, yy], [x + 0.5, yy - 2]); if (i % 3 === 0) line(g, col, 0.35, [x + 0.5, yy - 2], [x + 1.4, yy - 1.5]); }),
  pixels: (g, c, k) => stream(c, k, 1.2, 22, (i, a, x, y) => { alpha(g, a, k); const s = a < 0.5 ? 1 : 0.6; rect(g, i % 2 ? c.color : '#ffffff', Math.round(x), Math.round(y), s, s); }),
  rainbow: (g, c, k) => {
    const len = 14 + k * 24, cols = ['#e8322b', '#ff8a1a', '#ffd23b', '#22b14c', '#2a5bd7', '#a046ff'];
    cols.forEach((col, j) => {
      g.globalAlpha = 0.85 * k; g.strokeStyle = col; g.lineWidth = 0.6; g.beginPath();
      for (let s = 0; s <= 1.0001; s += 0.1) { const x = c.x0 - s * len, y = -6 + j * 0.6 + Math.sin(c.t * 3 - s * 6) * 0.8 * s; if (s === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    });
  },
  embers: (g, c, k) => stream(c, k, 1.4, 16, (i, a, x, y) => { alpha(g, a, k); circle(g, i % 2 ? '#ffd23b' : '#ff8a1a', x, y - a * 6, 0.4 + (1 - a) * 0.5); }),
  cogs: (g, c, k) => stream(c, k, 0.8, 18, (i, a, x, y) => { alpha(g, a, k); g.save(); g.translate(x, y + a * 2); g.rotate(c.t * 3 + i); circle(g, '#c6ccd6', 0, 0, 0.7); circle(g, '#3a3f48', 0, 0, 0.3); g.restore(); }),
  reentry: (g, c, k) => { // Full Send: you brought the burn back from the moon: a plasma sheath, sparks and a smoke ribbon
    const len = 6 + k * 24, x0 = c.x0 + 1.5, y0 = -4.5, w0 = 1.4 + k * 1.4;
    const flick = (i: number) => Math.sin(c.t * 34 + i * 1.9) * 0.45 + Math.sin(c.t * 21 + i * 0.7) * 0.3;
    // smoke ribbon first: thickens, cools, drifts up and away behind the fire
    for (let i = 0; i < 9; i++) {
      const a = (c.t * 0.9 + i / 9) % 1, x = x0 - len * 0.55 - a * (10 + k * 22), y = y0 - a * 3.5 + Math.sin(c.t * 2 + i) * 0.6;
      g.globalAlpha = (1 - a) * 0.55 * k; circle(g, i % 2 ? '#8e8480' : '#a39a96', x, y, 1 + a * 2.6);
    }
    // the sheath: layered tapered cones with flickering edges, red outside to white-hot at the core
    const cone = (col: string, wf: number, lf: number, al: number) => {
      const pts: Array<[number, number]> = [[x0, y0 - w0 * wf]];
      for (let i = 1; i <= 6; i++) { const u = i / 6; pts.push([x0 - len * lf * u, y0 - w0 * wf * (1 - u * 0.85) + flick(i) * u]); }
      for (let i = 6; i >= 1; i--) { const u = i / 6; pts.push([x0 - len * lf * u + 0.6, y0 + w0 * wf * (1 - u * 0.85) + flick(i + 9) * u]); }
      pts.push([x0, y0 + w0 * wf]);
      g.globalAlpha = al * k; poly(g, col, ...pts);
    };
    cone('#b3202c', 1.25, 1, 0.55); cone('#ff5a1a', 1, 0.82, 0.85); cone('#ffb030', 0.72, 0.6, 0.95); cone('#fff3c0', 0.42, 0.36, 1);
    // bow glow where it starts, and sparks flicked off the edges
    g.globalAlpha = 0.45 * k; oval(g, '#ffd86a', x0 + 0.4, y0, 1.4 + w0 * 0.6, w0 * 1.5);
    stream(c, k, 2.2, 14, (i, a, x, y) => { alpha(g, a, k); rect(g, i % 3 ? '#ffd23b' : '#ffffff', x - 2, y - 1 - a * (i % 2 ? 4 : -2), 0.5, 0.5); });
  },
  flames: (g, c) => {
    const hot = Math.max(0, (c.speed - 4) / 6), len = 3 + hot * 14;
    if (hot <= 0) return;
    for (let j = 0; j < 3; j++) { g.globalAlpha = 0.9 * Math.min(1, hot * 2); const l = len * (1 - j * 0.25) + Math.sin(c.t * 30 + j) * 1.2, y = -4.5 + (j - 1) * 0.9; poly(g, ['#ffd23b', '#ff8a1a', '#e8322b'][j], [c.x0 + 0.6, y - 0.8], [c.x0 - l, y], [c.x0 + 0.6, y + 0.8]); }
  },
  lightning: (g, c, k) => {
    if (Math.floor(c.t * 9) % 3 === 0) return; // flicker
    const len = 12 + k * 22; g.globalAlpha = k; g.shadowColor = '#7fe0ff'; g.shadowBlur = 3;
    const pts: Array<[number, number]> = [];
    for (let s = 0; s <= 6; s++) pts.push([c.x0 - (s / 6) * len, -4.5 + (s ? (hash(s + Math.floor(c.t * 9) * 7) - 0.5) * 3 : 0)]);
    line(g, '#dff8ff', 0.5, ...pts);
  },
};
export const TRAIL_IDS = Object.keys(TRAILS);
