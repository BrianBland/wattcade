import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { SetPieceId } from '../sim/types';
import { CHUNK, createLevel, seamY } from '../render/run/level';
import { createChoreo } from '../render/run/choreo';
import { inside, topAt } from '../render/run/physics';
import { createDirector, slopStep, SLOP_DELAY, SLOP_RAMP } from '../render/run/director';
import { actorClip, baseU, project, RunCamera, type CamView } from '../render/run/camera';
import type { HeroPose, Solid } from '../render/run/types';
import { barrierFor, crashKick, createCrash } from '../render/run/crash';
import { GATE } from '../render/run/gateDraw';
import { PX } from '../render/run/tune';
import { drawYanks } from '../render/run/yank';
import type { DirFrame, DirState } from '../render/run/director';
import { bandOf } from './band';

const THEMES: SetPieceId[] = ['bellyard', 'rooftops', 'kennel', 'market', 'foundry', 'procession', 'ferry', 'mirror', 'escape'];
/** His body is in a wall, a floor or a crate (a vault and a lip have him on it). */
const buried = (level: { solids(a: number, b: number): Solid[] }, p: HeroPose) =>
  p.move === 'vault' || p.move === 'ledge' ? null : inside(level.solids(p.x - 1, p.x + 1).filter((q) => q.kind !== 'stair'), p.x, p.y + 0.01, p.move === 'slide' || p.move === 'roll' ? 0.45 : 0.8, 0.12, p.grounded ? 0.4 : 0);

/** Drive the choreographer like the director does at a steady sim speed. */
function ride(theme: SetPieceId, intensity: number, speed: number, seconds: number, seed = 7, slop = 0, towers = false) {
  const level = createLevel(seed, [{ index: 0, theme }]);
  level.towers = towers;
  const c = createChoreo(level);
  const poses: HeroPose[] = [];
  let t = 0,
    nominal = 10;
  for (let i = 0; i < seconds * 60; i++) {
    t += 1 / 60;
    nominal += speed / 60;
    poses.push({ ...c.step(t, { nominal, speed, intensity, slop }) });
  }
  return { level, poses, nominal };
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
        // Every room has at least two heights to it, and the route never holds one line for long.
        expect(tiers(i).size, `${theme} room ${i}`).toBeGreaterThanOrEqual(2);
        expect(new Set([...tiers(i), ...tiers(i + 1), ...tiers(i + 2)]).size, `${theme} from room ${i}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('RIPCORD run: option C (off cue the speedrun degrades)', () => {
  it('slop builds within a second off the cue, never inside the settle grace or at a standstill, and drains on cue', () => {
    const cue = (on: boolean, settling = false, moving = true) => ({ kind: 'threshold' as const, on, moving, settling });
    let st = { off: 0, slop: 0 };
    for (let i = 0; i < 30; i++) st = slopStep(st, cue(false), 1 / 30);
    expect(SLOP_DELAY + SLOP_RAMP).toBeLessThanOrEqual(1);
    expect(st.slop).toBe(1);
    // positive baseline above; the grace and a standstill never build any
    let g = { off: 0, slop: 0 };
    for (let i = 0; i < 90; i++) g = slopStep(g, cue(false, true), 1 / 30);
    expect(g.slop).toBe(0);
    for (let i = 0; i < 90; i++) g = slopStep(g, cue(false, false, false), 1 / 30);
    expect(g.slop).toBe(0);
    for (let i = 0; i < 15; i++) st = slopStep(st, cue(true), 1 / 30);
    expect(st.slop).toBe(0);
  });

  it('off cue: no flips; he trips on open ground, falls short of a lip and scrambles up it, and still keeps up', () => {
    const kinds = new Set<string>();
    let clean = 0;
    for (const theme of THEMES) {
      clean += ride(theme, 0.9, 8.4, 40).poses.filter((p) => p.move === 'flip').length;
      const off = ride(theme, 0.7, 8.4, 40, 7, 1);
      for (const p of off.poses) {
        if (p.slop) kinds.add(p.slop.kind);
        if (p.move === 'flip') expect(p.spin, theme).toBe(0);
        const hit = buried(off.level, p);
        expect(hit, `${theme} off cue at ${p.x.toFixed(2)},${p.y.toFixed(2)} ${p.move}`).toBeNull();
      }
      expect(Math.abs(off.poses.at(-1)!.x - off.nominal), theme).toBeLessThan(12);
    }
    expect(clean).toBeGreaterThan(100);
    for (const k of ['stumble', 'scramble', 'flail']) expect(kinds, k).toContain(k);
  });
});

describe('RIPCORD run: the runner', () => {
  const RIDES = THEMES.flatMap((theme) => [false, true].map((towers) => ({ theme, towers, name: `${theme}${towers ? ' with towers' : ''}` })));

  it('moves in one unbroken line: no jumps in place, never backwards, never through a wall, always on the route', () => {
    for (const speed of [5, 8.4])
      for (const { theme, towers, name } of RIDES) {
        const { level, poses, nominal } = ride(theme, 0.9, speed, 60, 7, 0, towers);
        for (let i = 1; i < poses.length; i++) {
          const a = poses[i - 1],
            p = poses[i],
            at = `${name}, ${speed} u/s, ${(i / 60).toFixed(1)} s: ${p.move} at ${p.x.toFixed(2)},${p.y.toFixed(2)}`;
          if (p.x < a.x - 1e-3 || p.x - a.x > 0.42 || Math.abs(p.y - a.y) > 0.5) expect.fail(`${at} from ${a.x.toFixed(2)},${a.y.toFixed(2)}`);
          if (buried(level, p)) expect.fail(`${at}: inside the level`);
          if (p.grounded && !level.solids(p.x, p.x).some((q) => q.main && Math.abs(topAt(q, p.x) - p.y) < 0.4)) expect.fail(`${at}: on nothing`);
        }
        expect(Math.abs(poses.at(-1)!.x - nominal), name).toBeLessThan(7);
      }
  });

  it('is on his feet most of the time, and each thing he does lasts long enough to see', () => {
    for (const { theme, towers, name } of RIDES) {
      const { poses } = ride(theme, 0.9, 8.4, 60, 7, 0, towers);
      let moves = 0,
        jolts = 0;
      for (let i = 1; i < poses.length; i++) {
        if (poses[i].move !== poses[i - 1].move) moves++;
        if (Math.abs(poses[i].vx - poses[i - 1].vx) > 5) jolts++;
      }
      const air = poses.filter((p) => !p.grounded).length / poses.length;
      expect(air, name).toBeGreaterThan(0.15); // (it is a platformer)
      expect(air, name).toBeLessThan(0.48);
      expect(moves / 6, `${name}: changes of move in 10 s`).toBeLessThan(32);
      expect(jolts / 6, `${name}: jolts of speed in 10 s`).toBeLessThan(3);
    }
  });

  it('easy riding is calmer than work', () => {
    const flips = (w: number) => THEMES.reduce((n, theme) => n + ride(theme, w, 8.4, 40).poses.filter((p) => p.move === 'flip').length, 0);
    expect(flips(0.15)).toBeLessThan(flips(0.9) * 0.6);
  });

  it('knows where he will be: the plan and the run agree while nothing changes', () => {
    const level = createLevel(7, [{ index: 0, theme: 'market' }]);
    const c = createChoreo(level);
    const said = new Map<number, { x: number; y: number }>();
    let n = 0,
      off = 0;
    for (let i = 1; i < 40 * 60; i++) {
      const p = c.step(i / 60, { nominal: 10 + (8.4 * i) / 60, speed: 8.4, intensity: 0.8 });
      const q = said.get(i);
      if (q) {
        n++;
        off = Math.max(off, Math.hypot(q.x - p.x, q.y - p.y));
      }
      if (i > 60 && i % 20 === 0) said.set(i + 24, c.predict((i + 24) / 60));
    }
    expect(off).toBeLessThan(0.6);
    expect(n).toBeGreaterThan(60);
  });

  it('a heavy blow is a leap that lands as the blade does, and he stands planted in it', () => {
    let leaps = 0;
    for (const theme of THEMES) {
      const c = createChoreo(createLevel(7, [{ index: 0, theme }]));
      let due = -1;
      for (let i = 1; i < 40 * 60; i++) {
        const t = i / 60;
        const p = c.step(t, { nominal: 10 + 8.4 * t, speed: 8.4, intensity: 0.8 });
        if (i % 180 === 0) {
          const q = c.predict(t + 0.5);
          due = t + 0.5;
          c.attack(due, q.x + 1.2, q.y, 3);
        }
        if (due > 0 && t >= due + 0.02) {
          if (p.move === 'land') leaps++;
          due = -1;
        }
      }
    }
    expect(leaps).toBeGreaterThan(10);
  });

  it('runs up to what holds him and stands there until it lets go', () => {
    const level = createLevel(7, [{ index: 0, theme: 'market' }]);
    const y = topAt(level.solids(50, 50).find((q) => q.main)!, 50);
    level.clearing(40, 60, y);
    const c = createChoreo(level);
    const halt = { x: 50, x0: 42, y };
    let x = 30;
    c.reset(0, x, 8.4);
    for (let i = 1; i <= 5 * 60; i++) {
      x = Math.min(50, x + 8.4 / 60);
      c.step(i / 60, { nominal: x, speed: x < 50 ? 8.4 : 0, intensity: 0.9, halt });
    }
    expect(c.pose().x).toBeCloseTo(50, 0);
    expect(c.pose().grounded).toBe(true);
    expect(Math.abs(c.pose().vx)).toBeLessThan(0.2);
    for (let i = 5 * 60; i <= 8 * 60; i++) c.step(i / 60, { nominal: (x += 8.4 / 60), speed: 8.4, intensity: 0.9 });
    expect(c.pose().x).toBeGreaterThan(65);
  });

  it('held anywhere, on a lip or on a seam, he never passes what holds him and runs on when it lets go', () => {
    for (const { theme, towers, name } of RIDES) {
      const level = createLevel(7, [{ index: 0, theme }]);
      level.towers = towers;
      const c = createChoreo(level);
      const speed = 8.4;
      let t = 0;
      c.reset(0, 20, speed);
      const run = (s: number, cap?: number) => {
        const x0 = c.pose().x;
        for (let i = 0; i < s * 60; i++) c.step((t += 1 / 60), { nominal: x0 + (speed * i) / 60, speed, intensity: 0.8, ...(cap === undefined ? {} : { cap }) });
        return c.pose().x;
      };
      run(0.5);
      for (let k = 0; k < 40; k++) {
        // (a leap he is in is let land first)
        for (let i = 0; i < 180 && c.pose().move !== 'run'; i++) run(1 / 60);
        const cap = c.pose().x + 7 + (k % 9) * 0.23;
        const at = run(1.4, cap);
        expect(at, `${name}: held at ${cap.toFixed(2)}`).toBeLessThan(cap + 1);
        expect(run(2) - at, `${name}: let go at ${at.toFixed(2)}`).toBeGreaterThan(7);
      }
    }
  });

  it('a cold start anywhere finds open ground and keeps moving', () => {
    for (const theme of THEMES) {
      const level = createLevel(7, [{ index: 0, theme }]);
      for (const x0 of [37.3, 81.9, 143.2]) {
        const c = createChoreo(level);
        const first = { ...c.step(0, { nominal: x0, speed: 8.4, intensity: 0.6 }) };
        expect(buried(level, first), `${theme} ${x0}`).toBeNull();
        for (let i = 1; i <= 180; i++) c.step(i / 60, { nominal: x0 + (8.4 * i) / 60, speed: 8.4, intensity: 0.6 });
        expect(c.pose().x - first.x, `${theme} from ${x0}`).toBeGreaterThan(18);
      }
    }
  });

  it('is deterministic', () => {
    expect(JSON.stringify(ride('market', 0.9, 9, 30).poses)).toBe(JSON.stringify(ride('market', 0.9, 9, 30).poses));
  });
});

/** Three minutes of a real ride as drawn (off the boss rooms and the hanged beat), at 60 fps. */
function filmed(seed: number) {
  const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed, simOpts: { minutes: 32, autopilot: 'boost' } });
  const d = createDirector();
  const view = { w: 1180, h: 820, top: 54.5, bottom: 820, foot: 708.7, px: PX, viewH: 8, viewW: 10.8, focus: 0.7 };
  s.step(120 * 30);
  const out: Array<Array<{ t: number; x: number; y: number; cam: number; camY: number; v: number; held: boolean }>> = [[]];
  let flip: boolean | undefined;
  for (let k = 0; k < 180 * 60; k++) {
    if (k % 2 === 0) s.step(1);
    const st = s.sim.snapshot() as State;
    const ft = (k % 2) / 60;
    const f = d.frame({ ...st, travel: st.travel + ft * st.velocity }, st.t + ft, { dt: 1 / 60, motion: 1, view });
    // (a new take at each turn on a tower: the picture turns with him)
    if (f.room || f.death || !!f.turn?.flip !== flip) {
      if (out.at(-1)!.length) out.push([]);
      flip = !!f.turn?.flip;
      if (f.room || f.death) continue;
    }
    out.at(-1)!.push({ t: st.t + ft, x: f.hero.x, y: f.hero.y, cam: f.camera.x, camY: f.camera.y, v: st.velocity * 19, held: f.push > 0 });
  }
  return out.filter((q) => q.length > 30);
}

describe('RIPCORD run: how the shot moves (the first ride on the bike was jitter and ping-pong)', () => {
  it('rolls on at the pace of the legs: it never freezes for a blow, whips past or jumps, and he moves in it freely', () => {
    let road = 0,
      still = 0,
      whip = 0,
      seesaw = 0,
      bob = 0,
      lo = Infinity,
      hi = -Infinity;
    for (const take of [...filmed(3), ...filmed(7)]) {
      let dir = 0,
        far = take[0].x - take[0].cam,
        dirY = 0,
        farY = take[0].camY;
      for (let i = 1; i < take.length; i++) {
        const a = take[i - 1],
          b = take[i],
          dt = b.t - a.t;
        const v = (b.cam - a.cam) / dt;
        if (Math.abs(b.cam - a.cam) > 0.5 || Math.abs(b.camY - a.camY) > 0.5) expect.fail(`the shot jumped at ${b.t.toFixed(2)} s`);
        road += dt;
        if (!b.held && v < 0.25 * b.v) still += dt;
        if (v > b.v + 6) whip += dt;
        const at = b.x - b.cam;
        lo = Math.min(lo, at);
        hi = Math.max(hi, at);
        if (Math.abs(at - far) > 1.1) {
          const q = Math.sign(at - far);
          if (dir && q !== dir) seesaw++;
          dir = q;
          far = at;
        } else if ((at - far) * dir > 0) far = at;
        if (Math.abs(b.camY - farY) > 0.5) {
          const q = Math.sign(b.camY - farY);
          if (dirY && q !== dirY) bob++;
          dirY = q;
          farY = b.camY;
        } else if ((b.camY - farY) * dirY > 0) farY = b.camY;
      }
    }
    expect(road).toBeGreaterThan(240);
    expect(whip / road).toBeLessThan(0.01);
    expect(still / road).toBeLessThan(0.05);
    expect((seesaw / road) * 10, 'times in 10 s he goes back and forth across the picture').toBeLessThan(3); // (running up to a heavy and off again is two of them, and a strong hand breaks one every few seconds)
    expect((bob / road) * 10, 'times in 10 s the shot goes up and down').toBeLessThan(4);
    // Not nailed to one place either.
    expect(hi - lo).toBeGreaterThan(5);
  }, 30_000);

  it('he never runs on the spot (a tower where he once stood for nine seconds at a lip)', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'z2' }, seed: 1, simOpts: { minutes: 32 } });
    const d = createDirector();
    let x = -Infinity,
      since = 0;
    for (let k = 0; k < 345 * 30; k++) {
      s.frame(1 / 30);
      const st = s.sim.snapshot() as State;
      const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view: { w: 1180, h: 820, top: 54.5, bottom: 820, foot: 708.7, px: 2, viewH: 8, viewW: 10.8, focus: 0.7 } });
      // (a heavy in his way, a boss room and the hanged beat do hold him)
      if (Math.abs(f.hero.x - x) > 0.3 || f.room || f.death || f.stand?.phase === 'hold') [x, since] = [f.hero.x, st.t];
      if (st.t - since > 3) expect.fail(`he stands at ${x.toFixed(1)} from ${since.toFixed(1)} s`);
    }
  }, 30_000);

  const view: CamView = { ...bandOf(), viewH: 8, viewW: 10.8 };
  const still = { dt: 1 / 60, ground: 0, shakeX: 0, shakeY: 0, motion: 1 };
  /** The shot after `s` seconds at `speed`. */
  const settle = (speed: number, s = 6) => {
    const cam = new RunCamera();
    let c = cam.update({ ...still, hero: pose(0, 0), at: 0, speed }, view),
      x = 0;
    for (let i = 0; i < s * 60; i++) c = cam.update({ ...still, hero: pose((x += speed / 60), 0), at: x, speed }, view);
    return { cam, c, x };
  };

  it('shows more of the road ahead the faster they ride', () => {
    const at = [0, 6, 13].map((v) => {
      const { c, x } = settle(v);
      return project(c, view, x, 0)[0] / view.w;
    });
    expect(at[0]).toBeCloseTo(0.42, 1);
    expect(at[1]).toBeLessThan(at[0] - 0.02);
    expect(at[2]).toBeLessThan(at[1] - 0.05);
    expect(at[2]).toBeGreaterThan(0.2);
  });

  it('a leap or a lunge moves him, not the shot', () => {
    const { cam, c, x } = settle(8);
    let hx = x,
      top = c,
      n = 0;
    for (let i = 0; i < 24; i++) {
      // 0.4 s: up and forward at twice the pace, while the rider's place rolls on
      hx += 16 / 60;
      top = cam.update({ ...still, hero: { ...pose(hx, 1.2 * Math.sin((Math.PI * i) / 24)), grounded: false }, at: x + (8 * ++n) / 60, speed: 8 }, view);
    }
    expect(top.y).toBeCloseTo(c.y, 2);
    expect((top.x - c.x) / (n / 60)).toBeCloseTo(8, 0);
    expect(hx - top.x - (x - c.x)).toBeGreaterThan(2.5);
  });

  it('new ground: the shot goes to it smoothly, there in under a second', () => {
    const { cam, c } = settle(0);
    let was = c.y,
      fastest = 0,
      y = c.y;
    for (let i = 0; i < 54; i++) {
      y = cam.update({ ...still, hero: pose(0, 1.8), at: 0, speed: 0, ground: 1.8 }, view).y;
      fastest = Math.max(fastest, (y - was) * 60);
      was = y;
    }
    expect(y - c.y).toBeCloseTo(1.8, 1);
    expect(fastest).toBeLessThan(6);
  });

  it('a heavy that holds him gets the shot between the two, a little closer (never under reduced motion)', () => {
    for (const motion of [1, 0]) {
      const { cam } = settle(0);
      let c = cam.update({ ...still, motion, hero: pose(0, 0), at: 0, speed: 0, foe: 3 }, view);
      for (let i = 0; i < 180; i++) c = cam.update({ ...still, motion, hero: pose(0, 0), at: 0, speed: 0, foe: 3 }, view);
      expect(c.x).toBeCloseTo(1.5, 1);
      if (motion) expect(c.lean).toBeGreaterThan(0.04);
      else expect(c.lean).toBe(0);
      for (let i = 0; i < 180; i++) c = cam.update({ ...still, motion, hero: pose(0, 0), at: 0, speed: 0 }, view);
      expect(c.lean).toBeLessThan(0.001);
    }
  });
});

describe('RIPCORD run: director and camera', () => {
  it('frames the hero and foes above the HUD, under 1.5 ms a frame', () => {
    for (const [w, h] of [
      [1180, 820],
      [820, 1180],
    ]) {
      const view = bandOf(w, h);
      // The actors' clip never reaches the HUD inset.
      expect(actorClip(view).h * view.px).toBeLessThanOrEqual(h - 92);
      const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 20 } });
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
      // Big enough to read: the hero is ~30+ art px tall at `PX` screen px per art px, in both orientations.
      expect(baseU(view), `${w}x${h}`).toBeGreaterThanOrEqual(28);
      // Real vertical camera travel: the hero moves around the band, not along one line.
      expect(ymax - ymin).toBeGreaterThan(40);
    }
  });

  it('a leap under the reel tease plays at full speed (the world slows, the air does not hang)', () => {
    // 1003 s in iter3: a 0.85 s jump, wall-run and pop played at the tease's 0.6x took 1.4 s.
    const view = bandOf();
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
    s.step(1000 * 30);
    const d = createDirector();
    let prev: ReturnType<typeof d.frame> | null = null;
    let airRate = 0,
      airN = 0,
      showRate = 0,
      showN = 0;
    for (let i = 0; i < 8 * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view, tease: 1 });
      if (prev && i > 15) {
        showRate += (f.show - prev.show) * 30;
        showN++;
        const a = prev.hero,
          b = f.hero;
        if (!a.grounded && !b.grounded && a.move === b.move && Math.abs(b.x - a.x) < 1 && b.move !== 'swing' && b.move !== 'wallrun' && b.move !== 'ledge' && Math.abs(b.vx) > 2) {
          airRate += (b.x - a.x) / (b.vx / 30);
          airN++;
        }
      }
      prev = f;
    }
    // Not vacuous: the world runs slow (the show clock) and the hero leaps in that window.
    expect(showRate / showN).toBeLessThan(0.65);
    expect(airN).toBeGreaterThan(20);
    expect(airRate / airN).toBeGreaterThan(0.9);
  });
});

describe('RIPCORD run: blade meets victim', () => {
  it('a yank chain stays in the world: never drawn down past the band into the HUD deck', () => {
    // Deck4 (seed 7, 210.4 s): the hero aloft, the frenzy victim below the band, and the gold chain ran down into the
    // deck. A chain shows only when both ends sit inside the actors' clip.
    const rects: Array<[number, number]> = [];
    const g = { fillStyle: '', fillRect: (x: number, y: number) => rects.push([x, y]) } as unknown as CanvasRenderingContext2D;
    const clip = { x: 0, y: 0, w: 400, h: 200 };
    const toScreen = (x: number, y: number): [number, number] => [x * 30, 180 - y * 30];
    const frame = (fy: number) => ({ hero: pose(3, 3), foes: [{ id: 9, kind: 'monk', x: 8, y: fy, yank: true }] }) as unknown as DirFrame;
    drawYanks(g, frame(1), 30, toScreen, clip);
    expect(rects.length).toBeGreaterThan(10); // on stage: drawn (not vacuous)
    expect(Math.max(...rects.map((r) => r[1]))).toBeLessThan(clip.h);
    rects.length = 0;
    drawYanks(g, frame(-1.5), 30, toScreen, clip); // the victim's chest below the band
    expect(rects.length).toBe(0);
  });
});

function pose(x: number, y: number): HeroPose {
  return { x, y, vx: 6, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };
}

describe('RIPCORD run: crash-through between stages', () => {
  it('stands a shutter where the next stage begins, on his line, and breaks it when the hero arrives', () => {
    const level = createLevel(7, [{ index: 0, theme: 'bellyard' }]);
    level.solids(0, 60);
    level.enterStage({ index: 1, theme: 'procession' });
    const runner = createChoreo(level);
    runner.reset(0, 10, 8);
    const b = barrierFor(level, 1, 10, (x) => runner.footing(x));
    expect(b).not.toBeNull();
    const seam = Math.ceil(b!.x / CHUNK - 1e-6) * CHUNK;
    expect(level.stageAt(seam + 0.5).index).toBe(1);
    expect(level.stageAt(seam - 0.5).index).toBe(0);
    expect(seam - b!.x).toBeLessThan(8);
    expect(b!.y0).toBeCloseTo(runner.footing(b!.x)!.y, 3);
    // on a leap over the top he leaves it standing
    const over = createCrash();
    over.arm(b);
    for (let x = b!.x - 5; x < b!.x + 2; x += 0.25) over.step({ x, y: b!.y1 + 0.5 }, x);
    expect(over.view!.at).toBe(-1);
    for (const motion of [1, 0]) {
      const c = createCrash();
      c.arm(b);
      for (let x = b!.x - 5; x < b!.x + 2; x += 0.25) c.step({ x, y: b!.y0 }, x);
      expect(c.view!.at).toBeGreaterThan(0);
      // the camera kicks at full motion only
      if (motion) expect(Math.abs(crashKick(c.view, c.view!.at + 0.05, motion))).toBeGreaterThan(1);
      else expect(crashKick(c.view, c.view!.at + 0.05, motion)).toBe(0);
    }
  });
});

describe('RIPCORD run: the reel tease', () => {
  it('slows the world to ~0.6x and leans the camera in while the deciding reel crawls (x motion)', () => {
    const view = bandOf();
    const go = (tease: number, motion: number) => {
      const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 20 } });
      s.step(240 * 30);
      const d = createDirector();
      let f = d.frame(s.sim.snapshot() as State, (s.sim.snapshot() as State).t, { dt: 1 / 30, motion, view });
      const show0 = f.show;
      let push = 0;
      for (let i = 0; i < 30; i++) {
        s.step(1);
        const st = s.sim.snapshot() as State;
        f = d.frame(st, st.t, { dt: 1 / 30, motion, view, tease: i < 25 ? tease : 0 });
        push = Math.max(push, f.push);
      }
      return { show: f.show - show0, push };
    };
    const base = go(0, 1),
      slow = go(1, 1),
      calm = go(1, 0);
    expect(base.push).toBe(0);
    // About 0.6× over the crawl (eased in over a few frames, letting go at the end); the show clock is the world's.
    expect(slow.show / base.show).toBeGreaterThan(0.6);
    expect(slow.show / base.show).toBeLessThan(0.8);
    expect(slow.push).toBeGreaterThan(0.05);
    expect(slow.push).toBeLessThanOrEqual(0.06);
    // Reduced motion: no slow motion, no push.
    expect(calm.show).toBeCloseTo(go(0, 0).show, 5);
    expect(calm.push).toBe(0);
  });
});

describe('RIPCORD run: the hanged beat and the blind gate (v4 stakes seams)', () => {
  const view = bandOf();
  /** Real sim frames from 240 s with Stakes' fields grafted on: `stakes(t)` per frame. */
  const run = (stakes: (t: number) => DirState['stakes'], seconds: number, motion = 1) => {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
    s.step(240 * 30);
    const d = createDirector();
    const frames: DirFrame[] = [];
    for (let i = 0; i < seconds * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      frames.push(d.frame({ ...st, stakes: stakes(st.t) }, st.t, { dt: 1 / 30, motion, view }));
    }
    return frames;
  };

  it('is quick: silhouette at once, yanked out of the frame, a short dark, respawned into the run by `until`', () => {
    const at = 241,
      until = 242;
    const frames = run((t) => ({ dying: t >= at && t < until ? { at, until } : null }), 4);
    const beat = frames.filter((f) => f.death);
    expect(frames.filter((f) => f.t < at).every((f) => !f.death)).toBe(true);
    expect(beat.length).toBeGreaterThan(30);
    // never lingering: the whole beat plus the respawn drop is over within 0.5 s of the new run
    expect(Math.max(...beat.map((f) => f.t))).toBeLessThan(until + 0.5);
    // the drop starts just before the new run is dealt, while he is still a silhouette (the dead run's hand never shows)
    const respawn = beat.find((f) => f.death!.phase === 'respawn')!;
    expect(respawn.t).toBeLessThan(until);
    expect(respawn.t).toBeGreaterThan(until - 0.2);
    for (const f of beat.filter((f) => f.death!.phase === 'respawn' && f.t < until)) expect(f.death!.silhouette).toBeGreaterThan(0.5);
    // the silhouette is full within 0.12 s; no swings while he hangs
    expect(beat.find((f) => f.t >= at + 0.12)!.death!.silhouette).toBe(1);
    expect(beat.filter((f) => f.death!.phase !== 'respawn').every((f) => f.swings.length === 0)).toBe(true);
    // yanked out of the top of the band before the dark; the camera holds where he died meanwhile
    const out = beat.find((f) => f.death!.phase === 'dark')!;
    const [, headY] = project(out.camera, view, out.hero.x, out.hero.y);
    expect(headY).toBeLessThan(view.top);
    const held = beat.filter((f) => f.death!.phase === 'yank');
    // (under 6 % of the v5b view's ~16 u width: the camera settles onto where he died)
    expect(Math.abs(held[held.length - 1].camera.x - held[0].camera.x)).toBeLessThan(0.9);
    // the respawn ends on the run's own hero
    const after = frames.find((f) => f.t > until + 0.5)!;
    expect(after.death).toBeUndefined();
    expect(Math.abs(after.hero.x - after.camera.x)).toBeLessThan(6);
    // the dark holds until the new run, about 0.4 s after he is gone
    const dark = frames.filter((f) => f.death?.phase === 'dark');
    expect(dark.length).toBeGreaterThan(3);
    expect(dark[dark.length - 1].t - dark[0].t).toBeLessThan(0.5);
    // never near-black for long
    expect(frames.filter((f) => (f.death?.dark ?? 0) >= 0.6).length / 30).toBeLessThanOrEqual(0.8);
  });

  it('reduced motion: no yank, the beat fades him to silhouette in place', () => {
    const at = 241,
      until = 242;
    const frames = run((t) => ({ dying: t >= at && t < until ? { at, until } : null }), 2.5, 0);
    const beat = frames.filter((f) => f.death && f.death.phase !== 'respawn');
    const y0 = beat[0].hero.y;
    expect(beat.length).toBeGreaterThan(20);
    expect(Math.max(...beat.map((f) => Math.abs(f.hero.y - y0)))).toBeLessThan(0.01);
  });

  it('a blind gate goes up ahead as the toll comes due: reached early he is held at it, cleared he crashes through', () => {
    const endsAt = 243;
    const ok = run((t) => ({
      blind: { district: 1, toll: 100, dealt: Math.min(100, (t - 240) * 40), endsAt, state: t < endsAt ? 'open' : 'cleared' },
      dying: null,
    }), 5);
    const gate = ok.find((f) => f.crash?.kind === 'gate');
    expect(gate, 'gate armed').toBeDefined();
    expect(gate!.t).toBeGreaterThan(endsAt - 3.1);
    expect(ok.some((f) => f.crash?.kind === 'gate' && f.crash.at >= 0)).toBe(true);
    // it stands clear over him, its way through as wide as the crash
    expect(GATE.way.h).toBeGreaterThan(2.3);
    expect(GATE.way.w).toBeGreaterThan(1.4);
    expect(GATE.ring.y - GATE.ring.r).toBeGreaterThan(GATE.way.h);
    expect(GATE.left + GATE.w).toBeGreaterThan(GATE.way.w / 2 + 0.5);
    // reached early, he is held at its face until the toll resolves (never through a closed gate)
    for (const f of ok) if (f.crash?.kind === 'gate' && f.crash.at < 0) expect(f.hero.x, `t ${f.t.toFixed(2)}`).toBeLessThan(f.crash.x);
  });
});

describe('RIPCORD run: foe blows connect on the hero (v5b stakes)', () => {
  const view = bandOf();
  it('a winding-up foe lunges onto his front and swings, its smear landing at the sim hit; the landed blow reads as him struck, a knock-back without a flip, the attacker barging past (z2, seed 7)', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 7, simOpts: { minutes: 32 } });
    s.step(120 * 30);
    const d = createDirector();
    let seenFx = -1,
      hurts = 0,
      staged = 0,
      flips = 0,
      killedAttacker = 0,
      n = 0,
      near = 0,
      swinging = 0;
    // the foe each blow came from, and when
    let watch: Array<{ id: number; until: number }> = [];
    let prevAtk = new Map<number, number>();
    for (let i = 0; i < 90 * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
      // (the lunges are judged over the first minute)
      for (const e of i < 60 * 30 ? st.enemies : []) {
        if (!e.atk || e.atk.hit - st.t > 1 / 30 + 1e-6) continue;
        n++;
        const p = f.foes.find((q) => q.id === e.id);
        if (p && Math.abs(p.x - f.hero.x) < 1.8 && Math.abs(p.y - f.hero.y) < 1.1) near++;
        if (p?.reaction === 'attack') swinging++;
      }
      const listed = new Set(st.enemies.map((e) => e.id));
      for (const fx of st.fx) {
        if (fx.id <= seenFx) continue;
        if (fx.kind === 'hurt') {
          hurts++;
          for (const [id, hit] of prevAtk) if (!listed.has(id) && Math.abs(hit - st.t) < 0.1) watch.push({ id, until: st.t + 0.6 });
        }
      }
      if (st.fx.length) seenFx = Math.max(seenFx, st.fx[st.fx.length - 1].id);
      if (f.hero.slop?.kind === 'hurt') {
        staged++;
        if (Math.abs(f.hero.spin) > 0.3) flips++;
      }
      watch = watch.filter((w) => w.until > st.t);
      for (const w of watch) {
        const p = f.foes.find((q) => q.id === w.id);
        if (p && (p.reaction === 'dead' || p.reaction === 'flinch')) killedAttacker++;
      }
      prevAtk = new Map(st.enemies.filter((e) => e.atk).map((e) => [e.id, e.atk!.hit]));
    }
    expect(n).toBeGreaterThan(20);
    expect(near / n).toBeGreaterThan(0.8);
    expect(swinging / n).toBeGreaterThan(0.75);
    // positive baseline: blows land and are staged
    expect(hurts).toBeGreaterThan(5);
    expect(staged).toBeGreaterThan(hurts * 3);
    expect(flips).toBe(0);
    expect(killedAttacker).toBe(0);
  }, 60_000);
});
