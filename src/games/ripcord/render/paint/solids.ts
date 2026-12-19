// The level, painted: each chunk's solids, baked features and props are rendered once into an art-pixel canvas
// (tiled faces gradient-mapped to the district, cornices, moss and drips, cracks, depth falloff, undersides and
// supports into the dark, stained glass, spikes, rails, props). Animated pieces (chains, bells, banners, flames,
// doors) and lights are returned as lists the painter draws per frame.
//
// Feature coordinates (world units, +y up), as the painter reads them:
//   window/door/banner/pipe/spikes/rail: (x, y) = bottom-left, w x h the size (rail: y = rail height, h ignored)
//   chain/bell: (x, y) = anchor, h = length;  torch: (x, y) = the flame;  gap: [x, x + w] has no floor.
import type { Feature, LevelChunk, Solid } from '../run/types';
import type { TileName } from './art';
import type { Look } from './palette';
import { tile, tilePattern } from './tiles';
import {
  archR,
  ctx2d,
  disc,
  dither,
  irange,
  lancet,
  line,
  makeCanvas,
  mix,
  oval,
  poly,
  rect,
  rgba,
  rng,
  type Canvas,
  type G,
  type Rng,
} from './kit';

/** World units of face shown below a top before it has fallen into the dark. */
export const DEPTH = 5;
const M = 28; // art-px margin around the solids for overhangs and props

export type LightKind = 'window' | 'torch' | 'candle' | 'hot' | 'lamp';
export type Light = { x: number; y: number; r: number; c: string; k: number; kind: LightKind; seed: number };
export type AnimKind = 'chain' | 'bell' | 'banner' | 'torch' | 'candle' | 'door' | 'steam' | 'drip';
export type Anim = { kind: AnimKind; x: number; y: number; w: number; h: number; variant: number; seed: number };
export type ChunkArt = {
  canvas: Canvas;
  lookKey: Look['key'];
  /** World x of the canvas's left edge and world y of its top edge. */
  x: number;
  y: number;
  /** Art px per unit the canvas was baked at. */
  uc: number;
  lights: Light[];
  anims: Anim[];
  /** Solids that continue below the baked depth: [x0, x1, world y where the bake stops]. */
  deep: Array<[number, number, number]>;
  /** Shafts of light from windows: [x, y top, w] world. */
  shafts: Array<[number, number, number, string]>;
};

type Ctx = {
  g: G;
  look: Look;
  uc: number;
  X: (x: number) => number;
  Y: (y: number) => number;
  ax: number;
  ay: number;
  r: Rng;
  out: ChunkArt;
  outdoor: boolean;
};

const FLOOR_TILES: Record<Look['key'], TileName[]> = {
  bellyard: ['brick', 'mossbrick', 'brick', 'flag', 'mossbrick', 'brick', 'panel', 'rubble'],
  kennel: ['brick', 'flag', 'brick', 'rubble', 'brick', 'flag', 'grate', 'brick'],
  market: ['cobble', 'brick', 'brick', 'flag', 'cobble', 'brick', 'panel', 'rubble'],
  foundry: ['brick', 'flag', 'rust', 'brick', 'rubble', 'brick', 'grate', 'flag'],
  ossuary: ['rubble', 'flag', 'brick', 'rubble', 'flag', 'panel', 'brick', 'cobble'],
  cathedral: ['brick', 'panel', 'flag', 'brick', 'mossbrick', 'panel', 'brick', 'flag'],
  daybreak: ['brick', 'mossbrick', 'flag', 'brick', 'cobble', 'brick', 'panel', 'mossbrick'],
};

function faceTile(look: Look, b: Solid): TileName {
  switch (b.kind) {
    case 'roof':
      return b.variant % 3 === 2 ? 'shingle' : 'slate';
    case 'car':
      return b.variant % 2 ? 'rust' : 'brass';
    case 'scaffold':
      return 'scaffold';
    case 'pillar':
      return b.variant % 2 ? 'panel' : 'brick';
    default:
      return FLOOR_TILES[look.key][b.variant & 7];
  }
}

const topAt = (b: Solid, x: number) => (b.topR === undefined ? b.top : b.top + ((b.topR - b.top) * (x - b.x0)) / (b.x1 - b.x0));

/** Bake one chunk at `uc` art px per unit. */
export function bakeChunk(chunk: LevelChunk, look: Look, uc: number, outdoor: boolean): ChunkArt {
  let minX = chunk.x0,
    maxX = chunk.x1,
    maxY = -Infinity,
    minY = Infinity;
  for (const b of chunk.solids) {
    minX = Math.min(minX, b.x0);
    maxX = Math.max(maxX, b.x1);
    const t = Math.max(b.top, b.topR ?? b.top),
      tmin = Math.min(b.top, b.topR ?? b.top);
    maxY = Math.max(maxY, t + 2.2);
    const shows = b.bottom > tmin - DEPTH;
    minY = Math.min(minY, shows ? b.bottom - (b.kind === 'ledge' || b.kind === 'bridge' ? DEPTH : 0.5) : tmin - DEPTH);
  }
  for (const f of chunk.features)
    if (f.kind === 'window' || f.kind === 'pipe' || f.kind === 'spikes' || f.kind === 'rail') maxY = Math.max(maxY, f.y + f.h + 0.3);
  if (!Number.isFinite(maxY)) {
    maxY = 1;
    minY = 0;
  }
  const CX0 = Math.floor(minX * uc) - M,
    CX1 = Math.ceil(maxX * uc) + M;
  const CY0 = Math.ceil(maxY * uc) + M,
    CY1 = Math.floor(minY * uc);
  const w = CX1 - CX0,
    h = CY0 - CY1;
  const canvas = makeCanvas(w, h),
    g = ctx2d(canvas);
  const out: ChunkArt = {
    canvas,
    lookKey: look.key,
    x: CX0 / uc,
    y: CY0 / uc,
    uc,
    lights: [],
    anims: [],
    deep: [],
    shafts: [],
  };
  const c: Ctx = {
    g,
    look,
    uc,
    X: (x) => Math.round(x * uc) - CX0,
    Y: (y) => CY0 - Math.round(y * uc),
    ax: -CX0,
    ay: CY0,
    r: rng(chunk.seed ^ 0x5bd1e995),
    out,
    outdoor,
  };
  // back-to-front: tall walls and pillars first, then floors, then the thin stuff
  const order: Record<Solid['kind'], number> = {
    wall: 0,
    pillar: 1,
    car: 2,
    floor: 3,
    stair: 3,
    roof: 3,
    ledge: 4,
    bridge: 4,
    scaffold: 5,
  };
  const solids = [...chunk.solids].sort((a, b) => order[a.kind] - order[b.kind] || a.x0 - b.x0);
  // walls and pillars, then the stained glass set into them, then everything in front
  for (const b of solids) if (order[b.kind] <= 1) solid(c, b, chunk.features);
  for (const f of chunk.features) if (f.kind === 'window') window_(c, f);
  for (const b of solids) if (order[b.kind] > 1) solid(c, b, chunk.features);
  for (const f of chunk.features) feature(c, f);
  for (const b of solids) props(c, b, chunk.features);
  return out;
}

// ---------- solids ----------

function solid(c: Ctx, b: Solid, features: readonly Feature[]) {
  const { g, look, uc } = c;
  const x0 = c.X(b.x0),
    x1 = c.X(b.x1);
  if (x1 - x0 < 2) return;
  const tL = c.Y(b.top),
    tR = c.Y(b.topR ?? b.top);
  const tMin = Math.min(tL, tR);
  const deepest = Math.min(b.top, b.topR ?? b.top) - DEPTH;
  const shows = b.bottom > deepest; // the underside is visible
  const bot = c.Y(Math.max(b.bottom, deepest));
  if (!shows) c.out.deep.push([b.x0, b.x1, deepest]);
  if (b.kind === 'scaffold') return scaffold(c, b, x0, x1, tL, bot, shows);
  if (b.kind === 'car') return car(c, b, x0, x1, tL, bot);
  const stepped = b.kind === 'stair' && b.topR !== undefined;
  // outline of the body (y grows down)
  const pts: number[] = [];
  if (stepped) {
    const n = Math.max(1, Math.round(Math.abs(tR - tL) / Math.max(4, Math.round(uc * 0.22))));
    pts.push(x0, bot, x0, tL);
    for (let i = 1; i <= n; i++) {
      const xs = Math.round(x0 + ((x1 - x0) * i) / (n + 1));
      const ys = Math.round(tL + ((tR - tL) * i) / n);
      pts.push(xs, Math.round(tL + ((tR - tL) * (i - 1)) / n), xs, ys);
    }
    pts.push(x1, tR, x1, bot);
  } else pts.push(x0, bot, x0, tL, x1, tR, x1, bot);
  g.save();
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  g.clip();
  // the face
  const t = tile(look, faceTile(look, b), b.kind === 'pillar' ? -0.5 : -1.5);
  g.fillStyle = tilePattern(g, t, c.ax + (b.variant % 3) * 7, c.ay);
  g.fillRect(x0, tMin, x1 - x0, bot - tMin);
  if (b.kind === 'pillar') flutes(c, x0, x1, tMin, bot);
  if (b.kind === 'wall') buttresses(c, b, x0, x1, tMin, bot);
  else if (b.kind === 'floor' || b.kind === 'roof' || b.kind === 'ledge') pilasters(c, b, x0, x1, tMin, bot);
  if (b.kind === 'bridge' && shows) bridgeArches(c, x0, x1, tMin, bot);
  cracks(c, x0, x1, tMin + 5, Math.min(bot, tMin + DEPTH * uc * 0.6), (x1 - x0) / 40);
  // light from above and the left, falling smoothly into the dark (baked once, so a real gradient is free)
  rect(g, look.stone[4], x0, tMin, 1, Math.round(uc * 1.2));
  rect(g, mix(look.stone[0], look.abyss, 0.5), x1 - 1, tMin, 1, bot - tMin);
  fallOff(g, look, x0, tMin, x1 - x0, bot - tMin, uc);
  g.restore();
  // cap, moss, underside
  if (stepped) {
    for (let i = 0; i + 3 < pts.length; i += 2)
      if (pts[i + 1] === pts[i + 3] && pts[i + 2] !== pts[i]) cornice(c, Math.min(pts[i], pts[i + 2]), Math.max(pts[i], pts[i + 2]), pts[i + 1], b, 1);
  } else if (b.kind === 'roof') roofCap(c, b, x0, x1, tL, tR);
  else if (tL === tR) cornice(c, x0, x1, tL, b, b.kind === 'pillar' ? 3 : 2);
  else slopeCap(c, x0, x1, tL, tR);
  if (shows) underside(c, b, x0, x1, bot);
  if (shows && (b.kind === 'ledge' || b.kind === 'bridge')) supports(c, b, x0, x1, bot);
  void features;
}

/** Smooth falloff of a face into the abyss: lit band at the top, black by DEPTH units down. */
function fallOff(g: G, look: Look, x: number, y: number, w: number, h: number, uc: number) {
  const fall = Math.round(uc * DEPTH);
  const gr = g.createLinearGradient(0, y, 0, y + fall);
  gr.addColorStop(0, rgba(look.abyss, 0));
  gr.addColorStop(0.05, rgba(look.abyss, 0.12));
  gr.addColorStop(0.3, rgba(look.abyss, 0.55));
  gr.addColorStop(0.7, rgba(look.abyss, 0.88));
  gr.addColorStop(1, rgba(look.abyss, 1));
  g.fillStyle = gr;
  g.fillRect(x, y, w, Math.min(h, fall));
  if (h > fall) {
    g.fillStyle = look.abyss;
    g.fillRect(x, y + fall, w, h - fall);
  }
}

function flutes(c: Ctx, x0: number, x1: number, top: number, bot: number) {
  const { g, look } = c;
  for (let x = x0 + 3; x < x1 - 2; x += 5) {
    rect(g, look.stone[1], x, top, 1, bot - top);
    rect(g, look.stone[4], x + 1, top, 1, bot - top);
  }
}

/** Carved structure across a long face: pilasters with capitals under the cornice, and dark niches between them
 *  (candles, skulls or an iron grate), so no face reads as a flat tiled slab. */
function pilasters(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number) {
  const { g, look, uc, r } = c;
  if (x1 - x0 < uc * 2.2) return;
  const step = Math.round(uc * (2.6 + (b.variant % 4) * 0.5));
  const pw = Math.max(5, Math.round(uc * 0.2));
  const h = Math.min(bot - top, Math.round(uc * 2.6));
  for (let x = x0 + Math.round(step * 0.4); x < x1 - pw - 2; x += step) {
    rect(g, look.stone[3], x, top + 5, pw, h);
    rect(g, look.stone[5], x, top + 5, 1, h);
    rect(g, look.stone[1], x + pw - 1, top + 5, 1, h);
    rect(g, look.stone[4], x - 1, top + 6, pw + 2, 2); // capital
    rect(g, look.stone[2], x - 1, top + 8, pw + 2, 1);
    const nx = x + pw + Math.round((step - pw) / 2) - 5;
    if (nx + 10 > x1 - 2 || r() < 0.35) continue;
    const ny = top + Math.round(uc * 0.95);
    const kind = r();
    archR(g, look.stone[4], nx - 1, ny + 1, 12, 15);
    archR(g, mix(look.abyss, look.stone[0], 0.4), nx, ny, 10, 13);
    if (kind < 0.4) {
      for (let i = 0; i < 3; i++) rect(g, look.bone[2], nx + 2 + i * 3, ny - 3 - (i % 2) * 2, 1, 3 + (i % 2) * 2);
      c.out.anims.push({ kind: 'candle', x: (nx + 5 - c.ax) / uc, y: (c.ay - (ny - 5)) / uc, w: 0, h: 0, variant: 0, seed: nx });
      c.out.lights.push({ x: (nx + 5 - c.ax) / uc, y: (c.ay - (ny - 5)) / uc, r: 1, c: look.glow, k: 0.5, kind: 'candle', seed: nx });
    } else if (kind < 0.7) {
      oval(g, look.bone[2], nx + 5, ny - 3, 3, 2.5);
      rect(g, look.abyss, nx + 3, ny - 4, 1, 1);
      rect(g, look.abyss, nx + 6, ny - 4, 1, 1);
      rect(g, look.bone[3], nx + 4, ny - 6, 2, 1);
    } else {
      for (let i = 0; i < 10; i += 3) rect(g, look.trim[0], nx + i, ny - 12, 1, 12);
      rect(g, look.trim[1], nx, ny - 8, 10, 1);
    }
  }
}

function buttresses(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number) {
  const { g, look, uc, r } = c;
  const step = Math.round(uc * (1.6 + (b.variant % 3) * 0.4));
  for (let x = x0 + Math.round(step / 2); x < x1 - 6; x += step) {
    const bw = Math.round(uc * 0.22);
    rect(g, look.stone[3], x, top + 6, bw, bot - top);
    rect(g, look.stone[4], x, top + 6, 1, bot - top);
    rect(g, look.stone[1], x + bw - 1, top + 6, 1, bot - top);
    // a niche between buttresses with a candle
    if (r() < 0.35 && x + step < x1) {
      const nx = x + bw + Math.round((step - bw) / 2) - 4;
      const ny = top + Math.round(uc * 1.1);
      archR(g, look.stone[0], nx, ny, 8, 12);
      rect(g, look.lit[2], nx + 3, ny - 5, 2, 3);
      rect(g, look.bone[3], nx + 3, ny - 2, 2, 2);
      c.out.lights.push({ x: (nx + 4 - c.ax) / uc, y: (c.ay - (ny - 4)) / uc, r: 0.9, c: look.glow, k: 0.5, kind: 'candle', seed: nx });
    }
  }
}

function bridgeArches(c: Ctx, x0: number, x1: number, top: number, bot: number) {
  const { g, look, uc } = c;
  const span = Math.round(uc * 2.4);
  const deck = Math.round(uc * 0.55);
  if (bot - top < deck + 8) return;
  for (let x = x0 + 6; x + span <= x1 - 6; x += span + 6) {
    archR(g, look.stone[4], x - 2, bot, span + 4, bot - top - deck + 2);
    archR(g, mix(look.abyss, look.mid[1], 0.3), x, bot, span, bot - top - deck - 1);
    // the keystone
    rect(g, look.stone[4], x + span / 2 - 2, top + deck - 3, 4, 5);
  }
}

function cracks(c: Ctx, x0: number, x1: number, y0: number, y1: number, n: number) {
  const { g, look, r } = c;
  if (y1 - y0 < 8) return;
  const count = Math.round(n + r() * n);
  for (let i = 0; i < count; i++) {
    let x = irange(r, x0 + 2, x1 - 3),
      y = irange(r, y0, y1 - 6);
    const len = irange(r, 4, 12);
    for (let k = 0; k < len; k++) {
      rect(g, look.stone[0], x, y, 1, 1);
      rect(g, look.stone[4], x + 1, y, 1, 1);
      y += 1;
      x += r() < 0.4 ? (r() < 0.5 ? -1 : 1) : 0;
    }
  }
}

/** A stone cap along a flat top at row y (the walking line), with dentils, moss and drips below. */
function cornice(c: Ctx, x0: number, x1: number, y: number, b: Solid, over: number) {
  const { g, look, uc, r } = c;
  const L = x0 - over,
    W = x1 - x0 + over * 2;
  rect(g, look.stone[5], L, y, W, 1);
  rect(g, look.stone[4], L, y + 1, W, 2);
  rect(g, look.stone[3], L, y + 3, W, 1);
  for (let x = L + (b.variant % 4); x < L + W; x += 6) rect(g, look.stone[2], x, y + 1, 1, 2);
  rect(g, mix(look.stone[0], look.abyss, 0.5), L, y + 4, W, 1);
  if (b.variant % 2 === 0 && b.kind !== 'pillar')
    for (let x = x0 + 1; x < x1 - 1; x += 4) {
      rect(g, look.stone[3], x, y + 5, 2, 2);
      rect(g, look.stone[1], x, y + 7, 2, 1);
    }
  if (b.kind === 'pillar') {
    // capital scroll
    rect(g, look.stone[4], L, y + 5, W, 2);
    rect(g, look.stone[2], L + 1, y + 7, W - 2, 1);
  }
  // pebbles and grit on the walking line (a lighter speckle reads as a worn top)
  for (let x = x0; x < x1; x += irange(r, 3, 8)) rect(g, look.stone[r() < 0.5 ? 5 : 3], x, y - 1, r() < 0.3 ? 2 : 1, 1);
  moss(c, x0, x1, y + 5, b);
  void uc;
}

function slopeCap(c: Ctx, x0: number, x1: number, tL: number, tR: number) {
  const { g, look } = c;
  line(g, look.stone[5], x0, tL, x1, tR);
  line(g, look.stone[4], x0, tL + 1, x1, tR + 1, 2);
  line(g, look.stone[2], x0, tL + 3, x1, tR + 3);
}

function roofCap(c: Ctx, b: Solid, x0: number, x1: number, tL: number, tR: number) {
  const { g, look, r } = c;
  if (tL !== tR) {
    line(g, look.trim[0], x0, tL - 1, x1, tR - 1);
    line(g, look.stone[5], x0, tL, x1, tR);
    line(g, look.stone[3], x0, tL + 1, x1, tR + 1, 2);
  } else {
    // a ridge of lead with crockets
    rect(g, look.trim[0], x0 - 2, tL, x1 - x0 + 4, 3);
    rect(g, look.trim[1], x0 - 2, tL, x1 - x0 + 4, 1);
    for (let x = x0 + 4; x < x1 - 2; x += 9) {
      rect(g, look.trim[0], x, tL - 2, 2, 2);
      rect(g, look.trim[2], x, tL - 2, 1, 1);
    }
  }
  // gutters drip at the eaves
  const y = Math.max(tL, tR) + 3;
  for (let x = x0; x < x1; x += irange(r, 5, 12)) if (r() < 0.4) c.out.anims.push({ kind: 'drip', x: (x - c.ax) / c.uc, y: (c.ay - y) / c.uc, w: 0, h: 0.4 + r() * 0.6, variant: 0, seed: x });
  // dormer windows, lit
  if (b.x1 - b.x0 > 3)
    for (let x = x0 + 14; x < x1 - 14; x += irange(r, 30, 60)) {
      const yy = Math.round(tL + ((tR - tL) * (x - x0)) / (x1 - x0)) + 10;
      lancet(g, look.stone[1], x - 1, yy + 12, 9, 13);
      const lit = r() < 0.6;
      lancet(g, lit ? look.lit[0] : look.abyss, x + 1, yy + 11, 5, 9);
      if (lit) {
        rect(g, look.lit[2], x + 3, yy + 5, 1, 2);
        c.out.lights.push({ x: (x + 3 - c.ax) / c.uc, y: (c.ay - yy - 6) / c.uc, r: 1.1, c: look.lit[0], k: 0.45, kind: 'lamp', seed: x });
      }
    }
  moss(c, x0, x1, Math.max(tL, tR) + 3, b);
}

function moss(c: Ctx, x0: number, x1: number, y: number, b: Solid) {
  const { g, look, r } = c;
  const lush = look.key === 'bellyard' || look.key === 'cathedral' || look.key === 'daybreak' || look.key === 'ossuary';
  const p = (lush ? 0.38 : 0.18) * (b.variant % 3 === 1 ? 1.6 : 1);
  for (let x = x0; x < x1 - 2; ) {
    const w = irange(r, 3, 8);
    if (r() < p) {
      for (let i = 0; i < w; i++) {
        const hang = Math.round((Math.sin((i / w) * Math.PI) * (2 + r() * 5)) + r() * 2);
        rect(g, look.moss[1], x + i, y - 5, 1, 2); // the cushion on the cap
        rect(g, look.moss[1], x + i, y, 1, hang);
        if (hang > 2) rect(g, look.moss[0], x + i, y + hang - 1, 1, 1);
        if (r() < 0.5) rect(g, look.moss[2], x + i, y - 6, 1, 1);
        // long tendrils
        if (r() < 0.08) {
          const tl = irange(r, 6, 16);
          rect(g, look.moss[0], x + i, y + hang, 1, tl);
          rect(g, look.moss[2], x + i, y + hang + tl, 1, 1);
        }
      }
    } else if (r() < 0.18) {
      // a water/wax streak down the face
      const len = irange(r, 3, 12);
      const col = look.key === 'cathedral' ? look.bone[2] : mix(look.stone[4], look.fog, 0.3);
      rect(g, col, x, y, 1, len);
      rect(g, look.stone[5], x, y + len, 1, 1);
    }
    x += w + irange(r, 1, 6);
  }
}

function underside(c: Ctx, b: Solid, x0: number, x1: number, bot: number) {
  const { g, look, r } = c;
  rect(g, look.stone[1], x0, bot - 2, x1 - x0, 2);
  rect(g, look.abyss, x0, bot - 1, x1 - x0, 1);
  // hanging rubble and roots
  for (let x = x0 + 1; x < x1 - 2; x += irange(r, 2, 6)) {
    const h = irange(r, 1, b.kind === 'bridge' ? 3 : 7);
    const w = irange(r, 2, 4);
    poly(g, look.stone[1], [x, bot, x + w, bot, x + w / 2, bot + h]);
    rect(g, look.stone[2], x, bot, 1, Math.max(1, h - 2));
    if (r() < 0.05) {
      const len = irange(r, 6, 22);
      for (let k = 0; k < len; k += 2) rect(g, look.trim[k % 4 ? 0 : 1], x + 1, bot + k, 1, 2);
      disc(g, look.trim[1], x + 1, bot + len + 1, 1.5);
    }
    if (r() < 0.06) {
      const len = irange(r, 4, 14);
      line(g, look.moss[0], x, bot, x + irange(r, -2, 2), bot + len);
    }
  }
}

function supports(c: Ctx, b: Solid, x0: number, x1: number, bot: number) {
  const { g, look, uc, r } = c;
  const fall = Math.round(uc * DEPTH);
  const n = b.x1 - b.x0 > 4 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const cx = n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * (i === 0 ? 0.22 : 0.78));
    const w = Math.round(uc * (b.kind === 'bridge' ? 0.5 : 0.28));
    const L = Math.round(cx - w / 2);
    if (b.kind === 'ledge' && r() < 0.5) {
      // an iron corbel bracket instead of a pillar
      line(g, look.trim[0], L, bot, L + w, bot + w * 2, 2);
      line(g, look.trim[1], L, bot - 1, L + w, bot + w * 2 - 1);
      continue;
    }
    g.save();
    g.beginPath();
    g.rect(L, bot, w, fall);
    g.clip();
    g.fillStyle = tilePattern(g, tile(look, 'brick', -1), c.ax, c.ay);
    g.fillRect(L, bot, w, fall);
    rect(g, look.stone[4], L, bot, 1, fall);
    rect(g, look.stone[0], L + w - 1, bot, 1, fall);
    const gr = g.createLinearGradient(0, bot, 0, bot + fall);
    gr.addColorStop(0, rgba(look.abyss, 0.25));
    gr.addColorStop(1, rgba(look.abyss, 1));
    g.fillStyle = gr;
    g.fillRect(L, bot, w, fall);
    g.restore();
    rect(g, look.stone[4], L - 2, bot, w + 4, 2);
  }
}

function scaffold(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number, shows: boolean) {
  const { g, look, uc } = c;
  const deck = Math.max(3, Math.round(uc * 0.14));
  const [w0, w1, w2] = look.wood;
  // posts and cross-braces
  const step = Math.round(uc * 1.4);
  const fall = Math.min(bot, top + Math.round(uc * DEPTH));
  const posts: number[] = [];
  for (let x = x0 + 1; x <= x1 - 3; x += step) posts.push(x);
  if (posts[posts.length - 1] < x1 - 6) posts.push(x1 - 3);
  for (let i = 0; i < posts.length; i++) {
    const x = posts[i];
    rect(g, w1, x, top, 3, fall - top);
    rect(g, w2, x, top, 1, fall - top);
    if (i + 1 < posts.length) {
      const nx = posts[i + 1];
      for (let y = top + deck + 2; y + step * 0.8 < fall; y += Math.round(step * 0.9)) {
        line(g, w0, x + 2, y, nx, y + Math.round(step * 0.8), 2);
        line(g, w0, nx, y, x + 2, y + Math.round(step * 0.8), 2);
        rect(g, w1, x, y, nx - x + 3, 2);
      }
    }
  }
  // the plank deck
  for (let x = x0; x < x1; x += 7) {
    const pw = Math.min(7, x1 - x);
    rect(g, w1, x, top, pw - 1, deck);
    rect(g, w2, x, top, pw - 1, 1);
    rect(g, w0, x + pw - 1, top, 1, deck);
    rect(g, look.trim[1], x + 1, top + 1, 1, 1);
  }
  rect(g, w0, x0, top + deck, x1 - x0, 1);
  g.save();
  g.globalCompositeOperation = 'source-atop';
  const gr = g.createLinearGradient(0, top + deck, 0, fall);
  gr.addColorStop(0, rgba(look.abyss, 0));
  gr.addColorStop(1, rgba(look.abyss, 1));
  g.fillStyle = gr;
  g.fillRect(x0, top + deck, x1 - x0, fall - top - deck);
  g.restore();
  void shows;
}

function car(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number) {
  const { g, look, uc, r } = c;
  const bodyB = Math.min(bot, top + Math.round(uc * 1.5));
  const [t0, t1, t2, t3] = look.trim;
  // rounded roof
  rect(g, look.stone[2], x0 + 3, top, x1 - x0 - 6, 1);
  rect(g, look.stone[3], x0 + 1, top + 1, x1 - x0 - 2, 1);
  rect(g, look.stone[2], x0, top + 2, x1 - x0, 3);
  rect(g, look.stone[4], x0 + 3, top, x1 - x0 - 6, 1);
  for (let x = x0 + 4; x < x1 - 4; x += 5) rect(g, look.stone[1], x, top + 2, 1, 3); // roof ribs
  rect(g, t1, x0, top + 5, x1 - x0, 2);
  rect(g, t2, x0, top + 5, x1 - x0, 1);
  // body panels
  g.save();
  g.beginPath();
  g.rect(x0, top + 7, x1 - x0, bodyB - top - 7);
  g.clip();
  g.fillStyle = tilePattern(g, tile(look, b.variant % 2 ? 'rust' : 'planks', -2), c.ax, c.ay);
  g.fillRect(x0, top + 7, x1 - x0, bodyB - top - 7);
  g.restore();
  for (let x = x0 + 2; x < x1 - 2; x += 4) rect(g, t0, x, top + 8, 1, 1); // rivets
  // stained-glass windows, the train's signature
  const ww = Math.max(6, Math.round(uc * 0.32)),
    wh = Math.max(10, Math.round(uc * 0.62));
  const gap = Math.round(ww * 1.9);
  const wy = top + 9 + wh;
  for (let x = x0 + Math.round(ww * 0.9); x + ww < x1 - ww * 0.6; x += gap) {
    lancet(g, t1, x - 1, wy + 1, ww + 2, wh + 2);
    glassPane(c, x, wy, ww, wh, irange(r, 0, 99));
    c.out.lights.push({ x: (x + ww / 2 - c.ax) / uc, y: (c.ay - (wy - wh / 2)) / uc, r: 1.3, c: look.glass[0], k: 0.55, kind: 'window', seed: x });
  }
  rect(g, t1, x0, bodyB - 4, x1 - x0, 2);
  rect(g, t3, x0, bodyB - 4, x1 - x0, 1);
  rect(g, look.stone[0], x0, bodyB - 2, x1 - x0, 2);
  // bogies and wheels
  const wr = Math.max(3, Math.round(uc * 0.17));
  for (const fx of [0.14, 0.26, 0.74, 0.86]) {
    const cx = Math.round(x0 + (x1 - x0) * fx);
    disc(g, look.stone[0], cx, bodyB + wr - 1, wr);
    disc(g, t0, cx, bodyB + wr - 1, wr - 1);
    disc(g, look.stone[0], cx, bodyB + wr - 1, wr - 2);
    rect(g, t2, cx - 1, bodyB + wr - 2, 1, 1);
  }
  rect(g, look.stone[0], x0 + 4, bodyB, x1 - x0 - 8, 2);
  // couplers
  rect(g, t0, x0 - 4, bodyB - 6, 4, 3);
  rect(g, t0, x1, bodyB - 6, 4, 3);
  rect(g, t2, x0 - 4, bodyB - 6, 4, 1);
}

/** Stained glass: leaded cells of the district's glass colours, darker toward the bottom, a bright core. */
function glassPane(c: Ctx, x: number, base: number, w: number, h: number, seed: number) {
  const { g, look } = c;
  const r = rng(seed * 977 + 3);
  lancet(g, look.abyss, x, base, w, h);
  const cell = Math.max(2, Math.round(w / 3));
  g.save();
  g.beginPath();
  // clip to the lancet shape by drawing it as a path of spans
  const pointH = Math.min(h, w * 0.9);
  for (let yy = 0; yy < h; yy++) {
    let ww = w;
    if (yy < pointH) {
      const t = 1 - yy / pointH;
      ww = Math.max(1, Math.round(w * Math.sqrt(1 - t * t * 0.98) * (1 - t * 0.15)));
    }
    g.rect(Math.round(x + w / 2 - ww / 2) + 1, base - h + yy, Math.max(0, Math.round(ww) - 2), 1);
  }
  g.clip();
  for (let yy = base - h; yy < base; yy += cell)
    for (let xx = x; xx < x + w; xx += cell) {
      const col = look.glass[Math.floor(r() * look.glass.length)];
      const dark = (yy - (base - h)) / h;
      rect(g, mix(col, look.abyss, dark * 0.45), xx, yy, cell, cell);
      if (r() < 0.25) rect(g, mix(col, '#ffffff', 0.5), xx, yy, 1, 1);
    }
  // leading
  for (let yy = base - h + cell; yy < base; yy += cell) rect(g, look.abyss, x, yy, w, 1);
  rect(g, look.abyss, Math.round(x + w / 2), base - h, 1, h);
  // the bright core where light comes through
  dither(g, '#fff1ce', 0.35, Math.round(x + w / 2 - 1), base - Math.round(h * 0.75), 3, Math.round(h * 0.4));
  g.restore();
}

// ---------- features ----------

function window_(c: Ctx, f: Feature) {
  const { g, look, uc } = c;
  const x = c.X(f.x),
    base = c.Y(f.y),
    w = Math.max(6, Math.round(f.w * uc)),
    h = Math.max(10, Math.round(f.h * uc));
  // stone surround, tracery, sill
  lancet(g, look.stone[1], x - 3, base + 2, w + 6, h + 5);
  lancet(g, look.stone[3], x - 2, base + 1, w + 4, h + 3);
  if (f.variant % 3 === 2 && w >= 14) {
    // rose window over twin lancets
    const hw = Math.floor(w / 2) - 1;
    glassPane(c, x, base, hw, Math.round(h * 0.62), f.id);
    glassPane(c, x + w - hw, base, hw, Math.round(h * 0.62), f.id + 5);
    const rr = Math.round(w * 0.36);
    const cy = base - Math.round(h * 0.78);
    disc(g, look.stone[3], x + w / 2, cy, rr + 1);
    const pal = look.glass;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      disc(g, pal[i % pal.length], x + w / 2 + Math.cos(a) * rr * 0.6, cy + Math.sin(a) * rr * 0.6, Math.max(1, rr * 0.28));
    }
    disc(g, '#fff1ce', x + w / 2, cy, Math.max(1, rr * 0.3));
  } else glassPane(c, x, base, w, h, f.id);
  rect(g, look.stone[4], x - 4, base, w + 8, 2);
  rect(g, look.stone[1], x - 4, base + 2, w + 8, 1);
  const col = look.glass[f.variant % look.glass.length];
  c.out.lights.push({ x: f.x + f.w / 2, y: f.y + f.h * 0.55, r: Math.max(f.w, f.h) * 1.1 + 0.8, c: col, k: 0.7, kind: 'window', seed: f.id });
  c.out.shafts.push([f.x + f.w * 0.1, f.y + f.h * 0.8, f.w * 0.8, col]);
}

function feature(c: Ctx, f: Feature) {
  const { g, look, uc } = c;
  switch (f.kind) {
    case 'spikes': {
      const x0 = c.X(f.x),
        x1 = c.X(f.x + f.w),
        y = c.Y(f.y);
      const sh = Math.max(4, Math.round((f.h || 0.3) * uc));
      for (let x = x0; x < x1 - 2; x += 4) {
        poly(g, look.trim[0], [x, y, x + 4, y, x + 2, y - sh]);
        line(g, look.trim[2], x + 1, y - 1, x + 2, y - sh + 1);
        if ((x * 7) % 3 === 0) rect(g, '#c0133f', x + 2, y - sh, 1, 2);
      }
      rect(g, look.trim[0], x0, y, x1 - x0, 2);
      break;
    }
    case 'rail': {
      const x0 = c.X(f.x),
        x1 = c.X(f.x + f.w),
        y = c.Y(f.y);
      rect(g, look.trim[1], x0, y, x1 - x0, 2);
      rect(g, look.trim[3], x0, y, x1 - x0, 1);
      for (let x = x0 + 2; x < x1; x += Math.round(uc * 0.6)) {
        rect(g, look.trim[0], x, y + 2, 2, Math.round(uc * 0.4));
        rect(g, look.trim[2], x, y + 2, 1, Math.round(uc * 0.4));
      }
      break;
    }
    case 'pipe': {
      const x0 = c.X(f.x),
        y0 = c.Y(f.y + f.h),
        w = Math.max(3, Math.round(f.w * uc)),
        h = Math.max(3, Math.round(f.h * uc));
      const vertical = h >= w;
      rect(g, look.trim[1], x0, y0, w, h);
      if (vertical) {
        rect(g, look.trim[2], x0 + 1, y0, 1, h);
        rect(g, look.trim[0], x0 + w - 1, y0, 1, h);
        for (let y = y0 + 4; y < y0 + h; y += 12) rect(g, look.trim[0], x0 - 1, y, w + 2, 2);
      } else {
        rect(g, look.trim[2], x0, y0 + 1, w, 1);
        rect(g, look.trim[0], x0, y0 + h - 1, w, 1);
        for (let x = x0 + 4; x < x0 + w; x += 12) rect(g, look.trim[0], x, y0 - 1, 2, h + 2);
      }
      c.out.anims.push({ kind: 'steam', x: f.x + f.w / 2, y: f.y + f.h, w: f.w, h: f.h, variant: f.variant, seed: f.id });
      break;
    }
    case 'torch': {
      const x = c.X(f.x),
        y = c.Y(f.y);
      rect(g, look.trim[0], x - 1, y + 2, 3, 5);
      rect(g, look.trim[1], x - 2, y + 1, 5, 2);
      line(g, look.trim[0], x, y + 7, x - 3, y + 10);
      c.out.anims.push({ kind: 'torch', x: f.x, y: f.y, w: 0, h: 0, variant: f.variant, seed: f.id });
      c.out.lights.push({ x: f.x, y: f.y + 0.1, r: 2.6, c: look.glow, k: 0.85, kind: 'torch', seed: f.id });
      break;
    }
    case 'chain':
    case 'bell':
    case 'banner':
    case 'door':
      c.out.anims.push({ kind: f.kind, x: f.x, y: f.y, w: f.w, h: f.h, variant: f.variant, seed: f.id });
      break;
    case 'window':
    case 'gap':
      break;
  }
}

// ---------- props ----------

type PropFn = (c: Ctx, x: number, y: number, r: Rng) => number; // returns width used in art px
const PROPS: Record<Look['key'], PropFn[]> = {
  bellyard: [candles, skulls, statue, crate, groundBell, candles, urn],
  kennel: [crate, barrel, cagePile, lampPost, crate, chainPile],
  market: [jars, crate, barrel, lampPost, jars, maskStall],
  foundry: [ingots, anvil, chainPile, barrel, crate, ingots],
  ossuary: [skulls, candles, skulls, statue, urn, skulls],
  cathedral: [candles, statue, candles, urn, lectern, candles],
  daybreak: [candles, urn, statue, crate, skulls],
};

function props(c: Ctx, b: Solid, features: readonly Feature[]) {
  if (b.kind === 'pillar' || b.kind === 'scaffold' || b.kind === 'car' || b.topR !== undefined) return;
  if (b.x1 - b.x0 < 1.2) return;
  const { r, uc, look } = c;
  const list = PROPS[look.key];
  const blocked = (x: number) =>
    features.some((f) => (f.kind === 'spikes' || f.kind === 'door' || f.kind === 'gap' || f.kind === 'rail') && x > f.x - 0.4 && x < f.x + f.w + 0.4);
  let x = b.x0 + 0.35 + r() * 0.8;
  while (x < b.x1 - 0.5) {
    if (!blocked(x) && r() < 0.55) {
      const fn = list[Math.floor(r() * list.length)];
      const used = fn(c, c.X(x), c.Y(b.top) - 1, r);
      x += used / uc + 0.3 + r() * 1.6;
    } else x += 0.6 + r() * 1.2;
  }
}

function candles(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const n = irange(r, 2, 5);
  for (let i = 0; i < n; i++) {
    const h = irange(r, 3, 8),
      cx = x + i * 3 + irange(r, 0, 1);
    rect(g, look.bone[2], cx, y - h, 2, h);
    rect(g, look.bone[3], cx, y - h, 1, h);
    rect(g, look.bone[1], cx + 1, y - 1, 2, 1); // wax pool
    c.out.anims.push({ kind: 'candle', x: (cx + 1 - c.ax) / c.uc, y: (c.ay - (y - h)) / c.uc, w: 0, h: 0, variant: i, seed: cx });
  }
  c.out.lights.push({ x: (x + n * 1.5 - c.ax) / c.uc, y: (c.ay - y + 6) / c.uc, r: 1.3, c: look.glow, k: 0.55, kind: 'candle', seed: x });
  return n * 3 + 2;
}

function skulls(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const n = irange(r, 1, 4);
  for (let i = 0; i < n; i++) {
    const sx = x + i * 5 + irange(r, 0, 2),
      sy = y - (i % 2 ? 4 : 2);
    oval(g, look.bone[2], sx + 2, sy, 2.6, 2.2);
    rect(g, look.bone[3], sx + 1, sy - 2, 2, 1);
    rect(g, look.abyss, sx + 1, sy, 1, 1);
    rect(g, look.abyss, sx + 3, sy, 1, 1);
    rect(g, look.bone[1], sx + 1, sy + 2, 3, 1);
  }
  if (r() < 0.5) line(g, look.bone[2], x - 3, y - 1, x + n * 5 + 2, y - 2);
  return n * 5 + 3;
}

function statue(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look, uc } = c;
  const H = Math.round(uc * (1.1 + r() * 0.4));
  const st = mix(look.stone[3], look.bone[1], 0.3),
    hi = mix(look.stone[5], look.bone[2], 0.35),
    sh = look.stone[1];
  // pedestal
  rect(g, look.stone[2], x, y - 6, 14, 6);
  rect(g, look.stone[4], x, y - 6, 14, 1);
  rect(g, look.stone[3], x + 1, y - 9, 12, 3);
  // robed figure with a bowed hooded head, hands folded
  const top = y - 9 - H;
  poly(g, st, [x + 2, y - 9, x + 12, y - 9, x + 10, top + 10, x + 4, top + 10]);
  oval(g, st, x + 7, top + 7, 3.5, 4);
  poly(g, sh, [x + 7, top + 3, x + 10, top + 7, x + 9, top + 12, x + 7, top + 9]);
  line(g, hi, x + 3, y - 10, x + 5, top + 10);
  rect(g, hi, x + 5, top + 4, 1, 3);
  rect(g, sh, x + 5, top + 16, 5, 2); // hands
  for (let i = 0; i < 3; i++) line(g, sh, x + 6 + i * 2, top + 20, x + 5 + i * 2, y - 10); // folds
  if (r() < 0.5) {
    // a halo ring (canon)
    const hx = x + 7,
      hy = top + 5;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      rect(g, look.trim[1], Math.round(hx + Math.cos(a) * 6), Math.round(hy + Math.sin(a) * 6), 1, 1);
    }
  }
  return 16;
}

function crate(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const s = irange(r, 8, 11);
  const [w0, w1, w2] = look.wood;
  rect(g, w1, x, y - s, s, s);
  rect(g, w2, x, y - s, s, 1);
  rect(g, w2, x, y - s, 1, s);
  rect(g, w0, x + s - 1, y - s, 1, s);
  line(g, w0, x + 1, y - 2, x + s - 2, y - s + 1);
  rect(g, w0, x, y - Math.round(s / 2), s, 1);
  if (r() < 0.4) {
    const s2 = s - 3;
    rect(g, w1, x + 2, y - s - s2, s2, s2);
    rect(g, w2, x + 2, y - s - s2, s2, 1);
    rect(g, w0, x + 1 + s2, y - s - s2, 1, s2);
  }
  return s + 1;
}

function barrel(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const h = irange(r, 9, 12),
    w = 8;
  const [w0, w1, w2] = look.wood;
  for (let i = 0; i < h; i++) {
    const bulge = Math.round(Math.sin((i / h) * Math.PI) * 1.5);
    rect(g, w1, x - bulge, y - h + i, w + bulge * 2, 1);
    rect(g, w2, x - bulge + 1, y - h + i, 1, 1);
  }
  rect(g, look.trim[0], x - 1, y - h + 2, w + 2, 1);
  rect(g, look.trim[0], x - 1, y - 3, w + 2, 1);
  rect(g, w0, x + 1, y - h, w - 2, 1);
  return w + 3;
}

function urn(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const h = irange(r, 7, 10);
  for (let i = 0; i < h; i++) {
    const ww = Math.round(3 + Math.sin((i / h) * Math.PI) * 3);
    rect(g, look.stone[3], x + 4 - ww, y - i - 1, ww * 2, 1);
  }
  rect(g, look.stone[5], x + 2, y - h + 2, 1, h - 4);
  rect(g, look.stone[4], x + 1, y - h - 1, 6, 1);
  return 10;
}

function jars(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const n = irange(r, 2, 4);
  for (let i = 0; i < n; i++) {
    const h = irange(r, 4, 7),
      jx = x + i * 5;
    const col = look.glass[Math.floor(r() * look.glass.length)];
    rect(g, mix(col, look.abyss, 0.35), jx, y - h, 4, h);
    rect(g, mix(col, '#ffffff', 0.35), jx + 1, y - h + 1, 1, h - 2);
    rect(g, look.wood[1], jx, y - h - 1, 4, 1);
  }
  return n * 5 + 2;
}

function maskStall(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  rect(g, look.wood[1], x, y - 12, 16, 12);
  rect(g, look.wood[2], x, y - 12, 16, 1);
  for (let i = 0; i < 2; i++) {
    oval(g, look.bone[3], x + 4 + i * 8, y - 7, 2.5, 3);
    rect(g, look.abyss, x + 3 + i * 8, y - 8, 1, 1);
    rect(g, look.abyss, x + 5 + i * 8, y - 8, 1, 1);
    rect(g, '#c0133f', x + 4 + i * 8, y - 5, 1, 1);
  }
  void r;
  return 18;
}

function lampPost(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look, uc } = c;
  const h = Math.round(uc * (0.9 + r() * 0.4));
  rect(g, look.trim[0], x + 2, y - h, 2, h);
  rect(g, look.trim[1], x + 2, y - h, 1, h);
  rect(g, look.trim[0], x, y - 3, 6, 3);
  rect(g, look.trim[0], x, y - h - 6, 6, 1);
  const col = look.hot?.[1] ?? look.lit[0];
  rect(g, col, x + 1, y - h - 5, 4, 5);
  rect(g, look.lit[2], x + 2, y - h - 4, 2, 2);
  rect(g, look.trim[0], x + 1, y - h - 6, 4, 1);
  c.out.lights.push({ x: (x + 3 - c.ax) / uc, y: (c.ay - (y - h - 3)) / uc, r: 2.2, c: col, k: 0.75, kind: 'lamp', seed: x });
  return 8;
}

function groundBell(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const w = irange(r, 12, 16),
    h = irange(r, 10, 13);
  for (let i = 0; i < h; i++) {
    const t = i / h;
    const ww = Math.round(w * (0.5 + 0.5 * t * t));
    rect(g, look.trim[1], x + (w - ww) / 2, y - h + i, ww, 1);
    rect(g, look.trim[2], x + (w - ww) / 2 + 1, y - h + i, 1, 1);
  }
  rect(g, look.trim[0], x - 1, y - 2, w + 2, 2);
  line(g, look.abyss, x + w / 2, y - h + 3, x + w / 2 + 2, y - 3); // the crack
  return w + 2;
}

function cagePile(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const w = irange(r, 12, 16),
    h = irange(r, 10, 14);
  rect(g, look.trim[0], x, y - h, w, 1);
  rect(g, look.trim[0], x, y - 1, w, 1);
  for (let i = 0; i <= w; i += 3) rect(g, look.trim[i % 6 ? 0 : 1], x + i, y - h, 1, h);
  return w + 2;
}

function chainPile(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const n = irange(r, 3, 6);
  for (let i = 0; i < n; i++) {
    oval(g, look.trim[0], x + i * 3 + 2, y - 2 - (i % 2), 2, 1.5);
    rect(g, look.trim[2], x + i * 3 + 1, y - 3 - (i % 2), 1, 1);
  }
  return n * 3 + 3;
}

function ingots(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const n = irange(r, 2, 4);
  for (let i = 0; i < n; i++) {
    const ix = x + i * 5,
      iy = y - 2 - (i === 1 ? 2 : 0);
    rect(g, look.trim[1], ix, iy, 5, 2);
    rect(g, look.trim[3], ix + 1, iy, 3, 1);
  }
  return n * 5 + 2;
}

function anvil(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  rect(g, look.stone[1], x + 3, y - 5, 6, 5);
  rect(g, look.stone[2], x, y - 8, 13, 3);
  rect(g, look.stone[4], x, y - 8, 13, 1);
  poly(g, look.stone[2], [x + 13, y - 8, x + 17, y - 7, x + 13, y - 6]);
  void r;
  return 18;
}

function lectern(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  rect(g, look.wood[1], x + 4, y - 10, 3, 10);
  rect(g, look.wood[0], x + 1, y - 2, 9, 2);
  poly(g, look.wood[2], [x, y - 10, x + 11, y - 13, x + 11, y - 11, x, y - 8]);
  rect(g, look.bone[3], x + 2, y - 12, 7, 1); // the open book
  rect(g, '#c0133f', x + 5, y - 12, 1, 3);
  void r;
  return 13;
}

/** Per-frame overlay of an animated feature list: chains, bells, banners, flames, doors, steam, drips. */
export function drawAnims(
  g: G,
  list: readonly Anim[],
  look: Look,
  toScreen: (x: number, y: number) => [number, number],
  u: number,
  t: number,
  m: number,
  hero: { x: number; y: number; move: string },
  W: number,
  H: number,
) {
  for (const a of list) {
    const [sx, sy] = toScreen(a.x, a.y);
    if (sx < -60 || sx > W + 60 || sy < -400 || sy > H + 60) continue;
    switch (a.kind) {
      case 'chain':
      case 'bell': {
        const len = Math.max(0.5, a.h) * u;
        // the hero on this chain pulls it to his hands; otherwise a slow sway
        let ex: number, ey: number;
        const near = hero.move === 'swing' && Math.abs(hero.x - a.x) < a.h + 0.5;
        if (near) {
          const [hx, hy] = toScreen(hero.x, hero.y + 0.95);
          ex = hx;
          ey = hy;
        } else {
          const ang = Math.sin(t * 1.3 + a.seed) * 0.08 * m;
          ex = sx + Math.sin(ang) * len;
          ey = sy + Math.cos(ang) * len;
        }
        chainLine(g, look, sx, sy, ex, ey);
        if (a.kind === 'bell') bellSprite(g, look, ex, ey, u, Math.atan2(ex - sx, ey - sy));
        else if (!near) {
          // hook
          rect(g, look.trim[1], ex - 1, ey, 3, 2);
          rect(g, look.trim[1], ex + 1, ey + 2, 1, 2);
        }
        break;
      }
      case 'banner': {
        const w = Math.max(4, Math.round(a.w * u)),
          h = Math.max(8, Math.round(a.h * u));
        const x0 = Math.round(sx),
          y0 = Math.round(sy) - h;
        rect(g, look.trim[0], x0 - 2, y0 - 2, w + 4, 2);
        for (let i = 0; i < w; i++) {
          const wave = Math.round(Math.sin(t * 2.2 + i * 0.5 + a.seed) * 1.5 * m * (i / w));
          const col = i === 0 ? look.cloth[1] : i === w - 1 ? mix(look.cloth[0], look.abyss, 0.4) : look.cloth[i % 5 === 1 ? 1 : 0];
          const tail = (i % 4 < 2 ? 3 : 0) + (i === Math.floor(w / 2) ? 3 : 0);
          rect(g, col, x0 + i, y0 + wave, 1, h + tail);
        }
        // the emblem: a gold halo
        const ex = x0 + w / 2,
          ey = y0 + h * 0.4;
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          rect(g, look.trim[2], Math.round(ex + Math.cos(ang) * w * 0.25), Math.round(ey + Math.sin(ang) * w * 0.25), 1, 1);
        }
        break;
      }
      case 'torch':
      case 'candle': {
        const big = a.kind === 'torch';
        const fl = Math.sin(t * 13 + a.seed * 3.1) * 0.5 + Math.sin(t * 23 + a.seed) * 0.5;
        const fx = Math.round(sx + (m ? fl * 0.6 : 0)),
          fy = Math.round(sy);
        if (big) {
          const h = 6 + Math.round(fl * 1.5 * m);
          rect(g, '#ff5a1c', fx - 2, fy - h + 3, 5, h - 2);
          rect(g, '#ffb83a', fx - 1, fy - h + 1, 3, h - 2);
          rect(g, '#fff0a0', fx, fy - h + 3, 1, h - 5);
          rect(g, '#ffb83a', fx, fy - h - 1, 1, 2);
        } else {
          rect(g, '#ffb83a', fx, fy - 3, 1, 2);
          rect(g, '#fff0a0', fx, fy - 2, 1, 1);
        }
        break;
      }
      case 'door': {
        const w = Math.max(6, Math.round(a.w * u)),
          h = Math.max(10, Math.round(a.h * u));
        const broken = hero.x > a.x + a.w * 0.5;
        const x0 = Math.round(sx),
          y0 = Math.round(sy) - h;
        if (!broken) {
          archR(g, look.stone[2], x0 - 2, y0 + h, w + 4, h + 2);
          archR(g, look.wood[1], x0, y0 + h, w, h);
          for (let i = 2; i < w; i += 4) rect(g, look.wood[0], x0 + i, y0 + 4, 1, h - 4);
          rect(g, look.trim[1], x0, y0 + Math.round(h * 0.3), w, 2);
          rect(g, look.trim[1], x0, y0 + Math.round(h * 0.7), w, 2);
          rect(g, look.trim[2], x0 + w - 4, y0 + Math.round(h * 0.5), 2, 2);
        } else {
          archR(g, look.stone[2], x0 - 2, y0 + h, w + 4, h + 2);
          archR(g, look.abyss, x0, y0 + h, w, h);
          // splinters left in the frame
          for (let i = 0; i < 4; i++) line(g, look.wood[1], x0 + 1, y0 + 4 + i * (h / 4), x0 + 2 + (i % 2) * 3, y0 + 6 + i * (h / 4));
        }
        break;
      }
      case 'steam': {
        if (!m) break;
        for (let i = 0; i < 4; i++) {
          const p = (t * 0.6 + i / 4 + a.seed * 0.13) % 1;
          const px = sx + Math.sin(p * 6 + i) * 3,
            py = sy - p * u * 1.2;
          g.globalAlpha = 0.35 * (1 - p);
          disc(g, look.fog, px, py, 1.5 + p * 4);
        }
        g.globalAlpha = 1;
        break;
      }
      case 'drip': {
        if (!m) break;
        const p = (t * 0.7 + a.seed * 0.37) % 1.6;
        if (p < 1) rect(g, mix(look.stone[4], look.fog, 0.4), Math.round(sx), Math.round(sy + p * a.h * u), 1, 2);
        break;
      }
    }
  }
}

function chainLine(g: G, look: Look, x0: number, y0: number, x1: number, y1: number) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.floor(len / 2));
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const x = Math.round(x0 + (x1 - x0) * t),
      y = Math.round(y0 + (y1 - y0) * t);
    if (i % 2) rect(g, look.trim[0], x, y, 1, 2);
    else {
      rect(g, look.trim[0], x - 1, y, 3, 2);
      rect(g, look.trim[2], x - 1, y, 1, 1);
    }
  }
}

function bellSprite(g: G, look: Look, x: number, y: number, u: number, ang: number) {
  const w = Math.round(u * 0.55),
    h = Math.round(u * 0.6);
  g.save();
  g.translate(Math.round(x), Math.round(y));
  g.rotate(-ang * 0.9);
  for (let i = 0; i < h; i++) {
    const t = i / h;
    const ww = Math.round(w * (0.42 + 0.58 * t * t));
    g.fillStyle = look.trim[1];
    g.fillRect(-Math.round(ww / 2), i, ww, 1);
    g.fillStyle = look.trim[2];
    g.fillRect(-Math.round(ww / 2) + 1, i, Math.max(1, Math.round(ww * 0.18)), 1);
    g.fillStyle = look.trim[0];
    g.fillRect(Math.round(ww / 2) - 2, i, 2, 1);
  }
  g.fillStyle = look.trim[0];
  g.fillRect(-Math.round(w / 2) - 1, h, w + 2, 2);
  g.fillStyle = look.trim[3];
  g.fillRect(-Math.round(w / 2), h, Math.round(w * 0.4), 1);
  g.fillStyle = look.trim[0];
  g.fillRect(-2, h + 1, 3, 3); // clapper
  g.restore();
}
