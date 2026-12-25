// The v5 hi-res soul sigils (tools/ripcord-art/sigils.py -> render/sigils/sigils.webp + .json) agree with the code that
// reads them and keep the colour rule: every soul's sigil is painted in its own colour, a compound in both its parents'
// (measured from the shipped atlas by the generator), and the bold reel-size Maw keeps an open mouth and its fangs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../render/sigils/sigils.json';
import { colors } from '../render/art';
import { COMPOUND_LIST as COMPOUNDS, OPPOSITE, PARENTS } from '../sim/souls';
import { colorOf, colorsOf, soulsOf, spriteSize, tierFor } from '../render/sigils';
import type { Soul } from '../sim/types';

const SOULS: Soul[] = ['Maw', 'Blood', 'Volt', 'Siren'];
type Stat = { hues: Record<Soul, number>; dark: number; ivory: number };
const stats = meta.stats as unknown as Record<'detail' | 'bold', Record<string, Stat>>;

/** Canvas size of an extended (VP8X) WebP: 24-bit little-endian width-1 and height-1 at bytes 24 and 27. */
function webpSize(b: Buffer): [number, number] {
  expect(b.subarray(0, 4).toString('ascii')).toBe('RIFF');
  expect(b.subarray(8, 16).toString('ascii')).toBe('WEBPVP8X');
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
}

describe('ripcord sigils', () => {
  it('packs all eight sigils, two tiers, in one hi-res atlas within budget', () => {
    const b = readFileSync(join(__dirname, '..', 'render', 'sigils', 'sigils.webp'));
    expect(meta.cell).toBeGreaterThanOrEqual(128);
    expect(webpSize(b)).toEqual([meta.cell * meta.order.length, meta.cell * meta.tiers.length]);
    expect(b.length).toBeLessThan(320_000);
    expect([...meta.order].sort()).toEqual([...SOULS, ...COMPOUNDS].sort());
    expect(meta.tiers).toEqual(['detail', 'bold']);
  });

  it('paints each soul in its colour and each compound in both parents, in both tiers', () => {
    for (const tier of ['detail', 'bold'] as const) {
      for (const s of SOULS) {
        expect(stats[tier][s].hues[s], `${tier} ${s}`).toBeGreaterThan(0.9);
        // Positive baseline beside it: no other soul's colour on a plain soul's screen.
        for (const o of SOULS) if (o !== s) expect(stats[tier][s].hues[o], `${tier} ${s} carries ${o}`).toBeLessThan(0.02);
      }
      for (const c of COMPOUNDS) {
        for (const p of PARENTS[c]) expect(stats[tier][c].hues[p], `${tier} ${c} wears ${p}`).toBeGreaterThan(0.05);
        const others = SOULS.filter((s) => !PARENTS[c].includes(s));
        for (const o of others) expect(stats[tier][c].hues[o], `${tier} ${c} carries ${o}`).toBeLessThan(0.02);
      }
    }
    expect(meta.colors).toEqual(colors);
  });

  it('keeps the reel-size Maw a jaw: a dark open mouth and ivory fangs on its screen', () => {
    const maw = stats.bold.Maw;
    expect(maw.dark).toBeGreaterThan(0.1);
    expect(maw.ivory).toBeGreaterThan(0.025);
    // Baseline: a glyph with no mouth and no teeth (Siren's cone) has next to no ivory.
    expect(stats.bold.Siren.ivory).toBeLessThan(0.02);
  });

  it('picks the designed bold tier at reel size and the detailed socket at card size', () => {
    expect(tierFor(48)).toBe('bold');
    expect(tierFor(meta.boldBelow - 1)).toBe('bold');
    expect(tierFor(meta.boldBelow)).toBe('detail');
    expect(tierFor(120)).toBe('detail');
    expect(spriteSize(1)).toBe(8);
    expect(spriteSize(97)).toBe(104);
    expect(spriteSize(5000)).toBe(meta.cell);
  });

  it('maps runes to colours and opposites across flesh and machine', () => {
    expect(colorOf('Grinder')).toBe(colors.Maw);
    expect(colorsOf('Feedback')).toEqual([colors.Volt, colors.Siren]);
    expect(colorsOf('Blood')).toEqual([colors.Blood, colors.Blood]);
    expect(soulsOf('Banshee')).toEqual(['Blood', 'Siren']);
    expect(OPPOSITE.Maw).toBe('Siren');
    expect(OPPOSITE.Volt).toBe('Blood');
    for (const s of SOULS) expect(OPPOSITE[OPPOSITE[s]]).toBe(s);
  });
});
