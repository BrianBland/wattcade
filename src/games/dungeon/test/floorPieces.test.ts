// Purgatour's floor repeats a few pieces everywhere: the damp band along a wall, and the body of a pool tile. They are painted once
// and stamped. Here a small canvas that really draws paints whole floors, and every pixel is checked against the rule for it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeRng } from '../../../core';
import { zoneOf } from '../render/art32';
import { BAY } from '../render/fx32';
import { floorRoomCount, planFor, ZONE_STARTS } from '../sim/descent';
import { generateWorld, TILE } from '../sim/world';

/** What a 2D context needs to draw a floor: opaque or clear pixels, no smoothing, moved by whole pixels. */
class Pixels {
  px: Uint32Array; ox = 0; oy = 0; fillStyle = '#000000'; globalAlpha = 1; globalCompositeOperation = 'source-over'; imageSmoothingEnabled = true;
  constructor(readonly w: number, readonly h: number) { this.px = new Uint32Array(w * h); }
  setTransform() { this.ox = this.oy = 0; }
  translate(x: number, y: number) { this.ox += x; this.oy += y; }
  private put(x: number, y: number, c: number) {
    x += this.ox; y += this.oy; if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x, op = this.globalCompositeOperation;
    if (op === 'source-in') this.px[i] = this.px[i] ? c : 0;
    else if (op === 'destination-in') this.px[i] = c ? this.px[i] : 0;
    else if (c) this.px[i] = c;
  }
  clearRect(x: number, y: number, w: number, h: number) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px[j * this.w + i] = 0; }
  fillRect(x: number, y: number, w: number, h: number) { calls++; const c = colour(this.fillStyle); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, c); }
  drawImage(from: { ctx: Pixels }, ...a: number[]) {
    calls++; const s = from.ctx, [sx, sy, w, h, x, y] = a.length === 2 ? [0, 0, s.w, s.h, a[0], a[1]] : a;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, s.px[(sy + j) * s.w + sx + i] ?? 0);
  }
  createImageData(w: number, h: number) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }
  putImageData(img: { data: Uint8ClampedArray }) { this.px.set(new Uint32Array(img.data.buffer)); }
}
const colour = (css: string) => (0xff000000 | parseInt(css.slice(1, 7), 16)) >>> 0;
class Canvas {
  private kept: Pixels | null = null; private size = [300, 150];
  constructor() { made.push(this); }
  get width() { return this.size[0]; } set width(v) { this.size[0] = v; this.kept = null; }
  get height() { return this.size[1]; } set height(v) { this.size[1] = v; this.kept = null; }
  get ctx() { return (this.kept ??= new Pixels(this.width, this.height)); }
  getContext() { return this.ctx; }
}
let made: Canvas[] = [], calls = 0;
const SHEET = 2048, FLOOR = 0, DARK = 1; // the sheet's pixels say which art they come from, and which pixel of it
const mark = (art: number, x: number, y: number) => (0x80000000 | (art << 20) | ((y & 511) << 9) | (x & 511)) >>> 0;

beforeEach(() => {
  made = []; vi.resetModules(); vi.stubGlobal('document', { createElement: () => new Canvas() });
  vi.doMock('../render/art32', async (real) => {
    const art = await real<typeof import('../render/art32')>(), sheets = new Map<string, { ctx: Pixels }>();
    return { ...art, sheetImage: (zone: keyof typeof art.ATLAS.zones) => {
      let s = sheets.get(zone); if (s) return s;
      const ctx = new Pixels(SHEET, SHEET); s = { ctx }; sheets.set(zone, s); ctx.px.fill(mark(7, 0, 0));
      for (const [id, name] of [[FLOOR, 'floor'], [DARK, 'floorDark']] as const) {
        const r = art.ATLAS.zones[zone].rects[name];
        for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) ctx.px[(r[1] + y) * SHEET + r[0] + x] = mark(id, x, y);
      }
      return s;
    } };
  });
});
afterEach(() => { vi.doUnmock('../render/art32'); vi.unstubAllGlobals(); });

/** One zone's floor, bare of props and decals, painted whole. */
async function floor(level: number, theme: number) {
  const { buildBackground32, floorInfo } = await import('../render/world32');
  const w = generateWorld(makeRng(level), level, { theme, rooms: floorRoomCount(level, 1, 4) }), info = { ...floorInfo(w), decor: [], decals: [] };
  const bg = buildBackground32(w, info)!, view = new Pixels(w.w * 32, w.h * 32);
  calls = 0; bg.draw(view as never, 0, 0, view.w, view.h);
  return { w, info, bg, view, calls };
}
const ZONES = ZONE_STARTS.map((level) => { const { zone } = planFor(level); return { zone: zoneOf(zone), theme: zone, level }; });

it.each(ZONES)('$zone: damp bands and pools have the same pixels as when each was painted by itself', async ({ zone, theme, level }) => {
  const { w, view } = await floor(level, theme), at = (x: number, y: number) => (x < 0 || y < 0 || x >= w.w || y >= w.h ? TILE.WALL : w.tiles[y * w.w + x]);
  let bands = 0, pools = 0; const wrong: string[] = [], bodies = new Map<string, Set<number>>();
  for (let y = 0; y < w.h; y++) for (let x = 0; x < w.w; x++) {
    const k = at(x, y), px = (i: number, j: number) => view.px[(y * 32 + j) * view.w + x * 32 + i];
    if (k === TILE.SWAMP) {
      pools++; // inside the banks' lips: one of the four body colours, by the distance to the nearest bank
      const pool = (dx: number, dy: number) => at(x + dx, y + dy) === TILE.SWAMP, N = !pool(0, -1), S = !pool(0, 1), W = !pool(-1, 0), E = !pool(1, 0);
      for (let j = 7; j < 26; j++) for (let i = 7; i < 25; i++) {
        let d = 99; const near = (on: boolean, v: number) => { if (on) d = Math.min(d, v); };
        near(N, j * 0.6); near(S, 31 - j); near(W, i); near(E, 31 - i);
        near(!N && !W && !pool(-1, -1), Math.hypot(i, j)); near(!N && !E && !pool(1, -1), Math.hypot(31 - i, j));
        near(!S && !W && !pool(-1, 1), Math.hypot(i, 31 - j)); near(!S && !E && !pool(1, 1), Math.hypot(31 - i, 31 - j));
        const v = Math.min(3, d / 4.5) + (BAY[(j & 3) * 4 + (i & 3)] / 16 - 0.5) * 0.9, step = v < 0.3 ? 'lip' : v < 1.3 ? 'shallow' : v < 2.5 ? 'mid' : 'deep';
        if (zone !== 'catacombs') (bodies.get(step) ?? bodies.set(step, new Set()).get(step)!).add(px(i, j)); // mud has lumps
      }
    } else if (k !== TILE.WALL && k !== TILE.PIT && at(x, y + 1) !== TILE.WALL) { // a wall below rises over the tile
      const N = at(x, y - 1) === TILE.WALL, W = at(x - 1, y) === TILE.WALL, E = at(x + 1, y) === TILE.WALL; if (N || W || E) bands++;
      for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
        const odd = (i + j) % 2 === 1, dark = (N && (j < 9 || (j < 11 && !odd))) || (W && (i < 2 || (i < 4 && !odd))) || (E && (i > 29 || (i > 27 && !odd)));
        if (px(i, j) !== mark(dark ? DARK : FLOOR, x * 32 + i, y * 32 + j)) wrong.push(`${x},${y}: ${i},${j}`);
      }
    }
  }
  expect(wrong.slice(0, 5)).toEqual([]); expect(bands).toBeGreaterThan(50);
  if (pools) for (const colours of bodies.values()) expect(colours.size).toBe(1);
  if (pools && zone !== 'catacombs') expect(new Set([...bodies.values()].map((c) => [...c][0])).size).toBe(bodies.size);
});

it('stamps a pool tile instead of painting its 1,024 pixels one by one', async () => {
  for (const { zone, theme, level } of ZONES) {
    const { w, info, calls: whole } = await floor(level, theme), dry = { ...w, tiles: w.tiles.map((t) => (t === TILE.SWAMP ? TILE.FLOOR : t)) } as typeof w;
    const { buildBackground32 } = await import('../render/world32'), pools = w.tiles.filter((t) => t === TILE.SWAMP).length;
    calls = 0; buildBackground32(dry, info)!.draw(new Pixels(w.w * 32, w.h * 32) as never, 0, 0, w.w * 32, w.h * 32);
    expect(pools, zone).toBeGreaterThan(20);
    expect((whole - calls) / pools, zone).toBeLessThan(400); // the shapes that occur are painted once each
  }
});

it('frees the pieces with the floor, and leaves those of another floor alone', async () => {
  const { w, info, bg, view } = await floor(2, planFor(2).zone), small = () => made.filter((c) => c.width * c.height > 0 && c.width !== 256).length;
  const { buildBackground32 } = await import('../render/world32'), first = small(), other = buildBackground32(w, info)!, again = new Pixels(view.w, view.h);
  expect(first).toBeGreaterThan(0);
  other.draw(again as never, 0, 0, 256, 256); // a live update has two renderers up for a moment
  bg.release();
  other.draw(again as never, 0, 0, view.w, view.h);
  expect(Buffer.compare(Buffer.from(again.px.buffer), Buffer.from(view.px.buffer))).toBe(0);
  expect(small()).toBe(first);
  other.release();
  expect(small()).toBe(0); // what is left are the floors' own canvases, kept for the next one
});
