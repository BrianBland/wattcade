import { afterEach, describe, expect, it, vi } from 'vitest';
import { pixelRing } from '../render/pixel';

type Rect = [number, number, number, number];
type Ring = typeof pixelRing;

/** The rule every ring must follow: test each pixel of the square around it. Plain and slow on purpose. */
const everyPixel: Ring = (g, x, y, r, color, dashed = false, squash = 1, progress = 1) => {
  x = Math.round(x); y = Math.round(y); r = Math.max(1, Math.round(r));
  g.fillStyle = color;
  for (let yy = -Math.ceil(r * squash); yy <= r * squash; yy++) for (let xx = -r; xx <= r; xx++) {
    const d = Math.hypot(xx, yy / squash), a = (Math.atan2(yy / squash, xx) + Math.PI * 2.5) % (Math.PI * 2);
    if (d >= r - 0.8 && d < r + 0.2 && a <= progress * Math.PI * 2 && (!dashed || Math.floor(a / (Math.PI / 8)) % 2 === 0)) g.fillRect(x + xx, y + yy, 1, 1);
  }
};

function draw(ring: Ring, r: number, dashed: boolean, squash: number, progress: number, x = 200.4, y = 99.6) {
  const rects: Rect[] = [];
  const g = { fillStyle: '', fillRect: (...a: Rect) => { rects.push(a); } };
  ring(g as unknown as CanvasRenderingContext2D, x, y, r, '#ff5a3a', dashed, squash, progress);
  return { rects, color: g.fillStyle };
}

describe('pixelRing', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('paints the same pixels in the same order as testing every pixel', () => {
    const small = [0, 1, 1.5, 2, 3, 4.4, 5.5, 6, 9, 16, 22.5], large = [61, 73.9, 131.2, 193]; // 193: the widest burst in the game
    let painted = 0;
    const same = (...a: [number, boolean, number, number, number?, number?]) => {
      const want = draw(everyPixel, ...a);
      expect(draw(pixelRing, ...a), `r, dashed, squash, progress, x, y = ${a}`).toEqual(want);
      painted += want.rects.length;
    };
    for (const dashed of [false, true]) {
      for (const r of small) for (const squash of [0.2, 0.4, 0.55, 0.62, 0.85, 1, 1.7]) for (const progress of [0, 1e-9, 0.03, 0.5, 0.77, 1]) same(r, dashed, squash, progress);
      for (const r of large) { same(r, dashed, 1, 1); same(r, dashed, 0.62, 0.5); same(r, dashed, 1, 0.31, -40.5, -r); }
    }
    expect(painted).toBeGreaterThan(10_000);
  });

  it('looks at the rim, not at the whole square around it', () => {
    const hypot = vi.spyOn(Math, 'hypot');
    const looks = (r: number, squash: number) => { hypot.mockClear(); const n = draw(pixelRing, r, false, squash, 1).rects.length; expect(hypot.mock.calls.length).toBeGreaterThanOrEqual(n); return hypot.mock.calls.length; };
    for (const squash of [0.4, 1]) {
      expect(looks(200, squash) / looks(50, squash)).toBeLessThan(5); // four times the radius: about 4x the pixels, not 16x
      expect(looks(200, squash)).toBeLessThan(200 * 16);
    }
  });
});
