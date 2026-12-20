import type { State } from '../sim/game';
import { passTimes, type Reel } from '../sim/reel';
import type { Soul } from '../sim/types';
import { ivory, red as DANGER } from './art';
import { colorOf } from './sigils';
import type { Layout, Rect } from './layout';
import { BURN_S, burnsOf, decidingOf, dreadOf, landingOf, payoffTier, type Landing } from './reels';
import { DECK_PX, IRON, PixelLayer, mix } from './reelsArt';

// The world answers the reels (deck-owned). Nothing is drawn from the HUD into the world: the tease
// lives on the hero's own halo (`haloDrive` → `rigOptions.haloTint` / `haloTick`: its teeth glow in
// the match's colour and ratchet a notch per rune) while the world falls back round him in dithered
// steps (drawn here, after both HUD bands, on the stage's art grid; Run slows the world and leans the
// camera in). When a set lands his halo flashes, spins and sheds soul-coloured motes (`motesOf`), and
// coins and sparks burst a little way up out of the deck; a pair, a triple, a quartet and a jackpot
// escalate. A miss greys the halo. Motes, coins and the ratchet scale with `motionScale`.

type G = CanvasRenderingContext2D;
/** The hero's hood in design units and a focus radius (renderer: from `heroFocus`). */
export type HeroMark = { x: number; y: number; r: number };
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const layer = new PixelLayer();
export function disposeReelWorld() {
  layer.release();
}

/** Seconds the payoff plays, by tier (1 pair … 4 jackpot quartet). */
export const payoffS = (tier: number) => 0.7 + 0.18 * tier;
/** Coins per matched window, by tier. */
export const coinsPer = (tier: number) => [0, 3, 6, 9, 13][Math.max(0, Math.min(4, tier))];

/** Is there anything for the world to show at this moment? (cheap; the HUD skips the layer otherwise). */
export function worldActive(s: Pick<State, 't' | 'reels' | 'slots'>): boolean {
  if (decidingOf(s)) return true;
  const land = landingOf(s);
  if (!land) return false;
  return land.kind === 'hit' && land.age < payoffS(payoffTier(land));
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
      const life = 0.5 + 0.1 * tier + 0.15 * rnd();
      const x0 = w.x + w.w * (0.2 + 0.6 * rnd());
      const vx = (rnd() - 0.5) * (40 + 14 * tier);
      // A pair hops out of the deck; a jackpot sprays a little way up into the world band.
      const vy = -(62 + 40 * rnd() + 32 * tier);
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

/* ------------------------------------------------------------------ the halo */

const rgbOf = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const mixRgb = (a: readonly number[], b: readonly number[], k: number): [number, number, number] => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)) as [number, number, number];
const IVORY = rgbOf(ivory);
/** A missed tease snuffs the halo toward dead iron. */
const DEAD = rgbOf(IRON[3]);

/** What the hero's halo shows for the reels this frame: a tint (or none) and the notch count it ratchets to. */
export type HaloDrive = { tint: { c: [number, number, number]; k: number } | null; tick: number | null };

/** How long a landing plays on the halo: a flash, a fast ratchet, then the soul colour fades (by tier). */
export const haloHoldS = (tier: number) => 0.28 + 0.1 * tier;
/** Notches the halo spins on a landing, by tier: the bigger the hand, the more it turns. */
export const haloSpin = (tier: number) => 1 + tier;
/** Seconds between the landing ratchet's notches. */
const SPIN_STEP = 0.045;

/**
 * The tease lives on the hero's own halo, not on lines from the HUD. While the deciding reel crawls,
 * its teeth glow in the match's colour, brighter on each rune that clicks past, and it ratchets a
 * notch per rune. A set landing flashes the teeth ivory and spins the halo `haloSpin(tier)` notches
 * (the motes are `motesOf`); a missed tease greys the halo to dead iron. Pure (tested): the renderer
 * copies it into `rigOptions.haloTint` / `haloTick` before the world draws. `tick` is null when the
 * halo should keep its own idle clicks. Reduced motion keeps the tint and drops the ratchet.
 */
export function haloDrive(s: Pick<State, 't' | 'reels' | 'slots'>, motion: number): HaloDrive {
  const dec = decidingOf(s);
  const land = landingOf(s);
  if (land?.kind === 'hit' && land.soul) {
    const tier = payoffTier(land);
    const a = land.age;
    const hold = haloHoldS(tier);
    if (a >= 0 && a < hold) {
      const c = rgbOf(colorOf(land.soul));
      // Two frames of ivory-hot teeth, then the soul colour, then let go.
      const hot = clamp01(1 - a / 0.07);
      const k = a < hold * 0.5 ? 1 : 1 - (a - hold * 0.5) / (hold * 0.5);
      const spun = Math.min(haloSpin(tier), Math.floor(a / SPIN_STEP) + 1);
      return { tint: { c: mixRgb(c, IVORY, 0.65 * hot), k }, tick: motion ? land.reel.id * 64 + 40 + spun : null };
    }
  }
  if (land?.kind === 'miss' && land.age >= 0 && land.age < 0.4) return { tint: { c: DEAD, k: 1 - land.age / 0.4 }, tick: null };
  // v4: a burn sears the halo orange; an opposite crossing a crawling payline turns it to danger red (hope and dread
  // trade places rune by rune).
  const burn = burnsOf(s)[0];
  if (burn) return { tint: { c: rgbOf('#ff5a1a'), k: 1 - burn.age / BURN_S }, tick: null };
  let dread = 0;
  for (let i = 0; i < 4; i++) dread = Math.max(dread, dreadOf(s, i)?.k ?? 0);
  if (dec && !dec.landed) {
    const c = rgbOf(colorOf(dec.reel.match as Soul));
    const pulse = tickPulse(dec.reel, s.t);
    const tick = motion ? dec.reel.id * 64 + Math.min(39, pulse.n) : null;
    if (dread > 0.3) return { tint: { c: rgbOf(DANGER), k: Math.max(dread, dec.d) }, tick };
    // Lifted toward ivory so the teeth are the brightest soul colour on him, hotter on each tick.
    return { tint: { c: mixRgb(c, IVORY, 0.2 + 0.4 * pulse.k), k: dec.d * (0.8 + 0.2 * pulse.k) }, tick };
  }
  if (dread > 0.3) return { tint: { c: rgbOf(DANGER), k: dread }, tick: null };
  return { tint: null, tick: null };
}

export type Mote = { x: number; y: number; head: boolean; alpha: number };
/** Motes the halo sheds on a landing, by tier (a pair sheds a few, a jackpot a crown of them). */
export const motesPer = (tier: number) => [0, 5, 9, 13, 18][Math.max(0, Math.min(4, tier))];
/**
 * Soul-coloured motes bursting off the halo when a set lands, in art px about the halo centre: a ring
 * thrown outward that slows and drifts up, blinking out. Pure (tested): depends only on the landing.
 */
export function motesOf(land: Landing, halo: { x: number; y: number; r: number }): Mote[] {
  if (land.kind !== 'hit' || land.age < 0) return [];
  const tier = payoffTier(land);
  const n = motesPer(tier);
  const rnd = stream(land.reel.id * 613 + 29);
  const out: Mote[] = [];
  const a = land.age;
  for (let i = 0; i < n; i++) {
    const ang = ((i + 0.5 * rnd()) / n) * Math.PI * 2;
    const life = 0.32 + 0.07 * tier + 0.12 * rnd();
    const v = (34 + 22 * rnd()) * (1 + 0.18 * tier);
    if (a > life) {
      rnd();
      continue;
    }
    // Thrown out fast, dragged to a stop (exponential), drifting up as they cool.
    const drag = 7;
    const dist = (v / drag) * (1 - Math.exp(-drag * a));
    const r0 = halo.r * (0.8 + 0.3 * rnd());
    const q = a / life;
    out.push({
      x: halo.x + Math.cos(ang) * (r0 + dist),
      y: halo.y + Math.sin(ang) * (r0 + dist) * 0.8 - 22 * a * a,
      head: q < 0.45,
      alpha: q < 0.7 ? 1 : Math.floor(a * 30) % 2 ? 0.35 : 1,
    });
  }
  return out;
}

/**
 * Embers the halo gives off while the deciding reel crawls: a few soul-coloured sparks rising off its
 * teeth and swaying, and a pair popping sideways on every rune that clicks past (art px, pure).
 */
export function embersOf(s: Pick<State, 't' | 'reels'>, halo: { x: number; y: number; r: number }): Mote[] {
  const dec = decidingOf(s);
  if (!dec || dec.landed) return [];
  const t = s.t;
  const n = dec.reel.stake === 4 ? 6 : 4;
  const out: Mote[] = [];
  const period = 0.7;
  for (let i = 0; i < n; i++) {
    const ph = (t / period + i / n + dec.reel.id * 0.37) % 1;
    const cyc = Math.floor(t / period + i / n + dec.reel.id * 0.37);
    const rnd = stream(dec.reel.id * 131 + i * 17 + cyc * 7919);
    // Born on the upper rim of the halo, rising and swaying, fading out.
    const ang = Math.PI * (1.1 + 0.8 * rnd());
    const x0 = halo.x + Math.cos(ang) * halo.r,
      y0 = halo.y + Math.sin(ang) * halo.r * 0.8;
    const rise = (12 + 8 * rnd()) * ph;
    out.push({
      x: x0 + Math.sin(ph * 6 + i) * 1.5,
      y: y0 - rise,
      head: ph < 0.35,
      alpha: (ph < 0.7 ? 1 : Math.floor(t * 30 + i) % 2 ? 0.35 : 1) * dec.d,
    });
  }
  const pulse = tickPulse(dec.reel, t);
  if (pulse.k > 0) {
    const q = 1 - pulse.k;
    for (const side of [-1, 1])
      out.push({ x: halo.x + side * (halo.r + 1 + 6 * q), y: halo.y - 2 * q - 1, head: q < 0.5, alpha: dec.d });
  }
  return out;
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

/* ------------------------------------------------------------------ the dim */

/** 4×4 Bayer thresholds: a density d lights the cells below d·16. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const patterns = new Map<number, CanvasPattern | null>();
function dither(g: G, n: number): CanvasPattern | null {
  if (patterns.has(n)) return patterns.get(n)!;
  let pat: CanvasPattern | null = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const x = c.getContext('2d');
    if (x) {
      x.fillStyle = '#06030c';
      for (let i = 0; i < 16; i++) if (BAYER[i] < n) x.fillRect(i % 4, i >> 2, 1, 1);
      pat = g.createPattern(c, 'repeat');
    }
  }
  patterns.set(n, pat);
  return pat;
}

/**
 * The world falls back round the hero in ordered-dither steps (art px, the stage's own grid): clear
 * inside the first ellipse, then 2/16, 4/16, 6/16 and half of the pixels go dark, `k` their opacity.
 */
function spotlight(g: G, band: Rect, cx: number, cy: number, rx: number, ry: number, k: number) {
  const radii = [1, 1.18, 1.38, 1.6];
  const dens = [0, 2, 4, 6, 8];
  const pats = dens.map((n) => (n ? dither(g, n) : null));
  if (pats.some((p, i) => i > 0 && !p)) return;
  g.globalAlpha = k;
  for (let y = Math.floor(band.y); y < band.y + band.h; y++) {
    const dy = y + 0.5 - cy;
    const hw = radii.map((m) => {
      const q = 1 - (dy / (ry * m)) ** 2;
      return q > 0 ? rx * m * Math.sqrt(q) : -1;
    });
    for (let b = 4; b >= 1; b--) {
      const inner = hw[b - 1];
      const outer = b === 4 ? Infinity : hw[b];
      if (outer < 0) continue;
      g.fillStyle = pats[b]!;
      const L = outer === Infinity ? band.x : Math.round(cx - outer),
        R = outer === Infinity ? band.x + band.w : Math.round(cx + outer);
      if (inner < 0) g.fillRect(L, y, R - L, 1);
      else {
        const il = Math.round(cx - inner),
          ir = Math.round(cx + inner);
        g.fillRect(L, y, il - L, 1);
        g.fillRect(ir, y, R - ir, 1);
      }
    }
  }
  g.globalAlpha = 1;
}

/** Motes as pixel sparks: an ivory head with a soul-coloured tail while young, a soul pixel after. */
function motes(p: G, list: readonly Mote[], c: string) {
  for (const m of list) {
    p.globalAlpha = m.alpha;
    const x = Math.round(m.x),
      y = Math.round(m.y);
    p.fillStyle = IRON[0];
    p.fillRect(x - 1, y, 1, 1);
    p.fillStyle = m.head ? ivory : c;
    p.fillRect(x, y, 1, 1);
    if (m.head) {
      p.fillStyle = c;
      p.fillRect(x, y + 1, 1, 1);
    }
  }
  p.globalAlpha = 1;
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
  // His halo sits behind the hood.
  const halo = h ? { x: h.x, y: h.y - 0.15 * h.r, r: Math.max(4, Math.round(0.42 * h.r)) } : null;
  const dec = decidingOf(s);
  const land = landingOf(s);
  if (dec) {
    // The world falls back round the hero in dithered steps (no hero on stage: a plain vignette).
    // A wide vignette leaning toward him (never an iris round him: review iter 3, discs and circles):
    // only the stage's edges and corners fall into the dither.
    const cx = h ? Math.max(0.38 * W, Math.min(0.62 * W, h.x)) : W / 2;
    const cy = h ? band.y + band.h * 0.5 + 0.35 * (h.y - (band.y + band.h * 0.5)) : band.y + band.h / 2;
    spotlight(p, band, cx, cy, W * 0.34, band.h * 0.42, 0.9 * dec.d);
    if (halo && motion && !dec.landed) motes(p, embersOf(s, halo), colorOf(dec.reel.match as Soul));
  }
  if (land?.kind === 'hit' && land.soul && motion) {
    const tier = payoffTier(land);
    const c = colorOf(land.soul);
    if (halo) motes(p, motesOf(land, halo), c);
    if (land.age < payoffS(tier)) {
      const wins: Record<number, Rect> = {};
      for (const i of land.sockets) wins[i] = art(l.reels[i]);
      // Coins and sparks burst up out of the deck a little way into the world band (never toward him).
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
    }
    p.globalAlpha = 1;
  }
  layer.blit(g, 0, 0, W / k, H / k);
}

/**
 * The deck brightens on a hit (an additive wash of the set's colour over the deck only, flat), never
 * dims. It rises over three frames and stays under a third of the deck's light, so the frame's mean
 * luminance never jumps (photosensitivity: ≤ ~25 % per frame). Returns the wash strength for tests.
 */
export function deckWashK(land: Landing | null, motion: number): number {
  if (!land || land.kind !== 'hit' || !land.soul || land.age < 0) return 0;
  const tier = payoffTier(land);
  const rise = clamp01(land.age / 0.1);
  const fall = clamp01(1 - land.age / (0.3 + 0.06 * tier));
  return rise * fall * (0.12 + 0.045 * tier) * (motion ? 1 : 0.4);
}
export function deckWash(g: G, s: Pick<State, 't' | 'reels' | 'slots'>, l: Layout, motion: number): number {
  const land = landingOf(s);
  const k = deckWashK(land, motion);
  if (k <= 0 || !land?.soul) return 0;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = k;
  g.fillStyle = colorOf(land.soul);
  g.fillRect(l.deck.x, l.deck.y, l.deck.w, l.deck.h);
  g.restore();
  return k;
}
