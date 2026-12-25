// RIPCORD v3 Rite: the soul spells, the kill chain and the Afterimage, driven by the real sim through the real
// director into a recording 2D context (no canvas in node, so plates and glows skip; everything else draws).
import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { createDirector, type DirFrame } from '../render/run/director';
import { stageSize, viewOf } from '../render/paint/stage';
import { createRite, type Rite } from '../render/rite';
import { Afterimage, DRAW, FINISHER_S, HOPS, HOP_S, KNEEL, RELEASE, SPLIT, cutDeath, drainAlpha } from '../render/rite/afterimage';
import { SPECS } from '../render/rig/foeKinds';
import { KillChain, RIP_LEAD, RIP_STEP, chainLength, ripBurstAt } from '../render/rite/chain';
import type { RiteFrame } from '../render/rite/ctx';
import { PX } from '../render/run/tune';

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

const STAGE = stageSize(1180, 820, PX, 92);
const OPTS = { minutes: 32, autopilot: 'triples' };

/** Ride seed 7 from `from` to `to` seconds, planning and drawing the rite every half sim tick. */
function ride(from: number, to: number, motion = 1, each?: (r: Rite, f: DirFrame, st: State, calls: Call[], t: number) => void) {
  const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: OPTS });
  s.step(from * 30);
  const d = createDirector();
  const rite = createRite();
  rite.setMotion(motion);
  const view = { w: 1180, h: 820, px: PX, top: 0, bottom: 820 - 92 };
  let last: RiteFrame | undefined;
  const times: number[] = [];
  for (let i = 0; i < (to - from) * 30; i++) {
    s.step(1);
    const st = s.sim.snapshot() as State;
    for (const k of [0, 0.5]) {
      const t = st.t + k / 30;
      rite.plan(st, t, last);
      // as the renderer does: the rite may hold the world (the Afterimage), then moves the hero and lifts the impaled
      const f = rite.override(d.frame({ ...st, t, travel: st.travel + (k / 30) * st.velocity }, t, { dt: 1 / 60, motion, view, deathAt: rite.deathAt, hold: rite.holding(t) }));
      const { g, calls } = recorder();
      const v = viewOf(STAGE, f.camera);
      const t0 = performance.now();
      rite.begin(g, v, STAGE, f, t);
      rite.plate(g);
      rite.back();
      rite.front();
      rite.light();
      times.push(performance.now() - t0);
      each?.(rite, f, st, calls, t);
      last = f;
    }
  }
  rite.dispose();
  // the median frame: a loaded CI runner stalls a few frames (GC, other workers) by tens of ms, which swamps a mean
  times.sort((a, b) => a - b);
  return { ms: times[times.length >> 1] ?? 0 };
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
    expect(cutDeath(10, 0)).toBeCloseTo(10 + SPLIT, 6);
    for (let r = 1; r < 20; r++) {
      expect(cutDeath(10, r)).toBeGreaterThanOrEqual(cutDeath(10, r - 1));
      expect(cutDeath(10, r)).toBeLessThanOrEqual(10 + SPLIT + 0.08 + 1e-9);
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

describe('RIPCORD rite: the Afterimage flash-step', () => {
  // a long flat floor at y = 0; the camera shows x -7..11 (no stage drawn yet: the camera's ±9 u)
  const level = { span: () => [{ solids: [{ id: 1, x0: -100, x1: 1000, top: 0 }] }] };
  const hero = { x: 0, y: 0, vx: 8, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };
  const foe = (id: number, kind: string, x: number) => ({ id, kind, x, y: 0, solidId: 1, facing: -1, reaction: 'advance', reactionS: 0 });
  const foes = [foe(1, 'monk', 3), foe(2, 'brute', 6.5), foe(4, 'hound', -4), foe(3, 'monk', 40)];
  const frame = { t: 10, hero, level, strikes: [], freeze: 0, foes, camera: { x: 2, y: 1, zoom: 90, shakeX: 0, shakeY: 0 } } as unknown as RiteFrame;
  const a = new Afterimage();
  const cuts = new Map<number, string>();
  a.start(10, 'Blood', 4, [1, 2, 3, 4].map((id, r) => ({ id, at: cutDeath(10, r) })), (id, kind) => cuts.set(id, kind));
  // sample the hero the rite places, frame by frame (240 Hz)
  const xs: Array<{ t: number; x: number | null }> = [];
  for (let t = 9.9; t < 10 + RELEASE + 0.2; t += 1 / 240) xs.push({ t, x: a.heroOverride({ ...frame, t }, t, 1)?.hero.x ?? null });
  const held = xs.filter((p) => p.x !== null);
  // runs of one place: stance (home), each hop, the kneel (home)
  const runs: Array<{ x: number; t0: number; t1: number }> = [];
  for (const p of held) {
    const last = runs[runs.length - 1];
    if (last && Math.abs(last.x - p.x!) < 1e-9) last.t1 = p.t;
    else runs.push({ x: p.x!, t0: p.t, t1: p.t });
  }

  it('moves the hero only while it holds the world, and never out of view', () => {
    expect(held[0].t).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(held[held.length - 1].t).toBeLessThan(10 + RELEASE);
    for (const p of held) {
      expect(p.x!).toBeGreaterThan(-7);
      expect(p.x!).toBeLessThan(11);
    }
    expect(FINISHER_S).toBeLessThanOrEqual(1.8);
  });
  // where he holds each cut (the last part of every hop, after the glide)
  const spotsOf = (af: Afterimage, fr: RiteFrame) =>
    Array.from({ length: HOPS }, (_, i) => {
      const t = 10 + DRAW + (i + 0.8) * HOP_S;
      return af.heroOverride({ ...fr, t }, t, 1)!.hero;
    });
  const bodyGap = (kind: string) => 0.45 + 0.35 * SPECS[kind as keyof typeof SPECS].w - 1e-6;
  // clear of a foe's body: beside it, or up over its head
  const clear = (h: { x: number; y: number }, f: { x: number; y: number; kind: string }) =>
    Math.abs(f.x - h.x) >= bodyGap(f.kind) || h.y >= f.y + SPECS[f.kind as keyof typeof SPECS].h + 0.25;
  it('flash-steps without a pause: HOPS steps fill the time from the draw to the kneel, each clear of its foe', () => {
    const near = (x: number) => foes.reduce((b, f) => (Math.abs(f.x - x) < Math.abs(b.x - x) ? f : b));
    const spots = spotsOf(a, frame);
    for (const h of spots) expect(clear(h, near(h.x))).toBe(true);
    // every foe in view takes a cut (hound, monk, brute); the one at 40 is off screen
    expect([...new Set(spots.map((h) => near(h.x).id))].sort()).toEqual([1, 2, 4]);
    // no dead hover: before the kneel he is never in one place for longer than a hop
    const K = 10 + SPLIT - KNEEL;
    for (const r of runs.filter((q) => q.t0 < K - 1e-6)) expect(r.t1 - r.t0).toBeLessThanOrEqual(HOP_S + 1e-6);
    expect(DRAW + HOPS * HOP_S + KNEEL).toBeCloseTo(SPLIT, 9);
    // the iaido beat: home and still from the kneel to the split, and short (tension, not a wait)
    expect(KNEEL).toBeLessThanOrEqual(0.25);
    const kneel = runs.find((q) => q.t1 >= 10 + SPLIT - 1 / 240 - 1e-9)!;
    expect(kneel.x).toBe(0);
    expect(kneel.t0).toBeLessThanOrEqual(K + 1 / 240 + 1e-6);
  });
  it('one foe in view takes every cut, criss-crossing it and up over it', () => {
    const one = { ...frame, foes: [foe(1, 'monk', 3)] } as unknown as RiteFrame;
    const b = new Afterimage();
    b.start(10, 'Maw', 3, [{ id: 1, at: cutDeath(10, 0) }], () => {});
    const spots = spotsOf(b, one);
    for (const h of spots) expect(clear(h, { x: 3, y: 0, kind: 'monk' })).toBe(true);
    expect(new Set(spots.map((h) => Math.sign(h.x - 3))).size).toBe(2);
    expect(spots.filter((h) => h.y > 0.5).length).toBeGreaterThan(0);
    expect(spots.filter((h) => h.y === 0).length).toBeGreaterThan(0);
  });
  it('drains to ink by the same fraction every frame (inside the photosensitivity step)', () => {
    const T = 0.25;
    let prev = 1;
    for (let f = 1; f <= 9; f++) {
      const keep = 1 - drainAlpha(f / 30, T) * (1 - T);
      expect(keep / prev).toBeGreaterThanOrEqual(0.77);
      prev = keep;
    }
    expect(drainAlpha(0.2, T)).toBeCloseTo(1, 9);
    expect(drainAlpha(0, T)).toBe(0);
  });
  it('names the cut of every foe it steps to; one off screen dies on the split all the same', () => {
    expect([...cuts.keys()].sort()).toEqual([1, 2, 4]);
    expect(cutDeath(10, 3)).toBeLessThanOrEqual(10 + SPLIT + 0.04 + 1e-9);
  });
  it('caught mid-jump, he kneels on the floor under him and springs back up to his run through the flood', () => {
    const air = { ...frame, hero: { ...hero, y: 3.5, grounded: false, move: 'jump' } } as unknown as RiteFrame;
    const b = new Afterimage();
    b.start(10, 'Blood', 4, [1, 2].map((id, r) => ({ id, at: cutDeath(10, r) })), () => {});
    const at = (t: number) => b.heroOverride({ ...air, t }, t, 1)?.hero;
    // positive baseline: the stance holds him where he was
    expect(at(10.01)!.y).toBe(3.5);
    const kneel = at(10 + SPLIT - 0.05)!;
    expect(kneel.y).toBe(0);
    expect(kneel.grounded).toBe(true);
    // rising: between the kneel and his run, climbing, and nearly home by the release
    let prev = 0;
    for (let t = 10 + SPLIT + 0.04; t < 10 + RELEASE; t += 1 / 120) {
      const y = at(t)!.y;
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(y).toBeLessThanOrEqual(3.5 + 1e-9);
      prev = y;
    }
    expect(prev).toBeGreaterThan(3.2);
  });
});

describe('RIPCORD rite: a ride through the Blood Moon sacrifice', () => {
  const shadows: Array<{ at: number; kills: number[] }> = [];
  const forbidden = new Set<string>();
  const offGrid: string[] = [];
  let washFrames = 0,
    whiteout = 0,
    heldFrames = 0,
    outOfView = 0;
  const stats = ride(Math.floor(SAC) - 4, Math.ceil(SAC) + 2, 1, (rite, f, st, calls, t) => {
    for (const fx of st.fx) if (fx.kind === 'shadow' && !shadows.some((s) => s.at === fx.at)) shadows.push({ at: fx.at, kills: [] });
    let wash = false;
    for (const c of calls) {
      if (/^(arc|arcTo|ellipse|stroke|strokeRect|strokeText|fillText|bezierCurveTo|quadraticCurveTo|createRadialGradient|createLinearGradient)$/.test(c.fn)) forbidden.add(c.fn);
      if (c.fn === 'fillRect' && !(c.args as number[]).every((n) => Number.isInteger(n))) offGrid.push(`fillRect ${JSON.stringify(c.args)}`);
      if (c.fn === 'drawImage' && c.args.length === 3 && !(c.args.slice(1) as number[]).every((n) => Number.isInteger(n))) offGrid.push(`drawImage at ${JSON.stringify(c.args.slice(1))}`);
      if (c.fn === 'fillRect' && c.op === 'saturation') wash = true;
      // a light or pale fill over the whole stage is a whiteout
      if (c.fn === 'fillRect' && (c.args[2] as number) >= STAGE.w && (c.args[3] as number) >= STAGE.h * 0.9 && (c.op === 'lighter' || c.style === '#fff4e0' || c.style === '#ffffff')) whiteout++;
    }
    if (wash) washFrames++;
    if (rite.holding(t)) {
      heldFrames++;
      const v = viewOf(STAGE, f.camera);
      if (f.hero.x < v.x0 || f.hero.x > v.x1) outOfView++;
    }
  });

  it('sees the sacrifice', () => {
    expect(shadows.length).toBeGreaterThan(0);
  });
  it('draws only whole pixels on the stage: no arcs, strokes, text or gradients', () => {
    expect([...forbidden]).toEqual([]);
    expect(offGrid.slice(0, 5)).toEqual([]);
  });
  it('drains the world to ink and holds it (positive baseline for the reduced-motion check)', () => {
    expect(washFrames).toBeGreaterThan(20);
    expect(heldFrames).toBeGreaterThan(20);
  });
  it('never whites out the stage, and keeps the hero in view through the flash-step', () => {
    expect(whiteout).toBe(0);
    expect(outOfView).toBe(0);
  });
  it('stays well inside the frame budget (JS cost on a recording context)', () => {
    expect(stats.ms).toBeLessThan(2); // median frame
  });
});

describe('RIPCORD rite: hitstop', () => {
  it('holds every layer on its frame while the world is frozen on a contact', () => {
    // consecutive render frames frozen on the same contact (same camera) draw exactly the same calls
    let prev: { sig: string; cam: string; fx: number } | null = null;
    let pairs = 0,
      moved = 0,
      live = 0;
    ride(30, 60, 1, (rite, f, st, calls, t) => {
      const sig = JSON.stringify(calls.map((c) => [c.fn, c.args.filter((x) => typeof x !== 'object'), c.style, c.op]));
      const cam = JSON.stringify(f.camera);
      const fx = st.fx.length ? st.fx[st.fx.length - 1].id : -1;
      if (f.freeze > 0 && !rite.holding(t)) {
        if (prev && prev.cam === cam && prev.fx === fx) {
          pairs++;
          if (prev.sig !== sig) moved++;
        }
        prev = { sig, cam, fx };
      } else {
        if (prev && prev.sig !== sig) live++;
        prev = null;
      }
    });
    expect(pairs).toBeGreaterThan(10);
    expect(moved).toBe(0);
    expect(live).toBeGreaterThan(0); // (and it does move when not frozen)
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
        if (d !== undefined && Number.isFinite(shadowAt) && d >= shadowAt + SPLIT - 1e-6 && d <= shadowAt + SPLIT + 0.08 + 1e-6) seen.set(p.id, { at: d });
      }
    });
    expect(Number.isFinite(shadowAt)).toBe(true);
    expect(seen.size).toBeGreaterThan(0);
  });
  it('plays the whole sequence without any flash under reduced motion', () => {
    let flash = 0,
      wash = 0,
      held = 0;
    ride(Math.floor(SAC) - 1, Math.ceil(SAC) + 2, 0, (rite, _f, _s, calls, t) => {
      if (rite.holding(t)) held++;
      for (const c of calls) {
        if (c.fn === 'fillRect' && (c.style === '#fff4e0' || c.style === '#ffffff') && (c.args[2] as number) >= STAGE.w) flash++;
        if (c.op === 'lighter' && c.fn === 'fillRect') flash++;
        if (c.fn === 'fillRect' && c.op === 'saturation') wash++;
      }
    });
    expect(flash).toBe(0);
    expect(wash).toBeGreaterThan(0); // the world still drains to ink
    expect(held).toBeGreaterThan(20); // and the hero still flash-steps through it
  });
});
