// The level, painted: each chunk's solids, baked features and props are rendered once into an art-pixel canvas
// (tiled faces gradient-mapped to the district, cornices, moss and drips, cracks, depth falloff, undersides and
// supports into the dark, stained glass, spikes, rails, props). Animated pieces (chains, bells, banners, flames,
// doors) and lights are returned as lists the painter draws per frame.
//
// Feature coordinates (world units, +y up), as the painter reads them:
//   window/door/banner/pipe/spikes/rail: (x, y) = bottom-left, w x h the size (rail: y = rail height, h ignored)
//   chain/bell: (x, y) = anchor, h = length;  torch: (x, y) = the flame;  gap: [x, x + w] has no floor.
import type { Feature, LevelChunk, Solid, Tower } from '../run/types';
import type { TileName } from './art';
import type { Look } from './palette';
import { tile, tilePattern } from './tiles';
import { dressFace, lipLamps, rooms, screen, sign } from './facade';
import { fadeFill } from './light';
import { towerBack, towerFront } from './tower';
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
  mixRGB,
  oval,
  pixels,
  poly,
  rect,
  release,
  rgb,
  rng,
  type Canvas,
  type G,
  type RGB,
  type Rng,
} from './kit';

/** World units of face shown below a top before it has fallen into the dark. */
export const DEPTH = 5;
const M = 28; // art-px margin around the solids for overhangs and props
/** How far every face's ramp is pulled toward the abyss: the stage is the darkest value in the frame, so actors
 *  read light-on-dark (review #7), while each tile keeps all its steps of texture; the lit cornice lip keeps the
 *  silhouette of each platform. */
const FACE = 0.42;

export type LightKind = 'window' | 'torch' | 'candle' | 'hot' | 'lamp';
export type Light = { x: number; y: number; r: number; c: string; k: number; kind: LightKind; seed: number };
export type AnimKind = 'chain' | 'hook' | 'bell' | 'banner' | 'torch' | 'candle' | 'door' | 'steam' | 'drip';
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

export type Ctx = {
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
  /** Ground masses that stand on another solid (see `standsOn`). */
  standing: Set<Solid>;
};

/** Does mass b rest on another solid (its bottom on that one's top, overlapping it)? Such a block (a cathedral route
 *  ledge built down to the room floor, a raised dais) is a standing wall of stone to its foot, not a ground mass
 *  falling off into the abyss: it bakes to its bottom with the walls' stand shade and no underside. Pure. */
export function standsOn(b: Solid, all: readonly Solid[]): boolean {
  if (b.kind === 'wall' || b.kind === 'pillar') return true;
  if (!Number.isFinite(b.bottom)) return false;
  for (const o of all) {
    if (o === b || Math.abs(Math.max(o.top, o.topR ?? o.top) - b.bottom) > 0.06) continue;
    if (Math.min(o.x1, b.x1) - Math.max(o.x0, b.x0) >= Math.min(0.5, (b.x1 - b.x0) * 0.5)) return true;
  }
  return false;
}

const FLOOR_TILES: Record<Look['key'], TileName[]> = {
  bellyard: ['concrete', 'plate', 'corrugated', 'concrete', 'diamond', 'plate', 'concrete', 'corrugated'],
  kennel: ['plate', 'diamond', 'corrugated', 'plate', 'concrete', 'diamond', 'plate', 'concrete'],
  market: ['concrete', 'neontile', 'plate', 'corrugated', 'concrete', 'mesh', 'neontile', 'plate'],
  foundry: ['plate', 'diamond', 'concrete', 'plate', 'corrugated', 'pipes', 'plate', 'bone'],
  ossuary: ['corrugated', 'plate', 'concrete', 'corrugated', 'pipes', 'plate', 'concrete', 'corrugated'],
  cathedral: ['bone', 'membrane', 'vertebrae', 'bone', 'veins', 'membrane', 'neontile', 'bone'],
  daybreak: ['concrete', 'plate', 'corrugated', 'concrete', 'diamond', 'concrete', 'plate', 'corrugated'],
};

function faceTile(look: Look, b: Solid): TileName {
  const heart = look.key === 'cathedral';
  switch (b.kind) {
    case 'roof':
      return heart ? 'membrane' : b.variant % 3 === 2 ? 'plate' : 'corrugated';
    case 'car':
      return b.variant % 2 ? 'corrugated' : 'plate';
    case 'scaffold':
      return 'mesh';
    case 'pillar':
      return heart ? 'vertebrae' : b.variant % 2 ? 'plate' : 'concrete';
    default:
      return FLOOR_TILES[look.key][b.variant & 7];
  }
}

const topAt = (b: Solid, x: number) => (b.topR === undefined ? b.top : b.top + ((b.topR - b.top) * (x - b.x0)) / (b.x1 - b.x0));

/** Bake one chunk at `uc` art px per unit, all at once. */
export function bakeChunk(chunk: LevelChunk, look: Look, uc: number, outdoor: boolean): ChunkArt {
  const it = bakeSteps(chunk, look, uc, outdoor);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** The bake as small steps (one solid, window or prop pass each), so the painter can spread a chunk over several
 *  frames under a time budget instead of hitching on arrival. The canvas is complete only once it returns. */
export function* bakeSteps(chunk: LevelChunk, look: Look, uc: number, outdoor: boolean): Generator<void, ChunkArt> {
  let minX = chunk.x0,
    maxX = chunk.x1,
    maxY = -Infinity,
    minY = Infinity;
  const valid = chunk.solids.filter((b) => Number.isFinite(b.x0) && Number.isFinite(b.x1) && Number.isFinite(b.top) && b.x1 > b.x0);
  const standing = new Set(valid.filter((b) => b.kind !== 'wall' && b.kind !== 'pillar' && standsOn(b, valid)));
  for (const b of valid) {
    minX = Math.min(minX, b.x0);
    maxX = Math.max(maxX, b.x1);
    const t = Math.max(b.top, b.topR ?? b.top),
      tmin = Math.min(b.top, b.topR ?? b.top);
    maxY = Math.max(maxY, t + (chunk.tower ? 4.2 : 2.2));
    const shows = b.bottom > tmin - DEPTH;
    minY = Math.min(minY, standing.has(b) ? b.bottom - 0.2 : shows ? b.bottom - (b.kind === 'ledge' || b.kind === 'bridge' ? DEPTH : 0.5) : tmin - DEPTH);
  }
  for (const f of chunk.features)
    if (f.kind === 'window' || f.kind === 'pipe' || f.kind === 'spikes' || f.kind === 'rail') maxY = Math.max(maxY, f.y + f.h + 0.3);
  if (!Number.isFinite(maxY)) {
    maxY = 1;
    minY = 0;
  }
  const CX0 = Math.floor(minX * uc) - M,
    CX1 = Math.min(CX0 + 4096, Math.ceil(maxX * uc) + M);
  const CY0 = Math.ceil(maxY * uc) + M,
    CY1 = Math.max(CY0 - 2048, Math.floor(minY * uc)); // canvases stay within iPad limits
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
    standing,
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
    slab: 4,
    scaffold: 5,
  };
  const solids = [...valid].sort((a, b) => order[a.kind] - order[b.kind] || a.x0 - b.x0);
  // v8: a tower's storeys behind it all (its windows are holes: nothing may be under them)
  if (chunk.tower) towerBack(c, chunk.tower);
  // walls and pillars, then the stained glass set into them, then everything in front
  yield;
  for (const b of solids)
    if (order[b.kind] <= 1) {
      solid(c, b, chunk.features);
      yield;
    }
  for (const f of chunk.features)
    if (f.kind === 'window') {
      window_(c, f);
      yield;
    }
  for (const b of solids)
    if (order[b.kind] > 1) {
      solid(c, b, chunk.features, chunk.tower);
      yield;
    }
  if (chunk.tower) {
    towerFront(c, chunk.tower);
    yield;
  }
  for (const f of chunk.features) feature(c, f);
  yield;
  for (const b of solids) props(c, b, chunk.features);
  return out;
}

// ---------- solids ----------

function solid(c: Ctx, b: Solid, features: readonly Feature[], tower?: Tower) {
  const { g, look, uc } = c;
  const x0 = c.X(b.x0),
    x1 = c.X(b.x1);
  if (x1 - x0 < 2) return;
  const tL = c.Y(b.top),
    tR = c.Y(b.topR ?? b.top);
  const tMin = Math.min(tL, tR);
  const stand = c.standing.has(b);
  const deepest = stand ? b.bottom : Math.min(b.top, b.topR ?? b.top) - DEPTH;
  const shows = !stand && b.bottom > deepest; // the underside is visible (a standing block has none)
  const bot = c.Y(Math.max(b.bottom, deepest));
  if (!shows && !stand) c.out.deep.push([b.x0, b.x1, deepest]);
  if (b.kind === 'slab') return; // (a tower draws its own decks)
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
  const t = tile(look, faceTile(look, b), b.kind === 'pillar' ? -0.5 : -1.5, FACE);
  g.fillStyle = tilePattern(g, t, c.ax + (b.variant % 3) * 7, c.ay);
  g.fillRect(x0, tMin, x1 - x0, bot - tMin);
  patches(c, b, x0, x1, tMin, bot);
  if (b.kind === 'pillar') flutes(c, x0, x1, tMin, bot);
  // (what the columns leave open, for the street below)
  const bays =
    b.kind === 'wall' ? buttresses(c, b, x0, x1, tMin, bot) : b.kind === 'floor' || b.kind === 'roof' || b.kind === 'ledge' ? pilasters(c, b, x0, x1, tMin, bot) : [];
  if (b.kind === 'bridge' && shows) bridgeArches(c, x0, x1, tMin, bot);
  cracks(c, x0, x1, tMin + 5, Math.min(bot, tMin + DEPTH * uc * 0.6), (x1 - x0) / 40);
  // light from above and the left, falling into the dark in dithered steps
  rect(g, look.stone[4], x0, tMin, 1, Math.round(uc * 1.2));
  rect(g, mix(look.stone[0], look.abyss, 0.5), x1 - 1, tMin, 1, bot - tMin);
  if (b.kind === 'wall' || b.kind === 'pillar' || stand) standShade(g, look, x0, tMin, x1 - x0, bot - tMin);
  else fallOff(g, look, x0, tMin, x1 - x0, bot - tMin, uc);
  // the street on it, over the fall into the dark: what is lit stays lit
  if (bays.length && look.key !== 'cathedral') dressFace(c, bays, Math.max(tL, tR), bot, stand || b.kind === 'wall');
  g.restore();
  // cap, moss, underside
  if (stepped) {
    for (let i = 0; i + 3 < pts.length; i += 2)
      if (pts[i + 1] === pts[i + 3] && pts[i + 2] !== pts[i]) cornice(c, Math.min(pts[i], pts[i + 2]), Math.max(pts[i], pts[i + 2]), pts[i + 1], b, 1);
  } else if (b.kind === 'roof') roofCap(c, b, x0, x1, tL, tR);
  else if (tL === tR) cornice(c, x0, x1, tL, b, b.kind === 'pillar' ? 3 : 2);
  else slopeCap(c, x0, x1, tL, tR);
  if (bays.length && look.key !== 'cathedral' && tL === tR && x1 - x0 > uc * 1.4) lipLamps(c, x0, x1, tL, b.variant + x0);
  const crag = shows && b.kind === 'ledge' && b.variant % 2 === 0;
  if (crag) cragUnder(c, b, x0, x1, bot);
  else if (shows) underside(c, b, x0, x1, bot);
  // (a pipe on a tower's floor stands on that floor)
  const deck = tower && b.kind === 'bridge' ? tower.y.reduce((at, y) => (y < b.bottom ? Math.max(at, y) : at), -Infinity) : -Infinity;
  if (deck > -Infinity) for (const x of [x0 + 4, x1 - 8]) rect(g, look.trim[1], x, bot, 4, c.Y(deck) - bot);
  else if (shows && !crag && (b.kind === 'ledge' || b.kind === 'bridge')) supports(c, b, x0, x1, bot);
  if (b.kind !== 'wall' && b.kind !== 'pillar' && !stepped && tL === tR) {
    crumble(c, x0, tL, 1);
    crumble(c, x1, tL, -1);
  }
  void features;
}

/** Irregular patches of a second stone (moss-eaten brick, rubble, a patched panel) so a long face never reads as
 *  one repeated tile. */
const PATCH: Partial<Record<TileName, TileName[]>> = {
  concrete: ['plate', 'corrugated', 'pipes'],
  plate: ['concrete', 'corrugated'],
  corrugated: ['plate', 'concrete'],
  diamond: ['plate'],
  hazard: ['plate'],
  neontile: ['concrete'],
  bone: ['membrane', 'vertebrae'],
  membrane: ['bone', 'veins'],
  vertebrae: ['bone'],
};
function patches(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number) {
  const { g, look, uc, r } = c;
  const alts = PATCH[faceTile(look, b)];
  if (!alts || x1 - x0 < uc * 1.5) return;
  const n = Math.min(4, Math.floor((x1 - x0) / (uc * 2.5)) + (r() < 0.5 ? 1 : 0));
  const yMax = Math.min(bot, top + uc * 2.6);
  for (let i = 0; i < n; i++) {
    const cx = x0 + r() * (x1 - x0),
      cy = top + uc * 0.4 + r() * (yMax - top - uc * 0.4);
    const rx = uc * (0.4 + r() * 0.8),
      ry = uc * (0.3 + r() * 0.5);
    g.save();
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2,
        j = 0.7 + r() * 0.5;
      const px = Math.round(cx + Math.cos(a) * rx * j),
        py = Math.round(cy + Math.sin(a) * ry * j);
      if (k) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.closePath();
    g.clip();
    g.fillStyle = tilePattern(g, tile(look, alts[Math.floor(r() * alts.length)], -1.5, FACE), c.ax + 11, c.ay + 5);
    g.fillRect(Math.floor(cx - rx * 1.3), Math.floor(cy - ry * 1.3), Math.ceil(rx * 2.6), Math.ceil(ry * 2.6));
    g.restore();
  }
}

/** A face's fall into the abyss: a lit band at the top, black by DEPTH units down, in dithered steps. */
const FALL: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0.05, 0.12],
  [0.3, 0.55],
  [0.7, 0.88],
  [1, 1],
];
function fallOff(g: G, look: Look, x: number, y: number, w: number, h: number, uc: number) {
  const fall = Math.round(uc * DEPTH);
  // the fade into the abyss is clipped to the face, so the stops are those of the whole fall
  g.save();
  g.beginPath();
  g.rect(x, y, w, Math.min(h, fall));
  g.clip();
  fadeFill(g, look.abyss, FALL, x, y, w, fall, 5);
  g.restore();
  if (h > fall) {
    g.fillStyle = look.abyss;
    g.fillRect(x, y + fall, w, h - fall);
  }
}

/** Walls and pillars stand on the floor rather than over the abyss: a soft shadow under the cornice and a gentle
 *  darkening toward the foot keep their stonework readable all the way down. */
function standShade(g: G, look: Look, x: number, y: number, w: number, h: number) {
  fadeFill(
    g,
    look.abyss,
    [
      [0, 0.3],
      [Math.min(0.5, 6 / Math.max(1, h)), 0.08],
      [0.6, 0.22],
      [1, 0.5],
    ],
    x,
    y,
    w,
    h,
    4,
  );
}

function flutes(c: Ctx, x0: number, x1: number, top: number, bot: number) {
  const { g, look } = c;
  for (let x = x0 + 3; x < x1 - 2; x += 5) {
    rect(g, look.stone[0], x, top, 1, bot - top);
    rect(g, look.stone[2], x + 1, top, 1, bot - top);
  }
}

/** Structure across a long face (v4 cyber-metal): riveted I-beam columns under the lip. Between them some bays hold
 *  plant (an AC unit with a fan grille, a breaker box with a status LED); the rest are returned, [x0, x1] in art px,
 *  for the street to fill (facade.ts). In the Heart the columns are ribs and the bays hold glowing pods. */
function pilasters(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number): Array<[number, number]> {
  const { g, look, uc, r } = c;
  if (x1 - x0 < uc * 2.2) return [[x0 + 2, x1 - 2]];
  const bays: Array<[number, number]> = [];
  let from = x0 + 2;
  const heart = look.key === 'cathedral';
  const step = Math.round(uc * (2.6 + (b.variant % 4) * 0.5));
  const pw = Math.max(4, Math.round(uc * 0.16));
  const h = Math.min(bot - top, Math.round(uc * 2.6));
  for (let x = x0 + Math.round(step * 0.4); x < x1 - pw - 2; x += step) {
    if (heart) {
      // a rib: bone ramp, a little curved, knuckled
      for (let y = 0; y < h; y++) {
        const bow = Math.round(Math.sin((y / h) * Math.PI) * 2);
        rect(g, look.bone[1], x + bow, top + 5 + y, pw, 1);
        rect(g, look.bone[2], x + bow, top + 5 + y, 1, 1);
        if (y % 9 === 4) rect(g, look.bone[2], x + bow - 1, top + 5 + y, pw + 2, 1);
      }
    } else {
      // an I-beam: flanges, web, rivets
      rect(g, look.trim[0], x, top + 5, pw, h);
      rect(g, look.trim[1], x, top + 5, 1, h);
      rect(g, look.stone[0], x + pw - 1, top + 5, 1, h);
      rect(g, look.trim[1], x - 1, top + 5, pw + 2, 2);
      for (let y = top + 9; y < top + 5 + h; y += 5) rect(g, look.trim[2], x + 1, y, 1, 1);
    }
    // (the bay on the column's left is the street's)
    if (from >= 0 && x - from > uc * 0.6) bays.push([from, x]);
    from = x + pw;
    const nx = x + pw + Math.round((step - pw) / 2) - 6;
    if (nx + 12 > x1 - 2 || r() < (heart ? 0.3 : 0.72)) continue;
    from = -1; // plant hangs here
    const ny = top + Math.round(uc * 0.95);
    const kind = r();
    const wx = (nx + 6 - c.ax) / uc,
      wy = (c.ay - (ny - 5)) / uc;
    if (heart) {
      // a bioluminescent pod in a fold of membrane
      oval(g, look.moss[0], nx + 6, ny - 4, 5, 6);
      oval(g, look.hot?.[0] ?? look.glow, nx + 6, ny - 4, 3, 4);
      rect(g, look.hot?.[2] ?? look.lit[2], nx + 5, ny - 6, 2, 2);
      c.out.anims.push({ kind: 'candle', x: wx, y: wy, w: 0, h: 0, variant: 1, seed: nx });
      c.out.lights.push({ x: wx, y: wy, r: 1.5, c: look.glow, k: 0.55, kind: 'candle', seed: nx });
    } else if (kind < 0.55) {
      // an AC unit on brackets, its fan grille, a drip line under it
      rect(g, look.trim[0], nx - 1, ny - 10, 14, 11);
      rect(g, look.trim[1], nx, ny - 9, 12, 9);
      rect(g, look.trim[2], nx, ny - 9, 12, 1);
      disc(g, look.stone[0], nx + 4, ny - 5, 3);
      for (let i = -2; i <= 2; i += 2) rect(g, look.trim[1], nx + 4 + i, ny - 5, 1, 1);
      for (let i = 0; i < 3; i++) rect(g, look.stone[1], nx + 9, ny - 8 + i * 3, 2, 1);
      rect(g, look.trim[0], nx + 1, ny + 1, 1, 3);
      rect(g, look.trim[0], nx + 10, ny + 1, 1, 3);
      c.out.anims.push({ kind: 'drip', x: (nx + 3 - c.ax) / uc, y: (c.ay - ny - 1) / uc, w: 0, h: 0.5, variant: 0, seed: nx });
    } else {
      // a breaker box with conduit and a status LED
      rect(g, look.trim[0], nx + 2, ny - 12, 8, 11);
      rect(g, look.trim[2], nx + 2, ny - 12, 8, 1);
      rect(g, look.trim[1], nx + 3, ny - 10, 6, 1);
      rect(g, look.trim[0], nx + 5, ny - 1, 2, 6);
      rect(g, look.hot?.[1] ?? look.lit[1], nx + 8, ny - 4, 1, 1);
      c.out.anims.push({ kind: 'candle', x: (nx + 8.5 - c.ax) / uc, y: (c.ay - (ny - 4)) / uc, w: 0, h: 0, variant: 3, seed: nx });
    }
  }
  if (from >= 0 && x1 - 2 - from > uc * 0.6) bays.push([from, x1 - 2]);
  return bays;
}

function buttresses(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number): Array<[number, number]> {
  const { g, look, uc, r } = c;
  const heart = look.key === 'cathedral';
  const bays: Array<[number, number]> = [];
  let from = x0 + 2;
  const step = Math.round(uc * (1.6 + (b.variant % 3) * 0.4));
  for (let x = x0 + Math.round(step / 2); x < x1 - 6; x += step) {
    const bw = Math.round(uc * 0.2);
    if (from >= 0 && x - from > uc * 0.6) bays.push([from, x]);
    from = x + bw + 4;
    // a steel rib (a bone rib in the Heart) with a conduit beside it
    rect(g, heart ? look.bone[1] : look.trim[0], x, top + 6, bw, bot - top);
    rect(g, heart ? look.bone[2] : look.trim[1], x, top + 6, 1, bot - top);
    rect(g, look.stone[0], x + bw - 1, top + 6, 1, bot - top);
    rect(g, heart ? look.moss[1] : look.stone[1], x + bw + 2, top + 6, 2, bot - top);
    if (r() < (heart ? 0.35 : 0.2) && x + step < x1) {
      from = -1;
      // a neon strip or a vein glowing down the face between ribs
      const nx = x + bw + Math.round((step - bw) / 2);
      const ny = top + Math.round(uc * 0.5);
      const len = Math.round(uc * (0.8 + r() * 0.8));
      const col = heart ? look.glow : look.signs[(nx >> 2) % look.signs.length];
      rect(g, mix(look.abyss, look.stone[0], 0.4), nx - 1, ny - 1, 4, len + 2);
      rect(g, col, nx, ny, 2, len);
      rect(g, mix(col, '#ffffff', 0.45), nx, ny + 1, 1, len - 2);
      c.out.lights.push({ x: (nx + 1 - c.ax) / uc, y: (c.ay - (ny + len / 2)) / uc, r: 1.4, c: col, k: 0.5, kind: 'lamp', seed: nx });
    }
  }
  if (from >= 0 && x1 - 2 - from > uc * 0.6) bays.push([from, x1 - 2]);
  return bays;
}

/** Under a bridge deck: a steel truss (chords, verticals and X bracing), lit along its top chord. */
function bridgeArches(c: Ctx, x0: number, x1: number, top: number, bot: number) {
  const { g, look, uc } = c;
  const deck = Math.round(uc * 0.55);
  const depth = Math.min(bot - top - deck - 2, Math.round(uc * 1.1));
  if (depth < 8) return;
  const y0 = top + deck,
    y1 = y0 + depth;
  const span = Math.max(8, Math.round(uc * 0.9));
  rect(g, look.trim[0], x0 + 2, y0, x1 - x0 - 4, 2);
  rect(g, look.trim[1], x0 + 2, y0, x1 - x0 - 4, 1);
  rect(g, look.trim[0], x0 + 2, y1 - 2, x1 - x0 - 4, 2);
  for (let x = x0 + 3; x + span <= x1 - 3; x += span) {
    rect(g, look.trim[0], x, y0, 2, depth);
    line(g, look.trim[0], x + 1, y0 + 1, x + span - 1, y1 - 2);
    line(g, mix(look.trim[0], look.abyss, 0.4), x + span - 1, y0 + 1, x + 1, y1 - 2);
    rect(g, look.trim[2], x, y0 + 2, 1, 1);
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
  if (look.key === 'cathedral')
    // flesh-cable tufts on the Heart's ledges
    for (let x = x0 + 2; x < x1 - 2; x += irange(r, 4, 14)) {
      if (r() > 0.45) continue;
      const n = irange(r, 2, 5);
      for (let i = 0; i < n; i++) {
        const h = irange(r, 1, 4);
        rect(g, look.moss[i % 2 ? 2 : 1], x + i, y - h, 1, h);
      }
    }
  else if (look.weather === 'rain')
    // rain: wet sheen on the walking line, the neon caught in puddles
    for (let x = x0 + 2; x < x1 - 4; x += irange(r, 6, 18)) {
      if (r() > 0.5) continue;
      const w = irange(r, 3, 9);
      rect(g, r() < 0.3 ? mix(look.glass[(x >> 3) % look.glass.length], look.stone[4], 0.4) : mix(look.stone[5], look.fog, 0.4), x, y, w, 1);
    }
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
    // a corrugated roof edge with a flashing strip
    rect(g, look.trim[0], x0 - 2, tL, x1 - x0 + 4, 3);
    rect(g, look.trim[1], x0 - 2, tL, x1 - x0 + 4, 1);
    for (let x = x0; x < x1; x += 3) rect(g, look.trim[0], x, tL + 3, 1, 1);
  }
  // gutters drip at the eaves
  const y = Math.max(tL, tR) + 3;
  for (let x = x0; x < x1; x += irange(r, 5, 12)) if (r() < 0.4) c.out.anims.push({ kind: 'drip', x: (x - c.ax) / c.uc, y: (c.ay - y) / c.uc, w: 0, h: 0.4 + r() * 0.6, variant: 0, seed: x });
  // the Antenna Roofs: masts with crossbars, dishes and water tanks along the ridge (behind the walking line, short
  // enough to stay under a jump), each mast with a blinking beacon in the district's light
  if (tL === tR && b.x1 - b.x0 > 2.5 && look.key !== 'cathedral')
    for (let x = x0 + 10; x < x1 - 10; x += irange(r, 26, 54)) {
      const kind = r();
      if (kind < 0.45) {
        const h = Math.round(c.uc * (0.7 + r() * 0.6));
        rect(g, look.trim[0], x, tL - h, 1, h);
        for (let k = 1; k <= 3; k++) {
          const yy = tL - Math.round((h * k) / 4),
            hw = 4 - k;
          rect(g, look.trim[0], x - hw, yy, hw * 2 + 1, 1);
        }
        rect(g, look.hot?.[1] ?? look.lit[1], x, tL - h - 1, 1, 1);
        c.out.anims.push({ kind: 'candle', x: (x + 0.5 - c.ax) / c.uc, y: (c.ay - (tL - h - 1)) / c.uc, w: 0, h: 0, variant: 4, seed: x });
      } else if (kind < 0.75) {
        // a satellite dish on a stub
        rect(g, look.trim[0], x + 2, tL - 4, 1, 4);
        for (let i = 0; i < 6; i++) rect(g, i < 2 ? look.trim[2] : look.trim[1], x - 1 + (i > 3 ? 1 : 0), tL - 10 + i, Math.max(1, 6 - Math.abs(i - 2) * 2), 1);
        line(g, look.trim[0], x + 1, tL - 8, x + 5, tL - 10);
      } else {
        // a water tank on legs
        rect(g, look.trim[0], x, tL - 4, 1, 4);
        rect(g, look.trim[0], x + 8, tL - 4, 1, 4);
        rect(g, look.wood[1], x - 1, tL - 12, 11, 8);
        rect(g, look.wood[2], x - 1, tL - 12, 11, 1);
        rect(g, look.wood[0], x - 1, tL - 9, 11, 1);
      }
    }
  moss(c, x0, x1, Math.max(tL, tR) + 3, b);
}

function moss(c: Ctx, x0: number, x1: number, y: number, b: Solid) {
  const { g, look, r } = c;
  // grime and rust streaks (look.moss is the district's grime; the Heart's is flesh)
  const lush = look.key === 'cathedral' || look.key === 'ossuary';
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
      // a rust or water streak down the face
      const len = irange(r, 3, 12);
      const col = look.key === 'cathedral' ? look.moss[2] : r() < 0.5 ? mix(look.trim[1], look.stone[2], 0.5) : mix(look.stone[4], look.fog, 0.3);
      rect(g, col, x, y, 1, len);
      rect(g, look.stone[5], x, y + len, 1, 1);
    }
    x += w + irange(r, 1, 6);
  }
}

/** Knock a ragged notch out of a top corner (dir 1 = left end, -1 = right end) and leave a loose block. */
function crumble(c: Ctx, x: number, top: number, dir: 1 | -1) {
  const { g, look, r } = c;
  const steps = irange(r, 2, 4);
  g.save();
  g.globalCompositeOperation = 'destination-out';
  let w = irange(r, 2, 4);
  for (let i = 0; i < steps; i++) {
    const X = dir > 0 ? x - 3 : x + 3 - w;
    g.fillRect(X, top - 1 + i * 2, w, 2);
    w = Math.max(1, w - irange(r, 0, 2));
  }
  g.restore();
  // a chipped highlight on the new corner and a loose stone resting at the edge
  const cx = dir > 0 ? x + 1 : x - 3;
  rect(g, look.stone[5], cx, top + 2, 2, 1);
  if (r() < 0.6) {
    const bx = dir > 0 ? x + irange(r, 2, 6) : x - irange(r, 4, 8);
    rect(g, look.stone[3], bx, top - 2, 3, 2);
    rect(g, look.stone[5], bx, top - 2, 2, 1);
  }
}

/** A floating ledge's rock: the slab tapers into a jagged crag with stalactites, falling into the dark. */
function cragUnder(c: Ctx, b: Solid, x0: number, x1: number, bot: number) {
  const { g, look, uc, r } = c;
  const W = x1 - x0;
  const maxD = Math.min(uc * 1.8, W * 0.45);
  const pts: number[] = [x0, bot - 1];
  const tips: Array<[number, number]> = [];
  for (let x = x0; x <= x1; x += 2) {
    const t = (x - x0) / W;
    const d = maxD * Math.pow(Math.sin(Math.PI * t), 0.65) * (0.55 + 0.45 * r());
    const spike = r() < 0.12 ? irange(r, 3, 9) : 0;
    pts.push(x, Math.round(bot + d + spike));
    if (spike) tips.push([x, Math.round(bot + d + spike)]);
  }
  pts.push(x1, bot - 1);
  g.save();
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  g.clip();
  g.fillStyle = tilePattern(g, tile(look, look.key === 'cathedral' ? 'membrane' : 'concrete', -2.5), c.ax, c.ay);
  g.fillRect(x0, bot - 1, W, Math.ceil(maxD) + 12);
  fadeFill(
    g,
    look.abyss,
    [
      [0, 0.25],
      [1, 0.95],
    ],
    x0,
    bot - 1,
    W,
    Math.ceil(maxD) + 12,
    4,
  );
  g.restore();
  // a rim of light along the lit (left) flank of the crag
  for (let i = 2; i + 1 < pts.length && pts[i] < x0 + W * 0.45; i += 2) rect(g, look.stone[3], pts[i], pts[i + 1] - 1, 1, 1);
  rect(g, look.stone[1], x0, bot - 2, W, 2);
  for (const [x, y] of tips) {
    rect(g, look.stone[2], x, y - 3, 1, 3);
    if (r() < 0.3) c.out.anims.push({ kind: 'drip', x: (x - c.ax) / uc, y: (c.ay - y) / uc, w: 0, h: 0.6 + r(), variant: 0, seed: x * 3 });
  }
  // chains and roots dangling from the rock
  for (let x = x0 + 6; x < x1 - 6; x += irange(r, 10, 26)) {
    if (r() < 0.45) {
      const len = irange(r, 8, Math.round(uc * 1.6));
      for (let k = 0; k < len; k += 2) rect(g, look.trim[k % 4 ? 0 : 1], x, bot + k, 1, 2);
      if (r() < 0.5) rect(g, look.trim[1], x - 1, bot + len, 3, 2);
    } else if (r() < 0.5) line(g, look.moss[0], x, bot, x + irange(r, -3, 3), bot + irange(r, 6, 18));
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
    g.fillStyle = tilePattern(g, tile(look, look.key === 'cathedral' ? 'vertebrae' : 'plate', -1, FACE), c.ax, c.ay);
    g.fillRect(L, bot, w, fall);
    rect(g, look.stone[4], L, bot, 1, fall);
    rect(g, look.stone[0], L + w - 1, bot, 1, fall);
    fadeFill(
      g,
      look.abyss,
      [
        [0, 0.25],
        [1, 1],
      ],
      L,
      bot,
      w,
      fall,
      4,
    );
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
  fadeFill(
    g,
    look.abyss,
    [
      [0, 0],
      [1, 1],
    ],
    x0,
    top + deck,
    x1 - x0,
    fall - top - deck,
    4,
  );
  g.restore();
  void shows;
}

function car(c: Ctx, b: Solid, x0: number, x1: number, top: number, bot: number) {
  const { g, look, uc, r } = c;
  const bodyB = Math.min(bot, top + Math.round(uc * 1.55));
  const [t0, t1, t2, t3] = look.trim;
  const iron = [mix(look.stone[0], look.abyss, 0.3), look.stone[0], look.stone[1], look.stone[2], look.stone[3]];
  const W = x1 - x0;
  // clerestory roof: a lead-grey barrel with a raised lantern strip, lit along its crown
  const roofH = Math.max(6, Math.round(uc * 0.26));
  for (let i = 0; i < roofH; i++) {
    const inset = Math.max(0, 3 - i);
    rect(g, i < 2 ? iron[4] : i < 4 ? iron[3] : iron[2], x0 + inset, top + i, W - inset * 2, 1);
  }
  rect(g, look.stone[5], x0 + 3, top, W - 6, 1); // the walking crown catches the light
  for (let x = x0 + 5; x < x1 - 5; x += 6) {
    rect(g, iron[1], x, top + 2, 1, roofH - 2); // ribs
    rect(g, iron[4], x + 1, top + 2, 1, 1);
  }
  // little vents and a lamp on the roof
  for (let x = x0 + 10; x < x1 - 10; x += irange(r, 24, 40)) {
    rect(g, iron[1], x, top - 2, 4, 2);
    rect(g, t1, x, top - 3, 4, 1);
  }
  const beltY = top + roofH;
  rect(g, t0, x0 - 1, beltY, W + 2, 2);
  rect(g, t2, x0 - 1, beltY, W + 2, 1);
  // the body: dark iron panels between brass pilasters
  const bodyT = beltY + 2;
  rect(g, iron[1], x0, bodyT, W, bodyB - bodyT);
  rect(g, iron[2], x0, bodyT, W, 2);
  g.save();
  g.beginPath();
  g.rect(x0, bodyT, W, bodyB - bodyT);
  g.clip();
  g.globalAlpha = 0.35;
  g.fillStyle = tilePattern(g, tile(look, b.variant % 2 ? 'diamond' : 'plate', -2.5, 0.3), c.ax, c.ay);
  g.fillRect(x0, bodyT, W, bodyB - bodyT);
  g.globalAlpha = 1;
  g.restore();
  // two kinds of car. Freight: barred bays over a strip light, live cargo lit red or amber behind the bars. Passenger:
  // a long band of lit windows with the riders' heads and shoulders against the light, a destination sign at one end
  const freight = b.variant % 3 === 0;
  const lamp = freight ? look.signs[1] : look.rooms[(b.id >> 1) & 1];
  const strip = look.signs[0];
  const ww = Math.max(8, Math.round(uc * (freight ? 0.42 : 0.52))),
    wh = Math.max(8, Math.round(uc * (freight ? 0.5 : 0.44)));
  const gap = Math.round(ww * (freight ? 1.6 : 1.22));
  const n = Math.max(1, Math.floor((W - ww) / gap));
  const start = x0 + Math.round((W - (n - 1) * gap - ww) / 2);
  const wy = bodyT + 5;
  rect(g, strip, x0 + 2, bodyB - 9, W - 4, 1);
  rect(g, mix(strip, look.abyss, 0.5), x0 + 2, bodyB - 8, W - 4, 1);
  for (let i = 0; i < n; i++) {
    const x = start + i * gap;
    if (freight && i > 0) {
      const px = x - Math.round((gap - ww) / 2) - 1;
      rect(g, iron[0], px, bodyT, 3, bodyB - bodyT - 10);
      rect(g, t0, px, bodyT, 1, bodyB - bodyT - 10);
    }
    rect(g, iron[0], x - 1, wy - 1, ww + 2, wh + 2);
    if (!freight && n > 3 && i === n - 1) {
      sign(g, look, x, wy + 1, ww, Math.max(9, wh - 5), look.signs[2], look.signs[0], 'tube', b.id);
      continue;
    }
    const lit = r() < (freight ? 0.65 : 0.88);
    const c0 = lit ? mix(lamp, look.abyss, freight ? 0.28 : 0.1) : mix(look.abyss, iron[2], 0.6);
    rect(g, mix(c0, look.abyss, 0.3), x, wy, ww, wh);
    rect(g, c0, x, wy, ww, Math.round(wh * 0.6));
    if (lit) rect(g, mix(lamp, '#ffffff', 0.45), x, wy, ww, 1);
    if (freight) {
      if (lit) {
        // something in the crate
        const hx = x + irange(r, 3, Math.max(4, ww - 6));
        oval(g, iron[0], hx, wy + wh - 4, 4, 4);
        rect(g, mix(lamp, '#ffffff', 0.5), hx + 1, wy + wh - 6, 1, 1);
      }
      for (let bx = x + 1; bx < x + ww; bx += 3) rect(g, iron[0], bx, wy, 1, wh);
    } else if (lit) {
      const ink = mix(look.abyss, lamp, 0.1);
      for (let k = 0; k < 2; k++) {
        if (r() < 0.35) continue;
        const hx = x + Math.round(ww * (0.28 + 0.44 * k)) + irange(r, -1, 1),
          hy = wy + Math.round(wh * 0.5) + irange(r, -1, 1);
        disc(g, ink, hx, hy, 2);
        rect(g, ink, hx - 3, hy + 3, 7, wy + wh - hy - 3);
      }
    }
    if (lit && i % 2 === 0) c.out.lights.push({ x: (x + ww / 2 - c.ax) / uc, y: (c.ay - (wy + wh / 2)) / uc, r: 1.2, c: lamp, k: 0.45, kind: 'window', seed: x });
  }
  void t3;
  // rivet rows and the lower belt
  for (let x = x0 + 2; x < x1 - 2; x += 3) {
    rect(g, iron[4], x, bodyT + 1, 1, 1);
    rect(g, iron[4], x, bodyB - 7, 1, 1);
  }
  rect(g, t0, x0 - 1, bodyB - 5, W + 2, 2);
  rect(g, t1, x0 - 1, bodyB - 5, W + 2, 1);
  rect(g, iron[0], x0, bodyB - 3, W, 3);
  rect(g, mix(look.stone[0], look.abyss, 0.5), x1 - 1, bodyT, 1, bodyB - bodyT);
  rect(g, iron[3], x0, bodyT, 1, bodyB - bodyT);
  // levitation pods instead of bogies: low skirts with a guide-strip glow under each (a maglev has no wheels)
  const wr = Math.max(4, Math.round(uc * 0.2));
  for (const fx of [0.17, 0.83]) {
    const cx = Math.round(x0 + W * fx);
    const pw = wr * 4 + 4;
    rect(g, iron[0], cx - pw / 2, bodyB, pw, wr + 2);
    rect(g, t0, cx - pw / 2, bodyB, pw, 1);
    rect(g, iron[2], cx - pw / 2 + 1, bodyB + 1, pw - 2, 1);
    rect(g, strip, cx - pw / 2 + 2, bodyB + wr + 1, pw - 4, 1);
    rect(g, t2, cx - pw / 2 + 2, bodyB + 3, 2, 1);
  }
  // couplers with a short chain
  for (const [ex, dir] of [[x0, -1], [x1, 1]] as const) {
    rect(g, iron[0], ex + (dir < 0 ? -5 : 0), bodyB - 8, 5, 4);
    rect(g, t1, ex + (dir < 0 ? -5 : 0), bodyB - 8, 5, 1);
    for (let i = 0; i < 4; i++) rect(g, t0, ex + dir * (5 + i * 2) - (dir < 0 ? 1 : 0), bodyB - 6 + (i % 2), 2, 1);
  }
}

/** Stained glass: diamond quarries of saturated glass in lead, a trefoil in the head, darker toward the sill,
 *  a few sparkles where the light is hottest. */
function glassPane(c: Ctx, x: number, base: number, w: number, h: number, seed: number, pal: readonly string[] = c.look.glass) {
  const { g, look } = c;
  const r = rng(seed * 977 + 3);
  lancet(g, look.abyss, x, base, w, h);
  g.save();
  g.beginPath();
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
  const top = base - h;
  // designed lights, not noise: a dominant ground colour with medallions in two accents, mirrored
  // about the mullion, divided by saddle bars, lit hottest at the head and dimming to the sill
  const k0 = Math.floor(r() * pal.length);
  const ground = pal[k0],
    acc1 = pal[(k0 + 1 + Math.floor(r() * (pal.length - 1))) % pal.length],
    acc2 = pal[(k0 + 2) % pal.length];
  const lead = mix(look.abyss, look.stone[1], 0.25);
  const mid = Math.round(x + w / 2);
  const split = w >= 8;
  const bar = Math.max(5, Math.round(w * 0.3));
  const G0 = rgb(ground),
    A1 = rgb(acc1),
    A2 = rgb(acc2),
    AB = rgb(look.abyss),
    GL = rgb('#fff6e0');
  const mx = mid - x;
  const pc = pixels(w, h, (X, Y) => {
    if (split && X === mx) return null; // the mullion's line (the lancet's dark shows through)
    const i = Math.floor(Y / bar),
      y0 = i * bar,
      y1 = Math.min(h, y0 + bar);
    const odd = (i + (seed & 1)) % 3 === 1;
    const fill = odd ? A2 : G0,
      med = odd ? G0 : i % 2 ? A1 : A2;
    const lx0 = split && X > mx ? mx + 1 : 0,
      lx1 = split && X < mx ? mx : w;
    const pw = lx1 - lx0,
      ph = y1 - y0;
    const rad = Math.min(pw, ph) * 0.32;
    const inMed = ph >= 5 && pw >= 5 && Math.abs(X + 0.5 - (lx0 + pw / 2)) + Math.abs(Y + 0.5 - (y0 + ph / 2)) <= rad + 0.5;
    let col = inMed ? med : fill;
    if (Y === y0 + 1 && X > lx0 && X < lx1 - 1) col = mixRGB(col, GL, 0.28); // glint on the top edge
    // light falls off from the head to the sill and toward the jambs
    const dx = Math.abs(X + 0.5 - w / 2) / (w / 2);
    return mixRGB(col, AB, Math.min(0.62, (Y / h) * 0.5 + dx * dx * 0.22));
  });
  g.drawImage(pc, x, top);
  release(pc);
  g.fillStyle = lead;
  for (let y = top + bar; y < base; y += bar) g.fillRect(x, y, w, 1); // saddle bars
  g.fillStyle = lead;
  if (split) g.fillRect(mid, top + Math.round(pointH * 0.55), 1, h);
  // a leaded rose in the head
  if (w >= 7) rose(g, look, x + w / 2, top + Math.round(pointH * 0.45), Math.max(2, Math.round(w * 0.24)), [ground, acc1, acc2], lead);
  // sparkles where the light comes through hottest
  for (let i = 0; i < Math.max(1, (w * h) / 220); i++) rect(g, '#fff6e0', irange(r, x + 1, x + w - 2), irange(r, top + Math.round(pointH * 0.5), base - Math.round(h * 0.35)), 1, 1);
  g.restore();
}

// ---------- features ----------

/** A leaded rose: an outer ring of petals in two alternating colours (12 when there is room), an inner ring of six
 *  in a third, lead spokes and rings, a lit hub, dimming toward the bottom like the lights below it. */
function rose(g: G, look: Look, cx: number, cy: number, R: number, cols: readonly string[], lead: string) {
  const inner = R >= 5 ? R * 0.55 : 0,
    outerN = R >= 5 ? 12 : 6;
  const L = rgb(lead),
    LIT = rgb(look.lit[2]),
    C = cols.map(rgb),
    GL = rgb('#fff6e0'),
    AB = rgb(look.abyss);
  const x0 = Math.floor(cx - R - 1),
    y0 = Math.floor(cy - R - 1),
    n = Math.ceil(2 * R + 4);
  const pc = pixels(n, n, (X, Y) => {
    const dx = x0 + X + 0.5 - cx,
      dy = y0 + Y + 0.5 - cy,
      d = Math.hypot(dx, dy);
    if (d > R + 1) return null;
    const a = Math.atan2(dy, dx) + Math.PI;
    let col: RGB;
    if (d > R) return L;
    if (d <= 1.6) return LIT;
    if (inner && Math.abs(d - inner) < 0.6) return L;
    if (d > inner) {
      if (Math.abs(Math.sin((a * outerN) / 2)) < 0.9 / d) return L;
      col = Math.floor(a / ((Math.PI * 2) / outerN)) % 2 ? C[1] : C[0];
    } else {
      if (Math.abs(Math.sin(a * 3)) < 0.9 / d) return L;
      col = C[2];
    }
    return mixRGB(mixRGB(col, GL, 0.14), AB, Math.max(0, dy / R) * 0.25);
  });
  g.drawImage(pc, x0, y0);
  release(pc);
}

/** A window's spill radius cap (world units): a big billboard or apartment block must not light the whole sky. */
const WIN_R = 1.8;

function window_(c: Ctx, f: Feature) {
  const { g, look, uc } = c;
  const x = c.X(f.x),
    base = c.Y(f.y),
    w = Math.max(6, Math.round(f.w * uc)),
    h = Math.max(10, Math.round(f.h * uc));
  // the cult's temple inside the god is the one place stained glass survives
  if (look.key === 'cathedral') return templeGlass(c, f, x, base, w, h);
  const v = f.variant % 3;
  const n = look.signs.length;
  // the district's lead on every other one, a contrasting colour on the rest
  const col = f.id % 2 ? look.signs[0] : look.signs[1 + (f.variant % (n - 1))],
    col2 = col === look.signs[0] ? look.signs[1 + (f.id % (n - 1))] : look.signs[0];
  if (v === 1 || w < 10) {
    // a glyph sign on a bracket. A narrow one fills its box; a wide one is a blade sign down the side of a lit block
    rect(g, look.trim[0], x + w / 2 - 1, base - h - 4, 2, 4);
    const slim = Math.min(w, Math.max(9, Math.round(uc * 0.5)));
    if (w > slim * 1.7) {
      rect(g, mix(look.stone[1], look.abyss, 0.35), x, base - h, w, h);
      rooms(g, look, x + slim + 3, base - h + 3, w - slim - 5, h - 4, uc, f.id, 0.12, 0.5);
      sign(g, look, x, base - h, slim, h, col, col2, f.id % 3 ? 'panel' : 'duo', f.id);
    } else sign(g, look, x, base - h, w, h, col, col2, f.id % 3 ? 'tube' : 'panel', f.id);
    c.out.lights.push({ x: f.x + Math.min(f.w, slim / uc) / 2, y: f.y + f.h * 0.55, r: Math.min(WIN_R, Math.max(f.w, f.h) * 0.6 + 0.5), c: col, k: 0.65, kind: 'window', seed: f.id });
    c.out.anims.push({ kind: 'candle', x: f.x + f.w / 2, y: f.y + f.h * 0.5, w: f.w, h: f.h, variant: 5, seed: f.id });
    return;
  }
  if (v === 2) {
    // a holo billboard on posts: a picture in two colours, sometimes the cult's own (the dead god's skull)
    screen(g, look, x, base - h, w, h, col, col2, f.id);
    rect(g, look.trim[0], x + 2, base + 2, 2, Math.round(uc * 0.4));
    rect(g, look.trim[0], x + w - 4, base + 2, 2, Math.round(uc * 0.4));
    c.out.lights.push({ x: f.x + f.w / 2, y: f.y + f.h * 0.5, r: Math.min(WIN_R, Math.max(f.w, f.h) * 0.7 + 0.5), c: col, k: 0.6, kind: 'window', seed: f.id });
    return;
  }
  // a block of apartment windows: most dark, the rest in the district's lamp colours
  rect(g, look.stone[1], x - 2, base - h - 2, w + 4, h + 4);
  rooms(g, look, x + 1, base - h + 2, w - 2, h - 3, uc, f.id, 0.05, 0.5);
  c.out.lights.push({ x: f.x + f.w / 2, y: f.y + f.h * 0.55, r: Math.min(WIN_R, Math.max(f.w, f.h) * 0.6 + 0.4), c: look.rooms[0], k: 0.45, kind: 'window', seed: f.id });
}

/** The cult's sigil: the dead god's skull (cranium, two eye sockets, a toothed jaw) in pixel strokes. */
export function sigil(g: G, cx: number, cy: number, R: number, col: string, hot: string, hole: string) {
  const r = Math.max(3, Math.round(R));
  oval(g, col, cx, cy - r * 0.2, r, r * 0.85);
  rect(g, col, Math.round(cx - r * 0.6), Math.round(cy + r * 0.4), Math.round(r * 1.2), Math.max(2, Math.round(r * 0.5)));
  const e = Math.max(1, Math.round(r * 0.3));
  rect(g, hole, Math.round(cx - r * 0.55), Math.round(cy - r * 0.3), e, e);
  rect(g, hole, Math.round(cx + r * 0.55) - e, Math.round(cy - r * 0.3), e, e);
  rect(g, hot, Math.round(cx - r * 0.55), Math.round(cy - r * 0.3), 1, 1);
  for (let i = -1; i <= 1; i++) rect(g, hole, Math.round(cx + i * r * 0.35), Math.round(cy + r * 0.45), 1, Math.max(1, Math.round(r * 0.3)));
}

/** Temple glass (the Heart only): the v3 stained glass in its surround, its lights and shafts. */
function templeGlass(c: Ctx, f: Feature, x: number, base: number, w: number, h: number) {
  const { g, look } = c;
  lancet(g, look.stone[1], x - 3, base + 2, w + 6, h + 5);
  lancet(g, look.stone[3], x - 2, base + 1, w + 4, h + 3);
  if (f.variant % 3 === 2 && w >= 14) {
    const hw = Math.floor(w / 2) - 1;
    glassPane(c, x, base, hw, Math.round(h * 0.62), f.id);
    glassPane(c, x + w - hw, base, hw, Math.round(h * 0.62), f.id + 5);
    const rr = Math.round(w * 0.36);
    const cy = base - Math.round(h * 0.78);
    disc(g, look.stone[3], x + w / 2, cy, rr + 2);
    const pal = look.glass,
      k0 = f.id % pal.length;
    rose(g, look, x + w / 2, cy, rr, [pal[k0], pal[(k0 + 1) % pal.length], pal[(k0 + 3) % pal.length]], mix(look.abyss, look.stone[1], 0.25));
  } else glassPane(c, x, base, w, h, f.id);
  rect(g, look.stone[4], x - 4, base, w + 8, 2);
  rect(g, look.stone[1], x - 4, base + 2, w + 8, 1);
  const col = look.glass[f.variant % look.glass.length];
  c.out.lights.push({ x: f.x + f.w / 2, y: f.y + f.h * 0.55, r: Math.min(WIN_R, Math.max(f.w, f.h) * 0.7 + 0.5), c: mix(col, '#fff1ce', 0.3), k: 0.7, kind: 'window', seed: f.id });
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
      // a dark steel conduit (the play band stays dark): one lit edge, flanges with a lit lip
      const body = mix(look.trim[0], look.trim[1], 0.35),
        dark = mix(look.trim[0], look.abyss, 0.4);
      rect(g, body, x0, y0, w, h);
      if (vertical) {
        rect(g, look.trim[1], x0 + 1, y0, 1, h);
        rect(g, dark, x0 + w - 1, y0, 1, h);
        for (let y = y0 + 4; y < y0 + h; y += 12) {
          rect(g, dark, x0 - 1, y, w + 2, 2);
          rect(g, look.trim[1], x0 - 1, y, w + 2, 1);
        }
      } else {
        rect(g, look.trim[1], x0, y0 + 1, w, 1);
        rect(g, dark, x0, y0 + h - 1, w, 1);
        for (let x = x0 + 4; x < x0 + w; x += 12) {
          rect(g, dark, x, y0 - 1, 2, h + 2);
          rect(g, look.trim[1], x, y0 - 1, 1, h + 2);
        }
      }
      c.out.anims.push({ kind: 'steam', x: f.x + f.w / 2, y: f.y + f.h, w: f.w, h: f.h, variant: f.variant, seed: f.id });
      break;
    }
    case 'torch': {
      const x = c.X(f.x),
        y = c.Y(f.y);
      if (look.key === 'cathedral') {
        rect(g, look.trim[0], x - 1, y + 2, 3, 5);
        rect(g, look.trim[1], x - 2, y + 1, 5, 2);
        line(g, look.trim[0], x, y + 7, x - 3, y + 10);
      } else {
        // a caged sodium lamp on a wall bracket: the bulb is the anim, the cage bars are drawn over it there
        line(g, look.trim[0], x, y + 4, x - 4, y + 8);
        rect(g, look.trim[0], x - 2, y - 4, 5, 1);
        rect(g, look.trim[0], x - 2, y + 3, 5, 1);
      }
      c.out.anims.push({ kind: 'torch', x: f.x, y: f.y, w: 0, h: 0, variant: f.variant, seed: f.id });
      c.out.lights.push({ x: f.x, y: f.y + 0.1, r: 2.6, c: look.glow, k: 0.85, kind: 'torch', seed: f.id });
      break;
    }
    case 'hook':
      // (a tower paints its own)
      c.out.lights.push({ x: f.x, y: f.y, r: 2, c: look.signs[f.id % look.signs.length], k: 0.85, kind: 'lamp', seed: f.id });
      c.out.anims.push({ kind: 'hook', x: f.x, y: f.y, w: 0, h: 0, variant: f.variant, seed: f.id });
      break;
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
// Static dressing never looks like a breakable (iter 3: Run places urns, candelabra, crates, reliquaries, skull
// stacks, lanterns, pews and gargoyles in `frame.foes` for the blade to smash, and an identical prop beside one that
// does not break reads as a bug). So no urns, crates or skull stacks here: bones lie flat, candles stay floor clusters,
// lamps stand on tall posts, statues are robed figures on pedestals.
const PROPS: Record<Look['key'], PropFn[]> = {
  bellyard: [cables, bollard, lampPost, vendor, vent, chainPile],
  kennel: [drum, cagePile, lampPost, chainPile, bollard, vendor],
  market: [jars, vendor, lampPost, jars, maskStall, aSign],
  foundry: [ingots, anvil, chainPile, drum, lampPost, vent],
  ossuary: [junk, bones, junk, drum, cables, bollard],
  cathedral: [candles, statue, candles, lectern, bones],
  daybreak: [cables, bollard, vent, lampPost, vendor],
};

function props(c: Ctx, b: Solid, features: readonly Feature[]) {
  if (b.kind === 'pillar' || b.kind === 'scaffold' || b.kind === 'car' || b.kind === 'slab' || b.topR !== undefined) return;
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
    c.out.anims.push({ kind: 'candle', x: (cx + 1 - c.ax) / c.uc, y: (c.ay - (y - h)) / c.uc, w: 0, h: 0, variant: 0, seed: cx });
  }
  c.out.lights.push({ x: (x + n * 1.5 - c.ax) / c.uc, y: (c.ay - y + 6) / c.uc, r: 1.9, c: look.glow, k: 0.6, kind: 'candle', seed: x });
  return n * 3 + 2;
}

/** Old bones lying flat on the floor: long bones and a rib arc, never a stack (a skull stack is a breakable). */
function bones(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const n = irange(r, 2, 4);
  let w = 0;
  for (let i = 0; i < n; i++) {
    const len = irange(r, 5, 8),
      bx = x + w,
      by = y - 1 - (i % 2);
    rect(g, look.bone[1], bx, by, len, 1);
    rect(g, look.bone[2], bx + 1, by, len - 2, 1);
    rect(g, look.bone[2], bx, by - 1, 1, 1);
    rect(g, look.bone[2], bx + len - 1, by - 1, 1, 1);
    w += len + irange(r, 1, 3);
  }
  if (r() < 0.5) {
    // a rib arc half sunk in the dust
    for (let k = 0; k < 4; k++) rect(g, look.bone[1], x + w + k * 2, y - 3 + Math.abs(k - 1.5) | 0, 1, 2);
    w += 9;
  }
  return w + 2;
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
  // the cult's skull sigil glowing on the robe
  if (r() < 0.6) sigil(g, x + 7, top + 13, 2.5, look.glass[1 % look.glass.length], look.lit[2], sh);
  return 16;
}

/** A steel oil drum with ribs and a dull hazard band (never a crate: crates break). */
function drum(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const h = irange(r, 9, 12),
    w = 8;
  const [t0, t1, t2] = look.trim;
  rect(g, t1, x, y - h, w, h);
  rect(g, t2, x + 1, y - h, 1, h);
  rect(g, t0, x + w - 2, y - h, 2, h);
  rect(g, t0, x - 1, y - h, w + 2, 1);
  rect(g, t0, x - 1, y - Math.round(h * 0.5), w + 2, 1);
  rect(g, t0, x - 1, y - 1, w + 2, 1);
  if (r() < 0.5) {
    // the dull hazard band (dark yellow, never red)
    rect(g, '#8a6216', x, y - h + 2, w, 2);
    for (let i = 0; i < w; i += 3) rect(g, '#2a1e08', x + i, y - h + 2, 1, 2);
  }
  rect(g, mix(t0, look.abyss, 0.5), x + 1, y - h - 1, w - 2, 1);
  return w + 3;
}

/** A coil of thick cable lying on the floor with a loose tail. */
function cables(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const w = irange(r, 9, 14);
  oval(g, look.trim[0], x + w / 2, y - 2, w / 2, 2);
  oval(g, look.trim[1], x + w / 2, y - 3, w / 2 - 1, 1.2);
  rect(g, look.trim[0], x + 2, y - 3, w - 4, 1);
  line(g, look.trim[0], x + w, y - 2, x + w + irange(r, 4, 8), y - 1);
  return w + 9;
}

/** A short steel bollard with a lit cap in the district's light. */
function bollard(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look, uc } = c;
  const h = irange(r, 7, 10);
  rect(g, look.trim[0], x, y - h, 4, h);
  rect(g, look.trim[1], x, y - h, 1, h);
  rect(g, look.trim[0], x - 1, y - 2, 6, 2);
  const col = r() < 0.5 ? look.signs[0] : look.signs[1 + Math.floor(r() * (look.signs.length - 1))];
  rect(g, col, x, y - h - 1, 4, 2);
  c.out.lights.push({ x: (x + 2 - c.ax) / uc, y: (c.ay - (y - h)) / uc, r: 1, c: col, k: 0.45, kind: 'lamp', seed: x });
  return 6;
}

/** A floor grille breathing steam. */
function vent(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look, uc } = c;
  const w = irange(r, 10, 14);
  rect(g, look.trim[0], x, y - 3, w, 3);
  for (let i = 1; i < w - 1; i += 2) rect(g, look.abyss, x + i, y - 2, 1, 1);
  rect(g, look.trim[2], x, y - 3, w, 1);
  c.out.anims.push({ kind: 'steam', x: (x + w / 2 - c.ax) / uc, y: (c.ay - (y - 3)) / uc, w: w / uc, h: 0.2, variant: 0, seed: x });
  return w + 2;
}

/** An A-frame street sign with a lit panel. */
function aSign(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look, uc } = c;
  const k = Math.floor(r() * look.signs.length),
    col = look.signs[k];
  line(g, look.trim[0], x, y - 1, x + 4, y - 16);
  line(g, look.trim[0], x + 11, y - 1, x + 7, y - 16);
  sign(g, look, x + 1, y - 16, 9, 12, col, look.signs[(k + 1) % look.signs.length], 'panel', x);
  c.out.lights.push({ x: (x + 5 - c.ax) / uc, y: (c.ay - (y - 10)) / uc, r: 1.3, c: col, k: 0.5, kind: 'lamp', seed: x });
  return 14;
}

/** A vending machine: a lit front in one colour, rows of cans in the others. */
function vendor(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look, uc } = c;
  const w = Math.round(uc * 0.42),
    h = Math.round(uc * 0.82);
  const k = Math.floor(r() * look.signs.length),
    col = look.signs[k];
  rect(g, look.trim[0], x, y - h, w, h);
  rect(g, mix(col, look.abyss, 0.45), x + 1, y - h + 1, w - 2, h - 3);
  rect(g, look.trim[1], x, y - h, w, 1);
  const glass = w - 6;
  rect(g, mix(col, '#ffffff', 0.55), x + 2, y - h + 3, glass, Math.round(h * 0.55));
  for (let j = 0; j < 3; j++) {
    const sy = y - h + 4 + Math.round(((h * 0.55) / 3) * j);
    for (let i = 0; i < glass - 1; i += 3) rect(g, mix(look.signs[(k + 1 + ((i / 3 + j) % 4)) % look.signs.length], look.abyss, 0.15), x + 3 + i, sy + 1, 2, 3);
    rect(g, mix(col, look.abyss, 0.6), x + 2, sy + 4, glass, 1);
  }
  rect(g, col, x + w - 3, y - h + 4, 1, 5);
  rect(g, look.abyss, x + 3, y - Math.round(h * 0.28), glass - 2, 3);
  c.out.lights.push({ x: (x + w / 2 - c.ax) / uc, y: (c.ay - (y - h * 0.65)) / uc, r: 1.4, c: col, k: 0.6, kind: 'lamp', seed: x });
  return w + 3;
}

/** A scrap heap: a tyre, bent pipe and plates, low enough to read as ground (the Scrapyard). */
function junk(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const w = irange(r, 14, 22),
    h = irange(r, 5, 9);
  poly(g, look.trim[0], [x, y, x + 3, y - h + 2, x + w * 0.4, y - h, x + w * 0.7, y - h + 3, x + w, y]);
  line(g, look.trim[1], x + 2, y - 2, x + w * 0.4, y - h);
  line(g, look.wood[1], x + w * 0.4, y - h + 1, x + w - 2, y - 2);
  oval(g, look.abyss, x + w * 0.25, y - 3, 3, 2.5);
  oval(g, look.trim[0], x + w * 0.25, y - 3, 1.5, 1);
  if (r() < 0.5) line(g, look.trim[2], x + w * 0.55, y - h + 2, x + w * 0.85, y - h - 3); // a bent rod
  return w + 3;
}

function jars(c: Ctx, x: number, y: number, r: Rng) {
  const { g, look } = c;
  const n = irange(r, 2, 4);
  for (let i = 0; i < n; i++) {
    const h = irange(r, 4, 7),
      jx = x + i * 5;
    const col = look.signs[Math.floor(r() * look.signs.length)];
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
    rect(g, look.signs[i % look.signs.length], x + 4 + i * 8, y - 5, 1, 1);
  }
  // a neon strip along the stall's awning
  rect(g, look.signs[1], x, y - 13, 16, 1);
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
  const col = r() < 0.6 ? look.rooms[0] : look.rooms[1];
  rect(g, col, x + 1, y - h - 5, 4, 5);
  rect(g, mix(col, '#ffffff', 0.55), x + 2, y - h - 4, 2, 2);
  rect(g, look.trim[0], x + 1, y - h - 6, 4, 1);
  c.out.lights.push({ x: (x + 3 - c.ax) / uc, y: (c.ay - (y - h - 3)) / uc, r: 2.2, c: col, k: 0.75, kind: 'lamp', seed: x });
  return 8;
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
  rect(g, look.cloth[1], x + 5, y - 12, 1, 3);
  void r;
  return 13;
}

/** Extra swing (radians) for a hanging bell or chain anchored at (x, y) at time t: Rite's Siren ring knocks them. */
export const animKick: { fn: ((x: number, y: number, t: number) => number) | null } = { fn: null };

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
      case 'hook': {
        // a crane's block let down on two cables from somewhere over the picture, its lit sheave for his cord
        const x = Math.round(sx),
          y = Math.round(sy),
          col = look.signs[a.seed % look.signs.length],
          w = Math.round(u * 0.3);
        for (const o of [-w + 2, w - 3]) {
          rect(g, look.trim[0], x + o, 0, 2, Math.max(0, y - w));
          rect(g, look.trim[2], x + o, 0, 1, Math.max(0, y - w));
        }
        rect(g, look.abyss, x - w - 2, y - w - 8, w * 2 + 4, w + 12);
        rect(g, look.stone[4], x - w - 1, y - w - 7, w * 2 + 2, w + 10);
        rect(g, look.trim[3], x - w - 1, y - w - 7, w * 2 + 2, 1);
        for (let q = -w + 1; q < w - 3; q += 8) rect(g, '#d9a520', x + q, y - w - 4, 4, 3);
        const s = Math.max(4, Math.round(u * 0.17));
        disc(g, look.trim[0], x, y, s + 1);
        disc(g, look.trim[2], x, y, s);
        disc(g, col, x, y, s - 2);
        disc(g, mix(col, '#ffffff', 0.65), x, y, Math.max(1, s - 4));
        break;
      }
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
          const ang = (Math.sin(t * 1.3 + a.seed) * 0.08 + (animKick.fn?.(a.x, a.y, t) ?? 0)) * m;
          ex = sx + Math.sin(ang) * len;
          ey = sy + Math.cos(ang) * len;
        }
        chainLine(g, look, sx, sy, ex, ey);
        if (a.kind === 'bell') (look.key === 'cathedral' ? bellSprite : hornSprite)(g, look, ex, ey, u, Math.atan2(ex - sx, ey - sy));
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
        // the pole on an iron arm back to the wall, finials at both ends
        rect(g, look.trim[0], x0 - 6, y0 - 3, w + 9, 2);
        rect(g, look.trim[2], x0 - 6, y0 - 3, w + 9, 1);
        rect(g, look.trim[1], x0 + w + 2, y0 - 4, 2, 4);
        line(g, look.trim[0], x0 - 6, y0 - 2, x0 - 2, y0 + 4);
        rect(g, look.trim[0], x0 - 2, y0 - 2, w + 4, 2);
        for (let i = 0; i < w; i++) {
          const wave = Math.round(Math.sin(t * 2.2 + i * 0.5 + a.seed) * 1.5 * m * (i / w));
          const col = i === 0 ? look.cloth[1] : i === w - 1 ? mix(look.cloth[0], look.abyss, 0.4) : look.cloth[i % 5 === 1 ? 1 : 0];
          const tail = (i % 4 < 2 ? 3 : 0) + (i === Math.floor(w / 2) ? 3 : 0);
          rect(g, col, x0 + i, y0 + wave, 1, h + tail);
        }
        // the emblem: the cult's skull sigil in gold
        sigil(g, x0 + w / 2, y0 + h * 0.4, w * 0.22, look.trim[2], look.trim[3], mix(look.cloth[0], look.abyss, 0.4));
        break;
      }
      case 'torch':
      case 'candle': {
        const fl = Math.sin(t * 13 + a.seed * 3.1) * 0.5 + Math.sin(t * 23 + a.seed) * 0.5;
        const fx = Math.round(sx + (m ? fl * 0.6 : 0)),
          fy = Math.round(sy);
        if (a.kind === 'torch') {
          if (look.key === 'cathedral') {
            const h = 6 + Math.round(fl * 1.5 * m);
            rect(g, '#ff5a1c', fx - 2, fy - h + 3, 5, h - 2);
            rect(g, '#ffb83a', fx - 1, fy - h + 1, 3, h - 2);
            rect(g, '#fff0a0', fx, fy - h + 3, 1, h - 5);
            rect(g, '#ffb83a', fx, fy - h - 1, 1, 2);
          } else {
            // the sodium bulb in its cage, with a faint mains buzz in brightness (one pixel ring, never a flash)
            const x = Math.round(sx),
              y = Math.round(sy);
            const hot = look.hot ?? [look.glow, look.glow, look.lit[2]];
            rect(g, hot[1], x - 1, y - 3, 3, 6);
            rect(g, m && fl > 0.7 ? hot[1] : hot[2], x, y - 2, 1, 4);
            rect(g, look.trim[0], x - 2, y - 3, 1, 6);
            rect(g, look.trim[0], x + 2, y - 3, 1, 6);
            rect(g, look.trim[0], x - 1, y, 3, 1);
          }
          break;
        }
        const x = Math.round(sx),
          y = Math.round(sy);
        switch (a.variant) {
          case 1: {
            // a bioluminescent pod: a slow breath
            const k = m ? 0.5 + 0.5 * Math.sin(t * 1.4 + a.seed) : 0.7;
            rect(g, mix(look.glow, look.abyss, 0.6 - k * 0.4), x - 1, y - 1, 2, 2);
            if (k > 0.6) rect(g, look.lit[2], x, y - 1, 1, 1);
            break;
          }
          case 2:
          case 5: {
            // a neon sign: lit, with a rare brief stutter on one tube (local, a few pixels: no flash)
            const ph = (t * 0.37 + a.seed * 0.61) % 7;
            if (m && ph < 0.12 && Math.floor(t * 30) % 2 === 0) {
              const w = Math.max(2, Math.round(a.w * u)),
                h = Math.max(2, Math.round(a.h * u));
              g.globalAlpha = 0.6;
              rect(g, look.abyss, x - Math.round(w / 2), y - Math.round(h / 2), 1, h);
              g.globalAlpha = 1;
            }
            break;
          }
          case 3:
          case 4: {
            // an LED (breaker box) or a mast beacon: a one-pixel blink
            const on = !m || Math.sin(t * (a.variant === 3 ? 4.1 : 2.2) + a.seed) > 0;
            rect(g, on ? (look.hot?.[2] ?? look.lit[2]) : mix(look.glow, look.abyss, 0.6), x, y, 1, 1);
            break;
          }
          default:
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
        if (look.key !== 'cathedral') {
          // a roll-up steel shutter in a girder frame; smashed through, it hangs torn open over a dark bay
          rect(g, look.trim[0], x0 - 2, y0 - 3, w + 4, h + 3);
          rect(g, look.trim[1], x0 - 2, y0 - 3, w + 4, 1);
          const top = broken ? Math.round(h * 0.35) : h;
          rect(g, look.abyss, x0, y0, w, h);
          for (let yy = 0; yy < top; yy++) rect(g, yy % 3 === 0 ? look.trim[0] : yy % 3 === 1 ? look.trim[1] : look.trim[2], x0, y0 + yy, w, 1);
          if (broken) for (let i = 0; i < w; i += 3) rect(g, look.trim[1], x0 + i, y0 + top, 2, 2 + ((i * 7) % 5));
          else {
            rect(g, '#8a6216', x0, y0 + h - 3, w, 2);
            for (let i = 0; i < w; i += 4) rect(g, '#2a1e08', x0 + i, y0 + h - 3, 2, 2);
          }
          break;
        }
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

/** A hanging loudspeaker horn (the cult's siren PA; the Heart keeps its bells). */
function hornSprite(g: G, look: Look, x: number, y: number, u: number, ang: number) {
  const w = Math.round(u * 0.55),
    h = Math.round(u * 0.5);
  g.save();
  g.translate(Math.round(x), Math.round(y));
  g.rotate(-ang * 0.9);
  g.fillStyle = look.trim[0];
  g.fillRect(-2, 0, 4, 3); // the driver can
  for (let i = 0; i < h; i++) {
    const ww = Math.round(4 + (w - 4) * (i / h) ** 1.6);
    g.fillStyle = look.trim[1];
    g.fillRect(-Math.round(ww / 2), 3 + i, ww, 1);
    g.fillStyle = look.trim[2];
    g.fillRect(-Math.round(ww / 2), 3 + i, 1, 1);
  }
  g.fillStyle = look.trim[0];
  g.fillRect(-Math.round(w / 2) - 1, 3 + h, w + 2, 1);
  g.fillStyle = mix(look.abyss, look.trim[0], 0.4);
  g.fillRect(-Math.round(w / 2) + 1, 3 + h - 1, w - 2, 1);
  g.restore();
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
