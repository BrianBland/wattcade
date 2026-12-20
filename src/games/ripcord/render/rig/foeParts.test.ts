import { describe, expect, it } from 'vitest';
import { cutParts, partMatrices, seedsFor } from './foeParts';

/** A 20×40 stick figure: everything opaque inside a rectangle. */
function figure() {
  const w = 20,
    h = 40;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 2; y < 38; y++) for (let x = 5; x < 15; x++) data.set([120, 100, 80, 255], (y * w + x) * 4);
  return { data, w, h };
}

describe('cutout parts', () => {
  it('cuts every opaque pixel into exactly one part, back to front, joints on the parent seam', () => {
    const src = figure();
    const parts = cutParts(src, seedsFor('monk-idle')!);
    expect(parts.map((p) => p.name).sort()).toEqual(['cables', 'head', 'legs', 'torso', 'weapon']);
    let opaque = 0;
    for (let i = 0; i < src.w * src.h; i++) if (src.data[i * 4 + 3] >= 128) opaque++;
    expect(parts.reduce((n, p) => n + p.n, 0)).toBe(opaque);
    for (let i = 0; i < src.w * src.h; i++) expect(parts.filter((p) => p.data[i * 4 + 3] >= 128).length).toBe(src.data[i * 4 + 3] >= 128 ? 1 : 0);
    // draw order back to front, parents remapped into it
    for (let i = 1; i < parts.length; i++) expect(parts[i].z).toBeGreaterThanOrEqual(parts[i - 1].z);
    const head = parts.find((p) => p.name === 'head')!;
    expect(parts[head.parent].name).toBe('torso');
    // the head's joint sits at its seam with the torso: below the head's centroid, above the torso's
    expect(head.jy).toBeGreaterThan(head.cy);
    expect(head.jy).toBeLessThan(parts[head.parent].cy);
  });
  it('poses compose parent first: a still pose is the identity, a turned head pivots on its joint', () => {
    const parts = cutParts(figure(), seedsFor('monk-idle')!);
    for (const m of partMatrices(parts, () => ({ a: 0 }))) expect(m.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0, 1, 0, 0]);
    const hi = parts.findIndex((p) => p.name === 'head');
    const M = partMatrices(parts, (p) => ({ a: p.name === 'head' ? 0.5 : 0 }));
    const [a, b, c, d, e, f] = M[hi];
    const { jx, jy } = parts[hi];
    expect(a * jx + c * jy + e).toBeCloseTo(jx, 6);
    expect(b * jx + d * jy + f).toBeCloseTo(jy, 6);
  });
});
