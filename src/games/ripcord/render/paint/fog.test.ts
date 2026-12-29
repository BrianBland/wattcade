// The ground fog is painted whole when a district opens. It must look as it always did, and cost each mist bank only the
// pixels near it: testing every bank at every pixel held the ride up for a quarter of a second on a slow device.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Atmosphere } from './front';
import { mix, rng } from './kit';
import { steppedCanvas } from './light';
import { LOOKS } from './palette';
import { sceneOf, type Scene } from './scenery';
import { AIR } from './values';

type Drawn = { width: number; height: number; px: Uint8Array };
beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: () => {
      const c = { width: 0, height: 0, px: new Uint8Array(), getContext: () => g };
      const g = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (d: { data: Uint8ClampedArray }) => { c.px = Uint8Array.from(d.data); } };
      return c;
    },
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const W = 512, BANKS = 22;
const fog = (scene: Scene, h: number) => (new Atmosphere() as unknown as { fogStrip(s: Scene, h: number): Drawn }).fogStrip(scene, h);
/** The fog by its definition: every bank asked at every pixel. */
function plain(scene: Scene, h: number): Drawn {
  const r = rng(h * 31 + scene.district.length), banks = Array.from({ length: BANKS }, () => [r() * W, h * (0.35 + r() * 0.5), 20 + r() * 50]);
  return steppedCanvas(W, h, mix(AIR[scene.district].mid, scene.look.fog, 0.35), 0.2, 2, (x, y) => {
    let a = y > h * 0.55 ? (0.16 * (y - h * 0.55)) / (h * 0.45) : 0;
    for (const [bx, by, rad] of banks) {
      const dx = Math.abs(x - bx), d = Math.hypot(dx > W / 2 ? W - dx : dx, y - by) / rad;
      if (d < 1) a += 0.16 * (1 - d);
    }
    return Math.min(1, a / 0.3);
  }) as unknown as Drawn;
}

const DISTRICTS = Object.keys(LOOKS) as Array<keyof typeof LOOKS>;
const sceneIn = (d: keyof typeof LOOKS) => ({ ...sceneOf('x'), district: d, look: LOOKS[d] }) as Scene;

it.each([64, 101, 185, 230])('paints the same fog in every district (%i px high)', (h) => {
  for (const d of DISTRICTS) {
    const a = fog(sceneIn(d), h), b = plain(sceneIn(d), h);
    expect([a.width, a.height]).toEqual([W, h]);
    expect(new Set(a.px).size, 'fog, not an empty strip').toBeGreaterThan(3);
    expect(Buffer.compare(a.px, b.px), d).toBe(0);
  }
});

it('works out a mist bank only near the bank', () => {
  const hypot = vi.spyOn(Math, 'hypot'), h = 185;
  for (const d of DISTRICTS) {
    hypot.mockClear();
    fog(sceneIn(d), h);
    expect(hypot.mock.calls.length).toBeGreaterThan(W);
    expect(hypot.mock.calls.length / (W * h), `${d}: distances per pixel`).toBeLessThan(BANKS / 4);
  }
});
