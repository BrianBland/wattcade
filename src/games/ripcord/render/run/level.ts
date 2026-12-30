// The level (owner: Run): an endless, deterministic road through the districts. The x axis is cut into CHUNK-wide
// rooms; each is a pure function of (seed, chunk index, the stage whose district builds it). A room is one route from
// its left seam to its right one: three or four broad platforms (`Solid.main`) and the ways between them, a gap, a step,
// stairs, a wall or a chasm he crosses on his cord. Every way is one clean move for the runner (run/choreo.ts), so
// there is nothing to fall into. High lines, crates, pipes and lights dress it.
import type { SetPieceId } from '../../sim/types';
import { SIGN_UP, type Feature, type FeatureKind, type Level, type LevelChunk, type Solid, type SolidKind } from './types';
import { makeRng } from '../../../../core/rng';
import { topAt } from './physics';
import { sinHash as h01 } from '../../../kit/sinHash';
import { buildFold, FLOOR_H, FLOOR_W, shiftRoom, type Fold, type FoldRooms } from './tower';
import { CHUNK, TIER } from './tune';

export { CHUNK, TIER };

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
  /** Highest standable top at x (for foe placement and landing tests); -Infinity over a chasm. */
  groundAt(x: number): number;
  /** Solids overlapping [x0, x1]. */
  solids(x0: number, x1: number): Solid[];
  features(x0: number, x1: number): Feature[];
  /** Forget rooms that end before x. */
  prune(x: number): void;
  /** Cut a fight's clear, flat ground into the route over [x0, x1]: one deck at `y` with `head` u of open air over
   *  it. What stood in the way is trimmed back to the deck's ends or taken out; lower streets and high lines stay. Cut
   *  it beyond the view: rooms already painted are baked again. Returns the deck's solids, left to right. */
  clearing(x0: number, x1: number, y: number, o?: { head?: number; like?: Solid }): Solid[];
  /** The stage that built the room at x. */
  stageAt(x: number): LevelStage;
  /** Rooms not built yet may go up as towers (run/tower.ts). */
  towers: boolean;
  /** The towers so far, in order: how the run folds into the view. */
  readonly folds: readonly Fold[];
  /** What hangs over the run (a tower's floors above him): it stops a jump, and nobody stands on it. */
  ceilings(x0: number, x1: number): Solid[];
  /** The level as it is drawn: each tower's rooms folded into one, what follows moved up against it. */
  readonly view: Level & { stageAt(x: number): LevelStage };
}

const smooth = (q: number) => q * q * (3 - 2 * q);

/** Height of the route at the boundary x = i·CHUNK, agreed by both neighbours: whole tiers, at most two from one
 *  boundary to the next, so the world climbs and falls over minutes. */
export function seamY(seed: number, i: number) {
  const p = i / 3,
    k = Math.floor(p);
  const v = h01(k, seed) + (h01(k + 1, seed) - h01(k, seed)) * smooth(p - k);
  return TIER * Math.round(4 * (v - 0.5));
}
/** Room floor height (tier 0: a street, a nave, a track bed, water, molten metal or nothing at all): a tier or two
 *  under the route. */
export function floorY(seed: number, i: number) {
  return Math.min(seamY(seed, i), seamY(seed, i + 1)) - TIER * (h01(i, seed, 9) < 0.5 ? 1 : 2);
}

type Floor = 'solid' | 'void' | 'water' | 'molten';
/** The way from one platform to the next. */
type Way = 'gap' | 'step' | 'stairs' | 'cord' | 'wall';
type Kit = {
  floor: Floor;
  main: SolidKind;
  /** Main surfaces float this thick (bridges, cars, scaffolds); 0 = built up from the floor. */
  thick: number;
  alt: SolidKind;
  tall: SolidKind;
  obstacle: SolidKind;
  /** How often the route takes each way (a wall only where it has to climb two tiers). */
  ways: Record<Exclude<Way, 'wall'>, number>;
  /** Gap widths (u). */
  gap: readonly [number, number];
  /** Share of what stands in his way that hangs at chest height (he slides under it). */
  beams: number;
  /** Room dressing: lights, windows, banners. */
  deco: Array<[number, FeatureKind]>;
};

const KITS: Record<Grammar, Kit> = {
  yard: {
    floor: 'solid', main: 'roof', thick: 0, alt: 'bridge', tall: 'wall', obstacle: 'pillar',
    ways: { gap: 3, step: 2, stairs: 1, cord: 2 }, gap: [2.2, 3.6], beams: 0.2,
    deco: [[3, 'torch'], [2, 'bell'], [1, 'banner']],
  },
  roofs: {
    floor: 'void', main: 'roof', thick: 0, alt: 'bridge', tall: 'pillar', obstacle: 'pillar',
    ways: { gap: 5, step: 1, stairs: 0, cord: 3 }, gap: [2.4, 4], beams: 0.2,
    deco: [[2, 'torch'], [2, 'banner'], [1, 'pipe']],
  },
  train: {
    floor: 'solid', main: 'car', thick: 1.6, alt: 'bridge', tall: 'car', obstacle: 'car',
    ways: { gap: 6, step: 0, stairs: 0, cord: 1 }, gap: [1.6, 2.4], beams: 0.6,
    deco: [[2, 'torch'], [1, 'pipe']],
  },
  market: {
    floor: 'solid', main: 'roof', thick: 0, alt: 'ledge', tall: 'wall', obstacle: 'car',
    ways: { gap: 2, step: 4, stairs: 2, cord: 1 }, gap: [2, 3.2], beams: 0.2,
    deco: [[3, 'banner'], [2, 'torch'], [1, 'window']],
  },
  foundry: {
    floor: 'molten', main: 'scaffold', thick: 0.35, alt: 'scaffold', tall: 'pillar', obstacle: 'pillar',
    ways: { gap: 4, step: 0, stairs: 1, cord: 3 }, gap: [2.2, 3.6], beams: 0.5,
    deco: [[2, 'torch'], [2, 'pipe'], [1, 'bell']],
  },
  cathedral: {
    floor: 'solid', main: 'ledge', thick: 0, alt: 'bridge', tall: 'pillar', obstacle: 'pillar',
    ways: { gap: 2, step: 2, stairs: 3, cord: 2 }, gap: [2, 3.4], beams: 0.3,
    deco: [[3, 'window'], [2, 'torch'], [2, 'banner']],
  },
  ferry: {
    floor: 'water', main: 'bridge', thick: 1, alt: 'bridge', tall: 'pillar', obstacle: 'pillar',
    ways: { gap: 5, step: 0, stairs: 0, cord: 2 }, gap: [2.2, 3.6], beams: 0.2,
    deco: [[2, 'torch'], [1, 'banner']],
  },
  ossuary: {
    floor: 'solid', main: 'ledge', thick: 0, alt: 'ledge', tall: 'wall', obstacle: 'pillar',
    ways: { gap: 3, step: 2, stairs: 1, cord: 2 }, gap: [2.2, 3.6], beams: 0.4,
    deco: [[3, 'window'], [2, 'torch']],
  },
  viaduct: {
    floor: 'void', main: 'bridge', thick: 1.4, alt: 'bridge', tall: 'pillar', obstacle: 'pillar',
    ways: { gap: 5, step: 0, stairs: 0, cord: 2 }, gap: [2.4, 4], beams: 0.2,
    deco: [[2, 'torch'], [1, 'banner']],
  },
  arena: {
    floor: 'solid', main: 'floor', thick: 0, alt: 'ledge', tall: 'pillar', obstacle: 'pillar',
    ways: { gap: 2, step: 3, stairs: 1, cord: 0 }, gap: [2, 3], beams: 0,
    deco: [[3, 'torch'], [2, 'banner'], [1, 'window']],
  },
};

/** Ground (u) a platform inside a room has at least, and one at a seam (its other half is next door). */
const PLATFORM = 5.2,
  SEAM = 3.4;
/** A chasm he swings over (u), and how far over its lip the cord takes him: he grabs it `up` over the edge and passes
 *  `low` over the edge's height at the bottom of the swing. */
const CHASM: readonly [number, number] = [7, 8.6];
const CORD = { up: 1.2, low: 0.1, in: 0.6 } as const;
/** High lines hang at least this far (u) over the route: clear over his highest leap. */
const OVERHEAD = 3.7;

/** Build room i for a stage. Pure: the same arguments give the same room. */
function buildRoom(seed: number, i: number, stage: LevelStage): LevelChunk {
  const kit = KITS[grammarOf(stage)];
  const x0 = i * CHUNK,
    x1 = x0 + CHUNK;
  const rng = makeRng(((seed * 7919) ^ (i * 104729) ^ (stage.index * 1299709)) >>> 0);
  const r = (a: number, b: number) => a + (b - a) * rng();
  const v8 = () => Math.floor(rng() * 8);
  const pick = <T>(list: ReadonlyArray<readonly [number, T]>): T => {
    let q = rng() * list.reduce((n, [w]) => n + w, 0);
    for (const [w, m] of list) if ((q -= w) <= 0) return m;
    return list[0][1];
  };
  const F = floorY(seed, i),
    yL = seamY(seed, i),
    yR = seamY(seed, i + 1);
  /** Bottom of something standing on the floor. */
  const ground = kit.floor === 'solid' ? F : kit.floor === 'void' ? F - 30 : F - 0.4;
  const solids: Solid[] = [];
  const features: Feature[] = [];
  const add = (kind: SolidKind, a: number, b: number, top: number, bottom: number, o: { variant?: number; topR?: number; main?: boolean } = {}) => {
    const s: Solid = { id: i * 1000 + solids.length, kind, x0: a, x1: b, top, bottom, variant: o.variant ?? v8() };
    if (o.topR !== undefined) s.topR = o.topR;
    if (o.main) s.main = true;
    solids.push(s);
    return s;
  };
  const feat = (kind: FeatureKind, x: number, y: number, w: number, h: number, variant = v8()) => features.push({ id: i * 1000 + 500 + features.length, kind, x, y, w, h, variant });

  // ---- the route: how its height goes, and the way over each change ----
  const climb = Math.round((yR - yL) / TIER);
  type Leg = { way: Way; dy: number; w: number };
  let legs: Leg[] = [];
  for (let guard = 0; guard < 40; guard++) {
    const n = rng() < (Math.abs(climb) > 1 ? 0.6 : 0.3) ? 3 : 2;
    const dys: number[] = [];
    let at = 0;
    for (let k = 0; k < n; k++) {
      const dy = k === n - 1 ? climb - at : pick([[3, 1], [2, 0], [1, 0.5], [1, -0.5], [2, -1], [1, -2], [0.6, 2]]);
      dys.push(dy);
      at += dy;
    }
    let h = yL,
      low = 0,
      flat = 0;
    for (const dy of dys) {
      h += dy * TIER;
      if (h < F + TIER - 0.01 || h > Math.max(yL, yR) + 2 * TIER + 0.01) low++;
      if (!dy) flat++;
    }
    // (never one level all the way, never a climb of more than a wall)
    if (low || flat === n || dys.some((q) => q > 2 || q < -2)) continue;
    const next = dys.map((dy): Leg => {
      const { gap, step, stairs, cord } = kit.ways;
      const way: Way =
        dy > 1 ? 'wall' : pick<Way>([[gap, 'gap'], [dy ? step : 0, 'step'], [Math.abs(dy) === 1 ? stairs : 0, 'stairs'], [dy === 0 || dy === -1 ? cord : 0, 'cord']]);
      const w = way === 'cord' ? r(...CHASM) : way === 'stairs' ? r(3.6, 4.4) : way === 'gap' ? (dy > 0 ? r(1.4, 2.2) : r(...kit.gap)) : 0;
      return { way, dy: dy * TIER, w };
    });
    if (next.filter((q) => q.way === 'cord').length > 1) continue;
    if (CHUNK - next.reduce((m, q) => m + q.w, 0) < 2 * SEAM + (n - 1) * PLATFORM) continue;
    legs = next;
    break;
  }
  if (!legs.length) {
    // (a room too tight for any of it: an even walk)
    const n = Math.max(1, Math.abs(climb));
    legs = Array.from({ length: n }, () => ({ way: 'step' as const, dy: (climb / n) * TIER, w: 0 }));
  }
  let spare = CHUNK - legs.reduce((m, q) => m + q.w, 0) - 2 * SEAM - (legs.length - 1) * PLATFORM;
  const share = Array.from({ length: legs.length + 1 }, () => 0.35 + rng());
  const all = share.reduce((m, q) => m + q, 0);
  let x = x0,
    y = yL;
  const platforms: Solid[] = [];
  for (let k = 0; k <= legs.length; k++) {
    const seam = k === 0 || k === legs.length;
    const end = k === legs.length ? x1 : x + (seam ? SEAM : PLATFORM) + (spare * share[k]) / all;
    // (at a seam it is built up from the floor, so neighbours meet flush)
    const wall = k > 0 && legs[k - 1].way === 'wall';
    const kind = seam ? (kit.main === 'floor' || kit.thick ? 'roof' : kit.main) : wall ? kit.tall : kit.main;
    platforms.push(add(kind, x, end, y, seam || wall || !kit.thick ? ground : y - kit.thick, { main: true }));
    const leg = legs[k];
    if (!leg) break;
    const to = y + leg.dy;
    if (leg.way === 'stairs') add('stair', end, end + leg.w, y, kit.thick ? Math.min(y, to) - 0.6 : ground, { topR: to, main: true });
    if (leg.way === 'cord') {
      const ax = end + leg.w * 0.5,
        reach = ax - end - CORD.in,
        up = CORD.up - CORD.low;
      const len = (reach * reach + up * up) / (2 * up);
      feat('hook', ax, y + CORD.low + len, 0.2, len, 1);
    }
    if (leg.way === 'wall' && rng() < 0.7) feat('window', end + 1.4, to - 1.6, 1.2, 2.2);
    x = end + leg.w;
    y = to;
  }

  // ---- tier 0 ----
  if (kit.floor === 'solid') add('floor', x0, x1, F, F - 40, { variant: 0 });
  else feat('gap', x0, F, CHUNK, 0, kit.floor === 'water' ? 1 : kit.floor === 'molten' ? 2 : 0);

  // ---- what stands in his way and what hangs over him ----
  for (const s of platforms) {
    const len = s.x1 - s.x0;
    let busy: [number, number] | null = null;
    if (len > 9 && rng() < 0.5) {
      const beam = rng() < kit.beams;
      const w = beam ? r(1.4, 2.4) : r(0.8, 1.3);
      const at = r(s.x0 + 4.4, s.x1 - 3.8 - w);
      if (beam) {
        const bottom = s.top + r(0.56, 0.66);
        add('bridge', at, at + w, bottom + 0.38, bottom, { variant: 7 });
        feat('pipe', at, bottom + 0.19, w, 0.38);
      } else add(kit.obstacle, at, at + w, s.top + r(0.5, 0.8), s.top);
      busy = [at - 1, at + w + 1];
    }
    // (over the middle of a long one: a leap from either end clears it)
    if (len > 8 && rng() < 0.6) {
      const w = Math.min(len - 5.4, r(3, 5.5)),
        at = r(s.x0 + 2.4, s.x1 - 3 - w),
        up = s.top + OVERHEAD + r(0, 0.5);
      add(kit.alt, at, at + w, up + 0.5, up);
    }
    // Lights and banners.
    if (len < 3) continue;
    const kind = pick(kit.deco);
    let fx = s.x0 + len * r(0.25, 0.75);
    if (busy && fx > busy[0] && fx < busy[1]) fx = busy[0] - 0.4;
    const ty = s.top;
    if (kind === 'torch') feat('torch', fx, ty + 1.3, 0.3, 0.5);
    else if (kind === 'banner') feat('banner', fx, ty + 2.6, 0.7, 1.4);
    else if (kind === 'window') feat('sign', fx, ty + SIGN_UP, 1.1, 2);
    else if (kind === 'bell') feat('bell', fx, ty + 3, 1, 1.1);
    else if (kind === 'pipe') feat('pipe', s.x0, ty + 2.8, len, 0.3);
  }
  solids.sort((p, q) => p.x0 - q.x0);
  features.sort((p, q) => p.x - q.x);
  return { x0, x1, solids, features, district: grammarOf(stage), seed: i };
}

/** Open air a clearing leaves over its deck (u): a heavy, the hero's biggest swing and a hop over a charge. */
export const CLEAR_HEAD = 4.4;
/** Features that stand in the way of a fight (or hang into it), and lights, which keep lighting it. */
const IN_THE_WAY = new Set<FeatureKind>(['hook', 'bell', 'pipe', 'banner']);
/** The part of `s` left of x (or right of it), slopes kept. */
function part(s: Solid, a: number, b: number, id: number): Solid {
  const out: Solid = { ...s, id, x0: a, x1: b, top: topAt(s, a) };
  if (s.topR !== undefined) out.topR = topAt(s, b);
  return out;
}
/** One room with [a, b] cleared at height y (see `RunLevel.clearing`). Pure: returns a new room. */
function clearRoom(c: LevelChunk, a: number, b: number, y: number, head: number, like?: Solid): { room: LevelChunk; deck: Solid } {
  const x0 = Math.max(a, c.x0),
    x1 = Math.min(b, c.x1);
  const rev = (c.rev ?? 0) + 1;
  let n = 0;
  const id = () => c.seed * 1000 + 900 + rev * 20 + n++;
  const solids: Solid[] = [];
  for (const s of c.solids) {
    const hi = Math.max(s.top, s.topR ?? s.top);
    if (s.x1 <= x0 || s.x0 >= x1 || ((hi < y - 0.6 || s.bottom >= y + head) && !s.main)) {
      solids.push(s);
      continue;
    }
    // (the route runs over the deck now: what is left of it below is scenery)
    if (hi < y - 0.6) solids.push({ ...part(s, Math.max(s.x0, x0), Math.min(s.x1, x1), id()), main: undefined });
    // (the left end keeps its id: the hero may be standing on it)
    if (x0 - s.x0 > 0.3) solids.push(part(s, s.x0, x0, s.id));
    // (and no sliver of a wall at the other: too thin to stand on)
    if (s.x1 - x1 > (hi > y + 0.8 ? 1.2 : 0.3)) solids.push(part(s, x1, s.x1, id()));
  }
  const deck: Solid = { id: id(), kind: like?.kind ?? 'floor', x0, x1, top: y, bottom: Math.min(like?.bottom ?? y - 40, y - 0.5), variant: like?.variant ?? 0, main: true };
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
      c = buildRoom(seed, i, stageOf(i));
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
  };
}
