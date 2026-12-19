// RIPCORD v3 Rite: the soul spells, the kill chain and the Afterimage, driven by the real sim through the real
// director into a recording 2D context (no canvas in node, so plates and glows skip; everything else draws).
import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { createDirector, type DirFrame } from '../render/run/director';
import { stageSize, viewOf } from '../render/paint/stage';
import { createRite, type Rite } from '../render/rite';
import { CUT, cutDeath } from '../render/rite/afterimage';
import { KillChain, RIP_LEAD, RIP_STEP, chainLength, ripBurstAt } from '../render/rite/chain';
import type { RiteFrame } from '../render/rite/ctx';

type Call = { fn: string; args: unknown[]; style: unknown; op: unknown };
/** A 2D context that records every call (and the fill style / composite op it was made with). */
function recorder() {
  const calls: Call[] = [];
  const state: Record<string | symbol, unknown> = { fillStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over' };
  const g = new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      return (...args: unknown[]) => {
        calls.push({ fn: String(k), args, style: t.fillStyle, op: t.globalCompositeOperation });
        return undefined;
      };
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { g, calls };
}

const STAGE = stageSize(1180, 820, 3, 92);
const OPTS = { minutes: 32, autopilot: 'triples' };

/** Ride seed 7 from `from` to `to` seconds, planning and drawing the rite every half sim tick. */
function ride(from: number, to: number, motion = 1, each?: (r: Rite, f: DirFrame, st: State, calls: Call[], t: number) => void) {
  const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: OPTS });
  s.step(from * 30);
  const d = createDirector();
  const rite = createRite();
  rite.setMotion(motion);
  const view = { w: 1180, h: 820, px: 3, top: 0, bottom: 820 - 92 };
  let last: RiteFrame | undefined;
  let ms = 0,
    frames = 0;
  for (let i = 0; i < (to - from) * 30; i++) {
    s.step(1);
    const st = s.sim.snapshot() as State;
    for (const k of [0, 0.5]) {
      const t = st.t + k / 30;
      rite.plan(st, t, last);
      const f = d.frame({ ...st, t, travel: st.travel + (k / 30) * st.velocity }, t, { dt: 1 / 60, motion, view, deathAt: rite.deathAt });
      const { g, calls } = recorder();
      const v = viewOf(STAGE, f.camera);
      const t0 = performance.now();
      rite.begin(g, v, STAGE, f, t);
      rite.plate(g);
      rite.back();
      rite.front();
      rite.light();
      ms += performance.now() - t0;
      frames++;
      each?.(rite, f, st, calls, t);
      last = f;
    }
  }
  rite.dispose();
  return { ms: ms / frames };
}

/** The first sacrifice (`shadow` fx) after `sec` on seed 7. */
function shadowAfter(sec: number) {
  const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: OPTS });
  s.step(sec * 30);
  for (let i = 0; i < 120 * 30; i++) {
    s.step(1);
    const f = (s.sim.snapshot() as State).fx.find((x) => x.kind === 'shadow' && x.at > sec);
    if (f) return f.at;
  }
  throw new Error('no sacrifice');
}
// seed 7 / follow-cue / triples sacrifices about once a minute; the one near 700 s is a Blood Moon (the evidence strip)
const SAC = shadowAfter(690);

describe('RIPCORD rite: timing', () => {
  it('kills the sacrifice victims along the cut, and the Rip in its order', () => {
    expect(cutDeath(10, 0)).toBeCloseTo(10 + CUT, 6);
    for (let r = 1; r < 20; r++) {
      expect(cutDeath(10, r)).toBeGreaterThanOrEqual(cutDeath(10, r - 1));
      expect(cutDeath(10, r)).toBeLessThanOrEqual(10 + CUT + 0.08 + 1e-9);
    }
    expect(ripBurstAt(5, 0)).toBeCloseTo(5 + RIP_LEAD, 6);
    expect(ripBurstAt(5, 3) - ripBurstAt(5, 2)).toBeCloseTo(RIP_STEP, 6);
  });
});

describe('RIPCORD rite: the kill chain', () => {
  it('stays hooked to the spine, continuous, and settles on the floor behind a runner', () => {
    const chain = new KillChain();
    // one long flat floor at y = 0
    const level = { span: () => [{ solids: [{ id: 1, x0: -100, x1: 1000, top: 0 }] }] };
    const frame = { t: 0, freeze: 0, level, hero: { x: 0, y: 0, vx: 8 } } as unknown as RiteFrame;
    const L = chainLength(12);
    for (let i = 0; i < 240; i++) {
      const t = i / 60;
      const ax = 8 * t,
        ay = 1.1 + Math.sin(t * 9) * 0.3; // a runner bobbing at 8 u/s
      chain.step(t, ax, ay, 12, { ...frame, t, hero: { ...frame.hero, x: ax } } as RiteFrame);
      expect(Math.hypot(chain.x[0] - ax, chain.y[0] - ay)).toBeLessThan(1e-6);
      let len = 0;
      for (let j = 1; j < chain.x.length; j++) {
        const seg = Math.hypot(chain.x[j] - chain.x[j - 1], chain.y[j] - chain.y[j - 1]);
        expect(Number.isFinite(seg)).toBe(true);
        len += seg;
      }
      // never stretched far past its rest length (no jump to a far tier)
      expect(len).toBeLessThan(chain.len * 1.25 + 0.05);
    }
    expect(chain.len).toBeCloseTo(L, 6);
    // trailing behind the runner, not ahead, and dragging on the floor (never through it)
    const n = chain.x.length - 1;
    expect(chain.x[n]).toBeLessThan(chain.x[0]);
    expect(Math.min(...chain.y)).toBeGreaterThanOrEqual(-0.05);
    expect(chain.y[n]).toBeLessThan(0.4);
  });
});

describe('RIPCORD rite: a ride through the Blood Moon sacrifice', () => {
  const shadows: Array<{ at: number; kills: number[] }> = [];
  const forbidden = new Set<string>();
  const offGrid: string[] = [];
  let flashFrames = 0;
  const stats = ride(Math.floor(SAC) - 4, Math.ceil(SAC) + 2, 1, (rite, f, st, calls, t) => {
    for (const fx of st.fx) if (fx.kind === 'shadow' && !shadows.some((s) => s.at === fx.at)) shadows.push({ at: fx.at, kills: [] });
    for (const c of calls) {
      if (/^(arc|arcTo|ellipse|stroke|strokeRect|strokeText|fillText|bezierCurveTo|quadraticCurveTo|createRadialGradient|createLinearGradient)$/.test(c.fn)) forbidden.add(c.fn);
      if (c.fn === 'fillRect' && !(c.args as number[]).every((n) => Number.isInteger(n))) offGrid.push(`fillRect ${JSON.stringify(c.args)}`);
      if (c.fn === 'drawImage' && c.args.length === 3 && !(c.args.slice(1) as number[]).every((n) => Number.isInteger(n))) offGrid.push(`drawImage at ${JSON.stringify(c.args.slice(1))}`);
      if (c.fn === 'fillRect' && c.style === '#fff4e0' && (c.args[2] as number) >= STAGE.w) flashFrames++;
    }
    void rite;
    void f;
    void t;
  });

  it('sees the sacrifice', () => {
    expect(shadows.length).toBeGreaterThan(0);
  });
  it('draws only whole pixels on the stage: no arcs, strokes, text or gradients', () => {
    expect([...forbidden]).toEqual([]);
    expect(offGrid.slice(0, 5)).toEqual([]);
  });
  it('flashes the sky on the cut (positive baseline for the reduced-motion check)', () => {
    expect(flashFrames).toBeGreaterThan(0);
  });
  it('stays well inside the frame budget (JS cost on a recording context)', () => {
    expect(stats.ms).toBeLessThan(2);
  });
});

describe('RIPCORD rite: sacrifice victims and reduced motion', () => {
  it('names every claimed victim a death on the cut', () => {
    const seen = new Map<number, { at: number }>();
    let shadowAt = NaN;
    ride(Math.floor(SAC) - 4, Math.ceil(SAC) + 2, 1, (rite, f, st) => {
      const sh = st.fx.find((fx) => fx.kind === 'shadow');
      if (sh) shadowAt = sh.at;
      for (const p of f.foes) {
        const d = rite.deathAt(p.id);
        if (d !== undefined && Number.isFinite(shadowAt) && d >= shadowAt + CUT - 1e-6 && d <= shadowAt + CUT + 0.08 + 1e-6) seen.set(p.id, { at: d });
      }
    });
    expect(Number.isFinite(shadowAt)).toBe(true);
    expect(seen.size).toBeGreaterThan(0);
  });
  it('shows the cut without any flash under reduced motion', () => {
    let flash = 0,
      cutLine = 0;
    ride(Math.floor(SAC) - 1, Math.ceil(SAC) + 2, 0, (_r, _f, _s, calls) => {
      for (const c of calls) {
        if (c.fn === 'fillRect' && c.style === '#fff4e0') flash++;
        if (c.op === 'lighter' && c.fn === 'fillRect' && (c.args[2] as number) >= STAGE.w) flash++;
        if (c.fn === 'fillRect' && c.style === '#ffffff') cutLine++;
      }
    });
    expect(flash).toBe(0);
    expect(cutLine).toBeGreaterThan(0); // the cut itself still draws
  });
});
