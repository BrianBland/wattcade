import { describe, expect, it } from 'vitest';
import { biomeBannerSpec } from '../render/biomeBanner';

describe('Biome Arrival Title Card (pure)', () => {
  it('builds stage titles and distinct accents for every Purgatour zone and the Final Stage', () => {
    const keep = biomeBannerSpec(1, 7, 'The Keep', 'Cat 4', false);
    expect(keep.title).toMatch(/1.*THE KEEP/);
    expect(keep.subtitle).toContain('Cat 4');

    const cata = biomeBannerSpec(3, 7, 'The Catacombs', 'Cat 3', false);
    expect(cata.title).toMatch(/3.*THE CATACOMBS/);
    expect(cata.color).not.toBe(keep.color);

    const final = biomeBannerSpec(7, 7, 'The Broom Wagon', 'World Tour', true);
    expect(final.title).toMatch(/FINAL STAGE.*THE BROOM WAGON/);
    expect(final.subtitle).toContain('Grim Sweeper');
  });

});
