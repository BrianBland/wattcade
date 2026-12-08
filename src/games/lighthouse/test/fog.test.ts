import { describe, expect, it } from 'vitest';
import { BASE_FOG_DIST, fogDensityForCamera } from '../render/fog';

const visibility = (density: number, dist: number) => Math.exp(-Math.pow(density * dist, 2));

describe('camera-normalized fog density', () => {
  it('thickens meaningfully from clear to heavy fog, yet preserves silhouette visibility in portrait and Gull Rock views', () => {
    const clearLand = fogDensityForCamera(0, 0, BASE_FOG_DIST);
    const heavyLand = fogDensityForCamera(1, 0, BASE_FOG_DIST);
    // Positive baseline: heavy fog is substantially thicker than clear sky.
    expect(heavyLand).toBeGreaterThan(clearLand * 5);
    expect(visibility(clearLand, BASE_FOG_DIST)).toBeGreaterThan(0.9);
    expect(visibility(heavyLand, BASE_FOG_DIST)).toBeLessThan(0.35);

    // Portrait (1.6x orbit) and Gull Rock portrait (144 m) preserve the same optical depth and never collapse to whiteout.
    for (const dist of [BASE_FOG_DIST, BASE_FOG_DIST * 1.6, 144]) {
      const d = fogDensityForCamera(1, 0, dist);
      expect(d * dist).toBeCloseTo(heavyLand * BASE_FOG_DIST, 6);
      expect(visibility(d, dist)).toBeGreaterThan(0.2);
    }

    // Zooming in closer than the base orbit (e.g., build mode) never amplifies fog.
    expect(fogDensityForCamera(1, 0, 34)).toBeCloseTo(heavyLand, 6);
  });
});
