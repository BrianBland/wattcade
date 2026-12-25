// The streamer looks at the land from up to six places every frame: what it learns about a square of land or a stretch
// of road it learns once, and that never goes stale.
import { expect, it, vi } from 'vitest';
import { TileStreamer, type Leaf } from '../world/streaming';
import { flatWorld } from './fixtures';

const SPEED = 9, FPS = 30;

/** Ride the test world out and back again, twice over the same ground; returns the streamer and every tile it ever picked. */
function thereAndBack(seconds: number) {
  const w = flatWorld(), st = new TileStreamer<object>(w), picked: Leaf[] = [];
  const select = st.select.bind(st);
  st.select = (cam, display) => { const out = select(cam, display); picked.push(...out); return out; };
  for (let i = 0; i < seconds * FPS; i++) {
    const s = Math.min(i, seconds * FPS - i) * SPEED / FPS, p = w.route.at(s);
    st.update({ x: p.x, y: p.y + w.eye, z: p.z }, i / FPS, { routeS: s, speed: SPEED });
  }
  return { w, st, picked };
}

it('makes the job of a tile once, however often the tile is picked', () => {
  const { picked } = thereAndBack(10), keys = new Set(picked.map((l) => l.key));
  expect(keys.size).toBeGreaterThan(200);
  expect(picked.length).toBeGreaterThan(100 * keys.size);
  expect(new Set(picked.map((l) => l.job)).size).toBe(keys.size);
});

it('picks the same tiles after a long ride as a streamer that has seen nothing yet', () => {
  const { w, st } = thereAndBack(20);
  for (const s of [0, 90, 400, 1000]) for (const y of [1.5, 80]) {
    const p = w.route.offset(s, 5), cam = { x: p.x, y, z: p.z };
    expect(st.select(cam, false)).toEqual(new TileStreamer<object>(w).select(cam, false));
  }
});

it('measures a square in full only against stretches of road that could be nearest', () => {
  const { route } = flatWorld(), hypot = vi.spyOn(Math, 'hypot');
  let squares = 0;
  for (let x = -256; x < 256; x += 32) for (let z = -960; z < 64; z += 32) { route.distToRect(x, z, 32); squares++; }
  const checks = hypot.mock.calls.length / squares;
  hypot.mockRestore();
  expect(checks).toBeLessThan(200); // 268 when every stretch in reach was measured in full
});

it('gives a square the distance found by walking the whole road', () => {
  const { route } = flatWorld(), S = 16;
  for (let x = -200; x < 350; x += 61) for (let z = -950; z < 50; z += 73) {
    let d = Infinity;
    for (let s = 0; s <= route.length; s += 0.25) { const p = route.at(s); d = Math.min(d, Math.hypot(Math.max(0, x - p.x, p.x - x - S), Math.max(0, z - p.z, p.z - z - S))); }
    expect(Math.abs(route.distToRect(x, z, S) - d), `${x},${z}`).toBeLessThan(0.15);
  }
});
