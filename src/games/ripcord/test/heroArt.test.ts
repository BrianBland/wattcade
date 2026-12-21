// The shipped hero, FX and ink atlases (tools/ripcord-art/hero_mj.py, fx.py, rite.py) agree with the code that reads them: every part sits
// inside its PNG, its pivots inside its rect, and the rig's blade length matches the sword sprite.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import hero from '../render/rig/art/hero-mj.json';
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
  it('packs every FX sprite inside its atlas', () => {
    checkAtlas(fx, 'fx.png');
  });

  it("packs the Rite's ink atlas (tools/ripcord-art/rite.py): every afterimage pose with its feet, every ink FX", () => {
    checkAtlas(ink, 'ink.png', join(__dirname, '..', 'render', 'rite', 'art'));
    for (const p of POSES) expect(ink.parts[p].pivots).toHaveProperty('b');
    for (const n of ['slash2', 'slash3', 'splat1', 'splat2', 'feathers', 'ash', 'pillar', 'crescent']) expect(ink.parts).toHaveProperty(n);
  });

  it('keeps the rig blade in step with every sword form, and the bones with the painted parts', () => {
    const forms = { sword: 1, swordMaw0: 1.08, swordMaw1: 1.08, swordMaw2: 1.08, swordBlood: 1, swordVolt: 1, swordSiren: 0.92 } as const;
    for (const [n, len] of Object.entries(forms)) {
      const p = hero.parts[n as keyof typeof forms];
      // (the grip to the end of the packed rect; jagged tips may end a little either side)
      expect(Math.abs((p.rect[2] - p.pivot[0]) / hero.master - RIG.blade * len), n).toBeLessThan(0.16);
      expect(hero.parts, n).toHaveProperty(n + 'Glow');
    }
    for (const k of ['thigh', 'shin', 'sole', 'blade', 'pommel'] as const) expect(hero.rig[k], k).toBeCloseTo(RIG[k], 3);
  });

  it('ships the FX Bestiary draws (blood bursts)', () => {
    for (const n of ['blood1', 'blood2', 'blood3', 'dust1', 'sparks2', 'star', 'ring', 'speed', 'slash1']) expect(fx.parts).toHaveProperty(n);
  });
});
