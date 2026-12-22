import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { layout } from '../render/layout';
import type { CamView } from '../render/run/camera';
import { createDirector, type DirFrame } from '../render/run/director';
import { CLEAR_HEAD, createLevel } from '../render/run/level';
import { inside, topAt } from '../render/run/physics';
import { HEAVY_ID, STAND_GAP } from '../render/run/stand';
import { crackOf, shieldPose } from '../render/run/standDraw';
import { PX, U } from '../render/run/tune';

const view = (w = 1180, h = 820): CamView => {
  const l = layout(w, h, { top: 0, left: 0, right: 0, bottom: 92 });
  return { w, h, top: l.y + l.world.top * l.scale, bottom: Math.min(h - 92, l.y + l.world.bottom * l.scale), px: PX };
};
type V8 = { heavy: { id: number; at: number; landed: number; suit: string } | null; marked: number; felled: { at: number; by: string } | null };
type Meet = { at: number; suit: string | null; seenBy: number; arrive: number; over: number; swings: Set<number>; end: string; phases: string[]; blows: number };

/** Ride `minutes` from `from` with the director drawing every tick, and note how each heavy was met. */
function ride(o: { seed: number; minutes: number; from?: number; to?: number; v8?: boolean; autopilot?: string }) {
  const s = createGameSession({
    game,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script: 'follow-cue' },
    seed: o.seed,
    simOpts: { minutes: o.minutes, v8: o.v8 ?? true, ...(o.autopilot ? { autopilot: o.autopilot } : {}) },
  });
  const d = createDirector();
  const v = view();
  s.step((o.from ?? 0) * 30);
  const meets: Meet[] = [];
  let cur: Meet | null = null,
    last = -1,
    held = 0,
    frames = 0;
  let prev: DirFrame | null = null;
  let still = 0;
  for (let i = 0; i < ((o.to ?? o.minutes * 60) - (o.from ?? 0)) * 30; i++) {
    s.step(1);
    const st = s.sim.snapshot() as State;
    const f = d.frame(st as never, st.t, { dt: 1 / 30, motion: 1, view: v });
    frames++;
    const sim = (st as unknown as { v8: V8 | null }).v8;
    if (sim?.heavy) held++;
    const b = f.stand;
    if (b) {
      expect(f.foes.some((q) => q.id === b.id && q.id >= HEAVY_ID)).toBe(true);
      if (b.id !== last) {
        last = b.id;
        cur = { at: sim?.heavy?.at ?? sim!.marked, suit: b.suit, seenBy: Infinity, arrive: Infinity, over: -Infinity, swings: new Set(), end: '', phases: [], blows: 0 };
        meets.push(cur);
      }
      const c = cur!;
      if (c.phases[c.phases.length - 1] !== b.phase) c.phases.push(b.phase);
      c.blows = b.blows;
      const at = b.x - STAND_GAP;
      if (b.phase === 'wait' || b.phase === 'hold') {
        // (one waiting on another floor of a tower is not in front of him yet)
        if (!b.turned && Math.abs(f.hero.y - b.y) < 3) c.over = Math.max(c.over, f.hero.x - at);
        if (b.x - 1 < f.camera.x + v.w / 2 / f.camera.zoom) c.seenBy = Math.min(c.seenBy, st.t);
        if (Math.abs(f.hero.x - at) < 0.3 && Math.abs(f.hero.y - b.y) < 0.15) c.arrive = Math.min(c.arrive, st.t);
        // While it holds him he stands: the camera does not run on.
        if (b.phase === 'hold' && prev?.stand?.phase === 'hold' && st.t > c.arrive + 0.6) still = Math.max(still, Math.abs(f.camera.x - prev.camera.x));
      } else c.end = b.phase;
      for (const q of f.swings) if (q.victims.includes(b.id) && q.contactAt <= st.t) c.swings.add(q.id);
    }
    prev = f;
  }
  return { meets, held, frames, still, d };
}

describe('RIPCORD v8 heavies in the road', () => {
  const run = ride({ seed: 3, minutes: 20, to: 620, autopilot: 'boost' });
  const met = run.meets.filter((m) => m.end);

  it('gives every marked heavy a body, in the suit it asks for, before it plants', () => {
    expect(met.length).toBeGreaterThan(8);
    for (const m of met) {
      expect(m.suit, `suit at ${m.at}`).toBeTruthy();
      expect(m.phases.slice(0, 2)).toEqual(['wait', 'hold']);
    }
    // seen on its way in: on screen before it plants, nearly always
    expect(met.filter((m) => m.seenBy < m.at).length / met.length).toBeGreaterThan(0.75);
  });

  it('stops the hero in front of it: he never runs past, and he is there soon after it plants', () => {
    for (const m of met) {
      expect(m.over, `past the one at ${m.at.toFixed(1)}`).toBeLessThan(0.25);
      expect(m.arrive - m.at, `reaches the one at ${m.at.toFixed(1)}`).toBeLessThan(1.8);
    }
    expect(run.still).toBeLessThan(0.2);
  });

  it('swings at it, and it ends broken or shouldering past', () => {
    for (const m of met) expect(m.swings.size, `swings at ${m.at.toFixed(1)}`).toBeGreaterThan(1);
    for (const m of met) expect(['broken', 'past']).toContain(m.end);
    expect(met.some((m) => m.end === 'broken')).toBe(true);
    expect(met.some((m) => m.blows > 2)).toBe(true);
  });

  it('stands nothing in the road with v8 off', () => {
    const off = ride({ seed: 3, minutes: 20, from: 100, to: 260, v8: false });
    expect(off.held).toBe(0);
    expect(off.meets).toHaveLength(0);
  });
});

describe('RIPCORD run: a clearing', () => {
  it('cuts one flat, open deck into any district and leaves the rest standing', () => {
    let trimmed = 0;
    for (const theme of ['bellyard', 'rooftops', 'kennel', 'market', 'foundry', 'ferry', 'mirror', 'escape', 'choir'] as const)
      for (const x0 of [31, 50.5, 79]) {
        const level = createLevel(77, [{ index: 0, theme }]);
        const before = level.solids(x0 - 12, x0 + 22).map((s) => ({ ...s }));
        const like = before.find((s) => s.x1 > x0 + 4 && s.x0 < x0 + 4) ?? before[0];
        const y = topAt(like, Math.max(like.x0, Math.min(like.x1, x0 + 4)));
        const rev = level.span(x0, x0)[0].rev ?? 0;
        const deck = level.clearing(x0, x0 + 8, y, { like });
        expect(level.span(x0, x0)[0].rev ?? 0).toBeGreaterThan(rev);
        const near = level.solids(x0 - 12, x0 + 22);
        for (let x = x0 + 0.25; x < x0 + 7.75; x += 0.3) {
          expect(deck.some((s) => x >= s.x0 && x <= s.x1 && s.top === y)).toBe(true);
          expect(inside(near, x, y + 0.02, CLEAR_HEAD - 0.1, 0.02), `${theme} open at ${x.toFixed(1)}`).toBeNull();
        }
        // Outside the cut every surface is where it was.
        for (const x of [x0 - 6, x0 - 2, x0 + 10, x0 + 14]) {
          const top = (list: typeof before) => Math.max(-Infinity, ...list.filter((s) => x > s.x0 && x < s.x1).map((s) => topAt(s, x)));
          expect(top(near), `${theme} at ${x}`).toBeCloseTo(top(before), 5);
        }
        if (near.length !== before.length) trimmed++;
        // Ids stay unique (the gore and the placer key on them).
        expect(new Set(near.map((s) => s.id)).size).toBe(near.length);
      }
    expect(trimmed).toBeGreaterThan(5);
  });
});

describe('RIPCORD run: the shield', () => {
  it('cracks as its armour goes, and moves only with the slam and the shove', () => {
    expect([1, 0.8, 0.5, 0.2, 0].map(crackOf)).toEqual([0, 1, 3, 4, 5]);
    expect(shieldPose({ phase: 'wait', inS: 1, phaseS: 0 }, 9).dy).toBeGreaterThan(0.2);
    expect(shieldPose({ phase: 'hold', inS: 0, phaseS: 1 }, 9)).toEqual({ dx: 0, dy: 0 });
    expect(shieldPose({ phase: 'hold', inS: 0, phaseS: 1 }, 0.4).dx).toBeGreaterThan(0.2);
    expect(U).toBeGreaterThan(0);
  });
});
