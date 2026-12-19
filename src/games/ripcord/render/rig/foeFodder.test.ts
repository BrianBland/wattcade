import { describe, expect, it } from 'vitest';
import type { FoePlace, Level, RunFrame, Solid, Strike } from '../run/types';
import { resample, type Raw } from './foeArt';
import { Gore } from './foeGore';
import { fodderArt, isFodder, Litter, type FodderBody } from './foeFodder';

const solids: Solid[] = [{ id: 1, kind: 'floor', x0: -5, x1: 5, top: 0, bottom: -2, variant: 0 }];
const level: Level = { span: () => [{ x0: -50, x1: 50, solids, features: [], district: 't', seed: 1 }], groundAt: () => 0 };
const frame = (t: number, strikes: Strike[] = [], freeze = 0): RunFrame => ({
  t,
  level,
  hero: { x: -1, y: 0, vx: 6, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 },
  strikes,
  foes: [],
  camera: { x: 0, y: 1, zoom: 100, shakeX: 0, shakeY: 0, roll: 0 },
  speed: 0,
  freeze,
});
const body = (id: number, extra: Partial<FodderBody>, reaction: FoePlace['reaction'] = 'dead', reactionS = 0): FodderBody =>
  ({ id, kind: 'monk', x: 0.5, y: 0, solidId: 1, facing: -1, reaction, reactionS, vx: 6, vy: 3, ...extra }) as FodderBody;
const strike = (id: number, victim: number, at: number): Strike => ({ id, kind: 'cleave', startAt: at - 0.12, contactAt: at, endAt: at + 0.4, weight: 1, victims: [victim] });

/** Step the gore world and the litter together at 60 Hz from t0 to t1. */
function run(gore: Gore, litter: Litter, t0: number, t1: number, strikes: Strike[] = []) {
  for (let t = t0; t <= t1 + 1e-9; t += 1 / 60) {
    const f = frame(t, strikes);
    gore.advance(f);
    litter.advance(f);
  }
}

describe('fodder and breakables', () => {
  it('knows fodder from sim foes and animates each gait on its own frames', () => {
    expect(isFodder(body(-1, { fodder: 'rat' }))).toBe(true);
    expect(isFodder(body(-2, { prop: 'urn' }))).toBe(true);
    expect(isFodder({ id: 3, kind: 'monk', x: 0, y: 0, solidId: 1, facing: -1, reaction: 'idle', reactionS: 0 })).toBe(false);
    // a rat scampers on both of its frames; a crow beats its wings (spread more often than folded)
    const rat = new Set<string>(),
      crow: string[] = [];
    for (let i = 0; i < 30; i++) {
      rat.add(fodderArt(body(-1, { fodder: 'rat' }, 'advance', i / 30)));
      crow.push(fodderArt(body(-4, { fodder: 'crow' }, 'advance', i / 30)));
    }
    expect([...rat].sort()).toEqual(['rat-attack', 'rat-idle']);
    expect(crow.filter((n) => n === 'crow-attack').length).toBeGreaterThan(crow.filter((n) => n === 'crow-idle').length);
    expect(crow).toContain('crow-idle');
    // within striking range the attack frame holds; a prop is always its intact cutout
    expect(fodderArt(body(-5, { fodder: 'novice' }, 'attack', 0.2))).toBe('novice-attack');
    expect(fodderArt(body(-6, { prop: 'pew' }, 'idle', 3))).toBe('pew');
  });

  it('flashes one frame, holds a struck body through its hitstop, and breaks a trampled one at once', () => {
    const gore = new Gore();
    const litter = new Litter(gore);
    const st = strike(1, -1, 1.0);
    litter.kill(body(-1, { fodder: 'novice' }), frame(1.0, [st]));
    litter.kill(body(-2, { fodder: 'rat' }), frame(1.0, [st]));
    expect(litter.dying.find((d) => d.id === -1)!.whiteUntil).toBeCloseTo(1 + 1 / 30, 6);
    run(gore, litter, 1.0, 1.05, [st]);
    // the trampled rat (no strike names it) is already apart; the struck novice still holds its hurt pose
    expect(litter.isDying(-2)).toBe(false);
    expect(litter.isDying(-1)).toBe(true);
    run(gore, litter, 1.05 + 1 / 60, 1.12, [st]);
    expect(litter.isDying(-1)).toBe(false);
    // reduced motion: no white frame, no smoke
    const calm = new Litter(new Gore());
    calm.motion = 0;
    calm.kill(body(-3, { fodder: 'imp' }), frame(2));
    expect(calm.dying[0].whiteUntil).toBe(2);
    run(calm['gore'] as Gore, calm, 2, 2.2);
    expect(calm.wisps.length).toBe(0);
  });

  it('dies its own way: feathers drift, wax splashes with smoke, a reliquary bursts with relic light', () => {
    const gore = new Gore();
    const litter = new Litter(gore);
    litter.kill(body(-1, { fodder: 'crow', y: 2 }), frame(0));
    litter.kill(body(-2, { fodder: 'imp' }), frame(0));
    litter.kill(body(-3, { prop: 'reliquary', x: 2 }), frame(0));
    run(gore, litter, 0, 0.05);
    const feathers = gore.pieces.filter((p) => p.bit === 'feather');
    expect(feathers.length).toBeGreaterThanOrEqual(12);
    expect(gore.pieces.filter((p) => p.bit === 'wax').length).toBeGreaterThan(0);
    expect(gore.drops.some((d) => d.fluid === 5)).toBe(true); // wax
    expect(gore.drops.filter((d) => d.fluid === 6).length).toBeGreaterThan(10); // relic motes
    expect(litter.wisps.length).toBeGreaterThan(0);
    // every death pops (the crow and imp in their own colours, sized to them), the reliquary with its relic light
    expect(litter.rays.length).toBe(3);
    const relic = litter.rays.find((r) => r.n === 8)!;
    expect(relic.c[1]).toBe('#ffd86a');
    const pops = litter.rays.filter((r) => r.n === 7);
    expect(pops.length).toBe(2);
    expect(pops[0].c).not.toEqual(pops[1].c);
    // positive baseline vs the drift: a gear thrown at the same moment falls much faster than a feather
    gore.spawnPiece('gear', 0, 2, 0, 0, 0);
    const gear = gore.pieces[gore.pieces.length - 1];
    const f0 = feathers.map((p) => p.y);
    run(gore, litter, 0.05 + 1 / 60, 0.35);
    const fell = feathers.map((p, i) => f0[i] - p.y);
    expect(2 - gear.y).toBeGreaterThan(0.6);
    expect(Math.max(...fell)).toBeLessThan(2 - gear.y);
    // everything settles on the floor (nothing sinks through it)
    run(gore, litter, 0.35 + 1 / 60, 4);
    for (const p of gore.pieces) expect(p.y).toBeGreaterThanOrEqual(-1e-6);
  });

  it('freezes smoke and the relic rays in hitstop', () => {
    const gore = new Gore();
    const litter = new Litter(gore);
    litter.kill(body(-3, { prop: 'reliquary' }), frame(0));
    run(gore, litter, 0, 0.1);
    const age = litter.rays[0].age;
    expect(age).toBeGreaterThan(0);
    for (let t = 0.1 + 1 / 60; t < 0.2; t += 1 / 60) litter.advance(frame(t, [], 0.1));
    expect(litter.rays[0].age).toBe(age);
  });

  it('lifts a near-black cutout (the crow) to a slate with a cool edge light', () => {
    // a 6×6 near-black square, resampled 1:1 plain, with and without the lift
    const data = new Uint8ClampedArray(6 * 6 * 4);
    for (let i = 0; i < 36; i++) data.set([18, 16, 24, 255], i * 4);
    const raw: Raw = { data, w: 6, h: 6, ax: 3, ay: 6, ref: 6, cx: 3 };
    const at = (r: { data: Uint8ClampedArray; w: number }, x: number, y: number) => [...r.data.subarray((y * r.w + x) * 4, (y * r.w + x) * 4 + 3)];
    const flat = resample(raw, 1, 'plain'),
      lit = resample(raw, 1, 'plain', true, 'crow-idle');
    const L = (c: number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    // inside: lifted and cooler; top edge: a much brighter rim than the rose one
    expect(L(at(lit, 3, 4))).toBeGreaterThan(L(at(flat, 3, 4)) + 20);
    expect(at(lit, 3, 4)[2]).toBeGreaterThan(at(lit, 3, 4)[0]);
    expect(L(at(lit, 3, 1))).toBeGreaterThan(L(at(flat, 3, 1)) + 30);
  });
});
