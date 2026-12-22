import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile, TuningRegistry } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { SetPieceId } from '../sim/types';
import { CHUNK, createLevel, seamY } from '../render/run/level';
import { createChoreo, SWING_G, SWING_REL, type Seg } from '../render/run/choreo';
import { inside, topAt } from '../render/run/physics';
import { createDirector, GATE_KEEP, heldBoss, slopStep, SLOP_DELAY, SLOP_RAMP } from '../render/run/director';
import { actorClip, baseU, bossU, framingOf, project, RunCamera, type CamView } from '../render/run/camera';
import { layout } from '../render/layout';
import type { HeroPose, Solid } from '../render/run/types';
import type { Placed } from '../render/run/place';
import { barrierFor, crashKick, createCrash } from '../render/run/crash';
import { bladeReach, GRAV, HERO_DRAW, PX } from '../render/run/tune';
import { drawYanks } from '../render/run/yank';
import type { DirFrame, DirState } from '../render/run/director';

const THEMES: SetPieceId[] = ['bellyard', 'rooftops', 'kennel', 'market', 'foundry', 'procession', 'ferry', 'mirror', 'escape'];
const bodyOf = (m: HeroPose['move']) =>
  m === 'slide' || m === 'roll' ? 0.42 : m === 'flip' || m === 'double' || m === 'ledge' ? 0.55 : m === 'run' || m === 'sprint' || m === 'wallrun' ? 0.8 : 0.7;

/** Drive the choreographer like the director does at a steady sim speed. */
function ride(theme: SetPieceId, intensity: number, speed: number, seconds: number, seed = 7, boss?: string, slop = 0, debug?: (m: string) => void) {
  const level = createLevel(seed, [{ index: 0, theme, ...(boss ? { boss } : {}) }]);
  const c = createChoreo(level, debug);
  const poses: HeroPose[] = [];
  let t = 0,
    nominal = 10;
  const t0 = performance.now();
  for (let i = 0; i < seconds * 60; i++) {
    t += 1 / 60;
    nominal += speed / 60;
    poses.push({ ...c.step(t, { nominal, speed, intensity, slop }) });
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

  it('off cue: no flips, doubles, wall pops or swings; trips, heavy landings and short jumps that scramble up a lip', () => {
    const kinds = new Map<string, number>();
    let clean = 0,
      sloppy = 0;
    const hauls: string[] = [];
    for (const theme of THEMES) {
      const on = ride(theme, 0.9, 8.5, 40);
      const off = ride(theme, 0.9 * 0.75, 8.5, 40, 7, undefined, 1, (m) => m.startsWith('unstick') && hauls.push(`${theme} ${m}`));
      const showy = (p: HeroPose) => p.move === 'flip' || p.move === 'double' || p.move === 'swing' || p.move === 'walljump' || (p.move !== 'roll' && Math.abs(p.spin) > 1.2);
      clean += on.poses.filter(showy).length;
      sloppy += off.poses.filter(showy).length;
      expect(off.poses.filter((p) => p.move === 'flip').length, theme).toBe(0);
      for (const p of off.poses) {
        if (p.slop) kinds.set(p.slop.kind, (kinds.get(p.slop.kind) ?? 0) + 1);
        const hit = inside(off.level.solids(p.x - 1, p.x + 1), p.x, p.y + 0.002, bodyOf(p.move), 0.09, p.grounded ? 0.3 : 0);
        expect(hit, `${theme} off cue at ${p.x.toFixed(2)},${p.y.toFixed(2)} ${p.move}`).toBeNull();
      }
      // still keeps up with the sim (degraded, not stopped)
      expect(Math.abs(off.poses[off.poses.length - 1].x - off.nominal), theme).toBeLessThan(25);
    }
    expect(clean).toBeGreaterThan(200);
    // (a double or a swing stays when a chasm needs one: a fraction of the speedrun's flourishes)
    expect(sloppy).toBeLessThan(clean * 0.25);
    expect(kinds.get('stumble') ?? 0).toBeGreaterThan(60);
    expect(kinds.get('scramble') ?? 0).toBeGreaterThan(30);
    expect(kinds.get('flail') ?? 0).toBeGreaterThan(60);
    expect(hauls).toEqual([]);
  });
});

describe('RIPCORD run: choreography', () => {
  /** Share of frames off the ground, and the unanchored stretches (not standing, swinging, wall-running or on a
   *  ledge): floaty air is the time with nothing under or beside the hero. */
  const airOf = (poses: HeroPose[]) => {
    let air = 0,
      un = 0;
    const stints: number[] = [];
    for (const p of poses) {
      if (!p.grounded) air++;
      const anchored = p.grounded || p.move === 'swing' || p.move === 'wallrun' || p.move === 'ledge';
      if (!anchored) un += 1 / 60;
      else if (un > 0) {
        stints.push(un);
        un = 0;
      }
    }
    return { air: air / poses.length, stints };
  };

  it('work pacing never runs flat for long, never clips the level and keeps up with the sim', () => {
    let sum = 0;
    const stints: number[] = [];
    for (const theme of THEMES) {
      const { level, poses, nominal } = ride(theme, 0.9, 8.5, 60);
      let flat = 0,
        maxFlat = 0;
      for (const p of poses) {
        if (p.grounded && (p.move === 'run' || p.move === 'sprint')) maxFlat = Math.max(maxFlat, (flat += 1 / 60));
        else flat = 0;
        const hit = inside(level.solids(p.x - 1, p.x + 1), p.x, p.y + 0.002, bodyOf(p.move), 0.09, p.grounded ? 0.3 : 0);
        expect(hit, `${theme} at ${p.x.toFixed(2)},${p.y.toFixed(2)} ${p.move}`).toBeNull();
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      }
      const a = airOf(poses);
      sum += a.air;
      stints.push(...a.stints);
      expect(maxFlat, theme).toBeLessThanOrEqual(1.25);
      // On the ground about half the time (running, sliding, vaulting), in the air the rest; no district floats (the
      // ferry's water gaps are the most air).
      expect(a.air, theme).toBeGreaterThan(0.35);
      expect(a.air, theme).toBeLessThan(0.68);
      expect(Math.abs(poses[poses.length - 1].x - nominal), theme).toBeLessThan(25);
    }
    // iter3 #8 (floaty air): work airtime was 78 % (a third of the free airs over 0.62 s), now 45-55 %; airs with
    // nothing to touch come down within about 0.6 s. iter4: heavier gravity and fast take-offs on long leaps, so even
    // a chasm double jump is a quick arc (the longest was 1.05 s). The widest chasms still take 0.8-0.95 s, a handful in
    // two hours of running (14 seeds, every district), so the bound is on how rare they are.
    expect(sum / THEMES.length).toBeGreaterThanOrEqual(0.45);
    expect(sum / THEMES.length).toBeLessThanOrEqual(0.55);
    expect(stints.filter((s) => s > 0.62).length / stints.length).toBeLessThan(0.02);
    expect(stints.filter((s) => s > 0.75).length / stints.length).toBeLessThan(0.01);
    expect(Math.max(...stints)).toBeLessThan(1);
  });

  it('never needs the watchdog: no stalls before a face, no dead-end pockets, no hauls through a block', () => {
    // A wall-run straight up from a standstill once read as a stall (hauled mid-climb); a roll into a pocket under a
    // scaffold and a thin pillar with no mantle each stood the hero still for 0.6 s and hauled him through a solid.
    const hauls: string[] = [];
    for (const [w, speed] of [
      [0.15, 6],
      [0.9, 8.5],
    ] as const)
      for (const theme of THEMES) {
        const level = createLevel(7, [{ index: 0, theme }]);
        let t = 0,
          nominal = 10;
        const c = createChoreo(level, (m) => {
          if (m.startsWith('unstick')) hauls.push(`${theme} w${w} t${t.toFixed(1)} ${m}`);
        });
        for (let i = 0; i < 30 * 60; i++) {
          t += 1 / 60;
          nominal += speed / 60;
          c.step(t, { nominal, speed, intensity: w });
        }
      }
    expect(hauls).toEqual([]);
  });

  it('easy pacing keeps more of the run on the ground than work', () => {
    let easy = 0,
      work = 0;
    for (const theme of THEMES) {
      easy += airOf(ride(theme, 0.15, 7.5, 40).poses).air / THEMES.length;
      work += airOf(ride(theme, 0.9, 8.5, 40).poses).air / THEMES.length;
    }
    // Easy was 52 % air, then 46 %; recovery now hugs the ground (climbs cost, mantles instead of wall-run pops, no
    // show hops or chain swings, brisk take-offs): ~35 %. The rest is the level (tier drops, faces to climb).
    expect(easy).toBeLessThan(0.38);
    expect(work - easy).toBeGreaterThan(0.1);
  });

  it('chain swings sweep at most half a pendulum period and let go onto the far side quickly', () => {
    let n = 0;
    for (const w of [0.15, 0.9])
      for (const theme of THEMES) {
        const level = createLevel(7, [{ index: 0, theme }]);
        const c = createChoreo(level);
        const seen = new Set<Seg>();
        let t = 0,
          nominal = 10;
        for (let i = 0; i < 40 * 60; i++) {
          t += 1 / 60;
          nominal += 8.5 / 60;
          c.step(t, { nominal, speed: 8.5, intensity: w });
          const plan = c.plan;
          for (let k = 0; k < plan.length; k++) {
            const sg = plan[k];
            if (sg.kind !== 'swing' || seen.has(sg)) continue;
            seen.add(sg);
            n++;
            // a banner hang read as floaty (420 s in iter3): one sweep through the bottom, no more
            const half = Math.PI * Math.sqrt(sg.r! / (GRAV * SWING_G));
            expect(sg.dur, `${theme} swing`).toBeLessThanOrEqual(half);
            const th = sg.th!;
            expect(th[th.length - 1] - th[0], `${theme} sweep`).toBeLessThan(Math.PI / 2);
            const rel = plan[k + 1];
            expect(rel.kind, `${theme} release`).toBe('air');
            expect(rel.dur, `${theme} release flight`).toBeLessThanOrEqual(SWING_REL + 1e-9);
          }
        }
      }
    expect(n).toBeGreaterThan(10);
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

  it('a cold start inside a block finds open ground and keeps moving', () => {
    // A seek can land the hero's nominal x inside a ledge block or under its lip: he must stand on an open top and
    // run on, never walk backward into the block (the 560 s stall: the camera followed a buried hero).
    for (const theme of THEMES) {
      const level = createLevel(7, [{ index: 0, theme }]);
      for (const x0 of [37.3, 81.9, 143.2]) {
        const c = createChoreo(level);
        let t = 0,
          nominal = x0;
        const first = c.step(t, { nominal, speed: 8.5, intensity: 0.6 });
        expect(inside(level.solids(first.x - 1, first.x + 1), first.x, first.y + 0.002, 0.7, 0.09, 0.3), `${theme} ${x0}`).toBeNull();
        for (let i = 0; i < 180; i++) {
          t += 1 / 60;
          nominal += 8.5 / 60;
          c.step(t, { nominal, speed: 8.5, intensity: 0.6 });
        }
        expect(c.pose().x - first.x, `${theme} from ${x0}`).toBeGreaterThan(10);
      }
    }
  });

  it('never snaps along the road: over a seam a slide, a dash or a run hands on where it ended', () => {
    for (const seed of [1, 2, 3, 4])
      for (const theme of THEMES) {
        const { poses } = ride(theme, 0.9, 8.5, 60, seed);
        for (let i = 1; i < poses.length; i++) {
          const dx = poses[i].x - poses[i - 1].x;
          if (dx < -0.3 || dx > 0.7) expect.fail(`${theme}, seed ${seed}: ${poses[i].move} moved ${dx.toFixed(2)} u in a frame at ${(i / 60).toFixed(1)} s`);
        }
        expect(poses.at(-1)!.x).toBeGreaterThan(400);
      }
  });

  it('nor in a real ride, where strikes and heavies cut his plan short', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, v8: true, autopilot: 'boost' } });
    const d = createDirector();
    s.step(300 * 30);
    const drawn = (f: DirFrame) => (f.turn?.flip ? 2 * f.turn.cx - f.hero.x : f.hero.x);
    let was: number | null = null,
      turned = false,
      moved = 0;
    for (let k = 0; k < 170 * 30; k++) {
      s.step(1);
      const x = s.sim.snapshot() as State;
      const f = d.frame(x, x.t, { dt: 1 / 30, motion: 1, view: { w: 1180, h: 820, top: 54.5, bottom: 820, foot: 708.7, px: PX } });
      // (the hanged beat and a boss room move him their own ways)
      const road = !(f as { room?: unknown }).room && !x.stakes?.dying;
      if (road && was !== null) {
        // (as painted: on a tower's floor that runs left he moves the other way, and nothing jumps at the turn)
        const dx: number = turned === !!f.turn?.flip ? (turned ? was - drawn(f) : drawn(f) - was) : 0;
        moved += dx;
        if (Math.abs(drawn(f) - was) > 1.25 || dx < -0.55) expect.fail(`${f.hero.move} moved ${dx.toFixed(1)} u in a tick at ${x.t.toFixed(1)} s`);
      }
      was = road ? drawn(f) : null;
      turned = !!f.turn?.flip;
    }
    expect(moved).toBeGreaterThan(600);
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
      const view: CamView = { w, h, top: l.y + l.world.top * l.scale, bottom: Math.min(h - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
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
      // Big enough to read: the hero is ~30+ art px tall at 3 screen px per art px, in both orientations.
      expect(baseU(view), `${w}x${h}`).toBeGreaterThanOrEqual(28);
      // Real vertical camera travel: the hero moves around the band, not along one line.
      expect(ymax - ymin).toBeGreaterThan(40);
    }
  });

  it('v5b: shows ~1.6-2x the old 8.4 u across with the hero 1/5-1/6 of the band, and frames a horizon for Paint', () => {
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    const l = layout(1180, 820, insets);
    const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
    const f = framingOf(view);
    expect(f.worldW).toBeGreaterThan(8.4 * 1.6);
    expect(f.worldW).toBeLessThan(9.6 * 2);
    const hero = (HERO_DRAW * f.u) / (f.bandBottom - f.bandTop);
    expect(hero).toBeGreaterThan(1 / 6.5);
    expect(hero).toBeLessThan(1 / 4.8);
    // the floor line sits in the lower part of the band, the horizon above it and well inside the band
    expect(f.groundY).toBeLessThan(f.bandBottom);
    expect(f.groundY).toBeGreaterThan(f.bandTop + (f.bandBottom - f.bandTop) * 0.55);
    expect(f.horizonY).toBeLessThan(f.groundY - f.u * 2);
    expect(f.horizonY).toBeGreaterThan(f.bandTop + (f.bandBottom - f.bandTop) * 0.25);
  });

  it('a hitstop frame holds still: camera, shake, zoom punch and reel push (paint3 freeze audit)', () => {
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    const l = layout(1180, 820, insets);
    const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
    s.step(180 * 30);
    const d = createDirector();
    let prev: ReturnType<typeof d.frame> | null = null;
    let pairs = 0,
      punched = 0,
      pushed = 0,
      shook = 0;
    // Ride on (up to 20 s) until the window has shown enough freezes: the hand's burns and fusions move them.
    for (let i = 0; i < 600 && (i < 75 || pairs < 4 || punched < 4 || pushed < 2); i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      // The juice shake jitters every frame (as the live one does); the reel tease eases in mid-window.
      const shakeX = 3 * Math.sin(i * 1.7),
        shakeY = 2 * Math.cos(i * 1.3);
      const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view, shakeX, shakeY, tease: i >= 50 ? 1 : 0 });
      if (f.freeze <= 0 && Math.abs(f.camera.shakeX - shakeX) < 1e-9) shook++;
      if (prev && prev.freeze > 0 && f.freeze > 0) {
        pairs++;
        if (f.punch > 0) punched++;
        if (f.push > 0) pushed++;
        const at = `t ${st.t.toFixed(3)}`;
        expect(f.camera, at).toEqual(prev.camera);
        expect(f.punch, at).toBe(prev.punch);
        expect(f.push, at).toBe(prev.push);
        expect(f.show, at).toBe(prev.show);
      }
      prev = f;
    }
    // Not vacuous: two freezes with a heavy punch, one while the push eases in, and the shake follows when unfrozen.
    expect(pairs).toBeGreaterThanOrEqual(4);
    expect(punched).toBeGreaterThanOrEqual(4);
    expect(pushed).toBeGreaterThanOrEqual(2);
    expect(shook).toBeGreaterThan(40);
  });

  it('a leap under the reel tease plays at full speed (the world slows, the air does not hang)', () => {
    // 1003 s in iter3: a 0.85 s jump, wall-run and pop played at the tease's 0.6x took 1.4 s.
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    const l = layout(1180, 820, insets);
    const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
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
      if (prev && prev.freeze <= 0 && f.freeze <= 0 && i > 15) {
        showRate += (f.show - prev.show) * 30;
        showN++;
        const a = prev.hero,
          b = f.hero;
        if (!a.grounded && !b.grounded && a.move === b.move && b.move !== 'swing' && b.move !== 'wallrun' && b.move !== 'ledge' && Math.abs(b.vx) > 2) {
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

  it('the boss holds still through hitstop too', () => {
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    const l = layout(1180, 820, insets);
    const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
    let simT = 0,
      pairs = 0,
      struck = 0,
      strides = 0,
      blows = 0,
      simMoved = 0;
    // 479 s: the first boss; 1505-1625 s: the Archbishop (v4: two minutes, since the hand's burns move its blows) (iter3 #10: it shook and buckled through the freeze at 1520,
    // its blow aged on the render clock from the sim's hit, not the presented contact).
    for (const [at, secs] of [
      [479, 6],
      [1505, 120],
    ]) {
      s.step(Math.round((at - simT) * 30));
      simT = at + secs;
      const d = createDirector();
      let prev: ReturnType<typeof d.frame> | null = null;
      let held: State['boss'] | undefined, prevSim: string | undefined, prevDrawn: string | undefined;
      for (let i = 0; i < secs * 30; i++) {
        s.step(1);
        const st = s.sim.snapshot() as State;
        const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
        if (f.boss?.hit === 0) blows++;
        // The sim view the renderer draws the boss from (heart, armour, slump): held through the freeze too.
        const drawn = JSON.stringify((held = heldBoss(held ?? undefined, st.boss, f.freeze > 0) ?? undefined));
        const sim = JSON.stringify(st.boss);
        if (prev && prev.freeze > 0 && f.freeze > 0 && prevSim && prev.boss) {
          expect(drawn, `t ${st.t.toFixed(3)} boss view`).toBe(prevDrawn);
          if (sim !== prevSim) simMoved++;
        }
        prevSim = sim;
        prevDrawn = drawn;
        if (prev?.boss && f.boss) {
          if (prev.freeze > 0 && f.freeze > 0) {
            pairs++;
            if (f.boss.hit >= 0) struck++;
            // Everything the renderer draws the boss from: feet and the blow's age (shake, kneel, chips).
            expect(f.boss, `t ${st.t.toFixed(3)}`).toEqual(prev.boss);
          } else if (f.boss.x !== prev.boss.x) strides++;
        }
        prev = f;
      }
    }
    // Not vacuous: the boss fights (frozen pairs), takes blows inside a freeze, and strides between hits.
    expect(pairs).toBeGreaterThan(40);
    expect(struck).toBeGreaterThan(10);
    expect(blows).toBeGreaterThan(10);
    expect(simMoved).toBeGreaterThan(5); // the sim's boss changes under a freeze: holding it matters
    expect(strides).toBeGreaterThan(300);
  });
});

describe('RIPCORD run: blade meets victim', () => {
  it('every blade victim is within reach of the hero at contact (real sim moments)', () => {
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    const [w, h] = [1180, 820];
    const l = layout(w, h, insets);
    const view: CamView = { w, h, top: l.y + l.world.top * l.scale, bottom: Math.min(h - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
    const s = createGameSession({
      game,
      profile: testProfile(),
      input: new NullInput(),
      fake: { script: 'follow-cue' },
      seed: 7,
      simOpts: { minutes: 32, autopilot: 'triples' },
    });
    let simT = 0,
      strikes = 0,
      blade = 0;
    const misses: string[] = [];
    for (const at of [180, 560, 1003]) {
      s.step(Math.round((at - simT) * 30));
      simT = at;
      const d = createDirector();
      const checked = new Set<number>();
      let prevT = -1;
      for (let i = 0; i < 10 * 30; i++) {
        s.step(1);
        simT += 1 / 30;
        const st = s.sim.snapshot() as State;
        const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
        const hero = f.hero;
        // The swings the hero performs (a planned strike with no body at the blade is skipped, not drawn).
        for (const k of f.swings) {
          if (checked.has(k.id) || k.contactAt > st.t || k.contactAt <= prevT) continue;
          checked.add(k.id);
          strikes++;
          const reach = bladeReach(k);
          for (const vid of k.victims) {
            const v = f.foes.find((q) => q.id === vid) as Placed | undefined;
            if (!v) {
              misses.push(`${at}: #${k.id} victim ${vid} missing`);
              continue;
            }
            // Soul spells strike from afar and allied hounds bite on their own; the yanked come in on the chain.
            if (v.spell || v.byAlly) continue;
            blade++;
            const face = v.x >= hero.x ? 1 : -1;
            const dx = (v.x - hero.x) * face,
              dy = v.y - hero.y;
            if (!(dx >= -0.4 && dx <= reach + 0.45 && dy > -1.25 * HERO_DRAW && dy < HERO_DRAW))
              misses.push(`${at}: #${k.id} ${k.kind} ${v.kind} dx ${dx.toFixed(2)} dy ${dy.toFixed(2)} reach ${reach}`);
          }
        }
        prevT = st.t;
      }
    }
    expect(misses).toEqual([]);
    expect(strikes).toBeGreaterThan(10);
    expect(blade).toBeGreaterThan(8);
  });

  it('a boss stands whole between the HUD panels and the deck', () => {
    for (const [w, h] of [
      [1180, 820],
      [820, 1180],
    ]) {
      const insets = { top: 0, left: 0, right: 0, bottom: 92 };
      const l = layout(w, h, insets);
      const view: CamView = {
        w,
        h,
        top: l.y + l.world.top * l.scale,
        bottom: Math.min(h - insets.bottom, l.y + l.world.bottom * l.scale),
        px: PX,
        clearTop: l.y + (l.objective.y + l.objective.h) * l.scale + 4,
      };
      const cam = new RunCamera();
      // The archbishop as the director stands it: on the arena floor, a few strides ahead of the hero.
      const boss = { x: 24 + 2.3 + 2.4, y: 0, h: 4.3, w: 4.6 };
      let c = cam.update({ dt: 1 / 30, hero: pose(24, 0), landing: null, speed: 6, foes: [], shakeX: 0, shakeY: 0, punch: 0, boss }, view);
      for (let i = 0; i < 90; i++) {
        const hx = 24 + Math.sin(i / 9) * 1.5;
        c = cam.update({ dt: 1 / 30, hero: pose(hx, i % 30 < 15 ? 0 : 1.8), landing: null, speed: 6, foes: [], shakeX: 0, shakeY: 0, punch: 0, boss }, view);
      }
      expect(cam.u, `${w}x${h}`).toBeLessThanOrEqual(bossU(view, boss.h, boss.w));
      expect(cam.u, `${w}x${h} still big`).toBeGreaterThanOrEqual(24);
      const [, head] = project(c, view, boss.x, boss.y + boss.h);
      const [, feet] = project(c, view, boss.x, boss.y);
      const [right] = project(c, view, boss.x + boss.w / 2, boss.y);
      expect(head, `${w}x${h} crown under the objective panel`).toBeGreaterThanOrEqual(view.clearTop! - 1);
      expect(feet, `${w}x${h} feet above the deck`).toBeLessThanOrEqual(view.bottom + 1);
      expect(right).toBeLessThanOrEqual(w + 1);
    }
  });

  it('keeps the running Archbishop and the bell it swings on screen (seed 7, 1505-1535 s)', () => {
    // The follow spring lags ~1 u at a run: as a target alone the boss framing left its right side off screen in half
    // the frames (a third in portrait) and the bell's telegraph in two thirds.
    for (const [w, h] of [
      [1180, 820],
      [820, 1180],
    ]) {
      const insets = { top: 0, left: 0, right: 0, bottom: 92 };
      const l = layout(w, h, insets);
      const view: CamView = { w, h, top: l.y + l.world.top * l.scale, bottom: Math.min(h - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
      const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
      s.step(1505 * 30);
      const d = createDirector();
      let n = 0,
        body = 0,
        bell = 0;
      for (let i = 0; i < 30 * 30; i++) {
        s.step(1);
        const st = s.sim.snapshot() as State;
        const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
        if (!f.boss || st.stage.boss !== 'archbishop') continue;
        n++;
        // frame.boss is the body's feet (its box is 4.6 u wide); the bell trails about 1 u past its right side.
        if (project(f.camera, view, f.boss.x + 2.3, f.boss.y)[0] <= w) body++;
        if (project(f.camera, view, f.boss.x + 3.3, f.boss.y)[0] <= w) bell++;
        expect(project(f.camera, view, f.hero.x, f.hero.y)[0] / w, `${w}x${h} hero room`).toBeGreaterThan(0.13);
      }
      expect(n, `${w}x${h}`).toBeGreaterThan(600);
      expect(body / n, `${w}x${h} body`).toBeGreaterThan(0.75);
      expect(bell / n, `${w}x${h} bell`).toBeGreaterThan(0.6);
    }
  });

  it('keeps the hero in the left-centre third with the road ahead open (real sim moments)', () => {
    // iter4: the follow spring's lag let him drift to 0.39-0.49 of the width, half the screen behind him; the follow
    // now leads by his speed, so he sits at 0.30-0.36 and the frame's middle sits low in the band.
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    const l = layout(1180, 820, insets);
    const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
    let simT = 0;
    const xs: number[] = [];
    for (const at of [180, 560, 1003, 1760]) {
      s.step(Math.round((at - simT) * 30));
      simT = at + 6;
      const d = createDirector();
      for (let i = 0; i < 6 * 30; i++) {
        s.step(1);
        const st = s.sim.snapshot() as State;
        const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
        if (i < 30) continue; // the cold start settles
        xs.push(project(f.camera, view, f.hero.x, f.hero.y)[0] / view.w);
      }
    }
    xs.sort((a, b) => a - b);
    expect(xs[Math.floor(xs.length / 2)]).toBeLessThan(0.36);
    expect(xs.filter((x) => x >= 0.22 && x <= 0.42).length / xs.length).toBeGreaterThan(0.9);
  });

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

  it('hitstop holds the camera still', () => {
    const view: CamView = { w: 1180, h: 820, top: 90, bottom: 618, px: PX };
    const cam = new RunCamera();
    const input = (x: number, frozen: boolean) => ({ dt: 1 / 30, hero: pose(x, 0), landing: null, speed: 8, foes: [], shakeX: 0, shakeY: 0, punch: 0, frozen });
    for (let i = 0; i < 30; i++) cam.update(input(10 + i * 0.28, false), view);
    const a = cam.update(input(18.5, true), view);
    const b = cam.update(input(18.8, true), view);
    expect(b.x).toBe(a.x);
    expect(b.y).toBe(a.y);
    expect(cam.update(input(19.1, false), view).x).toBeGreaterThan(b.x);
  });
});

function pose(x: number, y: number): HeroPose {
  return { x, y, vx: 6, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };
}

describe('RIPCORD run: crash-through between stages', () => {
  it('stands a barrier where the next district begins and breaks it when the hero arrives', () => {
    const level = createLevel(7, [{ index: 0, theme: 'bellyard' }]);
    level.solids(0, 60);
    level.enterStage({ index: 1, theme: 'procession' });
    const b = barrierFor(level, 7, 1, 'procession', 10);
    expect(b).not.toBeNull();
    expect(b!.kind).toBe('glass');
    expect(b!.x % CHUNK).toBe(0);
    expect(level.stageAt(b!.x + 0.5).index).toBe(1);
    expect(level.stageAt(b!.x - 0.5).index).toBe(0);
    expect(b!.y1 - b!.y0).toBeGreaterThan(3);
    for (const motion of [1, 0]) {
      const c = createCrash();
      c.arm(b);
      let hold = 0;
      for (let x = b!.x - 5; x < b!.x + 2; x += 0.25) hold += c.step({ x, y: seamY(7, b!.x / CHUNK) }, x, motion);
      expect(c.view!.at).toBeGreaterThan(0);
      // the world holds and the camera kicks at full motion only
      if (motion) {
        expect(hold).toBeGreaterThan(0.05);
        expect(Math.abs(crashKick(c.view, c.view!.at + 0.05, motion))).toBeGreaterThan(1);
      } else {
        expect(hold).toBe(0);
        expect(crashKick(c.view, c.view!.at + 0.05, motion)).toBe(0);
      }
    }
  });
});

describe('RIPCORD run: contact is the rhythm', () => {
  // The reviewer's moments (seed 7, 32 minutes, autopilot triples): 420 r081–r089 swung at an empty cave (a Blood cast
  // with nobody in reach), 420 and 1760 showed no foe for 3 s.
  const MOMENTS = [180, 420, 560, 694, 1003, 1300, 1323.5, 1520, 1760];
  const insets = { top: 0, left: 0, right: 0, bottom: 92 };
  const l = layout(1180, 820, insets);
  const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
  type Run = { at: number; contacts: number[]; swings: number; skipped: number; misses: string[]; fodder: number };
  let runs: Run[] | null = null;
  /** One pass over the moments (a fresh director at each, like a capture), fodder on, `secs` of render each. */
  function rideMoments(secs: number): Run[] {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
    let simT = 0;
    const out: Run[] = [];
    for (const at of MOMENTS) {
      s.step(Math.round((at - simT) * 30));
      simT = at;
      const d = createDirector(undefined, { fodder: true });
      const run: Run = { at, contacts: [], swings: 0, skipped: 0, misses: [], fodder: 0 };
      const seen = new Set<number>();
      let prevT = -1;
      for (let i = 0; i < secs * 30; i++) {
        s.step(1);
        simT += 1 / 30;
        const st = s.sim.snapshot() as State;
        const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
        const hero = f.hero;
        const swung = new Set(f.swings.map((k) => k.id));
        for (const k of f.strikes) {
          if (seen.has(k.id) || k.contactAt > st.t || k.contactAt <= prevT) continue;
          seen.add(k.id);
          if (!swung.has(k.id)) {
            run.skipped++;
            continue;
          }
          run.swings++;
          const reach = bladeReach(k); // the blade as drawn (the hero is HERO_DRAW × his collision size)
          let body = !!(k as { boss?: boolean }).boss && !!f.boss;
          for (const vid of k.victims) {
            const v = f.foes.find((q) => q.id === vid) as Placed | undefined;
            if (!v || v.spell || v.byAlly) continue;
            // Measured in the hero's facing, as the rig draws him (he turns round when running back).
            const face = hero.vx < -1 ? -1 : 1;
            const dx = (v.x - hero.x) * face,
              dy = v.y - hero.y;
            if (dx >= -0.6 && dx <= reach + 0.75 && dy > -1.25 && dy < 1.0) body = true;
          }
          if (body) run.contacts.push(k.contactAt);
          else run.misses.push(`${at}: #${k.id} ${k.kind} w${k.weight} victims [${k.victims.join(',')}] at ${k.contactAt.toFixed(2)}`);
        }
        prevT = st.t;
      }
      for (const m of d.fodder.made) {
        if (m <= at || m > simT + 1e-6) continue;
        run.fodder++;
        if (!run.contacts.some((c) => Math.abs(c - m) < 0.25)) run.contacts.push(m);
      }
      run.contacts.sort((a, b) => a - b);
      out.push(run);
    }
    return out;
  }
  const moments = () => (runs ??= rideMoments(10));

  it('never swings at the air: every swing has a body at the blade when it connects', () => {
    const rs = moments();
    expect(rs.flatMap((r) => r.misses)).toEqual([]);
    // Positive baselines: plenty of real swings, and the soul casts with nobody in reach were held back.
    expect(rs.reduce((n, r) => n + r.swings, 0)).toBeGreaterThan(20);
    expect(rs.find((r) => r.at === 420)!.skipped).toBeGreaterThan(0);
  });

  it('keeps a body on the blade about every 1.5 s (fodder and breakables fill the sim gaps)', () => {
    const rs = moments();
    const rows = rs.map((r) => {
      let gap = 0;
      for (let i = 1; i < r.contacts.length; i++) gap = Math.max(gap, r.contacts[i] - r.contacts[i - 1]);
      return { at: r.at, n: r.contacts.length, gap, first: (r.contacts[0] ?? Infinity) - r.at, fodder: r.fodder };
    });
    // The rhythm is judged over the whole ride, not one moment: autopilot drift (a trial a few seconds earlier, a held
    // soul strike whose victim lands out of reach) can open a single long gap, but never a dead stretch.
    const gaps = rs.flatMap((r) => r.contacts.slice(1).map((c, i) => c - r.contacts[i])).sort((x, y) => x - y);
    expect(gaps.length).toBeGreaterThan(60);
    for (const r of rows) {
      expect(r.n, `${r.at}: contacts in 10 s`).toBeGreaterThanOrEqual(5);
      expect(r.first, `${r.at}: first contact after a cold start`).toBeLessThan(2.6);
      expect(r.gap, `${r.at}: longest gap between contacts`).toBeLessThan(3.5);
    }
    expect(gaps[Math.floor(gaps.length * 0.9)], 'nine contacts in ten follow within 2 s').toBeLessThan(2);
    expect(gaps.filter((g) => g >= 2.6).length, 'gaps of 2.6 s or more in the ride').toBeLessThanOrEqual(1);
    const mean = rows.reduce((a, r) => a + r.n, 0) / rows.length;
    expect(mean).toBeGreaterThan(6);
    expect(mean).toBeLessThan(16);
    expect(rows.reduce((a, r) => a + r.fodder, 0)).toBeGreaterThan(20);
  });

  it('fodder is presentation-only, deterministic and off by default', () => {
    const go = (fodder: boolean) => {
      const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 12 } });
      s.step(200 * 30);
      const d = createDirector(undefined, { fodder });
      const seen: string[] = [];
      for (let i = 0; i < 8 * 30; i++) {
        s.step(1);
        const st = s.sim.snapshot() as State;
        const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
        for (const q of f.foes) if (q.id < 0) seen.push(`${q.id}:${q.fodder ?? q.prop}:${q.x.toFixed(3)}:${q.reaction}`);
      }
      return { seen, made: d.fodder.made.length };
    };
    const a = go(true),
      b = go(true);
    expect(a.seen.length).toBeGreaterThan(30);
    expect(a.made).toBeGreaterThan(3);
    expect(b.seen).toEqual(a.seen);
    for (const q of a.seen) expect(q.split(':')[1]).toMatch(/^(rat|crow|imp|doll|beetle|novice|urn|candelabra|crate|reliquary|skulls|lantern|pew|gargoyle)$/);
    expect(go(false).seen).toEqual([]);
  });
});

describe('RIPCORD run: the reel tease', () => {
  it('slows the world to ~0.6x and leans the camera in while the deciding reel crawls (x motion)', () => {
    const insets = { top: 0, left: 0, right: 0, bottom: 92 };
    const l = layout(1180, 820, insets);
    const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
    const go = (tease: number, motion: number) => {
      const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 12 } });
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
  const insets = { top: 0, left: 0, right: 0, bottom: 92 };
  const l = layout(1180, 820, insets);
  const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
  /** Real sim frames from 240 s with Stakes' fields grafted on (they land separately): `stakes(t)` per frame. */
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
    const frames = run((t) => ({ dying: t >= at && t < until ? { at, cause: 'health', until } : null }), 4);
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
  });

  it("at Stakes' 1 s beat the dark holds until the new run, about 0.4 s after he is gone", () => {
    const at = 241,
      until = 242;
    const frames = run((t) => ({ dying: t >= at && t < until ? { at, cause: 'health', until } : null }), 4);
    const dark = frames.filter((f) => f.death?.phase === 'dark');
    expect(dark.length).toBeGreaterThan(3);
    expect(dark[dark.length - 1].t - dark[0].t).toBeLessThan(0.5);
    // never near-black for long
    expect(frames.filter((f) => (f.death?.dark ?? 0) >= 0.6).length / 30).toBeLessThanOrEqual(0.8);
    expect(frames.some((f) => f.death?.phase === 'respawn')).toBe(true);
  });

  it('reduced motion: no yank, the beat fades him to silhouette in place', () => {
    const at = 241,
      until = 242;
    const frames = run((t) => ({ dying: t >= at && t < until ? { at, cause: 'health', until } : null }), 2.5, 0);
    const beat = frames.filter((f) => f.death && f.death.phase !== 'respawn');
    const y0 = beat[0].hero.y;
    expect(beat.length).toBeGreaterThan(20);
    expect(Math.max(...beat.map((f) => Math.abs(f.hero.y - y0)))).toBeLessThan(0.01);
  });

  it('a blind gate goes up ahead as the toll comes due: cleared, he crashes through; missed, it holds a beat and rolls up', () => {
    const endsAt = 243;
    const blind = (state: 'cleared' | 'failed') => (t: number): DirState['stakes'] => ({
      blind: { district: 1, toll: 100, dealt: Math.min(state === 'failed' ? 60 : 100, (t - 240) * 40), endsAt, state: t < endsAt ? 'open' : state },
      dying: null,
    });
    const ok = run(blind('cleared'), 5);
    const gate = ok.find((f) => f.crash?.kind === 'gate');
    expect(gate, 'gate armed').toBeDefined();
    expect(gate!.t).toBeGreaterThan(endsAt - 2.6);
    expect(ok.some((f) => f.crash?.kind === 'gate' && f.crash.at >= 0)).toBe(true);
    const bad = run(blind('failed'), 6);
    expect(bad.some((f) => f.crash?.kind === 'gate' && f.crash.at >= 0)).toBe(false);
    // reached early, he is held at its face until the toll resolves (never through a closed gate)
    for (const f of ok) if (f.crash?.kind === 'gate' && f.crash.at < 0) expect(f.hero.x, `t ${f.t.toFixed(2)}`).toBeLessThan(f.crash.x);
    // missed: nobody hangs; the gate holds ~GATE_KEEP still shut, then its shutter rolls up and he runs on under it
    expect(bad.some((f) => f.death)).toBe(false);
    const failed = bad.filter((f) => f.crash?.kind === 'gate' && f.crash.blind === 'failed');
    expect(failed.length).toBeGreaterThan(30);
    const lifted = failed.find((f) => f.crash!.liftAt !== undefined)!;
    expect(lifted, 'rolled up').toBeDefined();
    expect(lifted.t - failed[0].t).toBeGreaterThan(GATE_KEEP - 0.05);
    for (const f of failed.filter((f) => f.crash!.liftAt === undefined)) expect(f.hero.x, `held ${f.t.toFixed(2)}`).toBeLessThan(f.crash!.x);
    const last = bad[bad.length - 1];
    expect(last.hero.x).toBeGreaterThan(lifted.crash!.x);
  });
});

describe('RIPCORD run: blind gates in real rides (seed 7, follow-cue, 32 min)', () => {
  const insets = { top: 0, left: 0, right: 0, bottom: 92 };
  const l = layout(1180, 820, insets);
  const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
  const ride = (from: number, secs: number, tuning: Record<string, number> = {}) => {
    const profile = testProfile();
    const tuningRegistry = new TuningRegistry({ profileId: profile.id, storage: null });
    const s = createGameSession({ game, profile, input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32 }, tuningRegistry });
    for (const [k, v] of Object.entries(tuning)) tuningRegistry.set('ripcord.' + k, v);
    s.step(from * 30);
    const d = createDirector(undefined, { fodder: true });
    const out: Array<{ f: DirFrame; st: State }> = [];
    for (let i = 0; i < secs * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      out.push({ f: d.frame(st, st.t, { dt: 1 / 30, motion: 1, view }), st });
    }
    return out;
  };
  const onScreen = (f: DirFrame) => {
    const [sx] = project(f.camera, view, f.crash!.x, f.crash!.y0);
    return sx > 0 && sx < view.w;
  };

  it('a district cleared early still ends at its gate: up in view 2.4 s before the end, smashed when he reaches it', () => {
    const fr = ride(230, 12); // district 0 is cleared at 176.4 s and ends at 240 s
    expect(fr[0].st.stakes!.blind!.state).toBe('cleared');
    const armed = fr.findIndex((x) => x.f.crash?.kind === 'gate');
    expect(armed).toBeGreaterThan(0);
    expect(fr[armed].st.t).toBeGreaterThan(240 - 2.5);
    expect(onScreen(fr[armed].f), `in view when it goes up: gate ${fr[armed].f.crash!.x.toFixed(2)} cam ${fr[armed].f.camera.x.toFixed(2)} sx ${project(fr[armed].f.camera, view, fr[armed].f.crash!.x, 0)[0].toFixed(0)}`).toBe(true);
    const smash = fr.find((x) => x.f.crash?.kind === 'gate' && x.f.crash.at >= 0);
    expect(smash, 'smashed').toBeDefined();
    // its debris is not replaced by the next district's barrier
    const after = fr.filter((x) => x.st.t > smash!.st.t && x.st.t < smash!.st.t + 3);
    expect(after.every((x) => !x.f.crash || x.f.crash.kind === 'gate')).toBe(true);
  });

  it("the finale's toll is missed at its gate: in view, he is held at its face, it holds a beat, then rolls up (nobody hangs)", () => {
    // (v6: plain follow-cue pays the War Temple fight on seed 7; a heavier heart toll makes it miss)
    const fr = ride(1790, 13, { blindFinale: 3 });
    const armed = fr.filter((x) => x.f.crash?.kind === 'gate' && x.st.t < 1800);
    expect(armed.length).toBeGreaterThan(60);
    expect(armed[0].st.t).toBeLessThan(1797.7);
    const shown = armed.filter((x) => onScreen(x.f)).length / armed.length;
    expect(shown).toBeGreaterThan(0.9);
    for (const x of armed) expect(x.f.hero.x, `${x.st.t.toFixed(2)} not through an open gate`).toBeLessThan(x.f.crash!.x);
    expect(fr.find((x) => x.st.t > 1800.05 && x.st.t < 1800.1)!.st.stakes!.blind ?? null).toBeNull();
    expect(fr.some((x) => x.f.death || x.st.stakes!.dying)).toBe(false);
    expect(fr.at(-1)!.st.stakes!.last).toMatchObject({ layer: 'heart', state: 'failed' });
    const lifted = fr.find((x) => x.f.crash?.kind === 'gate' && x.f.crash.liftAt !== undefined);
    expect(lifted, 'rolled up').toBeDefined();
    expect(lifted!.st.t).toBeGreaterThan(1800 + GATE_KEEP - 0.1);
    expect(lifted!.st.t).toBeLessThan(1800 + GATE_KEEP + 0.5);
    // he runs on under it
    const last = fr[fr.length - 1];
    expect(last.f.hero.x).toBeGreaterThan(lifted!.f.crash!.x + 2);
  });
});

describe('RIPCORD run: boss attacks staged (v4)', () => {
  const insets = { top: 0, left: 0, right: 0, bottom: 92 };
  const l = layout(1180, 820, insets);
  const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: PX };
  type Seen = { kind: string; n: number; on: boolean; windup: number; atHit?: HeroPose; kick: number; strip?: { x0: number; x1: number; hx: number } };
  const watch = (from: number, secs: number, motion = 1) => {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32, autopilot: 'triples' } });
    s.step(from * 30);
    const d = createDirector(undefined, { fodder: true });
    const seen = new Map<number, Seen>();
    for (let i = 0; i < secs * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      const f = d.frame(st, st.t, { dt: 1 / 30, motion, view });
      const a = st.boss?.attack;
      if (!a) continue;
      const e = seen.get(a.n) ?? { kind: a.kind, n: a.n, on: st.cue.on, windup: 0, kick: 0 };
      seen.set(a.n, e);
      if (f.slam?.phase === 'windup') {
        e.windup++;
        if (f.slam.marks.length === 0) e.strip = { x0: f.slam.x0, x1: f.slam.x1, hx: f.hero.x };
      }
      if (t0(a.hit, st.t)) {
        e.atHit = f.hero;
        e.on = st.cue.on;
      }
      e.kick = Math.max(e.kick, Math.abs(f.camera.shakeY));
    }
    return [...seen.values()];
  };
  // The first frame at or after the slam.
  const t0 = (hit: number, t: number) => t >= hit - 1e-6 && t < hit + 1 / 30 - 1e-6;

  it("telegraphs every slam and is clear of it on cue: hops over a stomp, rolls under a barrage", () => {
    const seen = watch(1500, 42);
    const stomps = seen.filter((e) => e.kind === 'stomp' && e.on && e.atHit);
    const volleys = seen.filter((e) => e.kind === 'barrage' && e.on && e.atHit);
    expect(stomps.length).toBeGreaterThanOrEqual(2);
    expect(volleys.length).toBeGreaterThanOrEqual(2);
    for (const e of seen) expect(e.windup, `${e.kind} #${e.n} telegraphed`).toBeGreaterThan(10);
    // the wave's strip runs from the boss's front to a stride behind him
    for (const e of stomps) expect(e.strip!.x1).toBeLessThan(e.strip!.hx);
    // Clear at the slam: off the ground over a wave; off the ground, rolling or sliding under a volley (mid-traversal
    // counts: he is already out of its way).
    const over = (e: Seen) => !e.atHit!.grounded;
    const under = (e: Seen) => over(e) || e.atHit!.move === 'roll' || e.atHit!.move === 'slide';
    expect(stomps.filter(over).length / stomps.length).toBeGreaterThanOrEqual(0.66);
    expect(volleys.filter(under).length / volleys.length).toBeGreaterThanOrEqual(0.66);
    // positive baselines: the answers themselves fire (a hop into a stomp, a roll under a volley)
    expect(stomps.some((e) => e.atHit!.move === 'jump')).toBe(true);
    expect(volleys.some((e) => e.atHit!.move === 'roll' || e.atHit!.move === 'slide')).toBe(true);
    // the slam kicks the camera
    expect(Math.max(...stomps.map((e) => e.kick))).toBeGreaterThan(1);
  });

  it('no camera kick at reduced motion', () => {
    const seen = watch(1500, 12, 0);
    expect(seen.some((e) => e.kind === 'stomp' && e.atHit)).toBe(true);
    expect(Math.max(...seen.map((e) => e.kick))).toBe(0);
  });
});

describe('RIPCORD run: foe blows connect on the hero (v5b stakes)', () => {
  const insets = { top: 0, left: 0, right: 0, bottom: 92 };
  const l = layout(1180, 820, insets);
  const view: CamView = { w: 1180, h: 820, top: l.y + l.world.top * l.scale, bottom: Math.min(820 - insets.bottom, l.y + l.world.bottom * l.scale), px: 2 };
  it('a winding-up foe lunges onto his front and swings, its smear landing at the sim hit (z2, seed 7)', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 7, simOpts: { minutes: 32 } });
    s.step(120 * 30);
    const d = createDirector(undefined, { fodder: true });
    let n = 0,
      near = 0,
      swinging = 0;
    for (let i = 0; i < 60 * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
      for (const e of st.enemies) {
        if (!e.atk || e.atk.hit - st.t > 1 / 30 + 1e-6) continue;
        n++;
        const p = f.foes.find((q) => q.id === e.id);
        if (p && Math.abs(p.x - f.hero.x) < 1.8 && Math.abs(p.y - f.hero.y) < 1.1) near++;
        if (p?.reaction === 'attack') swinging++;
      }
    }
    expect(n).toBeGreaterThan(20);
    expect(near / n).toBeGreaterThan(0.8);
    expect(swinging / n).toBeGreaterThan(0.75);
  }, 60_000);

  it('a landed blow reads as him struck: a knock-back without a flip, and the attacker barges past instead of dying (v6)', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 7, simOpts: { minutes: 32 } });
    s.step(120 * 30);
    const d = createDirector(undefined, { fodder: true });
    let seenFx = -1,
      hurts = 0,
      staged = 0,
      flips = 0,
      killedAttacker = 0;
    // the foe each blow came from, and when
    let watch: Array<{ id: number; until: number }> = [];
    let prevAtk = new Map<number, number>();
    for (let i = 0; i < 90 * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State;
      const f = d.frame(st, st.t, { dt: 1 / 30, motion: 1, view });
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
    // positive baseline: blows land and are staged
    expect(hurts).toBeGreaterThan(5);
    expect(staged).toBeGreaterThan(hurts * 3);
    expect(flips).toBe(0);
    expect(killedAttacker).toBe(0);
  }, 60_000);
});
