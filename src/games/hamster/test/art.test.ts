import { describe, expect, it } from 'vitest';
import { ferret, gerbil, guineaPig, treadmill } from '../render/critters';
import { gymStation, type GymKind } from '../render/gym';
import { ferretRun, ferretRunIcon } from '../render/turbine';
import { inventoryArt } from '../render/art';
import { SCENES, type SceneState } from '../render/scenes';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import type { HamsterSnapshot } from '../sim/sim';

/** A 2D context stand-in that fails on any non-finite numeric argument. */
function fakeCtx() {
  const bad: string[] = [];
  const grad = { addColorStop() {} };
  const target: Record<string, unknown> = { globalAlpha: 1, measureText: () => ({ width: 10 }), createLinearGradient: () => grad, createRadialGradient: () => grad };
  const ctx = new Proxy(target, {
    get(t, k: string) {
      if (k in t) return t[k];
      return (...args: unknown[]) => { if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) bad.push(k); };
    },
    set(t, k: string, v) { t[k] = v; return true; },
  });
  return { g: ctx as unknown as CanvasRenderingContext2D, bad };
}

describe('workforce art', () => {
  it('draws every critter, gym station and turbine with finite geometry, riding and stopped', () => {
    const { g, bad } = fakeCtx();
    for (const stopped of [false, true]) for (const t of [0, 1.7, 33.3]) {
      gerbil(g, 50, 50, 30, t * 5, { sleep: stopped, hardhat: true, vest: true, sign: 'STRIKE!' }, t);
      guineaPig(g, 50, 50, 30, t * 5, { sleep: stopped, sweatband: true, sign: 'STRIKE!' }, t, 3);
      ferret(g, 50, 50, 30, t * 9, { sleep: stopped }, t);
      treadmill(g, 50, 50, 60, t, stopped);
      for (const k of ['press', 'squat', 'deadlift', 'curl'] as GymKind[]) gymStation(g, 50, 80, 30, k, t, { stopped, phase: 1 });
      for (let k = 0; k < 4; k++) ferretRun(g, -10, 660, 400, 17, t, stopped ? 0 : 1, stopped, k);
      ferretRunIcon(g, t);
    }
    for (let i = 0; i < 6; i++) inventoryArt(g, `gen:${i}`, 0, 0, 56);
    expect(bad).toEqual([]);
  });

  it('frames ferretRunIcon pipe endpoints inside the 56-unit shop icon box', () => {
    const pipeXs: number[] = [];
    const grad = { addColorStop() {} };
    const ctx = new Proxy({
      measureText: () => ({ width: 10 }), createLinearGradient: () => grad, createRadialGradient: () => grad,
      bezierCurveTo(_c1x: number, _c1y: number, _c2x: number, _c2y: number, x: number) { pipeXs.push(x); },
      moveTo(x: number, y: number) { if (Math.abs(y - 33) < 0.01) pipeXs.push(x); },
    } as Record<string, unknown>, {
      get(t, k: string) { return k in t ? t[k] : () => {}; },
      set(t, k: string, v) { t[k] = v; return true; },
    });
    ferretRunIcon(ctx as unknown as CanvasRenderingContext2D, 0.9);
    expect(pipeXs.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...pipeXs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...pipeXs)).toBeLessThanOrEqual(56);
  });
});

/** A snapshot in `era` with `owned` of each of that era's generators (earlier ones at 3). */
function snapshotAt(era: number, owned: number): HamsterSnapshot {
  const gens = Array.from({ length: (era + 1) * 3 }, (_, i) => i < 3 ? 12 : i >= era * 3 ? owned : 3);
  const profile = testProfile({ gameData: { hamster: { v: 1, gens, bank: 10 ** (5 + era * 4), life: 1e32, maxEra: era } } });
  const s = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'z2' }, seed: 3 });
  s.step(5);
  return s.sim.snapshot() as HamsterSnapshot;
}

describe('era scenes', () => {
  it('draw startup through galaxy with finite geometry: empty, owned and maxed, riding and stopped, with vibes', () => {
    const { g, bad } = fakeCtx();
    for (let era = 2; era < 8; era++) for (const owned of [1, 3, 40]) {
      const s = snapshotAt(era, owned);
      for (const stopped of [false, true]) for (const vibes of [[], ['rgb', 'hypno'], ['vapor']]) for (const [w, h] of [[636, 666], [390, 300]]) {
        const st: SceneState = { s, time: 37.3, spin: 123.4, speed: stopped ? 0 : 1.2, vibes: new Set(vibes), strikeOn: false, stopped, hue: 200, delivery: 0.5 };
        SCENES[s.era](g, { x: 0, y: 0, w, h }, st);
      }
    }
    expect(bad).toEqual([]);
  });

  it('reaches every late era in the fixtures (no vacuous pass)', () => {
    expect([2, 3, 4, 5, 6, 7].map((e) => snapshotAt(e, 3).era)).toEqual([2, 3, 4, 5, 6, 7]);
  });
});
