import { describe, expect, it } from 'vitest';
import { SunShadow } from '../world/sunShadow';

describe('baked shadow patches', () => {
  const hills = (x: number, z: number) => 6 * Math.sin(x / 9) * Math.cos(z / 13) + 3 * Math.sin((x + z) / 5);
  const make = (keep: number) => new SunShadow({ x: 0.5, y: 0.35, z: 0.6 }, hills, [{ cell: 4, x0: -400, x1: 400, z0: -400, z1: 400 }],
    [{ cell: 2, size: 64, maxVoxel: 4, keep }, { cell: 1, size: 16, maxVoxel: 0.25, keep }]);
  const sizes = (s: SunShadow) => (s as unknown as { patches: Array<Map<number, unknown>> }).patches.map((m) => m.size);

  it('holds only the latest patches along a ride, with the same shadows', () => {
    const few = make(6), all = make(1000);
    for (let x = -300; x <= 300; x += 3) for (const z of [-9, 4]) {
      const y = hills(x, z) + 0.05;
      expect(few.vis(x, y, z, 0.25, 0.25)).toBe(all.vis(x, y, z, 0.25, 0.25));
    }
    expect(sizes(few)).toEqual([6, 6]);
    expect(Math.min(...sizes(all))).toBeGreaterThan(6);
    expect(few.vis(-300, hills(-300, 4), 4, 0.25, 0.25)).toBe(all.vis(-300, hills(-300, 4), 4, 0.25, 0.25)); // back to one long gone: swept again
  });
});
