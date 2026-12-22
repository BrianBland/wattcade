// The speedrun level (owner: Run): an endless, deterministic multi-tier platform world. The x axis is cut into
// CHUNK-wide rooms; each room is a pure function of (seed, chunk index, the stage whose district builds it).
// Rooms agree at their seams: both sides put a platform at seamY(i) against the boundary. Inside, a district
// grammar strings modules along a main route that wanders between tiers 1 and 3 above the room's floor
// (tier 0: a street, a nave, a track bed, water, molten metal or nothing at all), with alternative high
// routes, walls to run, chains to swing, beams to slide under and doors to crash.
import type { SetPieceId } from '../../sim/types';
import type { Feature, FeatureKind, Level, LevelChunk, Solid, SolidKind } from './types';
import { makeRng } from '../../../../core/rng';
import { topAt } from './physics';
import { buildFold, FLOOR_H, FLOOR_W, shiftRoom, type Fold, type FoldRooms } from './tower';
import { CHUNK, TIER } from './tune';

export { CHUNK, TIER };
/** A route top longer than this (u) gets a high line over it (v5b's wide camera would show it as bare floor). */
const WIDE_RUN = 7.5;

export type LevelStage = { index: number; theme: SetPieceId; boss?: string };
export type Grammar = 'yard' | 'roofs' | 'train' | 'market' | 'foundry' | 'cathedral' | 'ferry' | 'ossuary' | 'viaduct' | 'arena';

/** Each stage's district builds its rooms with one grammar; boss stages fight in an arena. */
export function grammarOf(stage: LevelStage): Grammar {
  if (stage.boss) return 'arena';
  switch (stage.theme) {
    case 'bellyard':
      return 'yard';
    case 'rooftops':
      return 'roofs';
    case 'kennel':
    case 'counterweight':
      return 'train';
    case 'market':
      return 'market';
    case 'foundry':
    case 'elite':
      return 'foundry';
    case 'ferry':
      return 'ferry';
    case 'mirror':
      return 'ossuary';
    case 'escape':
      return 'viaduct';
    default:
      return 'cathedral'; // procession, censer, choir, nave, organ, archbishop
  }
}

export interface RunLevel extends Level {
  /** Rooms not built yet use this stage's grammar (rooms already on screen keep theirs). */
  enterStage(stage: LevelStage): void;
  /** Solids overlapping [x0, x1]. */
  solids(x0: number, x1: number): Solid[];
  features(x0: number, x1: number): Feature[];
  /** Forget rooms that end before x. */
  prune(x: number): void;
  /** v8: cut a fight's clear, flat ground into the route over [x0, x1]: one deck at `y` with `head` u of open air over
   *  it. What stood in the way is trimmed back to the deck's ends or taken out; lower streets and high lines stay. Cut
   *  it beyond the view: rooms already painted are baked again. Returns the deck's solids, left to right. */
  clearing(x0: number, x1: number, y: number, o?: { head?: number; like?: Solid }): Solid[];
  /** The stage that built the room at x. */
  stageAt(x: number): LevelStage;
  readonly built: number;
  /** v8: rooms not built yet may go up as towers (run/tower.ts). */
  towers: boolean;
  /** The towers so far, in order: how the run folds into the view. */
  readonly folds: readonly Fold[];
  /** What hangs over the run (a tower's floors above him): it stops a jump, and nobody stands on it. */
  ceilings(x0: number, x1: number): Solid[];
  /** The level as it is drawn: each tower's rooms folded into one, what follows moved up against it. */
  readonly view: Level & { stageAt(x: number): LevelStage };
}

const fr = (n: number) => n - Math.floor(n);
const h01 = (a: number, b = 0, c = 0) => fr(Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453);
const smooth = (q: number) => q * q * (3 - 2 * q);

/** Room floor height: a smooth walk of whole tiers so the world climbs and falls over minutes. */
export function floorY(seed: number, i: number) {
  const p = i / 2.6,
    k = Math.floor(p);
  const v = h01(k, seed) + (h01(k + 1, seed) - h01(k, seed)) * smooth(p - k);
  return TIER * Math.round(5 * (v - 0.5));
}
/** Main-route height at the boundary x = i·CHUNK, agreed by both neighbours. */
export function seamY(seed: number, i: number) {
  return Math.max(floorY(seed, i - 1), floorY(seed, i)) + TIER * (h01(i, seed, 9) < 0.5 ? 1 : 2);
}

type Floor = 'solid' | 'void' | 'water' | 'molten';
type Kit = {
  floor: Floor;
  main: SolidKind;
  /** Main surfaces float this thick (bridges, cars, scaffolds); 0 = built up from the floor. */
  thick: number;
  alt: SolidKind;
  tall: SolidKind;
  obstacle: SolidKind;
  mods: Array<[number, Mod]>;
  /** Room dressing: lights, windows, banners. */
  deco: Array<[number, FeatureKind]>;
};
type Mod = (b: Room) => void;

/** One room under construction: the open main surface runs from sx0 to the cursor x at height y. */
class Room {
  solids: Solid[] = [];
  features: Feature[] = [];
  private n = 0;
  kind: SolidKind;
  thick: number;
  sx0: number;
  x: number;
  y: number;
  /** Chasm spans on the main route (x0, x1), to dress the floor below. */
  gaps: Array<[number, number]> = [];
  constructor(
    readonly i: number,
    readonly x0: number,
    readonly x1: number,
    readonly F: number,
    readonly kit: Kit,
    readonly rng: () => number,
    y: number,
    /** v8: he has his cord (wider chasms, with a hook over them). */
    readonly cords = false,
  ) {
    this.kind = kit.main;
    this.thick = kit.thick;
    this.sx0 = x0;
    this.x = x0;
    this.y = y;
  }
  r(a: number, b: number) {
    return a + (b - a) * this.rng();
  }
  chance(p: number) {
    return this.rng() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rng() * list.length) % list.length];
  }
  get lo() {
    return this.F + TIER;
  }
  get hi() {
    return this.F + 3 * TIER;
  }
  /** Bottom of something standing on the floor. */
  get ground() {
    return this.kit.floor === 'solid' ? this.F : this.kit.floor === 'void' ? this.F - 30 : this.F - 0.4;
  }
  /** Room left on the route before the exit platform. */
  get room() {
    return this.x1 - 3 - this.x;
  }
  add(kind: SolidKind, x0: number, x1: number, top: number, bottom: number, variant = Math.floor(this.rng() * 8), topR?: number) {
    const s: Solid = { id: this.i * 1000 + this.n++, kind, x0, x1, top, bottom, variant };
    if (topR !== undefined && Math.abs(topR - top) > 1e-6) s.topR = topR;
    this.solids.push(s);
    return s;
  }
  feat(kind: FeatureKind, x: number, y: number, w: number, h: number, variant = Math.floor(this.rng() * 8)) {
    this.features.push({ id: this.i * 1000 + 500 + this.features.length, kind, x, y, w, h, variant });
  }
  /** Close the open surface at the cursor and emit it. */
  close() {
    if (this.x - this.sx0 > 0.05) {
      const bottom = this.thick > 0 ? this.y - this.thick : this.ground;
      this.add(this.kind, this.sx0, this.x, this.y, bottom);
    }
  }
  /** Start a new main surface at (x, y). */
  open(x: number, y: number, kind = this.kit.main, thick = this.kit.thick) {
    this.sx0 = x;
    this.x = x;
    this.y = y;
    this.kind = kind;
    this.thick = thick;
  }
  run(len: number) {
    this.x += Math.max(0, Math.min(len, this.room));
  }
  /** Close, leave a chasm of width w and open the next surface dy higher. */
  gap(w: number, dy: number, kind?: SolidKind, thick?: number) {
    this.close();
    this.gaps.push([this.x, this.x + w]);
    this.open(this.x + w, this.y + dy, kind, thick);
  }
  /** A tier step the route may take from y (stays between tiers 1 and 3). */
  tierStep(maxUp = 1, maxDown = 1) {
    const ups = Math.max(0, Math.min(maxUp, Math.round((this.hi - this.y) / TIER)));
    const downs = Math.max(0, Math.min(maxDown, Math.round((this.y - this.lo) / TIER)));
    const opts: number[] = [];
    for (let k = -downs; k <= ups; k++) opts.push(k);
    return this.pick(opts) * TIER;
  }
}

// ---------- modules (shared, dressed by each kit) ----------

const run: Mod = (b) => b.run(b.r(3, 7));
/** A chasm to the same tier or one tier away (widths a running jump clears). */
const gap: Mod = (b) => {
  b.run(b.r(1.5, 3));
  const dy = b.tierStep(1, 1);
  const w = dy > 0 ? b.r(1.4, 2.6) : dy < 0 ? b.r(2, 4.6) : b.r(1.8, 4.2);
  if (b.room < w + 3) return;
  b.gap(w, dy);
  b.run(b.r(2.5, 4.5));
};
/** A tall block two tiers up: the hero runs up its face. */
const wall: Mod = (b) => {
  if (b.y + 2 * TIER > b.hi + 0.01 || b.room < 9) return;
  b.run(b.r(1.5, 3));
  const w = b.r(0, 1.8);
  b.gap(w, 2 * TIER, b.kit.tall, 0);
  if (b.chance(0.7)) b.feat('window', b.x + 0.2, b.y - 1.6, 1.2, 2.2);
  b.run(b.r(3.5, 6));
};
/** Drop one or two tiers, sometimes straight off a ledge. */
const drop: Mod = (b) => {
  const downs = Math.round((b.y - b.lo) / TIER);
  if (downs < 1) return gap(b);
  b.run(b.r(1.5, 3.5));
  const k = Math.min(downs, b.chance(0.5) ? 2 : 1);
  b.gap(b.chance(0.35) ? 0 : b.r(1.5, 4.5), -k * TIER);
  b.run(b.r(3, 5));
};
/** A chasm too wide to jump, with a chain hanging over its middle. */
const chain: Mod = (b) => {
  if (b.room < 14) return gap(b);
  if (b.cords && b.room > 17) return cord(b);
  b.run(b.r(1.5, 3));
  const w = b.r(6.4, 8.4),
    dy = b.y > b.lo + 0.1 && b.chance(0.4) ? -TIER : 0;
  const ax = b.x + w * b.r(0.42, 0.52);
  b.feat('chain', ax, b.y + 4.7, 0.2, 3.1);
  b.gap(w, dy);
  b.run(b.r(3, 4.5));
};
/** v8: a chasm wider yet and only a hook high over it: he throws his cord, swings across and lets go. */
const cord: Mod = (b) => {
  b.run(b.r(2.4, 3.4));
  const w = b.r(8, 10),
    up = b.y + TIER <= b.hi + 0.01 && b.chance(0.35),
    dy = up ? TIER : b.y > b.lo + 0.1 && b.chance(0.35) ? -TIER : 0;
  b.feat('hook', b.x + w * 0.46, b.y + 6.5, 0.2, 5.6, 1);
  b.gap(w, dy);
  b.run(b.r(3.4, 4.6));
};
/** Something low on the route to vault over. */
const vault: Mod = (b) => {
  if (b.room < 7) return run(b);
  b.run(b.r(1.5, 2.5));
  const w = b.r(0.8, 1.4),
    h = b.r(0.5, 0.85);
  b.add(b.kit.obstacle, b.x, b.x + w, b.y + h, b.y, Math.floor(b.r(0, 8)));
  b.run(w + b.r(2.5, 4));
};
/** A beam at chest height: slide under, or hop on top of it. */
const beam: Mod = (b) => {
  if (b.room < 7) return run(b);
  b.run(b.r(2, 3));
  const w = b.r(1.4, 2.6),
    bot = b.y + b.r(0.56, 0.66);
  b.add('bridge', b.x, b.x + w, bot + 0.38, bot, 7);
  b.feat('pipe', b.x, bot + 0.19, w, 0.38);
  b.run(w + b.r(2, 3.5));
};
/** A door across the route: the hero crashes through it. */
const door: Mod = (b) => {
  if (b.room < 6) return run(b);
  b.run(b.r(2, 3.5));
  b.feat('door', b.x, b.y, 0.35, 1.45);
  b.run(b.r(2.5, 4));
};
/** Stairs or a ramp to the next tier, touching both landings (no jump needed). */
const stairs: Mod = (b) => {
  const dy = b.tierStep(1, 1) || (b.y < b.hi ? TIER : -TIER);
  if (b.room < 9) return run(b);
  b.run(b.r(1.5, 2.5));
  b.close();
  const len = b.r(3, 4.2);
  b.add('stair', b.x, b.x + len, b.y, b.thick > 0 ? Math.min(b.y, b.y + dy) - 0.6 : b.ground, Math.floor(b.r(0, 8)), b.y + dy);
  b.open(b.x + len, b.y + dy);
  b.run(b.r(2.5, 4));
};
/** A high ledge over the route: the speedrunner's line, with the low road under it. */
const upper: Mod = (b) => {
  if (b.room < 11 || b.y + TIER > b.hi + TIER + 0.01) return run(b);
  b.run(b.r(1, 2));
  const len = b.r(5, 8),
    up = TIER * b.r(1.05, 1.3);
  b.add(b.kit.alt, b.x + b.r(0.5, 1.5), b.x + len, b.y + up, b.y + up - 0.55);
  if (b.chance(0.5)) b.feat('banner', b.x + len * 0.5, b.y + up - 0.55, 0.6, 1.3);
  b.run(len + b.r(1, 2.5));
};
/** Narrow tops with gaps between: chimney/pillar hopping. */
const pillars: Mod = (b) => {
  if (b.room < 13) return gap(b);
  b.run(b.r(1, 2));
  const n = 2 + Math.floor(b.r(0, 2.2));
  for (let k = 0; k < n && b.room > 6; k++) {
    const dy = b.chance(0.5) ? 0 : b.y + TIER * 0.5 <= b.hi ? TIER * 0.5 : -TIER * 0.5;
    b.gap(b.r(1.6, 3), dy, b.kit.tall, 0);
    b.run(b.r(1.4, 2.4));
  }
  const back = Math.round((b.y - b.F) / TIER) * TIER + b.F - b.y;
  b.gap(b.r(1.8, 3), Math.max(b.lo, Math.min(b.hi, b.y + back)) - b.y);
  b.run(b.r(2.5, 4));
};
/** A sloped roof up or down half a tier to a tier. */
const slope: Mod = (b) => {
  if (b.room < 8) return run(b);
  const dy = (b.chance(0.5) ? 1 : -1) * TIER * b.r(0.4, 0.8);
  const to = Math.max(b.lo - 0.4, Math.min(b.hi + 0.4, b.y + dy));
  b.run(b.r(1, 2));
  b.close();
  const len = b.r(3, 5);
  b.add(b.kit.main, b.x, b.x + len, b.y, b.thick > 0 ? Math.min(b.y, to) - b.thick : b.ground, Math.floor(b.r(0, 8)), to);
  b.open(b.x + len, to);
  b.run(b.r(1.5, 3));
};

// ---------- district specials ----------

/** Kennel line: car roofs with couplings, tall boxcars, flatbeds with cages, signal gantries overhead. */
const cars: Mod = (b) => {
  const roof = b.F + TIER;
  if (Math.abs(b.y - roof) > 0.1) {
    b.run(b.r(1, 2));
    b.gap(b.r(1.5, 2.5), roof - b.y, 'car', 1.6);
  }
  const n = 1 + Math.floor(b.r(0, 2));
  for (let k = 0; k < n && b.room > 9; k++) {
    const len = b.r(6.5, 9.5);
    const sx = b.x;
    b.run(len);
    if (b.chance(0.3)) b.add('car', sx + len * 0.3, sx + len * 0.3 + b.r(1.8, 2.8), b.y + b.r(0.7, 0.95), b.y, 1);
    else if (b.chance(0.35)) {
      const gx = sx + len * b.r(0.3, 0.6);
      b.add('bridge', gx, gx + b.r(1.6, 2.4), b.y + 1.0, b.y + 0.62, 7);
    }
    if (b.chance(0.35)) b.add('ledge', sx + b.r(1, 2), sx + len - b.r(0.5, 1.5), b.y + TIER * 1.15, b.y + TIER * 1.15 - 0.45, 3);
    if (b.room > 9) {
      const tall = b.chance(0.3) ? b.r(0.7, 0.95) : b.chance(0.2) ? -0.5 : 0;
      b.gap(b.r(1.3, 2.2), roof + tall - b.y, 'car', 1.6 + tall);
    }
  }
};
/** Red market: awnings stepping down a street, carts below, balconies above. */
const awnings: Mod = (b) => {
  if (b.room < 12) return gap(b);
  b.run(b.r(1, 2));
  const n = 2 + Math.floor(b.r(0, 2));
  for (let k = 0; k < n && b.room > 5; k++) {
    const len = b.r(2.2, 3.4);
    const dy = b.y - 0.5 * TIER >= b.lo ? -0.5 * TIER * Math.round(b.r(0, 1)) : 0.5 * TIER;
    b.close();
    const x0 = b.x + b.r(1.2, 2.4);
    b.gaps.push([b.x, x0]);
    b.add('bridge', x0, x0 + len, b.y + dy + 0.3, b.y + dy - 0.2, 2 + k, b.y + dy);
    b.add('car', x0 + 0.4, x0 + 1.5, b.F + 0.8, b.F, 2); // the cart under the awning
    b.open(x0 + len, b.y + dy);
    b.x = b.sx0;
  }
  b.gap(b.r(1.4, 2.4), 0);
  b.run(b.r(2.5, 4));
};
/** Foundry: scaffolds stacked over the pour; the route threads the middle deck. */
const scaffold: Mod = (b) => {
  if (b.room < 12) return gap(b);
  b.run(b.r(1, 2));
  const dy = b.tierStep(0, 1);
  b.gap(b.r(1.6, 3), dy, 'scaffold', 0.35);
  const sx = b.x,
    len = b.r(7, 10);
  b.run(len);
  if (b.y + TIER * 1.1 <= b.hi + TIER) b.add('scaffold', sx + b.r(1, 2.5), sx + len - b.r(0, 1.5), b.y + TIER * 1.1, b.y + TIER * 1.1 - 0.35, 4);
  if (b.y - TIER * 1.0 >= b.F + 0.6) b.add('scaffold', sx - b.r(0, 1), sx + len * 0.6, b.y - TIER, b.y - TIER - 0.35, 5);
  b.feat('pipe', sx, b.y + TIER * 2.2, len, 0.3);
  if (b.chance(0.5)) b.feat('bell', sx + len * 0.6, b.y + TIER * 1.9, 1.1, 1.2); // a hanging ladle
  b.gap(b.r(1.6, 2.8), 0, b.kit.main, b.kit.thick);
  b.run(b.r(2, 3.5));
};
/** Bone ferry: decks low over the water, masts with ropes between the boats. */
const boats: Mod = (b) => {
  if (b.room < 10) return gap(b);
  const deck = b.F + TIER * (b.chance(0.5) ? 1 : 1.5);
  b.run(b.r(1, 2));
  b.gap(b.r(1.8, 3.4), deck - b.y, 'bridge', 1.0);
  const sx = b.x,
    len = b.r(6, 9);
  b.run(len);
  if (b.chance(0.6)) b.add('pillar', sx + len * b.r(0.4, 0.6), sx + len * 0.6 + 1.2, b.y + TIER * b.r(0.9, 1.2), b.y, 2); // the cabin
  if (b.chance(0.5)) b.add(b.kit.obstacle, sx + b.r(0.8, 1.6), sx + b.r(2, 2.6), b.y + 0.7, b.y, 4); // crates
};
/** Arena: a long floor with floating platforms for aerial play. */
const arena: Mod = (b) => {
  if (Math.abs(b.y - b.lo) > 0.1) {
    b.run(b.r(1, 2));
    b.gap(b.r(1.5, 3), b.lo - b.y, 'floor', 0);
  }
  const sx = b.x,
    len = Math.min(b.room, b.r(9, 14));
  b.run(len);
  for (let px = sx + b.r(1, 2.5), k = 0; px < sx + len - 3.5; px += b.r(4.5, 6.5), k++) {
    const t = k % 2 ? 2 : 1;
    b.add('ledge', px, px + b.r(2.4, 3.6), b.y + TIER * t * 1.05, b.y + TIER * t * 1.05 - 0.45, 2 + k);
    if (k % 2 === 0 && b.chance(0.5)) b.feat('chain', px + 4.2, b.y + TIER * 3.2, 0.2, 2.3);
  }
};
/** Viaduct coming apart: tilted broken spans. */
const broken: Mod = (b) => {
  if (b.room < 9) return gap(b);
  b.run(b.r(1, 2));
  const len = b.r(3, 5),
    tilt = b.r(0.35, 0.8) * (b.chance(0.5) ? 1 : -1);
  b.close();
  const gx = b.x + b.r(1.4, 2.6);
  b.gaps.push([b.x, gx]);
  b.add('bridge', gx, gx + len, b.y, b.y - 1.2, 6, b.y + tilt);
  b.open(gx + len + b.r(1.4, 2.4), b.y);
  b.gaps.push([gx + len, b.sx0]);
  b.run(b.r(2.5, 4));
};

const KITS: Record<Grammar, Kit> = {
  yard: {
    floor: 'solid',
    main: 'roof',
    thick: 0,
    alt: 'bridge',
    tall: 'wall',
    obstacle: 'pillar',
    mods: [[3, gap], [2, slope], [2, chain], [2, wall], [2, drop], [2, upper], [1, vault], [1, stairs], [1, run]],
    deco: [[3, 'torch'], [2, 'bell'], [1, 'banner']],
  },
  roofs: {
    floor: 'void',
    main: 'roof',
    thick: 0,
    alt: 'bridge',
    tall: 'pillar',
    obstacle: 'pillar',
    mods: [[3, gap], [3, pillars], [2, slope], [2, wall], [2, drop], [1, chain], [1, vault], [1, upper]],
    deco: [[2, 'torch'], [2, 'banner'], [1, 'pipe']],
  },
  train: {
    floor: 'solid',
    main: 'car',
    thick: 1.6,
    alt: 'bridge',
    tall: 'car',
    obstacle: 'car',
    mods: [[6, cars], [1, beam], [1, chain]],
    deco: [[2, 'torch'], [1, 'pipe']],
  },
  market: {
    floor: 'solid',
    main: 'roof',
    thick: 0,
    alt: 'ledge',
    tall: 'wall',
    obstacle: 'car',
    mods: [[3, awnings], [2, gap], [2, upper], [2, drop], [1, wall], [1, door], [1, vault], [1, slope]],
    deco: [[3, 'banner'], [2, 'torch'], [1, 'window']],
  },
  foundry: {
    floor: 'molten',
    main: 'scaffold',
    thick: 0.35,
    alt: 'scaffold',
    tall: 'pillar',
    obstacle: 'pillar',
    mods: [[4, scaffold], [2, chain], [2, gap], [1, beam], [1, wall], [1, stairs]],
    deco: [[2, 'torch'], [2, 'pipe'], [1, 'bell']],
  },
  cathedral: {
    floor: 'solid',
    main: 'ledge',
    thick: 0,
    alt: 'bridge',
    tall: 'pillar',
    obstacle: 'pillar',
    mods: [[3, pillars], [2, chain], [2, stairs], [2, upper], [2, wall], [2, gap], [1, door], [1, drop], [1, beam]],
    deco: [[3, 'window'], [2, 'torch'], [2, 'banner']],
  },
  ferry: {
    floor: 'water',
    main: 'bridge',
    thick: 1.0,
    alt: 'bridge',
    tall: 'pillar',
    obstacle: 'pillar',
    mods: [[5, boats], [2, chain], [1, gap]],
    deco: [[2, 'torch'], [1, 'banner']],
  },
  ossuary: {
    floor: 'solid',
    main: 'ledge',
    thick: 0,
    alt: 'ledge',
    tall: 'wall',
    obstacle: 'pillar',
    mods: [[3, gap], [2, chain], [2, pillars], [2, upper], [2, wall], [1, stairs], [1, drop], [1, beam]],
    deco: [[3, 'window'], [2, 'torch']],
  },
  viaduct: {
    floor: 'void',
    main: 'bridge',
    thick: 1.4,
    alt: 'bridge',
    tall: 'pillar',
    obstacle: 'pillar',
    mods: [[3, broken], [3, gap], [1, drop], [1, chain], [1, pillars]],
    deco: [[2, 'torch'], [1, 'banner']],
  },
  arena: {
    floor: 'solid',
    main: 'floor',
    thick: 0,
    alt: 'ledge',
    tall: 'pillar',
    obstacle: 'pillar',
    mods: [[5, arena], [1, chain]],
    deco: [[3, 'torch'], [2, 'banner'], [1, 'window']],
  },
};

function pickMod(b: Room, mods: Kit['mods']) {
  let total = 0;
  for (const [w] of mods) total += w;
  let r = b.rng() * total;
  for (const [w, m] of mods) if ((r -= w) <= 0) return m;
  return mods[0][1];
}

/** Build room i for a stage. Pure: the same arguments give the same room. */
export function buildRoom(seed: number, i: number, stage: LevelStage, cords = false): LevelChunk {
  const kit = KITS[grammarOf(stage)];
  const x0 = i * CHUNK,
    x1 = x0 + CHUNK;
  const rng = makeRng(((seed * 7919) ^ (i * 104729) ^ (stage.index * 1299709)) >>> 0);
  const F = floorY(seed, i);
  const yL = seamY(seed, i),
    yR = seamY(seed, i + 1);
  const b = new Room(i, x0, x1, F, kit, rng, yL, cords);
  // (v8: twice as many chasms, now that he can take the wide ones)
  const mods = cords ? kit.mods.map(([w, m]): [number, Mod] => [m === chain ? w * 2 : w, m]) : kit.mods;
  // Entry platform (the left seam), built up from the floor so neighbours meet flush.
  b.open(x0, yL, kit.main === 'floor' ? 'roof' : kit.main, 0);
  b.run(b.r(2.2, 3.2));
  if (kit.thick > 0) {
    b.close();
    b.open(b.x, b.y, kit.main, kit.thick);
  }
  let guard = 0;
  while (b.room > 9 && guard++ < 24) {
    const before = b.x;
    pickMod(b, mods)(b);
    if (b.x - before < 0.5) b.run(1.5);
  }
  // Exit connector to the right seam: a run, then a jump, a wall or a drop onto the exit platform at xs.
  const ex = b.r(2.2, 3.2);
  let dy = yR - b.y;
  if (dy > 2.2 * TIER) {
    // Too high for one wall: an intermediate step first.
    b.x = Math.max(b.sx0 + 1, Math.min(b.x, x1 - ex - 8));
    b.gap(b.r(1.4, 2), TIER);
    b.run(1.5);
    dy = yR - b.y;
  }
  const want = dy > 1.2 * TIER ? 1.2 : dy > 0.05 ? 2 : dy < -0.05 ? 2.8 : 2.4;
  const xs = Math.min(x1 - 1, Math.max(x1 - ex, b.x + (Math.abs(dy) < 0.05 && kit.thick === 0 ? 0 : 1.0)));
  if (Math.abs(dy) < 0.05 && kit.thick === 0) {
    b.x = Math.max(b.x, xs);
    b.close();
  } else {
    b.x = Math.max(b.x, Math.min(xs - 0.6, xs - want));
    b.close();
    if (xs > b.x) b.gaps.push([b.x, xs]);
  }
  const exitKind: SolidKind = dy > 1.2 * TIER ? kit.tall : kit.main === 'floor' || kit.thick > 0 ? 'roof' : kit.main;
  b.add(exitKind, Math.max(xs, b.x), x1, yR, b.ground);
  // Tier 0: the floor under the room, with pits.
  if (kit.floor === 'solid') {
    let fx = x0;
    const pits = Math.floor(b.r(0, 2.2));
    for (let k = 0; k < pits; k++) {
      const px = x0 + CHUNK * (0.25 + 0.5 * k) + b.r(-2, 2),
        pw = b.r(2.2, 3.6);
      if (px - fx > 2) {
        b.add('floor', fx, px, F, F - 40, 0);
        b.feat('gap', px, F, pw, 0, 0);
        if (b.chance(0.3)) b.feat('spikes', px, F - 1.5, pw, 0.5);
        fx = px + pw;
      }
    }
    b.add('floor', fx, x1, F, F - 40, 0);
  } else {
    // Water, molten metal or a sheer drop: one chasm under the whole room.
    b.feat('gap', x0, F, CHUNK, 0, kit.floor === 'water' ? 1 : kit.floor === 'molten' ? 2 : 0);
  }
  // Never a flat room: if the route kept to one or two heights, raise a high line over its longest stretch
  // and stand a chimney or crate on it.
  const heights = new Set(b.solids.map((s) => Math.round(s.top / (TIER / 2))));
  if (heights.size < 3) {
    const long = b.solids
      .filter((s) => s.topR === undefined && s.x1 - s.x0 > 4.2 && s.top > F + 0.5)
      .sort((p, q) => q.x1 - q.x0 - (p.x1 - p.x0))[0];
    // Only over open stretches: nothing else may stand on or hang over the span (or the hero gets boxed in).
    const clear = (a: number, z: number, lo: number, skip?: Solid | null, under = Infinity) => !b.solids.some((q) => q !== long && q !== skip && q.bottom < under && q.x1 > a && q.x0 < z && Math.max(q.top, q.topR ?? q.top) > lo);
    if (long) {
      const up = TIER * b.r(1.05, 1.25);
      const ux0 = long.x0 + b.r(1, 2),
        ux1 = Math.min(long.x1 - 1, ux0 + b.r(3.5, 6));
      const high = ux1 - ux0 > 2 && clear(ux0 - 1.5, ux1 + 1.5, long.top + 0.05) ? b.add(kit.alt, ux0, ux1, long.top + up, long.top + up - 0.5) : null;
      const cw = b.r(0.8, 1.2),
        ch = b.r(0.55, 0.85);
      for (const cx of [ux1 + b.r(2, 2.6), long.x0 + 2.4, (long.x0 + long.x1) / 2]) {
        if (cx < long.x0 + 2.2 || cx + cw > long.x1 - 2.5) continue;
        if (high && cx + cw > high.x0 - 1.8 && cx < high.x1 + 1.8) continue;
        if (!clear(cx - 2, cx + cw + 2.5, long.top + 0.05, high, long.top + 1.6)) continue;
        b.add(kit.obstacle, cx, cx + cw, long.top + ch, long.top, Math.floor(b.r(0, 8)));
        break;
      }
    }
    // Still one line (islands over a chasm): lift alternate islands half a tier into stepping stones.
    if (new Set(b.solids.map((s) => Math.round(s.top / (TIER / 2)))).size < 3) {
      let flip = false;
      for (const s of b.solids) {
        if (s.topR !== undefined || s.x0 < x0 + 3 || s.x1 > x1 - 3 || s.top < F + 0.5) continue;
        const touching = b.solids.some((q) => q !== s && q.x1 > s.x0 - 1.2 && q.x0 < s.x1 + 1.2 && q.top > F + 0.5);
        if (touching || (flip = !flip) === false) continue;
        const dy = s.top + TIER / 2 <= b.hi ? TIER / 2 : -TIER / 2;
        s.top += dy;
        if (s.bottom > F + 0.01) s.bottom += dy;
      }
    }
  }
  // v5b (the camera shows ~16 u): no long bare stretch in view. A route top over WIDE_RUN u with open air over it
  // gets a high line over part of it (the speedrunner's line, a climb and a leap down), longest first.
  const open = (a: number, z: number, lo: number, self: Solid) =>
    !b.solids.some((q) => q !== self && q.x1 > a && q.x0 < z && Math.max(q.top, q.topR ?? q.top) > lo && q.bottom < lo + TIER * 2.6);
  // (not in a boss arena: its floating ledges are the fight's stage)
  const bare = kit === KITS.arena ? [] : b.solids
    .filter((q) => q.topR === undefined && q.x1 - q.x0 > WIDE_RUN && q.top > F + 0.5)
    .sort((p, q) => q.x1 - q.x0 - (p.x1 - p.x0));
  for (const q of bare.slice(0, 2)) {
    const len = b.r(3.2, 5),
      up = TIER * b.r(1.1, 1.35);
    // (wherever along it the air is open: crates, pillars and other lines keep their room, and the first 3 u stay
    // clear for landings off a leap into the top)
    const fits: number[] = [];
    for (let x = q.x0 + 3.2; x + len <= q.x1 - 1.6; x += 0.8) if (open(x - 1.6, x + len + 1.6, q.top + 0.05, q)) fits.push(x);
    const pick = b.r(0, 1);
    if (!fits.length) continue;
    const lx0 = fits[Math.min(fits.length - 1, Math.floor(pick * fits.length))];
    b.add(kit.alt, lx0, lx0 + len, q.top + up, q.top + up - 0.5);
  }
  // Dressing: lights and banners on the route; chains over chasms get a light.
  const route = b.solids.filter((s) => s.top > F + 0.5);
  for (const s of route) {
    if (s.x1 - s.x0 < 2.5) continue;
    let total = 0;
    for (const [w] of kit.deco) total += w;
    let r = b.rng() * total,
      kind: FeatureKind = kit.deco[0][1];
    for (const [w, k] of kit.deco) if ((r -= w) <= 0) {
      kind = k;
      break;
    }
    const fx = s.x0 + (s.x1 - s.x0) * b.r(0.25, 0.75);
    const ty = topAt(s, fx);
    if (kind === 'torch') b.feat('torch', fx, ty + 1.3, 0.3, 0.5);
    else if (kind === 'banner') b.feat('banner', fx, ty + 2.6, 0.7, 1.4);
    else if (kind === 'window') b.feat('window', fx, ty + 1.6, 1.1, 2.0);
    else if (kind === 'bell') b.feat('bell', fx, ty + 3.0, 1.0, 1.1);
    else if (kind === 'pipe') b.feat('pipe', s.x0, ty + 2.8, s.x1 - s.x0, 0.3);
  }
  b.solids.sort((p, q) => p.x0 - q.x0);
  b.features.sort((p, q) => p.x - q.x);
  return { x0, x1, solids: b.solids, features: b.features, district: grammarOf(stage), seed: i };
}

/** Open air a clearing leaves over its deck (u): a heavy, the hero's biggest swing and a hop over a charge. */
export const CLEAR_HEAD = 4.4;
/** Features that stand in the way of a fight (or hang into it), and lights, which keep lighting it. */
const IN_THE_WAY = new Set<FeatureKind>(['chain', 'hook', 'spikes', 'door', 'rail', 'bell', 'pipe', 'banner']);
/** The part of `s` left of x (or right of it), slopes kept. */
function part(s: Solid, a: number, b: number, id: number): Solid {
  const out: Solid = { ...s, id, x0: a, x1: b, top: topAt(s, a) };
  if (s.topR !== undefined) out.topR = topAt(s, b);
  return out;
}
/** One room with [a, b] cleared at height y (see `RunLevel.clearing`). Pure: returns a new room. */
export function clearRoom(c: LevelChunk, a: number, b: number, y: number, head: number, like?: Solid): { room: LevelChunk; deck: Solid } {
  const x0 = Math.max(a, c.x0),
    x1 = Math.min(b, c.x1);
  const rev = (c.rev ?? 0) + 1;
  let n = 0;
  const id = () => c.seed * 1000 + 900 + rev * 20 + n++;
  const solids: Solid[] = [];
  for (const s of c.solids) {
    const hi = Math.max(s.top, s.topR ?? s.top);
    if (s.x1 <= x0 || s.x0 >= x1 || hi < y - 0.6 || s.bottom >= y + head) {
      solids.push(s);
      continue;
    }
    // (the left end keeps its id: the hero may be standing on it)
    if (x0 - s.x0 > 0.3) solids.push(part(s, s.x0, x0, s.id));
    // (and no sliver of a wall at the other: too thin to climb, it held him up)
    if (s.x1 - x1 > (hi > y + 0.8 ? 1 : 0.3)) solids.push(part(s, x1, s.x1, id()));
  }
  const deck: Solid = { id: id(), kind: like?.kind ?? 'floor', x0, x1, top: y, bottom: Math.min(like?.bottom ?? y - 40, y - 0.5), variant: like?.variant ?? 0 };
  solids.push(deck);
  solids.sort((p, q) => p.x0 - q.x0);
  const features = c.features.filter((f) => {
    if (f.kind === 'gap' || !(f.x + f.w > x0 && f.x < x1)) return true;
    return !IN_THE_WAY.has(f.kind) || f.y < y - 0.6;
  });
  return { room: { ...c, solids, features, rev, clear: [...(c.clear ?? []), [x0, x1] as const] }, deck };
}

/** The highest roof his cord hauls him onto (u over the street). */
const CORD_UP = 11.5;
/** Rooms of open road between two towers, at least. */
const FOLD_GAP = 2;

/** The endless level: rooms built on demand and cached; new stages start at the next unbuilt room. */
export function createLevel(seed: number, stages: readonly LevelStage[]): RunLevel {
  const zones: Array<{ from: number; stage: LevelStage }> = stages.map((stage, k) => ({ from: k ? Infinity : -Infinity, stage }));
  if (!zones.length) zones.push({ from: -Infinity, stage: { index: 0, theme: 'bellyard' } });
  const rooms = new Map<number, LevelChunk>();
  const folds: Fold[] = [];
  /** Each tower's drawing, by its first room; and the run rooms it was drawn from. */
  const built = new Map<number, FoldRooms & { drawn?: { from: LevelChunk[]; room: LevelChunk } }>();
  let towers = false;
  let maxBuilt = -Infinity;
  const stageOf = (i: number) => {
    let z = zones[0];
    for (const c of zones) if (c.from <= i) z = c;
    return z.stage;
  };
  const room = (i: number) => {
    let c = rooms.get(i);
    if (!c && raise(i)) c = rooms.get(i);
    if (!c) {
      c = buildRoom(seed, i, stageOf(i), towers);
      rooms.set(i, c);
      maxBuilt = Math.max(maxBuilt, i);
    }
    return c;
  };
  /** Put a tower up from room i, if one is due there. */
  const raise = (i: number): boolean => {
    if (!towers || i <= maxBuilt || !Number.isFinite(maxBuilt)) return false;
    const last = folds[folds.length - 1],
      since = last ? i - last.i - last.cells : FOLD_GAP;
    if (since < FOLD_GAP || (since === FOLD_GAP && h01(i, seed, 21) < 0.4)) return false;
    const stage = stageOf(i),
      kit = KITS[grammarOf(stage)];
    const n = 3;
    const F = floorY(seed, i),
      ground = kit.floor === 'solid' ? F - 3 : kit.floor === 'void' ? F - 30 : F - 0.4;
    const shift = last ? last.shift + (last.n - 1) * FLOOR_W : 0;
    const rng = makeRng(((seed * 6151) ^ (i * 86243) ^ (stage.index * 1299709)) >>> 0);
    // (about half of them he takes from the roof down, where his cord can reach it)
    const yL = seamY(seed, i),
      yR = seamY(seed, i + (n + 1) / 2);
    const down = h01(i, seed, 22) < 0.5 && yR + (n - 1) * FLOOR_H - yL < CORD_UP;
    const f = buildFold(i, n, shift, yL, yR, { main: kit.main, thick: kit.thick, obstacle: kit.obstacle, district: grammarOf(stage), ground }, rng, { down, open: h01(i, seed, 23) < 0.4 });
    folds.push(f.fold);
    built.set(i, f);
    for (const c of f.rooms) rooms.set(c.seed, c);
    maxBuilt = i + f.fold.cells - 1;
    return true;
  };
  /** View room j: the run room it shows (a tower's first), moved into place. */
  const viewRoom = (j: number): { i: number; shift: number; fold?: Fold } => {
    let i = j;
    for (const f of folds) {
      if (f.i > i) break;
      if (f.i === i) return { i, shift: f.shift, fold: f };
      i += f.cells - 1;
    }
    room(i); // (it may go up as a tower only now)
    const f = folds[folds.length - 1];
    return { i, shift: (i - j) * CHUNK, ...(f?.i === i ? { fold: f } : {}) };
  };
  const drawn = (j: number): LevelChunk => {
    const { i, shift, fold } = viewRoom(j);
    const t = fold && built.get(fold.i);
    if (!fold || !t) return shiftRoom(room(i), shift);
    const from = t.rooms.map((c) => rooms.get(c.seed) ?? c);
    if (!t.drawn || t.drawn.from.some((c, k) => c !== from[k])) t.drawn = { from, room: t.view(from) };
    return t.drawn.room;
  };
  const view: RunLevel['view'] = {
    span(a, b) {
      const out: LevelChunk[] = [];
      for (let j = Math.floor(a / CHUNK); j <= Math.floor(b / CHUNK); j++) out.push(drawn(j));
      return out;
    },
    groundAt(x) {
      let best = -Infinity;
      for (const s of drawn(Math.floor(x / CHUNK)).solids) if (x >= s.x0 && x <= s.x1) best = Math.max(best, topAt(s, x));
      return best;
    },
    stageAt: (x) => stageOf(viewRoom(Math.floor(x / CHUNK)).i),
  };
  const span = (x0: number, x1: number) => {
    const out: LevelChunk[] = [];
    for (let i = Math.floor(x0 / CHUNK); i <= Math.floor(x1 / CHUNK); i++) out.push(room(i));
    return out;
  };
  return {
    span,
    groundAt(x) {
      let best = -Infinity;
      for (const s of room(Math.floor(x / CHUNK)).solids) if (x >= s.x0 && x <= s.x1) best = Math.max(best, topAt(s, x));
      return best;
    },
    solids(x0, x1) {
      const out: Solid[] = [];
      for (const c of span(x0, x1)) for (const s of c.solids) if (s.x1 >= x0 && s.x0 <= x1) out.push(s);
      return out;
    },
    features(x0, x1) {
      const out: Feature[] = [];
      for (const c of span(x0, x1)) for (const f of c.features) if (f.x + f.w >= x0 && f.x <= x1) out.push(f);
      return out;
    },
    enterStage(stage) {
      const last = zones[zones.length - 1];
      if (last.stage.index === stage.index) return;
      zones.push({ from: Number.isFinite(maxBuilt) ? maxBuilt + 1 : -Infinity, stage });
      if (zones.length > 8) zones.splice(1, zones.length - 8);
    },
    clearing(x0, x1, y, o = {}) {
      const deck: Solid[] = [];
      for (const c of span(x0, x1 - 1e-6)) {
        const r = clearRoom(c, x0, x1, y, o.head ?? CLEAR_HEAD, o.like);
        rooms.set(c.seed, r.room);
        deck.push(r.deck);
      }
      return deck;
    },
    prune(x) {
      const keep = Math.floor(x / CHUNK) - 2;
      for (const i of rooms.keys()) if (i < keep) rooms.delete(i);
      for (const [i, f] of built) if (i + f.fold.cells < keep) built.delete(i);
    },
    get towers() {
      return towers;
    },
    set towers(on) {
      towers = on;
    },
    folds,
    ceilings(x0, x1) {
      const out: Solid[] = [];
      for (const f of built.values()) if (f.fold.s1 > x0 && f.fold.s0 < x1) for (const s of f.ceilings) if (s.x1 >= x0 && s.x0 <= x1) out.push(s);
      return out;
    },
    view,
    stageAt: (x) => room(Math.floor(x / CHUNK)) && stageOf(Math.floor(x / CHUNK)),
    get built() {
      return rooms.size;
    },
  };
}
