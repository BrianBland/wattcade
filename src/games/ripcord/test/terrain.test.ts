import { describe, it, expect } from 'vitest';
import type { State } from '../sim/game';
import type { Layout } from '../render/layout';
import { terrain, profiles } from '../render/terrain';
import { cathedralCourse } from '../sim/course';

const at = (H: number) => ({ W: 1060, H, ground: H - 205 - (H - 580) * 0.24 }) as Layout;
const state = (room: number, sec: number) =>
  ({
    room,
    stage: cathedralCourse.stages[room],
    sec,
    t: room * 60 + sec,
    travel: (room * 60 + sec) * 0.42,
  }) as unknown as State;

describe('ripcord terrain', () => {
  it('has a surface for all twelve rooms', () => expect(profiles).toHaveLength(12));

  it('keeps feet between the header and the deck, with no sharp steps', () => {
    for (const H of [580, 760]) {
      const l = at(H);
      let minY = Infinity,
        maxY = -Infinity,
        minLift = Infinity,
        error = 0,
        step = 0,
        leaps = 0,
        relief = 0;
      for (let room = 0; room < 12; room++)
        for (let sec = 0; sec < 60; sec += 2.9) {
          const track = terrain(state(room, sec), l, 1);
          let last = track.floor(-0.05);
          for (let x = -0.048; x <= 1.05; x += 0.004) {
            const y = track.floor(x),
              lift = track.jump(x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
            minLift = Math.min(minLift, lift);
            error = Math.max(error, Math.abs(track.solid(x) - lift - y));
            step = Math.max(step, Math.abs(y - last));
            if (lift > 20) leaps++;
            relief = Math.max(relief, Math.abs(y - l.ground));
            last = y;
          }
        }
      expect(minY).toBeGreaterThanOrEqual(H === 580 ? 290 : 96);
      expect(maxY).toBeLessThanOrEqual(H - 171);
      expect(minLift).toBeGreaterThanOrEqual(-1e-9);
      expect(error).toBeCloseTo(0, 6);
      expect(step).toBeLessThan(5);
      expect(leaps).toBeGreaterThan(40);
      expect(relief).toBeGreaterThan(60);
    }
  });

  it('is level where one room hands over to the next', () => {
    const l = at(580);
    for (let room = 0; room < 11; room++)
      for (const x of [0.19, 0.5, 0.81]) {
        expect(terrain(state(room, 59.999), l, 1).floor(x)).toBeCloseTo(l.ground, 0);
        expect(terrain(state(room + 1, 0), l, 1).floor(x)).toBeCloseTo(l.ground, 0);
      }
  });

  it('moves with travel and softens for reduced motion', () => {
    const l = at(580);
    const a = terrain(state(4, 20), l, 1),
      b = terrain(
        {
          ...state(4, 20),
          travel: 4 * 60 * 0.42 + 20 * 0.42 + 0.1,
        } as unknown as State,
        l,
        1,
      );
    expect(b.floor(0.3)).toBeCloseTo(a.floor(0.4), 6);
    const calm = terrain(state(4, 20), l, 0);
    let full = 0,
      soft = 0;
    for (let x = 0; x <= 1; x += 0.01) {
      full = Math.max(full, Math.abs(a.floor(x) - l.ground));
      soft = Math.max(soft, Math.abs(calm.floor(x) - l.ground));
    }
    expect(full).toBeGreaterThan(10);
    expect(soft).toBeLessThan(full * 0.6);
  });
});
