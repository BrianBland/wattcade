import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { layout } from '../render/layout';
import type { Track } from '../render/effects';
import { effects, MAX_GIBS } from '../render/effects';
import { hero } from '../render/cast';
import { FINISHER_S, drawFinisher, haloTeeth, strikeDelay } from '../render/finishers';

/** A 2D context stand-in that records what matters and ignores the rest. */
function recorder() {
  const log = { composite: [] as string[], alpha: [] as number[], calls: 0, rotates: 0 };
  const grad = { addColorStop() {} };
  const target: Record<string, unknown> = { globalAlpha: 1 };
  const g = new Proxy(target, {
    get(_, k) {
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => grad;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k in target) return target[k as string];
      return (..._args: unknown[]) => {
        log.calls++;
        if (k === 'rotate') log.rotates++;
      };
    },
    set(_, k, v) {
      target[k as string] = v;
      if (k === 'globalCompositeOperation') log.composite.push(v as string);
      if (k === 'globalAlpha') log.alpha.push(v as number);
      return true;
    },
  });
  return { g: g as unknown as CanvasRenderingContext2D, log };
}

function stateAfterCast(seed: number) {
  const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed });
  s.step(150 * 30);
  s.sim.receive?.('cast');
  // The jackpot's reels land, then the finisher fires (1.14 s, 1.44 s with a tease on the last reel).
  while (!(s.sim.snapshot() as State).fx.some((f) => f.kind === 'shadow')) s.step(1);
  return { session: s, snap: s.sim.snapshot() as State };
}

/** The overlays' floor: a flat street at the old framing (the world draws the real level underneath). */
const flatTrack = (l: { ground: number }): Track => ({ floor: () => l.ground, solid: () => l.ground, jump: () => 0, top: l.ground });

describe('RIPCORD finishers', () => {
  it('halo teeth fly off on the unclasp and grow back in the aftermath', () => {
    const at = 10;
    const fx = [{ id: 1, at, travel: 0, x: 0.25, kind: 'shadow' as const, power: 2, soul: 'Wolf' as const, weight: 0 as const }];
    const teeth = (t: number) => haloTeeth({ t, fx });
    expect(teeth(at - 0.1)).toBe(6);
    expect(teeth(at + 0.01)).toBe(5);
    expect(teeth(at + 0.3)).toBe(0);
    expect(teeth(at + 1)).toBe(0);
    expect(teeth(at + FINISHER_S - 0.05)).toBe(6);
  });

  it('wolf and storm moves reach victims left to right inside the window', () => {
    for (const soul of ['Wolf', 'Storm'] as const) {
      const d = [0.3, 0.5, 0.7, 0.95].map((x) => strikeDelay(soul, x, 0));
      for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThanOrEqual(d[i - 1]);
      expect(d[0]).toBeGreaterThan(0.25);
      expect(d[d.length - 1]).toBeLessThan(1.5);
    }
  });

  // Every family, drawn over a real ride with the sacrifice's soul and strength swapped in.
  for (const [soul, power] of [
    ['Wolf', 2],
    ['Storm', 3],
    ['Bell', 1],
    ['Blood', 4],
    ['Wolf', 5],
  ] as const)
    it(`draws the ${soul} ×${power} sacrifice in every beat, and never inverts without motion`, () => {
      const { session, snap } = stateAfterCast(7);
      expect(snap.fx.some((f) => f.kind === 'shadow'), 'sacrifice fired').toBe(true);
      const l = layout(1180, 728, { top: 0, right: 0, bottom: 92, left: 0 });
      const as = (raw: State): State => ({
        ...raw,
        fx: raw.fx.map((f) => (f.kind === 'shadow' ? { ...f, soul, power } : f)),
      });
      for (const motion of [1, 0]) {
        const { g, log } = recorder();
        for (let i = 0; i < 72; i++) {
          const s = as(session.sim.snapshot() as State);
          const track = flatTrack(l);
          drawFinisher(g, s, l, motion, track, 'back');
          hero(g, s, l.W * 0.19, track.floor(0.19), 1, false, 0, motion);
          effects(g, s, l, motion, track);
          drawFinisher(g, s, l, motion, track, 'front');
          session.step(1);
        }
        expect(log.calls).toBeGreaterThan(1000);
        expect(log.alpha.every((a) => Number.isFinite(a))).toBe(true);
        const inverted = log.composite.includes('difference');
        if (motion) expect(inverted).toBe(power === 5);
        else expect(inverted).toBe(false);
      }
    });

  it('draws a knockback tumble without throwing, in both motion modes', () => {
    const { snap } = stateAfterCast(7);
    const knock = { ...snap.fx[0], id: 999, at: snap.t - 0.3, kind: 'knock' as const };
    const s = { ...snap, fx: [...snap.fx, knock] } as State;
    const l = layout(820, 1088, { top: 0, right: 0, bottom: 92, left: 0 });
    for (const motion of [1, 0]) {
      const { g, log } = recorder();
      const track = flatTrack(l);
      hero(g, s, l.W * 0.19, track.floor(0.19), 1, false, 0, motion);
      effects(g, s, l, motion, track);
      expect(log.rotates).toBeGreaterThan(0);
    }
  });

  it('keeps the gib budget bounded', () => {
    expect(MAX_GIBS).toBeLessThanOrEqual(200);
  });
});
