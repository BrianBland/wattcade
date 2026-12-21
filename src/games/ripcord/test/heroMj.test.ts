// The painted hero (render/rig/heroMj.ts + tools/ripcord-art/hero_mj.py): the shipped atlas agrees with the rig, and every move and strike poses the painted parts with finite transforms, the boots on
// the floor when planted, the sword fist on the grip and the limbs fitted to their bones.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RIG, heroSkeleton, type Skeleton } from '../render/rig/heroPose';
import { MJ, drawBounds, headAngle, mjDensity, mjPose, type Draw, type MjExtra } from '../render/rig/heroMj';
import { ANTICIPATION, FOLLOW, RECOVER, heroHold, heroPhase } from '../render/run/strikes';
import type { HeroPose, Move, Strike, StrikeKind } from '../render/run/types';

const MOVES: Move[] = ['run', 'sprint', 'jump', 'flip', 'double', 'fall', 'land', 'roll', 'slide', 'wallrun', 'walljump', 'vault', 'ledge', 'swing', 'grind', 'dive', 'plunge', 'dash'];
const KINDS: StrikeKind[] = ['cleave', 'uppercut', 'sweep', 'thrust', 'spin', 'plunge', 'aerial', 'execute'];
const GROUNDED = new Set<Move>(['run', 'sprint', 'land', 'slide', 'grind', 'dash', 'wallrun']);
const pose = (move: Move, t: number): HeroPose => {
  const air = !GROUNDED.has(move);
  return { x: t * 8, y: air ? 1 : 0, vx: 8, vy: air ? 2 : 0, move, moveT: (t % 0.8) / 0.8, moveS: t % 0.8, grounded: !air, lean: 0, spin: 0 };
};
const strike = (kind: StrikeKind, weight: 1 | 2 | 3): Strike => {
  const contactAt = ANTICIPATION[weight];
  return { id: 1, kind, weight, startAt: 0, contactAt, endAt: contactAt + heroHold({ weight }) + FOLLOW[weight] + RECOVER[weight], victims: [1] };
};
const extra = (sk: Skeleton): MjExtra => ({ tail: 2.4, lining: 2.3, swordA: sk.sword, sword: 'sword', smear: sk.smear ? 0.8 : 0, smearDir: 1 });
/** Where a draw puts a point given in its part's atlas px (relative to the part's rect). */
function at(d: Draw, px: number, py: number): [number, number] {
  const p = MJ.parts[d.name];
  const k = 1 / MJ.master;
  const lx = (px - p.pivot[0]) * d.sx * k,
    ly = (py - p.pivot[1]) * d.sy * k;
  return [d.x + lx * Math.cos(d.rot) - ly * Math.sin(d.rot), d.y + lx * Math.sin(d.rot) + ly * Math.cos(d.rot)];
}

describe('painted hero density', () => {
  it('composites at the screen density in half steps, at most the atlas 2×', () => {
    expect(mjDensity(1)).toBe(1);
    expect(mjDensity(2)).toBe(2);
    expect(mjDensity(3)).toBe(2);
    expect(mjDensity(1.6)).toBe(1.5);
    expect(mjDensity(-2)).toBe(2);
  });
});

describe('painted hero atlas', () => {
  it('ships every part inside a ≤ 300 KB WebP, with the limbs, coat, cleaver and the four forms', () => {
    const file = join(__dirname, '..', 'render', 'rig', 'art', 'hero-mj.webp');
    const b = readFileSync(file);
    expect(b.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(b.subarray(8, 12).toString('ascii')).toBe('WEBP');
    expect(b.length).toBeLessThanOrEqual(300 * 1024);
    for (const n of ['body', 'hood', 'smear', 'tail', 'near_thigh', 'far_shin', 'near_foot', 'near_upper', 'far_fore', 'sword', 'swordGlow', 'swordMaw0', 'swordMaw1', 'swordMaw2', 'swordBlood', 'swordVolt', 'swordSiren'])
      expect(MJ.parts[n], n).toBeTruthy();
    for (const [n, p] of Object.entries(MJ.parts)) for (const v of [...p.rect, ...p.pivot]) expect(Number.isFinite(v), n).toBe(true);
  });
  it('fits the rig: thigh and shin axes are the bone lengths, the cleaver is the rig blade', () => {
    const len = (n: string) => Math.hypot(MJ.parts[n].axis![0], MJ.parts[n].axis![1]) / MJ.master;
    // pose.py stretches its links to 123 and 134 cell px; the generator scaled those to the rig's bones
    expect(MJ.lift).toBeGreaterThan(0);
    expect(MJ.lift).toBeLessThan(0.1);
    expect(len('near_thigh')).toBeGreaterThan(RIG.thigh * 0.7);
    expect(len('near_thigh')).toBeLessThan(RIG.thigh * 1.3);
    const s = MJ.parts.sword;
    // the blade runs from the grip to (about) the end of its rect
    expect((s.rect[2] - s.pivot[0]) / MJ.master).toBeCloseTo(RIG.blade, 1);
  });
});

describe('painted hero pose', () => {
  function check(sk: Skeleton, grounded: boolean, what: string) {
    const ds = mjPose(sk, extra(sk));
    expect(ds.length, what).toBeGreaterThanOrEqual(MJ.parts.lining ? 14 : 13);
    for (const d of ds) for (const v of [d.x, d.y, d.rot, d.sx, d.sy]) expect(Number.isFinite(v), `${what} ${d.name}`).toBe(true);
    for (let i = 1; i < ds.length; i++) expect(ds[i].z, what).toBeGreaterThanOrEqual(ds[i - 1].z);
    const get = (n: string) => ds.find((d) => d.name === n)!;
    // limbs stretch little along their painted axis (a large stretch would smear the painting)
    for (const n of ['near_thigh', 'far_thigh', 'near_shin', 'far_shin']) expect(Math.abs(get(n).sy - 1), `${what} ${n}`).toBeLessThan(0.25);
    // the sword arm's fist ends on the grip (the arm stretches up to ARM_STRETCH, then falls short a little at most)
    const fore = get('far_fore');
    const a = MJ.parts.far_fore.axis!;
    const fist = at(fore, MJ.parts.far_fore.pivot[0] + a[0], MJ.parts.far_fore.pivot[1] + a[1]);
    expect(Math.hypot(fist[0] - sk.grip[0], fist[1] - sk.grip[1]), what).toBeLessThan(0.09);
    expect(get('sword').x).toBe(sk.grip[0]);
    // a planted boot (ankle at the rig's sole height) stands on the floor: its pivot sits `footH` up
    if (grounded && Math.abs(sk.ankleN[1] + RIG.sole) < 1e-3) {
      const f = get('near_foot');
      expect(f.rot, what).toBeCloseTo(0, 2);
      expect(f.y + MJ.footH, what).toBeCloseTo(0, 3);
    }
    const [x0, y0, x1, y1] = drawBounds(ds);
    expect(x1 - x0, what).toBeLessThan(5);
    expect(y1 - y0, what).toBeLessThan(5);
  }

  it('poses every move, with and without every strike', () => {
    let planted = 0;
    for (const move of MOVES)
      for (let t = 0; t < 1.6; t += 0.1) {
        const hero = pose(move, t);
        const sk = heroSkeleton(hero, null);
        if (hero.grounded && Math.abs(sk.ankleN[1] + RIG.sole) < 1e-3) planted++;
        check(sk, hero.grounded, `${move} t=${t}`);
        for (const kind of KINDS) {
          const ph = heroPhase([strike(kind, 3)], t % 1.2);
          if (ph) check(heroSkeleton(hero, ph), hero.grounded, `${move}+${kind} t=${t}`);
        }
      }
    // (the planted-boot check is not vacuous)
    expect(planted).toBeGreaterThan(10);
  });

  it('keeps his head up: it gives back most of a lean, and never turns past the collar', () => {
    let leaned = 0;
    for (const move of MOVES)
      for (let t = 0; t < 1.6; t += 0.1) {
        const sk = heroSkeleton(pose(move, t), null);
        const a = headAngle(sk, 0);
        expect(Math.abs(a - sk.torsoRot), move).toBeLessThanOrEqual(0.55 + 1e-9);
        if (sk.torsoRot > 0.3 && Math.abs(sk.headRot - sk.torsoRot) < 0.1) {
          leaned++;
          expect(a, move).toBeLessThan(sk.torsoRot);
        }
        expect(mjPose(sk, extra(sk)).find((d) => d.name === 'hood')!.rot).toBeCloseTo(a, 9);
      }
    expect(leaned).toBeGreaterThan(0);
  });

  it('draws the smear only during a swing, on the blade, mirrored for a back-swing', () => {
    const sk = heroSkeleton(pose('run', 0.3), null);
    expect(mjPose(sk, extra(sk)).some((d) => d.name === 'smear')).toBe(false);
    if (!MJ.parts.smear) return;
    const on = mjPose(sk, { ...extra(sk), smear: 0.7, smearDir: -1 }).find((d) => d.name === 'smear')!;
    expect(on.x).toBe(sk.grip[0]);
    expect(on.rot).toBe(sk.sword);
    expect(on.sy).toBe(-1);
  });
});
