// v8 towers (owner: Run): the road goes up. A tower is a stretch of the run folded into floors: he runs right along the
// first, climbs, runs back left along the next, climbs, runs right again and leaps off the roof to the street. Or the
// other way about: his cord hauls him onto the roof and he fights down through the floors and out of the door.
//
// Everything that plays him (choreo, foes, heavies, fodder) works in RUN space, where the floors lie end to end as one
// road with a tier step at each turn, so nothing there knows about towers. What is drawn is folded: VIEW space is the
// world as painted, and LOCAL space is the view as he sees it, with +x always the way he is running (on a floor that
// runs left the renderer mirrors the actors about the tower's middle, exactly as in a boss room, run/arena.ts).
// On his own floor run and local x differ by a constant, so his moves need no second set. Pure: no DOM, no clock.
import { CHUNK, TIER } from './tune';
import type { Feature, Level, LevelChunk, Solid, SolidKind, Tower, TowerClimb } from './types';

/** A floor's width, the height from floor to floor, and the road before and after the tower inside its rooms (u). */
export const FLOOR_W = 14,
  FLOOR_H = 2 * TIER;
const LEAD = (CHUNK - FLOOR_W) / 2;
/** A floor's slab, and the air under it (u). */
export const SLAB = 0.35;
/** The stairs' run and their landing at the wall (u), and the stairwell he leaps back over. */
export const STAIR = 4.9,
  LANDING = 0.8,
  WELL = 3.6;
/** The hatch a ladder comes up through (u): the ceiling is open over it. And the shaft he is hauled up, or the hole he
 *  drops down. */
export const HATCH = 1.7,
  SHAFT = 2.6;
/** What his cord catches: over the lip it hauls him past, and that far beyond it (u): on a roof's crane, and under the
 *  ceiling of a shaft. */
const CRANE = { up: 3.5, past: 1.3 },
  HOIST = { up: FLOOR_H - SLAB - 0.35, past: -0.35 };
/** The tower's bays (u across), and where a door stands in one (from the bay's left side): its middle, and its size. */
export const BAY = FLOOR_W / 5,
  DOOR = { at: 0.92, w: 1.12, h: 1.95 };
/** Ground (u) a floor keeps clear after a turn and before the next. */
const TURN_IN = 2.2,
  TURN_OUT = 1.6;

export type Fold = {
  /** He comes in over the roof and goes down through it. */
  down: boolean;
  /** Catwalks in the open air, not a building: no walls. */
  open: boolean;
  /** Its first room, and how many rooms of the run it takes (the view gives it one). */
  i: number;
  cells: number;
  /** Run x of its floors: [s0, s1), `w` each. */
  s0: number;
  s1: number;
  n: number;
  /** Run x minus view x on the road before it. */
  shift: number;
  /** Each floor's height, and the way on from it, as he runs them. */
  y: readonly number[];
  climb: readonly TowerClimb[];
  /** The road before and after it. */
  yL: number;
  yR: number;
  /** Each floor's doors (run x): the mob comes out of them. */
  doors: ReadonlyArray<readonly number[]>;
};
/** One floor of a tower as those on it see it: where it starts and ends (run x), its ground and its doors. */
export type Storey = { x0: number; x1: number; y: number; k: number; doors: readonly number[] };

/** Where a stretch of the run is drawn: view x = s - off, mirrored about `cx` when it runs left (`odd`). */
export type Section = { off: number; odd: boolean; cx: number; fold: Fold | null; k: number };

export function sectionAt(folds: readonly Fold[], s: number): Section {
  let shift = 0;
  for (const f of folds) {
    if (s < f.s0) break;
    if (s < f.s1) {
      const k = Math.min(f.n - 1, Math.floor((s - f.s0) / FLOOR_W));
      return { off: f.shift + k * FLOOR_W, odd: k % 2 === 1, cx: f.s0 - f.shift + FLOOR_W / 2, fold: f, k };
    }
    shift = f.shift + (f.n - 1) * FLOOR_W;
  }
  return { off: shift, odd: false, cx: 0, fold: null, k: 0 };
}
export const viewX = (q: Section, s: number) => (q.odd ? 2 * q.cx - (s - q.off) : s - q.off);
/** A point of the run as the hero on section `h` sees it: its local x, and -1 when it faces the other way there. */
export function localOf(folds: readonly Fold[], h: Section, s: number): { x: number; dir: 1 | -1 } {
  const q = sectionAt(folds, s);
  if (q.off === h.off) return { x: s - h.off, dir: 1 };
  const v = viewX(q, s);
  return { x: h.odd ? 2 * h.cx - v : v, dir: q.odd === h.odd ? 1 : -1 };
}

/** The flat ground of floor `k` a fight may be cut into: [run x0, x1]. */
export function floorSpan(f: Fold, k: number): [number, number] {
  const a = f.s0 + k * FLOOR_W;
  const from = k ? f.climb[k - 1] : f.down ? 'hook' : undefined,
    on = f.climb[k];
  return [
    a + (from === 'stairs' ? WELL + 0.6 : from === 'hook' ? 3.4 : from === 'drop' ? SHAFT + 0.4 : from ? TURN_IN : 0.8),
    a + FLOOR_W - (on === 'stairs' ? STAIR + LANDING + 0.6 : on === 'hook' || on === 'drop' ? SHAFT + 0.6 : TURN_OUT),
  ];
}

/** The floor at run x, or null on the road. */
export function storeyAt(folds: readonly Fold[], x: number): Storey | null {
  const { fold: f, k } = sectionAt(folds, x);
  if (!f) return null;
  const a = f.s0 + k * FLOOR_W;
  return { x0: a, x1: a + FLOOR_W, y: f.y[k], k, doors: f.doors[k] };
}
/** The door of a floor nearest `x`, among those past `min`. */
export function doorNear(q: Storey, x: number, min = -Infinity): number | null {
  let best: number | null = null;
  for (const d of q.doors) if (d >= min && (best === null || Math.abs(d - x) < Math.abs(best - x))) best = d;
  return best;
}
/** How long a door stands open for whoever came through it (s), and how far at `a` s: thrown open, then sliding shut. */
export const DOOR_S = 0.95;
export const doorOpen = (a: number) => Math.max(0, Math.min(1, a / 0.07, (DOOR_S - a) / 0.3));
/** An open door as drawn: its middle on the floor (view x), 0 shut .. 1 open. */
export type Door = { x: number; y: number; open: number };
/** Which bays (left to right, as painted) hold floor k's doors: clear of its way up and of the well it came up by. */
export function doorBays(k: number, n: number, up: TowerClimb | undefined): readonly number[] {
  if (k === n - 1) return [3]; // (the stairhead on the roof)
  if (up === 'drop') return [1, 3]; // (a hole over one end, a hole at the other)
  return k % 2 ? (up === 'stairs' ? [3, 2] : [3, 1]) : up === 'stairs' ? [1, 2] : [1, 3];
}

export type FoldKit = { main: SolidKind; thick: number; obstacle: SolidKind; district: string; ground: number };
export type FoldRooms = { fold: Fold; rooms: LevelChunk[]; ceilings: Solid[]; view(rooms: readonly LevelChunk[]): LevelChunk };

/** Build a tower of `n` floors (odd) from room `i`: the rooms of the run it takes, and how to draw them. */
export function buildFold(i: number, n: number, shift: number, yL: number, yR: number, kit: FoldKit, rng: () => number, how: { down?: boolean; open?: boolean } = {}): FoldRooms {
  const { down = false, open = false } = how;
  const r = (a: number, b: number) => a + (b - a) * rng();
  const x0 = i * CHUNK,
    s0 = x0 + LEAD,
    s1 = s0 + n * FLOOR_W,
    cells = (n + 1) / 2,
    end = x0 + cells * CHUNK;
  // (down: from the roof to the street's own height, so he runs straight out of the door)
  const y = Array.from({ length: n }, (_, k) => (down ? yR + (n - 1 - k) * FLOOR_H : yL + k * FLOOR_H));
  // (never the same way twice running, but for the holes: two stairwells would leave no floor between)
  const climb: TowerClimb[] = [];
  for (let k = 0; k < n - 1; k++) {
    // (and no flight of stairs across a catwalk's lift shafts)
    const ways: TowerClimb[] = down ? ['drop'] : (['stairs', 'ladder', 'hook'] as const).filter((q) => q !== climb[k - 1] && !(open && q === 'stairs'));
    climb.push(ways[Math.floor(rng() * ways.length)]);
  }
  // Painted from the ground up and left to right, met the way he runs: `up(k)` is where his k-th floor stands.
  const up = (k: number) => (down ? n - 1 - k : k);
  const ways = down ? [...climb].reverse() : climb;
  const bays = y.map((_, j) => doorBays(j, n, ways[j]));
  const doorsAt = bays.map((l) => l.map((b) => b * BAY + DOOR.at));
  const doors = y.map((_, k) => doorsAt[up(k)].map((d) => s0 + k * FLOOR_W + (k % 2 ? FLOOR_W - d : d)).sort((p, q) => p - q));
  const fold: Fold = { i, cells, s0, s1, n, shift, y, climb, yL, yR, doors, down, open };
  // ---- the run: floors end to end, cut at the room boundaries ----
  const rooms: LevelChunk[] = Array.from({ length: cells }, (_, k) => ({ x0: x0 + k * CHUNK, x1: x0 + (k + 1) * CHUNK, solids: [], features: [], district: kit.district, seed: i + k }));
  const add = (kind: SolidKind, a: number, b: number, top: number, bottom: number, variant: number, topR?: number) => {
    const at = (x: number) => (topR === undefined ? top : top + ((topR - top) * (x - a)) / (b - a));
    for (const c of rooms) {
      const u = Math.max(a, c.x0),
        v = Math.min(b, c.x1);
      if (v - u < 0.01) continue;
      const s: Solid = { id: c.seed * 1000 + c.solids.length, kind, x0: u, x1: v, top: at(u), bottom, variant };
      if (topR !== undefined) s.topR = at(v);
      c.solids.push(s);
    }
  };
  const road = kit.main === 'floor' ? 'roof' : kit.main;
  const v = () => Math.floor(rng() * 8);
  const looks = [v(), v()];
  add(road, x0, s0, yL, kit.ground, looks[0]);
  /** What his cord catches at run x `lip`, to be hauled onto the floor at `top` past it. */
  const hooks: Array<{ x: number; y: number }> = [];
  const hook = (lip: number, top: number, at: { up: number; past: number }, k: number) => {
    const c = rooms[Math.min(cells - 1, Math.floor((lip - 0.01 - x0) / CHUNK))];
    c.features.push({ id: c.seed * 1000 + 800 + k, kind: 'hook', x: lip + at.past, y: top + at.up, w: at.past, h: at.up, variant: 0 });
    hooks.push({ x: viewX(sectionAt([fold], lip + at.past), lip + at.past), y: top + at.up });
  };
  if (down) hook(s0, y[0], CRANE, 0);
  const ceilings: Solid[] = [];
  /** Crates and pipes on the floors, by id: the only solids a fight's clearing takes out of the picture. */
  const things: Array<{ k: number; s: Solid }> = [];
  for (let k = 0; k < n; k++) {
    const a = s0 + k * FLOOR_W,
      e = a + FLOOR_W;
    const on = climb[k] as TowerClimb | undefined,
      from = k ? climb[k - 1] : undefined;
    const base = down ? (k < n - 1 ? y[k + 1] - 1 : kit.ground) : k ? y[k - 1] - 1 : kit.ground;
    // (under a hole he lands on the floor below before he turns)
    const t0 = from === 'stairs' ? a + WELL : from === 'drop' ? a - SHAFT : a,
      t1 = on === 'stairs' ? e - STAIR - LANDING + 0.1 : on === 'drop' ? e - SHAFT : e;
    add('slab', t0, t1, y[k], base, k);
    if (on === 'hook') hook(e, y[k + 1], HOIST, k + 1);
    if (on === 'stairs') {
      const lip = e - LANDING + 0.1;
      add('stair', t1, lip, y[k], base, k, y[k + 1]);
      add('slab', lip, e + LANDING, y[k + 1], base, k);
      // (the stairwell, seen from the floor above: nothing to stand on but the stairs far below)
      add('slab', e + LANDING, e + WELL, y[k], base, k);
    }
    // The floor above is his ceiling, open where the way up comes through.
    if (down ? k > 0 : k < n - 1) {
      const id = i * 1000 + 900 + k,
        over = down ? y[k - 1] : y[k + 1];
      ceilings.push({ id, kind: 'slab', x0: down ? a + SHAFT : a, x1: e - (down ? 0 : on === 'stairs' ? WELL : on === 'hook' ? SHAFT : HATCH), top: over + 60, bottom: over - SLAB, variant: 0 });
    }
    // One thing in his way: a crate to vault or a pipe to slide under.
    const [f0, f1] = floorSpan(fold, k);
    const lo = Math.max(f0 + 1.6, a + 3.4),
      hi = f1 - 3.2;
    if (hi > lo && rng() < 0.75) {
      const x = r(lo, hi);
      const c = rooms[Math.floor((x - x0) / CHUNK)];
      const low = rng() < 0.6;
      const w = low ? r(0.8, 1.3) : r(1.4, 2.2),
        h = low ? r(0.5, 0.8) : 0,
        foot = low ? y[k] : y[k] + r(0.58, 0.66);
      if (x + w < c.x1 - 0.2) {
        const s: Solid = { id: c.seed * 1000 + 700 + k, kind: low ? kit.obstacle : 'bridge', x0: x, x1: x + w, top: low ? y[k] + h : foot + 0.38, bottom: foot, variant: low ? v() : 7 };
        c.solids.push(s);
        things.push({ k, s });
      }
    }
  }
  // Off the roof: the street, and a balcony on the way when it is far below.
  if (!down && y[n - 1] - yR > 9) add('ledge', s1 + 1.4, s1 + 4.8, (y[n - 1] + yR) / 2, (y[n - 1] + yR) / 2 - 0.5, 3);
  add(road, s1, end, yR, kit.ground, looks[1]);
  for (const c of rooms) c.solids.sort((p, q) => p.x0 - q.x0);

  // ---- the view: one room, the floors stacked ----
  const X0 = s0 - shift,
    X1 = X0 + FLOOR_W;
  const fold_ = (k: number, a: number, b: number): [number, number] => {
    const at = s0 + k * FLOOR_W;
    return k % 2 ? [X1 - (b - at), X1 - (a - at)] : [X0 + a - at, X0 + b - at];
  };
  const spec: Tower = {
    x0: X0,
    x1: X1,
    y: [...y].sort((p, q) => p - q),
    climb: ways,
    // (the end he runs to on his way through it)
    side: ways.map((_, j) => (up(down ? j + 1 : j) % 2 ? -1 : 1)),
    h: FLOOR_H,
    slab: SLAB,
    yL,
    yR,
    bays,
    doors: doorsAt.map((l) => l.map((d) => X0 + d)),
    hooks,
    down,
    open,
    seed: i,
  };
  return {
    fold,
    rooms,
    ceilings,
    view(now) {
      const solids: Solid[] = [];
      let id = i * 1000 + 500;
      const put = (kind: SolidKind, a: number, b: number, top: number, bottom: number, variant: number) => solids.push({ id: id++, kind, x0: a, x1: b, top, bottom, variant });
      put(road, x0 - shift, X0, yL, kit.ground, looks[0]);
      put('floor', X0, X1, spec.y[0], kit.ground, 1);
      for (let j = 1; j < n; j++) {
        const way = spec.climb[j - 1],
          open = way === 'stairs' ? WELL : way === 'drop' ? SHAFT : 0,
          right = spec.side[j - 1] > 0;
        put('slab', right ? X0 : X0 + open, right ? X1 - open : X1, spec.y[j], spec.y[j] - SLAB, j);
      }
      const last = rooms[cells - 1].solids;
      for (const q of last) if (q.kind === 'ledge') put('ledge', q.x0 - shift - (n - 1) * FLOOR_W, q.x1 - shift - (n - 1) * FLOOR_W, q.top, q.bottom, q.variant);
      put(road, X1, X1 + LEAD, yR, kit.ground, looks[1]);
      for (const { k, s } of things) {
        // (a fight cut it out of the way)
        if (!now.some((c) => c.solids.some((q) => q.id === s.id && Math.abs(q.x1 - q.x0 - (s.x1 - s.x0)) < 0.01))) continue;
        const [a, b] = fold_(k, s.x0, s.x1);
        solids.push({ ...s, x0: a, x1: b });
      }
      solids.sort((p, q) => p.x0 - q.x0);
      const features: Feature[] = [];
      const flights = climb.flatMap((c, k): Solid[] => {
        if (c !== 'stairs') return [];
        const e = s0 + (k + 1) * FLOOR_W;
        const [a, b] = fold_(k, e - STAIR - LANDING, e - LANDING);
        const up = [y[k], y[k + 1]] as const;
        return [{ id: id++, kind: 'stair', x0: a, x1: b, top: k % 2 ? up[1] : up[0], topR: k % 2 ? up[0] : up[1], bottom: y[k] - 0.1, variant: k }];
      });
      return { x0: x0 - shift, x1: x0 - shift + CHUNK, solids, features, district: kit.district, seed: i, rev: now.reduce((m, c) => m + (c.rev ?? 0), 0), tower: spec, ...(flights.length ? { flights } : {}) };
    },
  };
}

/** A room moved `off` along x (cached per room, so the painter's bakes keep). */
const moved = new Map<number, WeakMap<LevelChunk, LevelChunk>>();
export function shiftRoom(c: LevelChunk, off: number): LevelChunk {
  if (!off) return c;
  let m = moved.get(off);
  if (!m) moved.set(off, (m = new WeakMap()));
  let out = m.get(c);
  if (!out) {
    out = {
      ...c,
      x0: c.x0 - off,
      x1: c.x1 - off,
      solids: c.solids.map((s) => ({ ...s, x0: s.x0 - off, x1: s.x1 - off })),
      features: c.features.map((f) => ({ ...f, x: f.x - off })),
      ...(c.clear ? { clear: c.clear.map(([a, b]) => [a - off, b - off] as const) } : {}),
    };
    m.set(c, out);
  }
  return out;
}
/** The run as the bodies on one section see it (their local space): the level moved by its offset. */
export function localLevel(level: Level, off: number): Level {
  if (!off) return level;
  return { span: (a, b) => level.span(a + off, b + off).map((c) => shiftRoom(c, off)), groundAt: (x) => level.groundAt(x + off) };
}

/** The level as painted, seen from a floor that runs left (reflected about `cx`) or not (null), with the towers' stairs
 *  in it: what falls and lies on every floor (`localLevel` has only the run under his own feet). */
export function stageLevel(view: Level, cx: number | null): Level {
  const see = (c: LevelChunk) => {
    let m = turned.get(cx);
    if (!m) turned.set(cx, (m = new WeakMap()));
    let out = m.get(c);
    if (!out) {
      const all = c.flights ? [...c.solids, ...c.flights] : c.solids;
      if (cx === null) out = c.flights ? { ...c, solids: all } : c;
      else out = { ...c, x0: 2 * cx - c.x1, x1: 2 * cx - c.x0, solids: all.map((s) => ({ ...s, x0: 2 * cx - s.x1, x1: 2 * cx - s.x0, ...(s.topR !== undefined ? { top: s.topR, topR: s.top } : {}) })) };
      m.set(c, out);
    }
    return out;
  };
  if (cx === null) return { span: (a, b) => view.span(a, b).map(see), groundAt: (x) => view.groundAt(x) };
  return { span: (a, b) => view.span(2 * cx - b, 2 * cx - a).map(see).reverse(), groundAt: (x) => view.groundAt(2 * cx - x) };
}
const turned = new Map<number | null, WeakMap<LevelChunk, LevelChunk>>();

/** Where a flat deck `len` u long can be cut into the run at or after `want`: on open road past the edge of the view
 *  (`right`, view x), or `floors` u long on one floor of a tower. Never across a turn, never on the way up. */
export function seat(folds: readonly Fold[], want: number, len: number, o: { right: number; floors?: number }): number {
  let x = want;
  for (let guard = 0; guard < 16; guard++) {
    const q = sectionAt(folds, x);
    if (q.fold) {
      const f = q.fold;
      if (o.floors) {
        const [a, b] = floorSpan(f, q.k);
        x = Math.max(x, a);
        if (x + o.floors <= b) return x;
        if (q.k + 1 < f.n) {
          x = f.s0 + (q.k + 1) * FLOOR_W;
          continue;
        }
      }
      x = f.s1 + LEAD; // (past where he lands off the roof)
      continue;
    }
    x = Math.max(x, o.right + q.off);
    const next = folds.find((f) => f.s1 > x);
    if (!next || x + len < next.s0 - 1) return x;
    x = o.floors ? next.s0 : next.s1 + LEAD;
  }
  return x;
}
/** x moved off a turn (`m` u clear of it): what stands across the road stands on one floor. */
export function offTurn(folds: readonly Fold[], x: number, m = 2.4): number {
  const { fold: f, k } = sectionAt(folds, x);
  if (!f) return x;
  const [a, b] = floorSpan(f, k);
  return Math.max(a + m / 2, Math.min(b - m / 2, x));
}
/** The camera's hold on a tower: 0 on the road, 1 with him inside it; and the middle it holds (view x). */
export function hallAt(folds: readonly Fold[], x: number): { cx: number; k: number } | null {
  for (const f of folds) {
    // (hauled onto a roof he brings the shot with him: it never leaves him on the street)
    const from = f.s0 - (f.down ? 0.5 : IN);
    if (x > f.s1 || x < from) continue;
    const k = Math.min((x - from) / (IN + 1), (f.s1 - x) / IN, 1);
    return { cx: f.s0 - f.shift + FLOOR_W / 2, k: k * k * (3 - 2 * k) };
  }
  return null;
}
/** The shot settles on a tower over this far (u) before it, and lets go over as much before its edge. */
const IN = 5;
