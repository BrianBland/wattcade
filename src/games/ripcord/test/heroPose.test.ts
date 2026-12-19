// The hero skeleton (render/rig/heroPose.ts) is pure maths: every move and strike must give finite joints, limbs
// within reach, planted feet that don't skate, a grounded blade that never sinks through the floor, and smooth
// motion everywhere except the strike itself (which the smear covers).
import { describe, expect, it } from 'vitest';
import { BITE_CAP, BITE_HOLD, HeroAnimator, RIG, heroSkeleton, near, swingTo, type Skeleton } from '../render/rig/heroPose';
import { ANTICIPATION, FOLLOW, RECOVER, heroHold, heroPhase } from '../render/run/strikes';
import type { HeroPose, Move, Strike, StrikeKind } from '../render/run/types';

const MOVES: Move[] = ['run', 'sprint', 'jump', 'flip', 'double', 'fall', 'land', 'roll', 'slide', 'wallrun', 'walljump', 'vault', 'ledge', 'swing', 'grind', 'dive', 'plunge', 'dash'];
const KINDS: StrikeKind[] = ['cleave', 'uppercut', 'sweep', 'thrust', 'spin', 'plunge', 'aerial', 'execute'];
const GROUNDED = new Set<Move>(['run', 'sprint', 'land', 'slide', 'grind', 'dash', 'wallrun']);

const pose = (move: Move, t: number, over: Partial<HeroPose> = {}): HeroPose => {
  const air = !GROUNDED.has(move);
  return { x: t * 8, y: air ? 1 : 0, vx: 8, vy: air ? 2 : 0, move, moveT: (t % 0.8) / 0.8, moveS: t % 0.8, grounded: !air, lean: 0, spin: 0, ...over };
};
const strike = (kind: StrikeKind, weight: 1 | 2 | 3, startAt = 0): Strike => {
  const contactAt = startAt + ANTICIPATION[weight];
  return { id: 1, kind, weight, startAt, contactAt, endAt: contactAt + heroHold({ weight }) + FOLLOW[weight] + RECOVER[weight], victims: [1] };
};
const points = (sk: Skeleton) => [sk.hip, sk.neck, sk.head, sk.shoulderN, sk.shoulderF, sk.elbowN, sk.elbowF, sk.handN, sk.handF, sk.kneeN, sk.kneeF, sk.ankleN, sk.ankleF, sk.grip, sk.tip, sk.capeRoot, sk.chainRoot, sk.haloAt];
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function checkLimbs(sk: Skeleton, what: string) {
  for (const p of points(sk)) expect(Number.isFinite(p[0]) && Number.isFinite(p[1]), what).toBe(true);
  expect(Number.isFinite(sk.sword), what).toBe(true);
  const arm = RIG.upper + RIG.fore + 1e-6,
    leg = RIG.thigh + RIG.shin + 1e-6;
  expect(dist(sk.shoulderN, sk.handN), what).toBeLessThanOrEqual(arm);
  expect(dist(sk.shoulderF, sk.handF), what).toBeLessThanOrEqual(arm);
  expect(dist(sk.hipN, sk.ankleN), what).toBeLessThanOrEqual(leg);
  expect(dist(sk.hipF, sk.ankleF), what).toBeLessThanOrEqual(leg);
  // The rigid sword keeps its length.
  expect(dist(sk.grip, sk.tip), what).toBeCloseTo(RIG.blade, 6);
}

describe('hero skeleton', () => {
  it('gives finite joints and limbs within reach for every move, with and without every strike', () => {
    for (const move of MOVES)
      for (let t = 0; t < 1.6; t += 0.05) {
        const hero = pose(move, t);
        checkLimbs(heroSkeleton(hero, null), `${move} t=${t}`);
        for (const kind of KINDS) {
          const s = strike(kind, 2, Math.floor(t));
          const ph = heroPhase([s], t);
          if (ph) checkLimbs(heroSkeleton(hero, ph), `${move}+${kind} t=${t}`);
        }
      }
  });

  it('plants the feet: a foot in stance stays put in the world while the body runs over it', () => {
    for (const move of ['run', 'sprint'] as Move[]) {
      let planted = 0,
        worst = 0;
      let last: [number, number] | null = null;
      for (let i = 0; i < 240; i++) {
        const t = i / 120;
        const hero = pose(move, t);
        const sk = heroSkeleton(hero, null);
        const foot: [number, number] = [hero.x + sk.ankleN[0], sk.ankleN[1]];
        const onGround = foot[1] > -RIG.sole - 0.005;
        if (onGround && last) {
          planted++;
          worst = Math.max(worst, Math.abs(foot[0] - last[0]));
        }
        last = onGround ? foot : null;
      }
      expect(planted, move).toBeGreaterThan(40); // baseline: the stance phase really happens
      expect(worst, move).toBeLessThan(0.02); // and the planted foot skates less than 1/50 of his height per step
    }
  });

  it('never sinks a grounded blade below the floor (except a straight-down plunge stab)', () => {
    let checked = 0;
    for (const move of ['run', 'sprint', 'land', 'slide', 'grind'] as Move[])
      for (const kind of KINDS)
        for (const w of [1, 2, 3] as const) {
          const s = strike(kind, w);
          for (let t = -0.2; t < s.endAt + 0.1; t += 1 / 60) {
            const sk = heroSkeleton(pose(move, t), heroPhase([s], t));
            checked++;
            if (Math.sin(sk.sword) >= 0.94) continue;
            expect(sk.tip[1], `${move}+${kind}/${w} t=${t.toFixed(3)}`).toBeLessThanOrEqual(0.006);
          }
        }
    expect(checked).toBeGreaterThan(1000);
  });

  it('moves smoothly outside the strike itself: no pops in the wind-up, follow-through or recovery', () => {
    for (const kind of KINDS)
      for (const w of [1, 2, 3] as const) {
        const s = strike(kind, w, 0.3);
        const coilEnd = s.startAt + (s.contactAt - s.startAt) * [0, 0.7, 0.74, 0.8][w];
        let prev: Skeleton | null = null;
        let fastSteps = 0;
        for (let i = 0; i < 240; i++) {
          const t = i / 120;
          const air = kind === 'aerial' || kind === 'plunge';
          const hero = pose(air ? 'fall' : 'run', 0, { x: 0, vx: 0, grounded: !air, y: air ? 1.5 : 0 });
          const sk = heroSkeleton(hero, heroPhase([s], t));
          if (prev) {
            // The strike itself (and a spin's whole follow-through, which carries the turn on round) is fast.
            const inStrike = (t > coilEnd && t <= s.contactAt + 0.03) || (kind === 'spin' && t > s.contactAt && t < s.contactAt + heroHold(s) + FOLLOW[w] * 0.6);
            const dS = Math.abs(sk.sword - near(prev.sword, sk.sword));
            const dH = dist(sk.hip, prev.hip);
            if (inStrike) fastSteps++;
            else {
              // A light swing's whole wind-up is 0.12 s, so its coil may travel faster than a heavy one's.
              expect(dS, `${kind}/${w} sword pop at t=${t.toFixed(3)}`).toBeLessThan(w === 1 ? 0.5 : 0.3);
              // (the follow-through lunge is a deliberate burst: the sword's momentum drags him forward)
              expect(dH, `${kind}/${w} hip pop at t=${t.toFixed(3)}`).toBeLessThan(0.07);
            }
          }
          prev = sk;
        }
        expect(fastSteps, `${kind}/${w}`).toBeGreaterThan(0);
      }
  });

  it('chains a combo from wherever the last swing left the body (no snap back to the carry)', () => {
    const anim = new HeroAnimator();
    for (const [a, b] of [['cleave', 'uppercut'], ['sweep', 'thrust'], ['uppercut', 'sweep'], ['execute', 'cleave']] as const) {
      anim.reset();
      const s1 = { ...strike(a, 2, 0.2), id: 1 };
      // The next swing cuts into the first one's follow-through.
      const s2 = { ...strike(b, 1, s1.contactAt + heroHold(s1) + FOLLOW[2] * 0.6), id: 2 };
      const fast = (s: Strike, t: number) => t > s.startAt + (s.contactAt - s.startAt) * [0, 0.7, 0.74, 0.8][s.weight] && t <= s.contactAt + 0.03;
      let prev: Skeleton | null = null;
      let worst = 0;
      for (let i = 0; i < 180; i++) {
        const t = i / 120;
        const sk = anim.frame(pose('run', 0, { x: 0, vx: 0 }), heroPhase([s1, s2], t), t);
        if (prev && !fast(s1, t) && !fast(s2, t)) worst = Math.max(worst, Math.abs(sk.sword - near(prev.sword, sk.sword)), dist(sk.grip, prev.grip));
        prev = sk;
      }
      expect(worst, `${a} → ${b}`).toBeLessThan(0.5);
    }
  });

  it('wrenches a buried blade free before a light follow-up (no 1.6 rad snap out of the bite)', () => {
    const anim = new HeroAnimator();
    const s1 = { ...strike('cleave', 2, 0.2), id: 1 };
    // A light chop cuts into the heavy chop's follow-through, while the blade is still in the floor.
    const s2 = { ...strike('cleave', 1, s1.contactAt + heroHold(s1) + FOLLOW[2] * 0.6), id: 2 };
    const coilEnd = s2.startAt + (s2.contactAt - s2.startAt) * 0.7;
    let start: number | null = null;
    let atHold = 0,
      atCoil = 0;
    for (let i = 0; i < 400; i++) {
      const t = i / 400;
      const sk = anim.frame(pose('run', 0, { x: 0, vx: 0 }), heroPhase([s1, s2], t), t);
      if (t >= s2.startAt && start === null) start = sk.sword;
      if (start === null) continue;
      if (t <= s2.startAt + (coilEnd - s2.startAt) * BITE_HOLD) atHold = Math.max(atHold, Math.abs(sk.sword - start));
      if (t <= coilEnd) atCoil = Math.max(atCoil, Math.abs(sk.sword - near(start, sk.sword)));
    }
    expect(Math.sin(start!)).toBeGreaterThan(0.2); // baseline: the blade really was buried forward-down
    expect(atCoil).toBeGreaterThan(0.3); // and the follow-up really winds
    expect(atHold).toBeLessThan(0.12); // stuck while the body tugs
    expect(atCoil).toBeLessThanOrEqual(BITE_CAP[1] + 0.05);
  });

  it('plants both feet through a heavy swing on the move, but keeps a light one running', () => {
    const lifted = (w: 1 | 2) => {
      const s = strike('cleave', w);
      let up = 0;
      for (let t = s.contactAt; t < s.contactAt + heroHold(s) + FOLLOW[w]; t += 1 / 120) {
        const sk = heroSkeleton(pose('run', t, { vx: 2.4 }), heroPhase([s], t));
        up = Math.max(up, -RIG.sole - Math.max(sk.ankleN[1], sk.ankleF[1]), -RIG.sole - Math.min(sk.ankleN[1], sk.ankleF[1]));
      }
      return up;
    };
    expect(lifted(1)).toBeGreaterThan(0.03); // baseline: the run cycle lifts a foot
    expect(lifted(2)).toBeLessThan(0.012);
  });

  it('turns all the way round in a spin: edge-on, back, edge-on, front', () => {
    const s = strike('spin', 2);
    const seen = { back: false, edge: false };
    let end = 0;
    for (let t = s.contactAt; t < s.endAt; t += 1 / 240) {
      const sk = heroSkeleton(pose('run', t, { vx: 0 }), heroPhase([s], t));
      if (sk.turn < -0.95 && sk.face === -1) seen.back = true;
      if (Math.abs(sk.turn) < 0.2) seen.edge = true;
      end = sk.turn;
    }
    expect(seen).toEqual({ back: true, edge: true });
    expect(end).toBe(1);
  });

  it('swings a grounded blade up and over instead of through the floor', () => {
    // From a blade buried forward-down (follow-through) back to the shoulder carry (up behind).
    const to = swingTo(1.0, Math.PI + 0.62, true);
    expect(to).toBeLessThan(1.0); // via forward → up → back
    expect(to).toBeCloseTo(Math.PI + 0.62 - Math.PI * 2, 6);
    // In the air the short way is fine.
    expect(swingTo(1.0, Math.PI + 0.62, false)).toBeCloseTo(Math.PI + 0.62, 6);
    // Short arcs that don't cross straight-down are untouched.
    expect(swingTo(Math.PI - 0.2, Math.PI + 0.8, true)).toBeCloseTo(Math.PI + 0.8, 6);
  });

  it('carries the sword on the shoulder on a run and drags it on a sprint; the halo floats above the neck', () => {
    const run = heroSkeleton(pose('run', 0.3), null);
    const sprint = heroSkeleton(pose('sprint', 0.3, { vx: 12 }), null);
    expect(run.tip[1]).toBeLessThan(run.neck[1]); // tip up behind his head
    expect(Math.cos(run.sword)).toBeLessThan(0);
    expect(sprint.tip[1]).toBeGreaterThan(-0.1); // tip at the ground
    expect(sprint.scrape).toBe(true);
    expect(run.haloAt[1]).toBeLessThan(run.neck[1] - 0.15);
  });
});
