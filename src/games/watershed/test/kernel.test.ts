import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { makeRng } from '../../../core';
import { makeTerrain } from '../sim/terrain';
import { DEFAULT_WATER, hyp, Water, type Emit } from '../sim/water';

// The river's inner loop is written for speed (sim/water.ts). A faster version has to be the same river, bit for bit.

/** 40 s of river (grind, spin, rain, with the rider's current pulling), hashed: terrain, depth and every parcel. */
function river(): string {
  const water = new Water(makeTerrain(7), makeRng(7));
  const pull: Emit['pull'] = { x: 40, y: 60, r: 30, reach: 25, k: 0.5, max: 6, push: 1 };
  const flows: Emit[] = [
    { flow: 60, dropVol: 0.6, speed: 3, sourceX: 48, spread: 3, erodeMul: 1.5, pull },
    { flow: 60, dropVol: 0.12, speed: 8, sourceX: 48, spread: 6, erodeMul: 1, sources: [{ x: 30, share: 0.4 }, { x: 60, share: 0.6 }] },
    { flow: 40, dropVol: 0.3, speed: 0, sourceX: 48, spread: 3, erodeMul: 1, area: { x: 50, y: 40, r: 20 }, pull: { ...pull, x: 70 } },
    { flow: 0, dropVol: 0.3, speed: 0, sourceX: 48, spread: 3, erodeMul: 1 },
  ];
  for (let i = 0; i < 1200; i++) water.step(1 / 30, flows[Math.floor(i / 300)], i < 600 ? DEFAULT_WATER : { ...DEFAULT_WATER, brush: 2.6 });
  expect(water.n).toBeGreaterThan(300);
  expect(water.stats.eroded).toBeGreaterThan(100);
  const hash = createHash('sha256');
  for (const f of [water.t.h, water.w, ...[water.x, water.y, water.vx, water.vy, water.sed].map((a) => a.subarray(0, water.n))]) hash.update(new Uint8Array(f.buffer, f.byteOffset, f.byteLength));
  hash.update(JSON.stringify(water.stats));
  return hash.digest('hex').slice(0, 16);
}

it('flows exactly like the plain version it replaced', () => {
  expect(river()).toBe('dac225b5515fb4de');   // recorded at 0724c1be; changing the physics on purpose means a new one
});

it('hyp is Math.hypot', () => {
  const rng = makeRng(1), size = () => (rng() - 0.5) * 10 ** (rng() * 12 - 6);
  for (let i = 0; i < 200_000; i++) { const a = size(), b = size(); if (hyp(a, b) !== Math.hypot(a, b)) throw new Error(`hyp(${a}, ${b})`); }
  for (const [a, b] of [[0, 0], [0, -3], [-0, 0], [5, 0], [1e-30, 1e-30]]) expect(hyp(a, b)).toBe(Math.hypot(a, b));
});
