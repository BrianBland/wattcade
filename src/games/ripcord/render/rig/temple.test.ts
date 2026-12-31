// The War Temple's own moves, form by form (what every boss must do, it too: puppets.test.ts).
import { describe, expect, it } from 'vitest';
import type { BodyIn } from './puppet';
import { templePose, templePoints, templeState, templeStateOf, type TempleState } from './temple';

const W = 0.95;
const FORMS = [1, 2, 3, 4, 5] as const;
const at = (state: TempleState, p: Partial<BodyIn>) => templePose(state, { t: 0, hitS: -1, dying: -1, ...p });
const swing = (state: TempleState, kind: string, s: number) => at(state, { t: 20 + s, attack: { kind, s, wind: W } });
const trunk = (state: TempleState) => (state === 5 ? 'torso' : 'tower');

describe('RIPCORD the War Temple', () => {
  it('picks its form by layers stripped, never healing as more go', () => {
    expect([0, 1, 2, 4].map((n) => templeStateOf(n, 6))).toEqual([1, 2, 3, 4]); // (4 of 6: past 60 %, kneeling)
    expect(templeStateOf(5, 6)).toBe(5);
    expect(templeStateOf(0, 0)).toBe(1);
    const s = Array.from({ length: 8 }, (_, i) => templeStateOf(i, 7));
    expect(s).toEqual([...s].sort((a, b) => a - b));
    expect(new Set(s).size).toBe(5); // all five show up over a ride
  });
  it('fights in the form its armour, its knees and its heart say', () => {
    expect(templeState({ armor: 1, slump: 0, heart: 0 })).toBe(1);
    expect(templeState({ armor: 0.5, slump: 0, heart: 0 })).toBe(2);
    expect(templeState({ armor: 0.2, slump: 0.1, heart: 0 })).toBe(3);
    expect(templeState({ armor: 0.3, slump: 0.25, heart: 0.7 })).toBe(3); // the sim's heart is 1 - armor: still standing
    expect(templeState({ armor: 0.2, slump: 0.6, heart: 0.8 })).toBe(4);
    expect(templeState({ armor: 0.2, slump: 0.6, heart: 0.8, phase: 'second' })).toBe(5);
    expect(templeState({ armor: 0.05, slump: 0.25, heart: 0.95 })).toBe(5);
  });
  it('walks: each foot stays put on the floor while the tower goes over it, and one is always down', () => {
    for (const state of [1, 2, 3] as const) {
      const all = Array.from({ length: 180 }, (_, i) => ({ d: (i / 60) * 160, p: at(state, { t: 3, walk: { d: i / 60, v: 1 } }) }));
      const floor = { footF: at(state, {}).footF.y, footR: at(state, {}).footR.y };
      const slides: number[] = [];
      for (let i = 1; i < all.length; i++) {
        const down = (['footF', 'footR'] as const).filter((n) => all[i].p[n].y > floor[n] - 0.5 && all[i - 1].p[n].y > floor[n] - 0.5);
        expect(all[i].p.footF.y > floor.footF - 8 || all[i].p.footR.y > floor.footR - 8, `form ${state} at ${i}`).toBe(true);
        for (const n of down) slides.push(Math.abs(all[i].p[n].x + all[i].d - all[i - 1].p[n].x - all[i - 1].d));
      }
      expect(slides.length).toBeGreaterThan(120);
      expect(Math.max(...slides), `form ${state}`).toBeLessThan(1.5);
      // (its knees do the work)
      const bends = all.map(({ p }) => p.shinF.a - p.thighF.a);
      expect(Math.max(...bends) - Math.min(...bends)).toBeGreaterThan(0.6);
    }
  });
  it('stamps from high up: its foot, or on its seat both its fists, comes down on the floor ahead as the blow lands', () => {
    for (const state of FORMS) {
      const fists = (state === 5 ? ['handN', 'handF'] : ['footF']) as string[],
        rest = at(state, {}),
        up = swing(state, 'stomp', W - 0.14),
        hit = swing(state, 'stomp', W);
      for (const n of fists) {
        expect(up[n].y, `form ${state}`).toBeLessThan(rest[n].y - 90);
        expect(Math.abs(hit[n].y - rest[n].y), `form ${state}`).toBeLessThan(2);
        expect(hit[n].x, `form ${state}`).toBeGreaterThan(rest[n].x + 50);
      }
      // (it leans back off it, then throws its weight after it)
      expect(up[trunk(state)].a).toBeLessThan(-0.1);
      expect(hit[trunk(state)].a).toBeGreaterThan(0.08);
    }
  });
  it('sweeps low along the floor from behind it to well ahead of it', () => {
    for (const state of FORMS) {
      const n = state === 5 ? 'handN' : 'footF',
        rest = at(state, {})[n];
      expect(swing(state, 'sweep', W - 0.14)[n].x, `form ${state}`).toBeLessThan(rest.x - 50);
      const passes = [0, 0.05, 0.1, 0.2].map((s) => swing(state, 'sweep', W + s)[n]);
      for (const p of passes) expect(p.y, `form ${state}`).toBeGreaterThan(rest.y - 45);
      expect(passes[3].x, `form ${state}`).toBeGreaterThan(rest.x + 100);
    }
  });
  it('is kicked back by every shell of a barrage, guns and all', () => {
    const out = W - 0.5;
    for (const state of FORMS)
      for (let i = 0; i < 3; i++) {
        const before = swing(state, 'barrage', out + 0.07 * i - 0.004),
          after = swing(state, 'barrage', out + 0.07 * i + 0.004);
        expect(after[trunk(state)].a, `form ${state} shell ${i}`).toBeLessThan(before[trunk(state)].a - 0.02);
      }
    const slides = (s: number) => swing(2, 'barrage', s).gun.x - swing(2, 'barrage', s).tower.x;
    expect(slides(out + 0.004)).toBeLessThan(slides(out - 0.004) - 10);
  });
  it('sinks on its knees as it is beaten down, no higher than the form it kneels in', () => {
    const top = (state: TempleState, down: number) => at(state, { down })[trunk(state)].y;
    for (const state of [1, 2] as const) {
      expect(top(state, 0.25)).toBeGreaterThan(top(state, 0) + 40);
      expect(top(state, 0.5)).toBeGreaterThan(top(state, 0) + 120);
    }
    // (its head goes down with it)
    expect(templePoints(1, at(1, { down: 0.5 })).eyes[0][1]).toBeGreaterThan(templePoints(1, at(1, {})).eyes[0][1] + 120);
  });
  it('limps: its front leg drags, and it drops onto it', () => {
    const ride = (leave?: 'limp' | 'strideOff') => Array.from({ length: 100 }, (_, i) => at(1, { t: 3, walk: { d: i / 60, v: 1 }, leave }));
    const lift = (r: ReturnType<typeof ride>) => Math.min(...r.map((p) => p.footF.y)),
      sag = (r: ReturnType<typeof ride>) => Math.max(...r.map((p) => p.tower.y));
    expect(lift(ride('limp'))).toBeGreaterThan(lift(ride('strideOff')) + 30);
    expect(sag(ride('limp'))).toBeGreaterThan(sag(ride('strideOff')) + 20);
  });
  it('falls: it shakes, its legs give, and only then does it come apart', () => {
    for (const state of FORMS) {
      const dies = (dying: number) => at(state, { t: 9 + dying, dying });
      const leg = state === 4 ? 'strut' : state === 5 ? 'upperN' : 'thighF';
      // (where its leg, or its arm, hangs on its trunk)
      const joint = (d: number) => {
        const p = dies(d),
          up = p[trunk(state)],
          [x, y] = [p[leg].x - up.x, p[leg].y - up.y];
        return [x * Math.cos(up.a) + y * Math.sin(up.a), y * Math.cos(up.a) - x * Math.sin(up.a)];
      };
      const off = (d: number) => Math.hypot(joint(d)[0] - joint(0)[0], joint(d)[1] - joint(0)[1]);
      for (const d of [0.4, 0.7, 1]) expect(off(d), `form ${state} at ${d}`).toBeLessThan(0.5);
      expect(dies(1).footF.y, `form ${state}`).toBeCloseTo(dies(0).footF.y, 0);
      expect(dies(1)[trunk(state)].y - dies(0)[trunk(state)].y, `form ${state}`).toBeGreaterThan(state === 5 ? -1 : 25);
      expect(off(2.9), `form ${state}`).toBeGreaterThan(30);
      // (its trunk goes over on its face)
      expect(dies(2.9)[trunk(state)].a, `form ${state}`).toBeGreaterThan(1.1);
    }
  });
});
