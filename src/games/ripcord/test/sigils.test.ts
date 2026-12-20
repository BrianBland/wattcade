// The v4 soul sigils (tools/ripcord-art/sigils.py -> render/sigils/sigils.png + .json) agree with the code that reads
// them, and keep the colour rule: every soul's sigil is painted in its own colour, a compound in both its parents'.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import meta from '../render/sigils/sigils.json';
import { colors } from '../render/art';
import { COMPOUNDS, OPPOSITE, PARENTS, colorOf, colorsOf, soulsOf } from '../render/sigils';
import type { Soul } from '../sim/types';

const SOULS: Soul[] = ['Maw', 'Blood', 'Volt', 'Siren'];

describe('ripcord sigils', () => {
  it('packs all eight sigils in one small atlas', () => {
    const b = readFileSync(join(__dirname, '..', 'render', 'sigils', 'sigils.png'));
    expect(b.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([meta.master * meta.order.length, meta.master]);
    expect(b.length).toBeLessThan(24_000);
    expect([...meta.order].sort()).toEqual([...SOULS, ...COMPOUNDS].sort());
  });

  it('paints each soul in its colour and each compound in both parents', () => {
    const pal = meta.palettes as Record<string, string[]>;
    for (const s of SOULS) expect(pal[s]).toContain(colors[s]);
    for (const c of COMPOUNDS) for (const p of PARENTS[c]) expect(pal[c], c + ' wears ' + p).toContain(colors[p]);
    // Positive baseline: a soul's palette does not carry an unrelated soul's colour.
    expect(pal.Maw).not.toContain(colors.Volt);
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
