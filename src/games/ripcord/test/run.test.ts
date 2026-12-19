import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { SetPieceId } from '../sim/types';
import { CHUNK, createLevel, seamY } from '../render/run/level';
import { createChoreo } from '../render/run/choreo';
import { inside, topAt } from '../render/run/physics';
import { createDirector } from '../render/run/director';
import { actorClip, project, type CamView } from '../render/run/camera';
import { layout } from '../render/layout';
import type { HeroPose, Solid } from '../render/run/types';

const THEMES: SetPieceId[] = ['bellyard', 'rooftops', 'kennel', 'market', 'foundry', 'procession', 'ferry', 'mirror', 'escape'];
const bodyOf = (m: HeroPose['move']) =>
  m === 'slide' || m === 'roll' ? 0.42 : m === 'flip' || m === 'double' || m === 'ledge' ? 0.55 : m === 'run' || m === 'sprint' || m === 'wallrun' ? 0.8 : 0.7;

/** Drive the choreographer like the director does at a steady sim speed. */
function ride(theme: SetPieceId, intensity: number, speed: number, seconds: number, seed = 7, boss?: string) {
  const level = createLevel(seed, [{ index: 0, theme, ...(boss ? { boss } : {}) }]);
  const c = createChoreo(level);
  const poses: HeroPose[] = [];
  let t = 0,
    nominal = 10;
  const t0 = performance.now();
  for (let i = 0; i < seconds * 60; i++) {
    t += 1 / 60;
    nominal += speed / 60;
    poses.push({ ...c.step(t, { nominal, speed, intensity }) });
  }
  return { level, poses, nominal, ms: (performance.now() - t0) / (seconds * 60) };
}

describe('RIPCORD run: level', () => {
  it('is deterministic and rooms meet at their seams', () => {
    for (const theme of THEMES) {
      const a = createLevel(11, [{ index: 2, theme }]),
        b = createLevel(11, [{ index: 2, theme }]);
      expect(JSON.stringify(a.solids(0, 200))).toBe(JSON.stringify(b.solids(0, 200)));
      for (let i = 1; i < 7; i++) {
        const x = i * CHUNK;
        const y = seamY(11, i);
        const left = a.solids(x - 0.5, x).some((s) => s.x1 >= x - 0.01 && Math.abs(topAt(s, s.x1) - y) < 0.01);
        const right = a.solids(x, x + 0.5).some((s) => s.x0 <= x + 0.01 && Math.abs(topAt(s, s.x0) - y) < 0.01);
        expect(left && right, `${theme} seam ${i}`).toBe(true);
      }
    }
  });

  it('builds several tiers per room (never a flat strip)', () => {
    for (const theme of THEMES) {
      const level = createLevel(5, [{ index: 0, theme }]);
      const tiers = (i: number) => new Set(level.span(i * CHUNK + 1, i * CHUNK + 1)[0].solids.map((s: Solid) => Math.round(s.top / 0.9)));
      for (let i = 0; i < 8; i++) {
        // Every room stands on at least two heights (plus a street, water, molten metal or a sheer drop below)…
        expect(tiers(i).size, `${theme} room ${i}`).toBeGreaterThanOrEqual(2);
        // …and the route never holds one line across two rooms.
        expect(new Set([...tiers(i), ...tiers(i + 1)]).size, `${theme} rooms ${i}-${i + 1}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('RIPCORD run: choreography', () => {
  it('work pacing never runs flat for long, never clips the level and keeps up with the sim', () => {
    for (const theme of THEMES) {
      const { level, poses, nominal } = ride(theme, 0.9, 8.5, 60);
      let flat = 0,
        maxFlat = 0,
        air = 0;
      for (const p of poses) {
        if (p.grounded && (p.move === 'run' || p.move === 'sprint')) maxFlat = Math.max(maxFlat, (flat += 1 / 60));
        else flat = 0;
        if (!p.grounded) air++;
        const hit = inside(level.solids(p.x - 1, p.x + 1), p.x, p.y + 0.002, bodyOf(p.move), 0.09, p.grounded ? 0.3 : 0);
        expect(hit, `${theme} at ${p.x.toFixed(2)},${p.y.toFixed(2)} ${p.move}`).toBeNull();
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      }
      expect(maxFlat, theme).toBeLessThanOrEqual(1.25);
      expect(air / poses.length, theme).toBeGreaterThan(0.45);
      expect(Math.abs(poses[poses.length - 1].x - nominal), theme).toBeLessThan(25);
    }
  });

  it('every air move lands on top of a solid', () => {
    for (const theme of THEMES) {
      const { level, poses } = ride(theme, 0.6, 8.5, 40);
      let landings = 0;
      for (let i = 1; i < poses.length; i++) {
        const a = poses[i - 1],
          p = poses[i];
        if (a.grounded || !p.grounded) continue;
        landings++;
        const on = level.solids(p.x - 0.5, p.x + 0.5).some((s) => p.x >= s.x0 - 1e-3 && p.x <= s.x1 + 1e-3 && Math.abs(topAt(s, p.x) - p.y) < 0.03);
        expect(on, `${theme} landing at ${p.x.toFixed(2)},${p.y.toFixed(2)}`).toBe(true);
      }
      expect(landings, theme).toBeGreaterThan(10);
    }
  });

  it('easy pacing is calmer than work, and recovery still moves', () => {
    const spin = (ps: HeroPose[]) => ps.filter((p) => p.move === 'flip' || p.move === 'double' || p.move === 'walljump').length;
    const work = ride('bellyard', 0.9, 8.5, 60).poses,
      easy = ride('bellyard', 0.15, 8.5, 60).poses;
    expect(spin(work)).toBeGreaterThan(spin(easy));
    expect(easy[easy.length - 1].x).toBeGreaterThan(400);
  });

  it('boss arenas have platforms to play on', () => {
    const { poses } = ride('procession', 0.9, 8.5, 30, 7, 'archbishop');
    const ys = poses.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(2.5);
  });

  it('is deterministic and cheap', () => {
    const a = ride('market', 0.9, 9, 30),
      b = ride('market', 0.9, 9, 30);
    expect(JSON.stringify(a.poses)).toBe(JSON.stringify(b.poses));
    expect(a.ms).toBeLessThan(1.5);
  });
});

describe('RIPCORD run: director and camera', () => {
  it('frames the hero and foes above the HUD, under 1.5 ms a frame', () => {
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    for (const [w, h] of [
      [1180, 820],
      [820, 1180],
    ]) {
      const l = layout(w, h, insets);
      const view: CamView = { w, h, top: l.y + l.world.top * l.scale, bottom: Math.min(h - insets.bottom, l.y + l.world.bottom * l.scale), px: 3 };
      // The actors' clip never reaches the HUD inset.
      expect(actorClip(view).h * view.px).toBeLessThanOrEqual(h - insets.bottom);
      const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 12 } });
      s.step(200 * 30);
      const d = createDirector();
      let ms = 0,
        n = 0,
        foes = 0,
        ymin = Infinity,
        ymax = -Infinity;
      for (let i = 0; i < 12 * 30; i++) {
        s.step(1);
        const st = s.sim.snapshot() as State;
        for (const k of [0, 0.5]) {
          const t = st.t + k / 30;
          const t0 = performance.now();
          const f = d.frame({ ...st, t, travel: st.travel + (k / 30) * st.velocity }, t, { dt: 1 / 60, motion: 1, view });
          ms += performance.now() - t0;
          n++;
          const [hx, hy] = project(f.camera, view, f.hero.x, f.hero.y);
          const [, head] = project(f.camera, view, f.hero.x, f.hero.y + 1);
          expect(hy, `hero feet at ${t.toFixed(2)}`).toBeLessThanOrEqual(view.bottom);
          expect(head).toBeGreaterThanOrEqual(view.top);
          expect(hx).toBeGreaterThan(0);
          expect(hx).toBeLessThan(w);
          ymin = Math.min(ymin, hy);
          ymax = Math.max(ymax, hy);
          for (const foe of f.foes) {
            expect(Number.isFinite(foe.x) && Number.isFinite(foe.y)).toBe(true);
            foes++;
          }
        }
      }
      expect(ms / n).toBeLessThan(1.5);
      expect(foes).toBeGreaterThan(0);
      // Real vertical camera travel: the hero moves around the band, not along one line.
      expect(ymax - ymin).toBeGreaterThan(40);
    }
  });
});
