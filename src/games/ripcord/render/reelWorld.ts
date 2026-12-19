import type { State } from '../sim/game';
import { passTimes, type Reel } from '../sim/reel';
import type { Soul } from '../sim/types';
import { colors, ivory } from './art';
import type { Layout, Rect } from './layout';
import { decidingOf, landingOf, payoffTier, type Landing } from './reels';
import { DECK_PX, IRON, PixelLayer, mix } from './reelsArt';

// The world answers the reels (deck-owned, drawn after both HUD bands, in art pixels on the same grid
// as the stage and the deck). While the deciding reel crawls, the world falls into stepped darkness
// round a spotlight on the hero, a thread of light in the match's colour runs from the reel up to his
// halo, and a ring on the halo ratchets with every rune that clicks past, so the eye travels reel →
// hero → reel. When a set lands: a streak fires from each matched window into the hero, his halo
// rings out, coins and sparks of the soul's colour burst up out of the deck into the world band and
// the world's edges glow; a triple, a quartet and a jackpot escalate. A miss snuffs the halo ring.
// Flashes, coins and the streak scale with `motionScale` (reduced motion keeps the still glows).

type G = CanvasRenderingContext2D;
/** The hero's hood in design units and the size of his backlight (renderer: from `heroFocus`). */
export type HeroMark = { x: number; y: number; r: number };
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const layer = new PixelLayer();
export function disposeReelWorld() {
  layer.release();
}

/** Seconds the payoff plays, by tier (1 pair … 4 jackpot quartet). */
export const payoffS = (tier: number) => 0.7 + 0.18 * tier;
/** Coins per matched window, by tier. */
export const coinsPer = (tier: number) => 4 + 3 * tier;

/** Is there anything for the world to show at this moment? (cheap; the HUD skips the layer otherwise). */
export function worldActive(s: Pick<State, 't' | 'reels' | 'slots'>): boolean {
  if (decidingOf(s)) return true;
  const land = landingOf(s);
  if (!land) return false;
  if (land.kind === 'hit') return land.age < payoffS(payoffTier(land));
  return land.kind === 'miss' && land.age < 0.3;
}

/** A small deterministic stream per (reel, socket), so coins fly the same way on every replay. */
function stream(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return ((a >>> 0) % 10007) / 10007;
  };
}

export type Coin = { x: number; y: number; spark: boolean; spin: number; alpha: number };
/**
 * Coins for a hit, in art px relative to the layer: launched from the top of each matched window,
 * ballistic, gone by their life. Pure (tested): positions depend only on the landing and its age.
 */
export function coinsOf(land: Landing, windows: Record<number, { x: number; y: number; w: number }>): Coin[] {
  const tier = payoffTier(land);
  if (land.kind !== 'hit' || land.age < 0) return [];
  const out: Coin[] = [];
  const a = land.age;
  land.sockets.forEach((socket, rank) => {
    const w = windows[socket];
    if (!w) return;
    const rnd = stream(land.reel.id * 977 + socket * 131 + 7);
    const n = coinsPer(tier);
    const at = a - 0.05 * rank;
    if (at < 0) return;
    for (let i = 0; i < n; i++) {
      const life = 0.55 + 0.1 * tier + 0.15 * rnd();
      const x0 = w.x + w.w * (0.2 + 0.6 * rnd());
      const vx = (rnd() - 0.5) * (60 + 14 * tier);
      const vy = -(105 + 70 * rnd() + 28 * tier);
      const grav = 300;
      const spin = rnd() * 4;
      const spark = i % 3 === 2;
      if (at > life) continue;
      const q = at / life;
      out.push({
        x: x0 + vx * at,
        y: w.y + vy * at + 0.5 * grav * at * at,
        spark,
        spin: Math.floor(at * 18 + spin) % 4,
        // Blink out over the last quarter of the life.
        alpha: q < 0.75 ? 1 : Math.floor(at * 30) % 2 ? 0.35 : 1,
      });
    }
  });
  return out;
}

/** Bresenham line of 1-px dots. `every` thins it into a dotted thread. */
function lineArt(g: G, x0: number, y0: number, x1: number, y1: number, c: string, w = 1) {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0),
    dy = -Math.abs(y1 - y0),
    sx = x0 < x1 ? 1 : -1,
    sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  g.fillStyle = c;
  const off = Math.floor((w - 1) / 2);
  for (let guard = 0; guard < 4000; guard++) {
    g.fillRect(x0 - off, y0, w, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}
function ringArt(g: G, cx: number, cy: number, r: number, c: string) {
  g.fillStyle = c;
  const r2o = (r + 0.5) ** 2,
    r2i = (r - 0.5) ** 2;
  const R = Math.ceil(r) + 1;
  for (let y = -R; y <= R; y++)
    for (let x = -R; x <= R; x++) {
      const d = x * x + y * y;
      if (d <= r2o && d > r2i) g.fillRect(Math.round(cx) + x, Math.round(cy) + y, 1, 1);
    }
}

const ticks = new WeakMap<Reel, number[]>();
function tickPulse(r: Reel, t: number): { k: number; n: number } {
  let list = ticks.get(r);
  if (!list) ticks.set(r, (list = passTimes(r)));
  let last = r.start,
    n = 0;
  for (const at of list)
    if (at <= t) {
      last = at;
      n++;
    }
  return { k: clamp01(1 - (t - last) / 0.12), n };
}

/**
 * Stepped darkness over the world band with an elliptical spotlight on (cx, cy): three hard bands
 * (art px rows), alpha `out` beyond the last.
 */
function spotlight(g: G, band: Rect, cx: number, cy: number, rx: number, ry: number, out: number) {
  const radii = [1, 1.4, 1.9];
  const alpha = [0, out * 0.35, out * 0.65, out];
  for (let y = Math.floor(band.y); y < band.y + band.h; y++) {
    const dy = y + 0.5 - cy;
    // Half widths of each ellipse on this row (-1 when the row misses it).
    const hw = radii.map((k) => {
      const q = 1 - (dy / (ry * k)) ** 2;
      return q > 0 ? rx * k * Math.sqrt(q) : -1;
    });
    for (let b = 3; b >= 0; b--) {
      // Band b spans outside ellipse b-1 (or everything for b=3) and inside ellipse b (b<3).
      const inner = b === 0 ? -1 : hw[b - 1];
      const outer = b === 3 ? Infinity : hw[b];
      if (alpha[b] <= 0 || outer < 0) continue;
      g.fillStyle = 'rgba(6,3,12,' + alpha[b].toFixed(3) + ')';
      const L = outer === Infinity ? band.x : Math.round(cx - outer),
        Rr = outer === Infinity ? band.x + band.w : Math.round(cx + outer);
      if (inner < 0) g.fillRect(L, y, Rr - L, 1);
      else {
        const il = Math.round(cx - inner),
          ir = Math.round(cx + inner);
        g.fillRect(L, y, il - L, 1);
        g.fillRect(ir, y, Rr - ir, 1);
      }
    }
  }
}

/** Draw the world's answer to the reels (after the HUD bands). No-op when nothing is happening. */
export function drawReelWorld(g: G, s: Pick<State, 't' | 'reels' | 'slots'>, l: Layout, motion: number, hero: HeroMark | null) {
  if (!worldActive(s)) return;
  const k = l.scale / DECK_PX;
  const W = Math.ceil(l.W * k),
    H = Math.ceil(l.H * k);
  const p = layer.ensure(W, H);
  if (!p) return;
  const art = (r: Rect): Rect => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
  const band = { x: 0, y: Math.round(l.world.top * k), w: W, h: Math.round(l.world.bottom * k) - Math.round(l.world.top * k) };
  const h = hero ? { x: hero.x * k, y: hero.y * k, r: Math.max(5, hero.r * k) } : null;
  // His halo sits behind the hood: about 0.4 of the backlight's radius.
  const halo = h ? { x: h.x, y: h.y - 0.15 * h.r, r: Math.max(5, Math.round(0.42 * h.r)) } : null;
  const t = s.t;
  const dec = decidingOf(s);
  const land = landingOf(s);
  if (dec) {
    const d = dec.d;
    const match = dec.reel.match as Soul;
    const c = colors[match];
    const pulse = dec.landed ? { k: 0, n: 0 } : tickPulse(dec.reel, t);
    // The world falls back round a spotlight on the hero (no hero on stage: a plain stepped vignette).
    if (h) spotlight(p, band, h.x, h.y + 0.7 * h.r, 2.4 * h.r, 2.7 * h.r, 0.56 * d);
    else spotlight(p, band, W / 2, band.y + band.h / 2, W * 0.36, band.h * 0.5, 0.42 * d);
    if (!dec.landed && halo) {
      // A thread of light from the deciding reel's top bezel to his halo, beating on each tick.
      const win = art(l.reels[dec.index]);
      const sx = win.x + win.w / 2,
        sy = win.y - 3;
      p.globalAlpha = d * (0.22 + 0.3 * pulse.k);
      lineArt(p, sx, sy, halo.x, halo.y, c, 3);
      p.globalAlpha = d * (0.55 + 0.45 * pulse.k);
      lineArt(p, sx, sy, halo.x, halo.y, mix(c, ivory, 0.35));
      if (motion) {
        // Motes ride the thread up into the world.
        for (let i = 0; i < 3; i++) {
          const q = (t * 1.4 + i / 3) % 1;
          const mx = sx + (halo.x - sx) * q,
            my = sy + (halo.y - sy) * q;
          p.globalAlpha = d * (1 - q * 0.5);
          p.fillStyle = ivory;
          p.fillRect(Math.round(mx), Math.round(my), 2, 1);
        }
      }
      // His halo takes the match's colour: a ring and eight teeth that ratchet a notch per rune.
      const rr = halo.r;
      p.globalAlpha = d * (0.5 + 0.5 * pulse.k);
      ringArt(p, halo.x, halo.y, rr, c);
      p.globalAlpha = d * 0.3 * (0.5 + 0.5 * pulse.k);
      ringArt(p, halo.x, halo.y, rr + 2, c);
      p.globalAlpha = d;
      const turn = motion ? (pulse.n * Math.PI) / 8 : 0;
      for (let i = 0; i < 8; i++) {
        const a = turn + (i / 8) * Math.PI * 2;
        const tx = Math.round(halo.x + Math.cos(a) * (rr + 1)),
          ty = Math.round(halo.y + Math.sin(a) * (rr + 1));
        p.fillStyle = IRON[0];
        p.fillRect(tx - 1, ty - 1, 3, 3);
        p.fillStyle = pulse.k > 0.5 ? ivory : c;
        p.fillRect(tx - 1, ty - 1, 2, 2);
      }
    }
    p.globalAlpha = 1;
  }
  if (land?.kind === 'miss' && halo && land.age < 0.3) {
    // A miss snuffs the halo ring: it greys and shrinks away.
    const q = land.age / 0.3;
    p.globalAlpha = 1 - q;
    ringArt(p, halo.x, halo.y, Math.max(2, Math.round(halo.r * (1 - 0.5 * q))), IRON[4]);
    p.globalAlpha = 1;
  }
  if (land?.kind === 'hit' && land.soul) {
    const tier = payoffTier(land);
    const a = land.age;
    const c = colors[land.soul];
    const life = payoffS(tier);
    const wins: Record<number, Rect> = {};
    for (const i of land.sockets) wins[i] = art(l.reels[i]);
    // The world's edges glow the set's colour, stronger and longer as the set grows.
    const fade = clamp01(1 - a / (0.4 + 0.12 * tier)) * (motion ? 1 : 0.5);
    if (fade > 0) {
      const bands = [0.6, 0.34, 0.16].map((x) => x * fade * (0.7 + 0.1 * tier));
      bands.forEach((al, j) => {
        p.globalAlpha = al;
        p.fillStyle = j === 0 ? mix(c, ivory, 0.3) : c;
        const o = j * 2,
          th = 2;
        p.fillRect(band.x, band.y + o, band.w, th);
        p.fillRect(band.x, band.y + band.h - o - th, band.w, th);
        p.fillRect(band.x + o, band.y, th, band.h);
        p.fillRect(band.x + band.w - o - th, band.y, th, band.h);
      });
      p.globalAlpha = 1;
    }
    if (motion && halo) {
      // A streak fires from each matched window into the hero; his halo rings out when they arrive.
      land.sockets.forEach((i, rank) => {
        const w = wins[i];
        const at = a - 0.05 * rank;
        if (at < 0 || at > 0.2) return;
        const q = (at / 0.2) ** 1.6;
        const sx = w.x + w.w / 2,
          sy = w.y - 2;
        const hx = sx + (halo.x - sx) * q,
          hy = sy + (halo.y - sy) * q;
        const tq = Math.max(0, q - 0.3);
        p.globalAlpha = 0.9;
        lineArt(p, sx + (halo.x - sx) * tq, sy + (halo.y - sy) * tq, hx, hy, c, 2);
        p.fillStyle = ivory;
        p.fillRect(Math.round(hx) - 1, Math.round(hy) - 1, 3, 3);
      });
      const ra = a - 0.2;
      if (ra >= 0 && ra < 0.35) {
        const q = ra / 0.35;
        p.globalAlpha = 1 - q;
        ringArt(p, halo.x, halo.y, Math.round(halo.r * (1.2 + (1.4 + 0.4 * tier) * q)), c);
        ringArt(p, halo.x, halo.y, Math.round(halo.r * (1 + (1.4 + 0.4 * tier) * q)), ivory);
      }
      p.globalAlpha = 1;
    }
    if (motion && a < life) {
      // Coins and sparks burst up out of the deck into the world.
      for (const coin of coinsOf(land, wins)) {
        p.globalAlpha = coin.alpha;
        const x = Math.round(coin.x),
          y = Math.round(coin.y);
        if (coin.spark) {
          p.fillStyle = c;
          p.fillRect(x, y + 1, 1, 2);
          p.fillStyle = ivory;
          p.fillRect(x, y, 1, 1);
          continue;
        }
        const cw = [4, 3, 1, 3][coin.spin];
        const cx = x - Math.floor(cw / 2);
        p.fillStyle = IRON[0];
        p.fillRect(cx - 1, y - 1, cw + 2, 6);
        p.fillStyle = c;
        p.fillRect(cx, y, cw, 4);
        p.fillStyle = mix(c, IRON[0], 0.4);
        p.fillRect(cx, y + 3, cw, 1);
        p.fillStyle = coin.spin === 0 ? ivory : mix(c, ivory, 0.5);
        p.fillRect(cx, y, 1, 1);
      }
      p.globalAlpha = 1;
    }
  }
  layer.blit(g, 0, 0, W / k, H / k);
}

/**
 * The deck brightens on a hit (an additive wash of the set's colour, screen-res but flat), never
 * dims. Returns the wash strength for tests.
 */
export function deckWash(g: G, s: Pick<State, 't' | 'reels' | 'slots'>, l: Layout, motion: number): number {
  const land = landingOf(s);
  if (!land || land.kind !== 'hit' || !land.soul) return 0;
  const tier = payoffTier(land);
  const k = clamp01(1 - land.age / (0.3 + 0.06 * tier)) * (0.22 + 0.06 * tier) * (motion ? 1 : 0.4);
  if (k <= 0) return 0;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = k;
  g.fillStyle = colors[land.soul];
  g.fillRect(l.deck.x, l.deck.y, l.deck.w, l.deck.h);
  g.restore();
  return k;
}
