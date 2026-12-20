// The shipped hero, FX and ink atlases (tools/ripcord-art/hero.py, rite.py) agree with the code that reads them: every part sits
// inside its PNG, its pivots inside its rect, and the rig's blade length matches the sword sprite.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import hero from '../render/rig/art/hero.json';
import fx from '../render/rig/art/fx.json';
import { RIG } from '../render/rig/heroPose';
import ink from '../render/rite/art/ink.json';
import { POSES } from '../render/rite/inkAtlas';

const ART = join(__dirname, '..', 'render', 'rig', 'art');
/** PNG width and height from the IHDR chunk. */
function pngSize(file: string, dir = ART): [number, number] {
  const b = readFileSync(join(dir, file));
  expect(b.subarray(1, 4).toString('ascii')).toBe('PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

function checkAtlas(meta: { parts: Record<string, { rect: number[]; pivots: Record<string, number[]> }> }, file: string, dir = ART) {
  const [W, H] = pngSize(file, dir);
  const names = Object.keys(meta.parts);
  expect(names.length).toBeGreaterThan(5);
  for (const n of names) {
    const [x, y, w, h] = meta.parts[n].rect;
    expect(x >= 0 && y >= 0 && x + w <= W && y + h <= H, `${file} ${n} in bounds`).toBe(true);
    for (const [k, [px, py]] of Object.entries(meta.parts[n].pivots)) {
      // pivots may sit a little outside a limb's opaque box (a joint centre) but never far
      expect(px > -0.25 * w && px < 1.25 * w && py > -0.25 * h && py < 1.25 * h, `${file} ${n}.${k}`).toBe(true);
    }
  }
}

describe('ripcord hero art', () => {
  it('packs every hero part and FX sprite inside its atlas', () => {
    checkAtlas(hero, 'hero.png');
    checkAtlas(fx, 'fx.png');
  });

  it("packs the Rite's ink atlas (tools/ripcord-art/rite.py): every afterimage pose with its feet, every ink FX", () => {
    checkAtlas(ink, 'ink.png', join(__dirname, '..', 'render', 'rite', 'art'));
    for (const p of POSES) expect(ink.parts[p].pivots).toHaveProperty('b');
    for (const n of ['slash2', 'slash3', 'splat1', 'splat2', 'feathers', 'ash', 'pillar', 'crescent']) expect(ink.parts).toHaveProperty(n);
  });

  it('keeps the rig blade and two-hand grip in step with every sword form, and the bones with the painted parts', () => {
    const forms = { sword: 1, swordMaw0: 1.08, swordMaw1: 1.08, swordMaw2: 1.08, swordBlood: 1, swordVolt: 1, swordSiren: 0.92 } as const;
    for (const [n, len] of Object.entries(forms)) {
      const p = hero.parts[n as keyof typeof forms].pivots;
      expect((p.tip[0] - p.grip[0]) / hero.master, n).toBeCloseTo(RIG.blade * len, 2);
      expect((p.grip[0] - p.pommel[0]) / hero.master, n).toBeCloseTo(RIG.pommel, 2);
    }
    for (const k of ['thigh', 'shin', 'sole', 'upper', 'fore', 'torso', 'blade', 'pommel'] as const) expect(hero.rig[k], k).toBeCloseTo(RIG[k], 3);
    const bone = (n: 'armU' | 'armF' | 'legU' | 'legL') => Math.hypot(hero.parts[n].pivots.b[0] - hero.parts[n].pivots.a[0], hero.parts[n].pivots.b[1] - hero.parts[n].pivots.a[1]) / hero.master;
    expect(bone('armU')).toBeCloseTo(RIG.upper, 2);
    expect(bone('armF')).toBeCloseTo(RIG.fore, 2);
    expect(bone('legU')).toBeCloseTo(RIG.thigh, 2);
    expect(bone('legL')).toBeCloseTo(RIG.shin, 2);
  });

  it('ships the hero palette as flat ramps (eight materials + ink) and the FX Bestiary draws (blood bursts)', () => {
    expect(hero.palette.length).toBeLessThanOrEqual(33);
    expect(Object.keys(hero.ramps).sort()).toEqual(['bone', 'coat', 'eye', 'glow', 'hazard', 'iron', 'lining', 'steel']);
    for (const n of ['blood1', 'blood2', 'blood3', 'dust1', 'sparks2', 'star', 'ring', 'speed', 'slash1']) expect(fx.parts).toHaveProperty(n);
  });
});
