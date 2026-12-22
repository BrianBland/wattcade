import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { CamView } from '../render/run/camera';
import { createDirector, type DirFrame } from '../render/run/director';
import { cordLine } from '../render/run/grapple';
import { createLevel } from '../render/run/level';
import { BAY, DOOR, doorBays, doorOpen, FLOOR_H, FLOOR_W, floorSpan, LANDING, localOf, seat, sectionAt, SHAFT, STAIR, stageLevel, storeyAt, viewX, WELL } from '../render/run/tower';
import { CHUNK } from '../render/run/tune';

const WIDE: CamView = { w: 1180, h: 820, top: 54.5, bottom: 820, foot: 708.7, px: 2 };

/** A level with a few towers in it. */
function town(seed: number, theme: 'market' | 'kennel' | 'choir' = 'market') {
  const level = createLevel(seed, [{ index: 0, theme }]);
  level.span(0, CHUNK);
  level.towers = true;
  level.span(0, 14 * CHUNK);
  return level;
}

describe('RIPCORD towers: the run folded into floors', () => {
  it('lays the floors of a tower end to end in the run, and stacks them in the view', () => {
    let n = 0,
      down = 0;
    for (const seed of [1, 2, 3, 4]) {
      const level = town(seed);
      expect(level.folds.length).toBeGreaterThan(2);
      for (const f of level.folds) {
        n++;
        if (f.down) down++;
        expect(f.s1 - f.s0).toBe(f.n * FLOOR_W);
        for (let k = 0; k < f.n; k++) {
          const a = f.s0 + k * FLOOR_W;
          // every floor is over the same ground, a storey higher (or lower: some he fights down), every other one runs left
          const q = sectionAt(level.folds, a + 1);
          expect(q).toMatchObject({ k, odd: k % 2 === 1 });
          expect(viewX(q, a + 1)).toBeCloseTo(f.s0 - f.shift + (k % 2 ? FLOOR_W - 1 : 1), 6);
          expect(f.y[k] - f.y[0]).toBeCloseTo((f.down ? -k : k) * FLOOR_H, 6);
          // he has flat ground all along the stretch a fight may be cut into (over it only a crate)
          const [g0, g1] = floorSpan(f, k);
          expect(g1 - g0).toBeGreaterThan(4.7);
          for (let x = g0; x <= g1; x += 0.25) expect(level.groundAt(x)).toBeGreaterThanOrEqual(f.y[k] - 1e-6);
        }
        const [room] = level.view.span(f.s0 - f.shift + 1, f.s0 - f.shift + 1);
        // painted from the ground up, whichever way he meets it; a down one lets him out at the street's own height
        expect(room.tower?.y).toEqual([...f.y].sort((a, b) => a - b));
        expect(f.down ? f.y[f.n - 1] : f.y[0]).toBeCloseTo(f.down ? f.yR : f.yL, 6);
        expect(room.x1 - room.x0).toBe(CHUNK);
      }
    }
    expect(n).toBeGreaterThan(10);
    expect(down).toBeGreaterThan(2);
    expect(n - down).toBeGreaterThan(2);
  });

  it('never tears the view: the painted road runs on unbroken over every turn', () => {
    const { folds } = town(3);
    const end = folds[folds.length - 1].s1 + 20;
    let was = viewX(sectionAt(folds, 0), 0);
    for (let s = 0.05; s < end; s += 0.05) {
      const x = viewX(sectionAt(folds, s), s);
      expect(Math.abs(x - was), `at run ${s.toFixed(2)}`).toBeLessThan(0.11);
      was = x;
    }
  });

  it('shows him everything the way he runs: his own floor unmoved, the next one coming back at him', () => {
    const { folds } = town(3);
    const f = folds[0],
      h = sectionAt(folds, f.s0 + 3);
    expect(localOf(folds, h, f.s0 + 5)).toEqual({ x: f.s0 + 5 - f.shift, dir: 1 });
    const up = localOf(folds, h, f.s0 + FLOOR_W + 2);
    expect(up.dir).toBe(-1);
    expect(up.x).toBeCloseTo(f.s0 - f.shift + FLOOR_W - 2, 6);
    // from the floor above, the one below faces the other way too
    const h1 = sectionAt(folds, f.s0 + FLOOR_W + 3);
    expect(localOf(folds, h1, f.s0 + 2).dir).toBe(-1);
  });

  it('keeps its doors clear of the stairs, the shafts and the holes in the floors', () => {
    const ways = ['ladder', 'stairs', 'hook'] as const;
    for (const up of ways)
      for (const from of ways)
        for (const k of [0, 1]) {
          if (up === from) continue; // (never built)
          for (const b of doorBays(k, 3, up)) {
            const v = b * BAY + DOOR.at,
              s = k % 2 ? FLOOR_W - v : v;
            if (up === 'stairs') expect(s + DOOR.w / 2).toBeLessThan(FLOOR_W - STAIR - LANDING + 0.1);
            if (k && from === 'stairs') expect(s - DOOR.w / 2).toBeGreaterThan(WELL);
          }
        }
    for (const seed of [1, 2, 3, 4, 5])
      for (const f of town(seed).folds) {
        if (f.down) expect(new Set(f.climb)).toEqual(new Set(['drop']));
        else f.climb.forEach((c, k) => expect(c, 'the same way up twice running').not.toBe(f.climb[k - 1]));
        if (f.open) expect(f.climb).not.toContain('stairs');
        if (f.down) for (let k = 0; k < f.n - 1; k++) for (const d of f.doors[k]) expect(d + DOOR.w / 2).toBeLessThan(f.s0 + (k + 1) * FLOOR_W - SHAFT);
      }
  });

  it('hangs a hook wherever his cord hauls him: over the lip he goes up to, in the run and in the picture', () => {
    let roofs = 0,
      shafts = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const level = town(seed);
      const hooks = level.span(0, 14 * CHUNK).flatMap((c) => c.features.filter((q) => q.kind === 'hook' && q.variant === 0));
      for (const f of level.folds) {
        const lips = [...(f.down ? [{ x: f.s0, y: f.y[0] }] : []), ...f.climb.flatMap((c, k) => (c === 'hook' ? [{ x: f.s0 + (k + 1) * FLOOR_W, y: f.y[k + 1] }] : []))];
        const [room] = level.view.span(f.s0 - f.shift + 1, f.s0 - f.shift + 1);
        expect(room.tower!.hooks).toHaveLength(lips.length);
        lips.forEach((p, j) => {
          const h = hooks.find((q) => Math.abs(q.x - q.w - p.x) < 1e-6)!;
          expect(h, `a hook at ${p.x.toFixed(1)}`).toBeTruthy();
          expect(h.y).toBeGreaterThan(p.y + 1.5);
          expect(room.tower!.hooks[j].x).toBeCloseTo(viewX(sectionAt([f], h.x), h.x), 6);
          expect(room.tower!.hooks[j].y).toBeCloseTo(h.y, 6);
          if (f.down) roofs++;
          else shafts++;
        });
      }
    }
    expect(roofs).toBeGreaterThan(3);
    expect(shafts).toBeGreaterThan(2);
  });

  it('coils his cord as it flies and pulls it dead straight when it holds', () => {
    const off = (k: number) => Math.max(...cordLine(0, 0, 300, -400, k, 60, 1.3, 24).map(([x, y]) => Math.abs(x * 400 + y * 300) / 500));
    expect(off(1)).toBeLessThan(1e-6);
    expect(off(0.3)).toBeGreaterThan(5);
    const p = cordLine(10, 20, 300, -400, 0.5, 60, 1.3, 24);
    expect(p[0]).toEqual([10, 20]);
    expect(p[24][0]).toBeCloseTo(300, 6);
    expect(p[24][1]).toBeCloseTo(-400, 6);
  });

  it('opens a door at once and has it shut within the second', () => {
    expect(doorOpen(0.08)).toBe(1);
    expect(doorOpen(0.5)).toBe(1);
    expect(doorOpen(1)).toBe(0);
  });

  it('cuts a fight into one floor or into open road, never across a turn', () => {
    const { folds } = town(3);
    for (let want = 0; want < folds[folds.length - 1].s1; want += 1.7) {
      const x = seat(folds, want, 7.8, { right: 0, floors: 4.7 });
      const q = storeyAt(folds, x);
      if (q) expect(x + 4.7).toBeLessThanOrEqual(q.x1);
      else for (const f of folds) expect(x + 7.8 <= f.s0 || x >= f.s1).toBe(true);
      const road = seat(folds, want, 26, { right: 0 });
      expect(storeyAt(folds, road)).toBeNull();
      for (const f of folds) expect(road + 26 <= f.s0 || road >= f.s1).toBe(true);
    }
  });

  it('lays the dead on every floor of the picture, seen from either side, the stairs included', () => {
    const [level, f] = [1, 2, 3, 4, 5].flatMap((seed) => {
      const l = town(seed);
      return l.folds.filter((q) => q.climb[0] === 'stairs').map((q) => [l, q] as const);
    })[0];
    const X0 = f.s0 - f.shift,
      cx = X0 + FLOOR_W / 2;
    const at = (cx_: number | null, x: number) => stageLevel(level.view, cx_).span(x, x).flatMap((c) => c.solids).filter((s) => x >= s.x0 && x <= s.x1);
    for (const x of [X0 + 5.5, X0 + 7]) {
      const tops = (l: ReturnType<typeof at>) => l.map((s) => s.top).sort((a, b) => a - b);
      expect(tops(at(cx, 2 * cx - x))).toEqual(tops(at(null, x)));
      for (const y of f.y) expect(tops(at(null, x)).some((t) => Math.abs(t - y) < 1e-6)).toBe(true);
    }
    const on = at(null, X0 + 11).find((s) => s.kind === 'stair')!;
    expect(on.topR! - on.top).toBeCloseTo(FLOOR_H, 6);
    expect(at(cx, 2 * cx - (X0 + 11)).find((s) => s.kind === 'stair')!.top).toBeCloseTo(on.topR!, 6);
  });
});

type Seen = { x: number; y: number; dead: boolean; door: boolean; inView: boolean };
/** Ride [from, to] s with every tick drawn: his place, the shot and the mob as painted. */
function ride(o: { seed: number; from?: number; to: number; v8?: boolean }) {
  const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: o.seed, simOpts: { minutes: 32, v8: o.v8 ?? true, ...(o.v8 === false ? {} : { autopilot: 'boost' }) } });
  const d = createDirector();
  s.step((o.from ?? 0) * 30);
  const shots: Array<{ t: number; f: DirFrame; hero: { x: number; y: number }; cam: number; run: number; foes: Map<number, Seen>; st: State }> = [];
  for (let k = 0; k < (o.to - (o.from ?? 0)) * 30; k++) {
    s.step(1);
    const st = s.sim.snapshot() as State;
    const f = d.frame(st as never, st.t, { dt: 1 / 30, motion: 1, view: WIDE });
    const m = (x: number) => (f.turn?.flip ? 2 * f.turn.cx - x : x);
    const cam = m(f.camera.x),
      half = WIDE.w / 2 / f.camera.zoom;
    const foes = new Map<number, Seen>();
    for (const q of f.foes)
      foes.set(q.id, { x: m(q.x), y: q.y, dead: q.reaction === 'dead', door: !!q.door && st.t - q.door.at < 0.1, inView: Math.abs(m(q.x) - cam) < half - 0.6 && q.y > f.camera.y - 5 && q.y < f.camera.y + 4 });
    shots.push({ t: st.t, f, hero: { x: m(f.hero.x), y: f.hero.y }, cam, run: d.choreo.pose().x, foes, st: { ...st } });
  }
  return { shots, folds: d.level.folds };
}

describe('RIPCORD towers: a ride through them', () => {
  const { shots, folds } = ride({ seed: 3, to: 470 });
  const inside = shots.filter((s) => s.f.turn && !s.f.room);

  it('spends a good share of the way in them, by every way up and down', () => {
    expect(inside.length / shots.length).toBeGreaterThan(0.15);
    expect(inside.length / shots.length).toBeLessThan(0.45);
    expect(inside.some((s) => s.f.turn!.flip)).toBe(true);
    const climbs = new Set(folds.flatMap((f) => f.climb));
    expect(climbs).toEqual(new Set(['ladder', 'stairs', 'hook', 'drop']));
    expect(folds.some((f) => f.open)).toBe(true);
    expect(folds.some((f) => !f.open)).toBe(true);
    // through a tower in some seconds, never stuck in one
    let from = 0;
    for (let i = 1; i < shots.length; i++) {
      const a = !!shots[i - 1].f.turn,
        b = !!shots[i].f.turn;
      if (b && !a) from = shots[i].t;
      if (a && !b && from) expect(shots[i].t - from, `the tower at ${from.toFixed(0)} s`).toBeLessThan(15);
    }
  });

  it('turns him round without a jump of his body or of the shot', () => {
    let turns = 0;
    for (let i = 1; i < shots.length; i++) {
      const [a, b] = [shots[i - 1], shots[i]];
      if (a.f.room || b.f.room || a.f.death || b.f.death || !(a.f.turn || b.f.turn)) continue;
      if (!!a.f.turn?.flip !== !!b.f.turn?.flip) turns++;
      expect(Math.abs(b.hero.x - a.hero.x), `hero at ${b.t.toFixed(1)}`).toBeLessThan(1.25);
      expect(Math.abs(b.cam - a.cam), `shot at ${b.t.toFixed(1)}`).toBeLessThan(1.2);
    }
    expect(turns).toBeGreaterThan(20);
  });

  it('brings the mob in by the doors: nobody appears on a floor in view', () => {
    let doors = 0,
      popped = 0;
    for (let i = 1; i < shots.length; i++) {
      const [a, b] = [shots[i - 1], shots[i]];
      if (!b.f.turn || b.f.room || a.f.room) continue;
      if (b.f.doors?.length) doors++;
      for (const [id, q] of b.foes) if (!a.foes.has(id) && q.inView && !q.dead && !q.door) popped++;
    }
    expect(doors).toBeGreaterThan(200);
    // (a flyer may still come down out of the open sky over a roof)
    expect(popped).toBeLessThan(3);
  });

  it('swings on his cord and is hauled up by it, and never leaves it for the ground below', () => {
    let hauls = 0,
      swings = 0;
    for (let i = 1; i < shots.length; i++) {
      const [a, b] = [shots[i - 1], shots[i]];
      const c = b.f.hero.cord;
      if (!c) continue;
      expect(c.k).toBeGreaterThanOrEqual(0);
      expect(c.k).toBeLessThanOrEqual(1);
      // (taut it holds him from above, within the throw of a cord)
      if (c.k >= 1) {
        expect(c.y, `the hook at ${b.t.toFixed(1)}`).toBeGreaterThan(b.f.hero.y);
        expect(Math.hypot(c.x - b.f.hero.x, c.y - b.f.hero.y)).toBeLessThan(16);
      }
      if (c.k >= 1 && !((a.f.hero.cord?.k ?? 0) >= 1)) {
        const from = b.f.hero.y;
        let end = i;
        while (end + 1 < shots.length && (shots[end + 1].f.hero.cord?.k ?? 0) >= 1) end++;
        const rise = shots[end].f.hero.y - from;
        if (rise > 4) hauls++;
        else swings++;
      }
    }
    expect(hauls).toBeGreaterThan(3);
    expect(swings).toBeGreaterThan(1);
  });

  it('puts none up with a boss or a district gate at hand', () => {
    for (const s of inside) {
      expect(s.st.stage.boss ?? null, `a boss at ${s.t.toFixed(1)}`).toBeNull();
    }
    const [kennelmaster] = shots.filter((s) => (s.st.stage as { nextBoss?: string }).nextBoss);
    expect(kennelmaster).toBeTruthy();
  });

  it('leaves a ride without the new rules on the ground', () => {
    const old = ride({ seed: 3, to: 90, v8: false });
    expect(old.folds).toHaveLength(0);
    expect(old.shots.every((s) => !s.f.turn && !s.f.ground && !s.f.doors && !s.f.hero.cord)).toBe(true);
  });
});
