import { describe, expect, it } from 'vitest';
import { BROKER, brokerPose, brokerPoints, type BrokerIn } from './broker';
import { LIMBS } from './foeArt';
import { footfall, legTo, loose, pointOf, type Placed } from './limbs';

const W = 0.95;
const pose = (p: Partial<BrokerIn>) => brokerPose({ t: 0, hitS: -1, dying: -1, ...p });
const deg = (a: number) => (a * 180) / Math.PI;
type At = ReturnType<typeof pose>;
/** How far (deg) each limb turns over a stretch of poses. */
const range = (poses: At[], n: keyof At) => deg(Math.max(...poses.map((p) => p[n].a)) - Math.min(...poses.map((p) => p[n].a)));
const run = (from: number, to: number, f: (t: number) => Partial<BrokerIn>) => Array.from({ length: Math.round((to - from) * 60) + 1 }, (_, i) => pose(f(from + i / 60)));

describe('RIPCORD limbs', () => {
  it('bends a leg to put its foot where it is asked, and draws the shin out when it is too short', () => {
    for (const [x, y] of [[20, 180], [-90, 150], [10, 60], [120, 260]] as const) {
      const leg = legTo([0, 0], [x, y], [0, 100], [0, 100], 1),
        [kx, ky] = pointOf({ x: 0, y: 0, a: leg.thigh }, 0, 100),
        [ax, ay] = pointOf({ x: kx, y: ky, a: leg.shin }, 0, 100 * leg.long);
      expect(ax).toBeCloseTo(x, 3);
      expect(ay).toBeCloseTo(y, 3);
      if (Math.hypot(x, y) < 200) expect(leg.long).toBeCloseTo(1, 3);
    }
  });
  it('keeps a planted foot still on the floor while the body walks over it', () => {
    const step = 50;
    for (let p = 0; p < 0.49; p += 0.05) {
      const [x, y] = footfall(p, step, 40);
      expect(y).toBe(0);
      expect(x + 4 * step * p).toBeCloseTo(step, 6);
    }
    expect(footfall(0.75, step, 40)[1]).toBeCloseTo(-40);
  });
  it('drops a loose limb on the floor, and never through it', () => {
    const from: Placed = { x: 0, y: -300, a: 0 },
      rim = [30, 0, 0, 40, -30, 0, 0, -40];
    for (let t = 0; t < 3; t += 1 / 60) {
      const p = loose(from, t, 100, -200, 3, rim);
      for (let i = 0; i < rim.length; i += 2) expect(pointOf(p, rim[i], rim[i + 1])[1]).toBeLessThan(0.5);
    }
    const end = loose(from, 3, 100, -200, 3, rim);
    expect(Math.max(...[0, 2, 4, 6].map((i) => pointOf(end, rim[i], rim[i + 1])[1]))).toBeCloseTo(0, 1);
  });
});

describe('RIPCORD the Broker', () => {
  const ARMS = ['upperA', 'foreA', 'upperB', 'foreB', 'upperC', 'foreC', 'upperD', 'foreD'] as const;
  it('has every limb cut on his sheet', () => {
    for (const n of BROKER.order) expect(LIMBS[BROKER.sheet].at[BROKER.art?.[n] ?? n], n).toBeDefined();
  });
  it('moves every arm by itself between blows, and lifts each stilt', () => {
    const still = run(0, 8, (t) => ({ t }));
    for (const n of ARMS) expect(range(still, n), n).toBeGreaterThan(20);
    for (const q of ['footF', 'footR'] as const) expect(Math.min(...still.map((p) => p[q].y))).toBeLessThan(-60);
    // (not as one: what one arm does beside his body is not what the next one does)
    const swing = (n: keyof At) => still.map((p) => p[n].a - p.chest.a);
    const [a, b] = [swing('upperA'), swing('upperB')];
    expect(Math.max(...a.map((v, i) => Math.abs(v - a[0] - (b[i] - b[0]))))).toBeGreaterThan(0.3);
  });
  it('cocks the claw over his head on one stilt, and brings both down ahead of him as the blow lands', () => {
    const at = (s: number) => pose({ t: 20 + s, attack: { kind: 'grab', s, wind: W } }),
      up = at(W * 0.6),
      hit = at(W);
    expect(brokerPoints(up).claw[1]).toBeLessThan(up.head.y);
    expect(up.footF.y).toBeLessThan(-150);
    expect(hit.footF.y).toBeCloseTo(-17, 0);
    expect(hit.footF.x).toBeGreaterThan(up.footF.x + 120);
    expect(brokerPoints(hit).claw[0]).toBeGreaterThan(250);
    expect(hit.footR.y).toBeCloseTo(-17, 0);
  });
  it('throws his loads one arm after the other, each forward over his head', () => {
    const at = (s: number) => pose({ t: 20 + s, attack: { kind: 'barrage', s, wind: W } });
    // (when each arm is half way from drawn back to thrown)
    const gone = (['upperC', 'upperA', 'upperB'] as const).map((n) => {
      const mid = (at(0.42)[n].a + at(W)[n].a) / 2;
      for (let s = 0.42; s < 1; s += 1 / 240) if (at(s)[n].a > mid) return s;
      return NaN;
    });
    brokerPoints(at(W)).loads.forEach(([x], i) => expect(x).toBeGreaterThan(brokerPoints(at(0.42)).loads[i][0] + 60));
    expect(gone[1]).toBeGreaterThan(gone[0]);
    expect(gone[2]).toBeGreaterThan(gone[1]);
    expect(gone[2]).toBeLessThan(W - 0.2);
  });
  it('never jumps: no limb turns or moves further in a frame than a blow does, whatever he is doing', () => {
    const acts: Array<[string, number, (t: number) => Partial<BrokerIn>]> = [
      ['stands', 0.35, (t) => ({ t })],
      ['last plates', 0.35, (t) => ({ t, second: true })],
      ['walks', 0.35, (t) => ({ t, walk: { d: t * 0.8, v: Math.min(0.8, t) } })],
      ['is beaten down', 0.35, (t) => ({ t, down: Math.min(1, t / 0.3) })],
      ['grabs', 0.95, (t) => ({ t, attack: t < W + 1.4 ? { kind: 'grab', s: t, wind: W } : undefined })],
      ['throws', 0.95, (t) => ({ t, attack: t < W + 1.4 ? { kind: 'barrage', s: t, wind: W } : undefined })],
    ];
    for (const [name, most, f] of acts) {
      const all = run(0, 4, f);
      for (let i = 1; i < all.length; i++)
        for (const n of BROKER.order) {
          expect(Math.abs(all[i][n].a - all[i - 1][n].a), `${name}: ${n} at ${i}`).toBeLessThan(most);
          expect(Math.hypot(all[i][n].x - all[i - 1][n].x, all[i][n].y - all[i - 1][n].y), `${name}: ${n} at ${i}`).toBeLessThan(most * 170);
        }
    }
  });
  it('keeps his feet on or over the floor, and his joints together until he falls apart', () => {
    const knee = (p: At) => Math.hypot(...([0, 1] as const).map((i) => pointOf(p.thighF, 72, 82)[i] - [p.shinF.x, p.shinF.y][i]));
    for (const down of [0, 0.5, 1])
      for (let t = 0; t < 6; t += 0.1) {
        const p = pose({ t, down, hitS: t % 1 });
        expect(Math.max(p.footF.y, p.footR.y)).toBeLessThanOrEqual(-17);
        expect(knee(p)).toBeLessThan(0.01);
      }
    const end = pose({ t: 9, dying: 1.7 });
    for (const n of BROKER.order) expect(end[n].y, n).toBeGreaterThan(-200);
    expect(knee(end)).toBeGreaterThan(20);
  });
});
