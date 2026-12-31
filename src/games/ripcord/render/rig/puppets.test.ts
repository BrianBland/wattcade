// What every boss hung from limbs must do, whatever its shape (each one's own moves: broker.test.ts, temple.test.ts and below).
import { describe, expect, it } from 'vitest';
import { BROKER, brokerPose } from './broker';
import { FOREMAN, foremanPose, foremanPoints } from './foreman';
import { LIMBS } from './foeArt';
import { KENNELMASTER, kennelPose, kennelPoints } from './kennelmaster';
import { pointOf, type Placed, type Rig } from './limbs';
import type { BodyIn } from './puppet';
import { QUEEN, queenPose, queenPoints } from './queen';
import { TEMPLES, templePose, type TempleState } from './temple';

const W = 0.95;
const deg = (a: number) => (a * 180) / Math.PI;
type At = Record<string, Placed>;
type Row = {
  rig: Rig<string>;
  pose: (p: BodyIn) => At;
  /** Its blows, what it stands on (with how far over the floor that joint is), and what moves by itself between blows,
   *  against what it hangs from. */
  blows: string[];
  feet: Array<[limb: string, over: number]>;
  moves: Array<[limb: string, on: string, deg: number]>;
  /** When it has come apart (s). */
  apart?: number;
};
const row = <L extends string>(rig: Rig<L>, pose: (p: BodyIn) => Record<L, Placed>, r: { blows: string[]; feet: Array<[L, number]>; moves: Array<[L, L, number]>; apart?: number }): Row => ({ rig, pose, ...r }) as unknown as Row;
const BOSSES: Record<string, Row> = {
  'the Broker': row(BROKER, brokerPose, {
    blows: ['grab', 'barrage'],
    feet: [['footF', 17], ['footR', 17]],
    moves: [['upperA', 'chest', 20], ['foreB', 'upperB', 20], ['upperD', 'chest', 20], ['head', 'chest', 12]],
  }),
  'the Foreman': row(FOREMAN, foremanPose, {
    blows: ['slag', 'stomp'],
    feet: [['footF', 24], ['footR', 24]],
    moves: [['hammer', 'torso', 20], ['upperA', 'torso', 12], ['foreB', 'upperB', 12], ['head', 'torso', 12], ['dogJaw', 'dogHead', 6]],
  }),
  'the Kennelmaster': row(KENNELMASTER, kennelPose, {
    blows: ['whip', 'loose'],
    feet: [['footF', 10], ['footR', 10]],
    moves: [['upperA', 'torso', 8], ['foreA', 'upperA', 15], ['foreB', 'sleeveB', 15], ['head', 'torso', 15], ['whipTip', 'foreA', 15], ['dogJaw', 'dogHead', 6]],
  }),
  'the Scrap Queen': row(QUEEN, queenPose, {
    blows: ['sweep', 'barrage'],
    feet: [['base', 0]],
    moves: [['fore', 'seat', 8], ['blade', 'wrist', 15], ['turret', 'seat', 15], ['torso', 'seat', 6], ['head', 'torso', 15], ['foreF', 'upperF', 15], ['shinN', 'thighN', 8], ['dollA', 'seat', 10]],
  }),
  ...Object.fromEntries(
    ([
      ['whole', [['footF', 22], ['footR', 22]], [['skull', 'tower', 5], ['thighF', 'tower', 8], ['shinF', 'thighF', 15], ['mastA', 'tower', 3]]],
      ['cracked', [['footF', 25], ['footR', 25]], [['eyes', 'tower', 5], ['gun', 'tower', 2], ['thighF', 'tower', 8], ['shinF', 'thighF', 15], ['mastB', 'tower', 3]]],
      ['torn open', [['footF', 21], ['footR', 19]], [['horn', 'tower', 5], ['cannon', 'tower', 2], ['thighF', 'tower', 8], ['shinF', 'thighF', 15], ['mast', 'tower', 3]]],
      ['kneeling', [['shank', 27], ['footF', 14]], [['eyes', 'tower', 5], ['strut', 'tower', 8], ['thigh', 'shank', 4], ['mastB', 'tower', 3]]],
      ['its heart bared', [['leg', 47], ['footF', 25], ['handN', 35], ['handF', 35]], [['skull', 'torso', 5], ['torso', 'leg', 4], ['foreN', 'upperN', 15], ['foreF', 'armF', 15], ['mastA', 'torso', 3]]],
    ] as Array<[string, Row['feet'], Row['moves']]>).map(([name, feet, moves], i) => [
      `the War Temple, ${name}`,
      row(TEMPLES[i], (p) => templePose((i + 1) as TempleState, p), { blows: ['stomp', 'sweep', 'barrage'], feet, moves, apart: 2.9 }),
    ]),
  ),
};
const at = (r: Row, p: Partial<BodyIn>) => r.pose({ t: 0, hitS: -1, dying: -1, ...p });
const run = (r: Row, from: number, to: number, f: (t: number) => Partial<BodyIn>) => Array.from({ length: Math.round((to - from) * 60) + 1 }, (_, i) => at(r, f(from + i / 60)));
/** The lowest point of a limb (its outermost points as cut). */
const lowest = (r: Row, n: string, p: Placed) => {
  const { rim } = LIMBS[r.rig.sheet].at[r.rig.art?.[n] ?? n];
  let y = -Infinity;
  for (let i = 0; i < rim.length; i += 2) {
    // (as drawn: drawn out along its bone first)
    const [by, along] = p.long ?? [1, 0],
      far = (rim[i] * Math.cos(along) + rim[i + 1] * Math.sin(along)) * (by - 1);
    y = Math.max(y, pointOf(p, rim[i] + far * Math.cos(along), rim[i + 1] + far * Math.sin(along))[1]);
  }
  return y;
};
/** How far apart two angles are, the short way round. */
const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe.each(Object.entries(BOSSES))('RIPCORD bosses of limbs: %s', (_, r) => {
  it('has every limb cut on its sheet, and hangs every one of them', () => {
    const p = at(r, {});
    for (const n of r.rig.order) {
      expect(LIMBS[r.rig.sheet].at[r.rig.art?.[n] ?? n], n).toBeDefined();
      expect(Number.isFinite(p[n].x + p[n].y + p[n].a), n).toBe(true);
    }
  });
  it('moves its limbs by themselves between blows', () => {
    const still = run(r, 0, 9, (t) => ({ t }));
    for (const [n, on, least] of r.moves) {
      const from = still[0][n].a - still[0][on].a,
        turn = still.map((p) => deg(Math.sin(p[n].a - p[on].a - from)));
      expect(Math.max(...turn) - Math.min(...turn), `${n} on ${on}`).toBeGreaterThan(least);
    }
  });
  it('never jumps: no limb turns or moves further in a frame than a blow does, whatever it is doing', () => {
    const acts: Array<[string, number, (t: number) => Partial<BodyIn>]> = [
      ['stands', 0.35, (t) => ({ t })],
      ['last plates', 0.45, (t) => ({ t, second: true })],
      ['walks', 0.5, (t) => ({ t, walk: { d: t * 0.8, v: Math.min(0.8, t) } })],
      ['leaps', 1.2, (t) => ({ t, air: Math.sin(Math.min(1, t / 0.7) * Math.PI), rise: 0.9 * Math.sin(Math.min(1, t / 0.7) * Math.PI), landS: t > 0.7 ? t - 0.7 : -1 })],
      ['is beaten down', 0.6, (t) => ({ t, down: Math.min(1, t / 0.3) })],
      ...r.blows.map((kind): [string, number, (t: number) => Partial<BodyIn>] => [kind, 2, (t) => ({ t, attack: t < W + 1.4 ? { kind, s: t, wind: W } : undefined })]),
    ];
    for (const [name, most, f] of acts) {
      const all = run(r, 0, 4, f);
      for (let i = 1; i < all.length; i++)
        for (const n of r.rig.order) {
          expect(apart(all[i][n].a, all[i - 1][n].a), `${name}: ${n} at ${i}`).toBeLessThan(most);
          expect(Math.hypot(all[i][n].x - all[i - 1][n].x, all[i][n].y - all[i - 1][n].y), `${name}: ${n} at ${i}`).toBeLessThan(most * 200);
        }
    }
  });
  it('stands on the floor, and puts nothing through it', () => {
    const acts: Array<[string, (t: number) => Partial<BodyIn>]> = [
      ['stands', (t) => ({ t, hitS: t % 1 })],
      ['walks', (t) => ({ t, walk: { d: t * 0.8, v: 0.8 } })],
      ['half beaten', (t) => ({ t, down: 0.5 })],
      ['beaten', (t) => ({ t, down: 1 })],
      ...r.blows.map((kind): [string, (t: number) => Partial<BodyIn>] => [kind, (t) => ({ t: 20 + t, attack: { kind, s: t % 2.3, wind: W } })]),
    ];
    for (const [name, f] of acts)
      for (const [i, p] of run(r, 0, 5, f).entries()) {
        for (const [n, over] of r.feet) expect(p[n].y, `${name}: ${n} at ${i}`).toBeLessThanOrEqual(-over + 0.5);
        for (const n of r.rig.order) expect(lowest(r, n, p[n]), `${name}: ${n} at ${i}`).toBeLessThan(16);
      }
    // (and it does stand there)
    for (const [n, over] of r.feet) expect(Math.max(...run(r, 0, 5, (t) => ({ t })).map((p) => p[n].y))).toBeCloseTo(-over, 0);
  });
  it('comes apart and lies on the floor', () => {
    const end = at(r, { t: 9, dying: r.apart ?? 1.75 });
    for (const n of r.rig.order) {
      expect(lowest(r, n, end[n]), n).toBeLessThan(5);
      expect(lowest(r, n, end[n]), n).toBeGreaterThan(-60);
    }
  });
});

describe('RIPCORD the Foreman', () => {
  const swing = (kind: string, s: number) => foremanPose({ t: 20 + s, hitS: -1, dying: -1, attack: { kind, s, wind: W } });
  it('keeps both fists on his hammer through every blow', () => {
    const [ux, uy] = [0.968, 0.25];
    for (const kind of ['slag', 'stomp'])
      for (let s = 0; s < 2.2; s += 0.05) {
        const p = swing(kind, s);
        for (const [n, x, y] of [['foreA', 38, 62], ['foreB', 62, 68]] as const) {
          const long = p[n].long![0],
            [fx, fy] = pointOf(p[n], x * long, y * long),
            dx = fx - p.hammer.x,
            dy = fy - p.hammer.y,
            c = Math.cos(p.hammer.a),
            q = Math.sin(p.hammer.a);
          // (how far off the shaft's line the fist is)
          expect(Math.abs((dx * c + dy * q) * uy - (dy * c - dx * q) * ux), `${kind} ${s} ${n}`).toBeLessThan(1.5);
        }
      }
  });
  it('swings the hammer up over his head and down on the floor ahead of him as the blow lands', () => {
    const up = foremanPoints(swing('slag', W * 0.6)).hammer,
      hit = foremanPoints(swing('slag', W)).hammer;
    expect(up[1]).toBeLessThan(swing('slag', W * 0.6).head.y - 60);
    expect(up[0]).toBeLessThan(0);
    expect(hit[0]).toBeGreaterThan(250);
    expect(hit[1]).toBeGreaterThan(-90);
  });
  it('leaves the ground in a stomp and lands on both feet, his hound still on the floor', () => {
    const top = swing('stomp', W * 0.74),
      hit = swing('stomp', W);
    expect(Math.max(top.footF.y, top.footR.y)).toBeLessThan(-150);
    expect(top.dog.y).toBeGreaterThan(-5);
    expect(hit.footF.y).toBeCloseTo(-24, 0);
    expect(hit.footR.y).toBeCloseTo(-24, 0);
  });
});

describe('RIPCORD the Kennelmaster', () => {
  const AHEAD = 3.2;
  const swing = (kind: string, s: number) => kennelPose({ t: 20 + s, hitS: -1, dying: -1, ahead: AHEAD, attack: { kind, s, wind: W } });
  const line = (p: ReturnType<typeof kennelPose>) => p.whip.rope!;
  it('holds his whip in his fist, one unbroken line down to its barb, whatever he does', () => {
    for (const p of [...Array(60).keys()].flatMap((i) => [swing('whip', i / 25), swing('loose', i / 25), kennelPose({ t: i / 7, hitS: -1, dying: -1 })])) {
      const fist = kennelPoints(p).fist,
        rope = line(p);
      expect(Math.hypot(rope[0][0] - fist[0], rope[0][1] - fist[1])).toBeLessThan(1);
      for (let i = 1; i < rope.length; i++) expect(Math.hypot(rope[i][0] - rope[i - 1][0], rope[i][1] - rope[i - 1][1])).toBeLessThan(30);
      expect(rope.at(-1)).toEqual([p.whipTip.x, p.whipTip.y]);
    }
  });
  it('draws the whip up behind him, then lays it along the floor to the wall as the blow lands', () => {
    const back = swing('whip', W - 0.2),
      hit = swing('whip', W + 0.02);
    expect(back.whipTip.x).toBeLessThan(back.hips.x - 200);
    expect(back.whipTip.y).toBeLessThan(-150);
    // (its barb reaches the wall; the far half of it lies on the floor)
    expect(kennelPoints(hit).barb[0]).toBeGreaterThan(AHEAD * 224 - 90);
    expect(kennelPoints(hit).barb[0]).toBeLessThan(AHEAD * 224 + 10);
    for (const [, y] of line(hit).slice(24)) expect(y).toBeGreaterThan(-40);
  });
});

describe('RIPCORD the Scrap Queen', () => {
  const swing = (kind: string, s: number) => queenPose({ t: 20 + s, hitS: -1, dying: -1, attack: { kind, s, wind: W } });
  it('never leaves her throne, whatever it does', () => {
    for (let s = 0; s < 2.3; s += 0.05)
      for (const p of [swing('sweep', s), swing('barrage', s), queenPose({ t: s * 3, hitS: s % 0.6, dying: -1 }), queenPose({ t: s, hitS: -1, dying: -1, air: 1, rise: 1 }), queenPose({ t: s, hitS: -1, dying: -1, down: 1 })]) {
        const [x, y] = pointOf(p.seat, 40, -132);
        expect(Math.hypot(p.torso.x - x, p.torso.y - y)).toBeLessThan(26);
      }
  });
  it('lifts the scythe over her head and lays it on the floor ahead as the sweep lands, then rakes it out', () => {
    const up = swing('sweep', W * 0.7),
      hit = swing('sweep', W),
      out = swing('sweep', W + 0.25);
    expect(up.blade.y).toBeLessThan(up.head.y - 100);
    expect(hit.blade.y).toBeCloseTo(-54, -1);
    expect(out.blade.y).toBeCloseTo(-54, -1);
    expect(hit.blade.x).toBeGreaterThan(250);
    expect(out.blade.x).toBeGreaterThan(hit.blade.x + 40);
    // (and she throws herself after it)
    expect(out.torso.a).toBeGreaterThan(up.torso.a + 1);
  });
  it('turns its gun on him to fire, and each shell kicks it', () => {
    const muzzle = (s: number) => queenPoints(swing('barrage', s)).muzzle,
      out = W - 0.5;
    expect(muzzle(0)[0]).toBeLessThan(swing('barrage', 0).turret.x - 40);
    expect(muzzle(out - 0.02)[0]).toBeGreaterThan(swing('barrage', out).turret.x);
    expect(muzzle(out - 0.02)[1]).toBeLessThan(swing('barrage', out).turret.y - 40);
    for (let i = 0; i < 3; i++) expect(swing('barrage', out + 0.07 * i + 0.005).turret.a, `shell ${i}`).toBeLessThan(swing('barrage', out + 0.07 * i - 0.01).turret.a - 0.15);
  });
  it('plants the blade to move: it stays put on the floor while the throne is hauled up to it', () => {
    const all = Array.from({ length: 120 }, (_, i) => ({ d: i / 60, p: queenPose({ t: 3, hitS: -1, dying: -1, walk: { d: i / 60, v: 1 } }) }));
    const planted = all.filter(({ p }) => p.blade.y > -56);
    expect(planted.length).toBeGreaterThan(40);
    let still = 0;
    for (let i = 1; i < planted.length; i++) if (planted[i].d - planted[i - 1].d < 0.02 && Math.abs(planted[i].p.blade.x + planted[i].d * 224 - planted[i - 1].p.blade.x - planted[i - 1].d * 224) < 1.2) still++;
    expect(still / planted.length).toBeGreaterThan(0.8);
  });
});
