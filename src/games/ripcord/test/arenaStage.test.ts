import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { ArenaView } from '../sim/arena';
import type { State } from '../sim/game';
import { bigBox, bossScale, LEAP_S, roomView, roomW } from '../render/run/arena';
import { DOOR, runway } from '../render/run/arenaDraw';
import { baseU, deckOf, framingOf, type CamView } from '../render/run/camera';
import { createDirector, type DirFrame } from '../render/run/director';
import { createDuel, exchange } from '../render/run/duel';
import { DODGE, dangerOf, houndsOf, slamView, type Attack, type AttackKind } from '../render/run/slam';
import { segsOf } from '../render/run/ward';
import foeArt from '../render/rig/art/foes/manifest.json';
import { blowMove, stanceAt } from '../render/rig/bossMoves';

/** The lean v8 HUD's band on a landscape iPad (render/v8Hud.ts), and a portrait one. */
const WIDE: CamView = { w: 1180, h: 820, top: 54.5, bottom: 820, foot: 708.7, px: 2 };
const TALL: CamView = { w: 820, h: 1180, top: 54.5, bottom: 1180, foot: 1030, px: 2 };

type Shot = { t: number; f: DirFrame; arena: ArenaView | null; boss: string | null; heroX: number; bossX: number | null };
/** World x → CSS px as the renderer puts it there: mirrored about the room (or the tower) when he runs left in it. */
const screen = (f: DirFrame, x: number, v: CamView) => v.w / 2 + (f.turn?.flip ? -1 : 1) * (x - f.camera.x) * f.camera.zoom * f.pull;

/** Draw every sim tick from `from` to `to` (s), the director warmed up on the road before it. */
function ride(o: { from: number; to: number; autopilot?: string; v8?: boolean; view?: CamView; minutes?: number; seed?: number }): Shot[] {
  const s = createGameSession({
    game,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script: 'follow-cue' },
    seed: o.seed ?? 3,
    simOpts: { minutes: o.minutes ?? 32, v8: o.v8 ?? true, ...(o.autopilot ? { autopilot: o.autopilot } : {}) },
  });
  const d = createDirector();
  const v = o.view ?? WIDE;
  s.step(o.from * 30);
  const shots: Shot[] = [];
  for (let k = 0; k < (o.to - o.from) * 30; k++) {
    s.step(1);
    const x = s.sim.snapshot() as State & { v8?: { arena?: ArenaView | null } };
    const f = d.frame(x, x.t, { dt: 1 / 30, motion: 1, view: v });
    shots.push({ t: x.t, f, arena: x.v8?.arena ? structuredClone(x.v8.arena) : null, boss: x.stage.boss ?? null, heroX: screen(f, f.hero.x, v), bossX: f.boss ? screen(f, f.boss.x, v) : null });
  }
  return shots;
}
/** He is in it: its near door has shut (or is shutting) behind him and he has not run out of the far one. */
const inRoom = (s: Shot) => !!s.f.room && s.f.room.doors[0] > 0 && s.f.hero.x < s.f.room.x1;
const lastIn = (l: Shot[]) => l.length - 1 - [...l].reverse().findIndex(inRoom);
const fighting = (s: Shot) => inRoom(s) && s.f.room!.phase !== 'done';

/** Seed 3's first elite stretch, read by the elite checks and the way out. */
const elite = ride({ from: 470, to: 552, autopilot: 'boost' });

describe('RIPCORD boss room: an elite', () => {
  const shots = elite;
  const fight = shots.filter(inRoom);

  it('shuts him in a room for the stage, and lets him run on when the elite is down', () => {
    expect(fight.length).toBeGreaterThan(45 * 30);
    expect(fight[0].t).toBeLessThan(486);
    // one room, one stretch: it is never staged again on the way out
    expect(new Set(fight.map((s) => s.f.room!.x0)).size).toBe(1);
    const first = shots.findIndex(inRoom),
      last = lastIn(shots);
    expect(last - first + 1).toBe(fight.length);
    const after = shots.slice(last + 1);
    expect(after.length).toBeGreaterThan(5 * 30);
    expect(after.at(-1)!.f.hero.x).toBeGreaterThan(fight[0].f.room!.x1 + 10);
  });

  it('keeps his feet and every body in it between the doors, on the deck', () => {
    for (const { t, f } of fight) {
      const r = f.room!;
      expect(f.hero.x, `hero at ${t.toFixed(1)}`).toBeGreaterThan(r.x0);
      expect(f.hero.x, `hero at ${t.toFixed(1)}`).toBeLessThan(r.x1);
      expect(f.hero.y).toBeGreaterThan(r.y - 0.01);
      if (Math.min(...r.doors) < 1) continue;
      for (const q of f.foes)
        if (q.reaction !== 'dead' && q.x > r.x0 - 2 && q.x < r.x1 + 2) {
          expect(q.x, `${q.kind} ${q.id} at ${t.toFixed(1)}`).toBeGreaterThanOrEqual(r.x0);
          expect(q.x, `${q.kind} ${q.id} at ${t.toFixed(1)}`).toBeLessThanOrEqual(r.x1);
          expect(q.y, `${q.kind} ${q.id} at ${t.toFixed(1)}`).toBeGreaterThan(r.y - 0.05);
        }
    }
  });

  it('leaves him alone with it: what stood there goes under it as it lands, and only its own hounds come in', () => {
    const landed = fight.findIndex((s) => s.f.room!.land < 1);
    expect(landed).toBeGreaterThan(0);
    const mob = (s: Shot) => s.f.foes.filter((q) => q.id > 0 && q.reaction !== 'dead').length;
    expect(Math.max(...shots.slice(0, landed).map(mob))).toBeGreaterThan(0);
    for (const s of fight.slice(landed + 2)) expect(mob(s), `at ${s.t.toFixed(1)}`).toBe(0);
    // and nobody turns up out of nowhere as he runs on
    const after = shots.slice(lastIn(shots) + 1);
    const seen = new Set<number>();
    for (const s of after)
      for (const q of s.f.foes) {
        if (q.id <= 0 || seen.has(q.id)) continue;
        seen.add(q.id);
        expect(Math.abs(screen(s.f, q.x, WIDE) - s.heroX), `${q.kind} ${q.id} at ${s.t.toFixed(1)}`).toBeGreaterThan(200);
      }
  });

  it('answers its blows: he is clear of the ground it takes, or off it, as each one lands', () => {
    const at = fight.filter((s) => s.f.slam && s.f.slam.s >= 0 && s.f.slam.s < 1 / 30 + 1e-6);
    expect(at.length).toBeGreaterThan(4);
    for (const { t, f } of at) {
      const v = f.slam!,
        up = f.hero.y - f.room!.y;
      const under = dangerOf(v).some(([a, b]) => f.hero.x > a && f.hero.x < b);
      if (DODGE[v.kind] === 'hop') expect(up, `${v.kind} at ${t.toFixed(2)}`).toBeGreaterThan(0.8);
      else expect(!under || f.hero.move === 'roll', `${v.kind} at ${t.toFixed(2)}`).toBe(true);
    }
  });

  it('drives the boss to the lit door as the race goes', () => {
    // sampled where it is on its feet and racing: further along the race is nearer the door it is driven to
    const race = fight.filter((s) => (s.arena?.phase === 'assault' || s.arena?.phase === 'counter') && fighting(s) && s.f.room!.to === s.arena.dir && s.f.boss && s.f.boss.y < s.f.room!.y + 0.01 && s.f.room!.land > 1);
    expect(race.length).toBeGreaterThan(20 * 30);
    const across = (s: Shot) => (s.f.boss!.x - s.f.room!.x0) / (s.f.room!.x1 - s.f.room!.x0);
    const low = race.filter((s) => s.arena!.progress < 0.3),
      high = race.filter((s) => s.arena!.progress > 0.7);
    const mean = (l: Shot[]) => l.reduce((a, s) => a + across(s), 0) / Math.max(1, l.length);
    expect(low.length).toBeGreaterThan(30);
    expect(high.length).toBeGreaterThan(30);
    expect(mean(high) - mean(low)).toBeGreaterThan(0.2);
    // (and it faces the plate's way nearly all the time: only a leap or a Rite holds the turn up)
    const racing = fight.filter((s) => s.arena?.phase === 'assault');
    expect(racing.filter((s) => s.f.room!.to === s.arena!.dir).length / racing.length).toBeGreaterThan(0.9);
  });

  it('slams it down on a broken plate, and turns the room without a jump on screen', () => {
    const broke = fight.filter((s) => s.arena?.phase === 'expose');
    expect(broke.length).toBeGreaterThan(3 * 30);
    expect(Math.max(...broke.map((s) => s.f.boss?.down ?? 0))).toBeGreaterThan(0.9);
    const flips = fight.slice(1).filter((s, i) => s.f.room!.flip !== fight[i].f.room!.flip);
    expect(flips.length).toBeGreaterThan(1);
    for (let i = 1; i < fight.length; i++) {
      const a = fight[i - 1],
        b = fight[i];
      if (a.f.room!.flip === b.f.room!.flip) continue;
      // a leap crosses the room in LEAP_S; a jump would be the whole room in one frame
      const most = ((b.f.room!.x1 - b.f.room!.x0) * b.f.camera.zoom) / (LEAP_S * 30);
      expect(Math.abs(b.heroX - a.heroX), `hero at ${b.t.toFixed(2)}`).toBeLessThan(most * 2.5);
      // (at the way out the dead boss is gone)
      if (b.f.boss) expect(Math.abs(b.bossX! - a.bossX!), `boss at ${b.t.toFixed(2)}`).toBeLessThan(most * 2.5);
    }
  });

  it('holds the whole room in the shot, and leaves the city where it was', () => {
    const settled = fight.filter((s) => fighting(s) && s.f.pull === 1 && s.t > fight[0].t + 3);
    expect(settled.length).toBeGreaterThan(30 * 30);
    for (const s of settled) {
      const r = s.f.room!;
      expect(screen(s.f, r.x0, WIDE)).toBeGreaterThan(-DOOR.w * s.f.camera.zoom);
      expect(screen(s.f, r.x0, WIDE)).toBeLessThan(WIDE.w + DOOR.w * s.f.camera.zoom);
    }
    // the shot widens; the backdrop's framing never changes with it
    const road = shots[0].f;
    expect(settled[0].f.camera.zoom).toBeLessThan(road.camera.zoom);
    for (const s of shots) expect(s.f.framing).toEqual(road.framing);
    // the change of zoom is eased by the blit, from the road's size on screen
    const wide = shots.findIndex((s) => s.f.pull !== 1);
    expect(wide).toBeGreaterThan(0);
    const size = (s: Shot) => s.f.camera.zoom * s.f.pull;
    expect(Math.abs(size(shots[wide]) / size(shots[wide - 1]) - 1)).toBeLessThan(0.05);
  });
});

describe('RIPCORD boss room: the way out', () => {
  it('never shows the dead elite on the road again, and picks him up without a whip of the camera', () => {
    for (const seed of [3, 11]) {
      const shots = seed === 3 ? elite : ride({ from: 500, to: 552, autopilot: 'boost', seed });
      const out = shots.findIndex((s, i) => i > 0 && inRoom(shots[i - 1]) && !fighting(s) && !s.f.boss && s.boss);
      if (seed === 3) expect(out).toBeGreaterThan(0);
      for (let i = Math.max(1, out); i < shots.length; i++) {
        if (out > 0) expect(shots[i].f.boss ?? null, `boss at ${shots[i].t.toFixed(2)}`).toBeNull();
        expect(Math.abs(shots[i].heroX - shots[i - 1].heroX), `hero at ${shots[i].t.toFixed(2)}`).toBeLessThan(90);
      }
    }
  });
});

describe('RIPCORD boss room: the War Temple', () => {
  it('walks out of the far door when its stage ends, and he runs on', () => {
    const shots = ride({ from: 1596, to: 1632, autopilot: 'boost' });
    const last = lastIn(shots);
    expect(last).toBeGreaterThan(20 * 30);
    expect(shots[last].t).toBeGreaterThan(1619);
    expect(shots[last].t).toBeLessThan(1628);
    expect(shots.at(-1)!.f.boss ?? null).toBeNull();
  });

  it('falls in the room at the end of a won ride, clear of him', () => {
    const shots = ride({ from: 1786, to: 1806, autopilot: 'boost' });
    const end = shots.filter((s) => s.t > 1801 && s.f.boss && s.f.room);
    expect(end.length).toBeGreaterThan(20);
    const big = bigBox('archbishop');
    for (const s of end) expect(Math.abs(s.f.hero.x - s.f.boss!.x), `at ${s.t.toFixed(1)}`).toBeGreaterThan(big.w / 2);
  });

  it('fits a portrait screen: he and the boss are both in the shot', () => {
    const shots = ride({ from: 1500, to: 1532, autopilot: 'boost', view: TALL }).filter((s) => fighting(s) && s.f.pull === 1 && s.f.room!.land > 1);
    expect(shots.length).toBeGreaterThan(15 * 30);
    for (const s of shots) {
      expect(s.heroX, `hero at ${s.t.toFixed(1)}`).toBeGreaterThan(0);
      expect(s.heroX, `hero at ${s.t.toFixed(1)}`).toBeLessThan(TALL.w);
      expect(s.bossX!, `boss at ${s.t.toFixed(1)}`).toBeGreaterThan(0);
      expect(s.bossX!, `boss at ${s.t.toFixed(1)}`).toBeLessThan(TALL.w);
    }
  });

});

describe('RIPCORD boss room: its blows', () => {
  const kinds = Object.keys(DODGE) as AttackKind[];
  const atk = (kind: AttackKind): Attack => ({ kind, n: 1, at: 10, hit: 10.95, end: 12.35 });
  const place = { front: 8, wall: 2, floor: 0, top: 6, mark: 7 };
  const view = (kind: AttackKind, t: number) => slamView(atk(kind), t, place);
  it('shows the ground each one takes from its first frame, and that ground is where he stood', () => {
    for (const kind of kinds) {
      expect(view(kind, 9.9)).toBeNull();
      expect(view(kind, 12.4)).toBeNull();
      const v = view(kind, 10.01)!;
      expect(v.k).toBeLessThan(0.05);
      expect(dangerOf(v).some(([a, b]) => place.mark > a && place.mark < b), kind).toBe(true);
      expect(view(kind, 10.95)!.k).toBe(1);
      expect(view(kind, 11.2)!.s).toBeCloseTo(0.25);
    }
  });
  it('runs its hounds over his mark as the blow lands, and away up the wall', () => {
    const near = (t: number) => Math.min(...houndsOf(view('loose', t)!, place.mark).map((h) => Math.abs(h.x - place.mark)));
    expect(near(10.95)).toBeLessThan(0.05);
    expect(houndsOf(view('loose', 10.2)!, place.mark)).toEqual([]);
    for (let t = 10; t < 12.3; t += 0.05) for (const h of houndsOf(view('loose', t)!, place.mark)) expect(h.x).toBeGreaterThanOrEqual(place.wall);
    expect(houndsOf(view('loose', 12.3)!, place.mark)).toEqual([]);
    expect(houndsOf(view('stomp', 10.95)!, place.mark)).toEqual([]);
  });
  it('throws its whole body: drawn back and held through the wind-up, thrown forward as it lands, upright after', () => {
    const W = 0.95;
    for (const kind of kinds) {
      const back = blowMove(kind, W * 0.7, W),
        hit = blowMove(kind, W + 0.06, W),
        rest = blowMove(kind, W + 1.3, W);
      expect(rest).toEqual({ dx: 0, lift: 0, lean: 0, sx: 1, sy: 1 });
      if (kind === 'stomp') expect(back.lift).toBeGreaterThan(0.6);
      else expect(back.dx, kind).toBeLessThan(-0.08);
      if (kind !== 'barrage') expect(hit.dx, kind).toBeGreaterThan(0.15);
      expect(blowMove(kind, W, W).lift, kind).toBeLessThan(0.05);
      // (no jump between frames but the snap of the blow itself)
      for (let s = 1 / 60; s < W - 0.1; s += 1 / 60) expect(Math.abs(blowMove(kind, s, W).dx - blowMove(kind, s - 1 / 60, W).dx), `${kind} ${s}`).toBeLessThan(0.08);
    }
  });
  it('stands in its wind-up painting for nearly all of the warning, and in its strike as the blow lands', () => {
    for (const W of [0.6, 0.95, 1.4])
      for (const kind of kinds) {
        const seen: string[] = [];
        for (let s = 0; s < W + 3; s += 1 / 60) {
          const { stance } = stanceAt(kind, s, W);
          if (seen.at(-1) !== stance) seen.push(stance);
        }
        expect(seen, `${kind} ${W}`).toEqual(['idle', 'windup', 'strike', 'idle']);
        expect(stanceAt(kind, W * 0.25, W).stance).toBe('windup');
        expect(stanceAt(kind, W - 0.1, W).stance).toBe('windup');
        expect(stanceAt(kind, W, W).stance).toBe('strike');
      }
  });
  it('has both paintings of every boss that stands on its feet', () => {
    const names = Object.keys(foeArt.sprites);
    for (const id of ['kennelmaster', 'market-saint', 'foundry-abbot', 'ossuary-queen']) for (const pose of ['windup', 'strike']) expect(names).toContain(`${id}-${pose}`);
  });
  it('counts its plate down a segment at a time, and never shows it gone before it breaks', () => {
    expect([1, 0.92, 0.5, 0.02, 0].map(segsOf)).toEqual([12, 12, 6, 1, 0]);
  });
});

describe('RIPCORD boss room: its measures', () => {
  it('is at least the boss and room to fight in, at most the screen', () => {
    for (const id of ['archbishop', 'market-saint'])
      for (const v of [WIDE, TALL]) {
        const view = { ...v, ...roomView(id) };
        const across = v.w / (baseU(view) * v.px);
        const w = roomW(across, id);
        expect(w).toBeGreaterThanOrEqual(bigBox(id).w + 8);
        expect(bossScale(id)).toBeGreaterThan(1.5);
        // its head and the deck are both between the HUD's top and the reels
        const zoom = baseU(view) * v.px,
          deck = deckOf(v, zoom, view.viewH);
        expect(deck).toBeLessThan(v.foot!);
        expect(deck - bigBox(id).h * zoom).toBeGreaterThan(v.top);
        expect(framingOf(v).u).toBe(baseU(v));
      }
  });

  it('lights the floor between the boss and its door only while there is a race to run', () => {
    const at = { x0: 0, x1: 20, front: 8, to: 1 as const, phase: 'assault' as const };
    expect(runway(at)).toEqual([8, 19.8]);
    expect(runway({ ...at, to: -1 })).toEqual([0.2, 8]);
    expect(runway({ ...at, front: 19.7 })).toBeNull();
    expect(runway({ ...at, phase: 'expose' })).toBeNull();
    expect(runway({ ...at, phase: 'done' })).toBeNull();
  });
});

describe('RIPCORD boss room: the duel', () => {
  it('returns every exchange to his mark, inside the room behind him', () => {
    for (let r = 0; r < 1; r += 0.07)
      for (const q of [0, 0.5, 1])
        for (const room of [0.2, 1.2, 3, 9]) {
          const legs = exchange(room, 1, 0, r, q);
          for (const l of legs) expect(Math.min(l.x0, l.x1)).toBeGreaterThanOrEqual(-room - 1e-9);
          expect(legs.at(-1)!.hold).toBe(true);
          for (let i = 1; i < legs.length; i++) if (!legs[i].hold) expect(legs[i].x0).toBeCloseTo(legs[i - 1].x1, 5);
        }
  });

  it('works harder with the work, and stays on his feet off the cue', () => {
    const flying = (intensity: number, slop: number) => {
      let n = 0;
      for (let r = 0.01; r < 1; r += 0.02) n += exchange(3, intensity, slop, r, 0.5).some((l) => l.air) ? 1 : 0;
      return n;
    };
    expect(flying(1, 0)).toBeGreaterThan(flying(0, 0));
    expect(flying(0, 0)).toBeGreaterThan(flying(1, 1));
  });

  it('moves smoothly: no step longer than a dash, and the same ride every time', () => {
    const run = () => {
      const d = createDuel(5);
      const xs: string[] = [];
      let prev: { x: number; y: number } | null = null,
        worst = 0,
        low = Infinity;
      const drive = {} as Parameters<typeof d.step>[1]; // (the room aims him, not the road)
      d.aim({ home: 6, wall: 0.5, y: 2, intensity: 0.9, slop: 0 });
      d.enter(0, { x: 1, y: 2, vx: 6, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 });
      for (let t = 0; t < 40; t += 1 / 60) {
        d.aim({ home: 6 + 2 * Math.sin(t / 4), wall: 0.5, y: 2, intensity: 0.9, slop: 0 });
        const p = d.step(t, drive);
        if (prev) worst = Math.max(worst, Math.hypot(p.x - prev.x, p.y - prev.y));
        low = Math.min(low, p.x);
        prev = { x: p.x, y: p.y };
        xs.push(p.x.toFixed(4) + p.move);
      }
      return { xs, worst, low };
    };
    const a = run();
    expect(a.worst).toBeLessThan(0.8);
    expect(a.low).toBeGreaterThanOrEqual(0.5);
    expect(new Set(a.xs.map((s) => s.replace(/[\d.-]/g, ''))).size).toBeGreaterThan(3);
    expect(run().xs).toEqual(a.xs);
  });

  it('crosses under the leap to the far side, and mirrors in place', () => {
    const d = createDuel(5);
    d.aim({ home: 4, wall: 0.5, y: 0, intensity: 1, slop: 0 });
    d.enter(0, { x: 4, y: 0, vx: 0, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 });
    const drive = {} as Parameters<typeof d.step>[1];
    d.step(0.2, drive);
    d.cross(16, LEAP_S);
    let p = d.step(0.2 + LEAP_S * 0.6, drive);
    expect(p.x).toBeGreaterThan(6);
    const x = p.x;
    d.mirror(10);
    d.aim({ home: 4, wall: 0.5, y: 0, intensity: 1, slop: 0 });
    expect(d.pose().x).toBeCloseTo(20 - x, 5);
    p = d.step(0.2 + LEAP_S + 0.02, drive);
    expect(p.x).toBeCloseTo(4, 0);
  });
});
