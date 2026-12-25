import { describe, expect, it } from 'vitest';
import { BIOME_BANNER_DUR_S, biomeBannerAlpha, biomeBannerSpec } from '../render/biomeBanner';

describe('Biome Arrival Title Card (pure)', () => {
  it('builds stage titles and distinct accents for every Purgatour zone and the Final Stage', () => {
    const keep = biomeBannerSpec(1, 7, 'The Keep', 'Cat 4', false);
    expect(keep.title).toBe('STAGE 1/7 · THE KEEP');
    expect(keep.subtitle).toContain('Cat 4');

    const cata = biomeBannerSpec(3, 7, 'The Catacombs', 'Cat 3', false);
    expect(cata.title).toBe('STAGE 3/7 · THE CATACOMBS');
    expect(cata.color).not.toBe(keep.color);

    const final = biomeBannerSpec(7, 7, 'The Broom Wagon', 'World Tour', true);
    expect(final.title).toBe('FINAL STAGE · THE BROOM WAGON');
    expect(final.subtitle).toContain('Grim Sweeper');
  });

  it('fades in smoothly, holds at full opacity, and dissolves cleanly', () => {
    expect(biomeBannerAlpha(-0.1)).toBe(0);
    expect(biomeBannerAlpha(0.16)).toBeGreaterThan(0.4);
    expect(biomeBannerAlpha(0.16)).toBeLessThan(0.6);
    expect(biomeBannerAlpha(1.0)).toBe(1);
    expect(biomeBannerAlpha(BIOME_BANNER_DUR_S - 0.2)).toBeLessThan(0.4);
    expect(biomeBannerAlpha(BIOME_BANNER_DUR_S + 0.1)).toBe(0);
  });
});
