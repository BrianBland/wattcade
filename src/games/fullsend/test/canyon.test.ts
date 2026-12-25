import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../core/rng';
import type { G } from '../../warmup/render/paint';
import { drawCanyonFloor } from '../render/props';

const WALL = '#4a3426', DEEP = '#2a1d16', X = 7;

/** One desert canyon column: every wall row as [y, shade] in the order painted, and how many paint calls the column took. */
function column(topY: number, floorY: number, H: number) {
  const rows: Array<[number, string]> = []; let calls = 0, stray = 0;
  const g = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      calls++;
      if (x !== X || w !== 1) stray++;
      if (this.fillStyle === WALL || this.fillStyle === DEEP) for (let i = 0; i < h; i++) rows.push([y + i, this.fillStyle]);
    },
  };
  drawCanyonFloor(g as unknown as G, X, topY, floorY, H, 'desert', 0, 0);
  return { rows, calls, stray };
}

/** The same wall worked out plainly, a row at a time: light down to halfway, then deep to just past the floor. */
function plainWall(topY: number, floorY: number, H: number) {
  const rows: Array<[number, string]> = [];
  for (let y = Math.round(topY) + 0; y < H; y++) { // + 0: Math.round can give -0
    rows.push([y, (y - topY) / Math.max(1, floorY - topY) < 0.5 ? WALL : DEEP]);
    if (y > floorY) break;
  }
  return rows;
}

describe('Full Send canyon walls', () => {
  it('has every row of the wall once, in its shade, wherever the pit is', () => {
    const pits: Array<[number, number, number]> = [
      [100, 152, 410], [100, 153, 410], [99.5, 151.5, 410], [100.5, 152, 410], // the shade changes right on a row, and off it
      [-80.3, -20, 410], [-30, 60.7, 410], [380, 470, 410], [409.6, 460, 410], [500, 552, 410], // above, across and below the screen
      [100, 100, 410], [100, 100.4, 410], [100, 80, 410], [409, 409, 410], // no depth, or a floor above the rim
    ];
    const rng = makeRng(5), half = (v: number) => Math.round(v * 2) / 2;
    for (let i = 0; i < 1000; i++) {
      const H = 200 + Math.round(rng() * 300), top = (rng() * 1.6 - 0.4) * H, floor = top + (rng() * 1.2 - 0.1) * H;
      pits.push(i % 3 ? [top, floor, H] : [half(top), half(floor), H]);
    }
    let shown = 0;
    for (const [top, floor, H] of pits) {
      const want = plainWall(top, floor, H), got = column(top, floor, H);
      if (want.length) shown++;
      expect(got.rows, `rim ${top}, floor ${floor}, screen ${H}`).toEqual(want);
      expect(got.stray).toBe(0);
    }
    expect(shown).toBeGreaterThan(700);
  });

  it('takes a handful of paint calls a column however deep the pit is', () => {
    expect(column(100, 152, 410).calls).toBeLessThanOrEqual(4);
    expect(column(20.3, 390.8, 410).calls).toBeLessThanOrEqual(4);
  });
});
