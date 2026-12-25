// Purgatour draws its rooms from a zone's art sheet, some of it on every frame. WebKit is far quicker to draw from a canvas
// than from a decoded picture, so each sheet is copied to a canvas once.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Canvas = { width: number; height: number; from: unknown[][]; heard: Record<string, () => void>; getContext(): { drawImage(...a: unknown[]): void } };
let made: Canvas[] = [];
class Picture {
  width = 1536; height = 1025; onload: (() => void) | null = null; url = '';
  set src(u: string) { this.url = u; queueMicrotask(() => this.onload?.()); }
}
beforeEach(() => {
  made = [];
  vi.resetModules();
  vi.stubGlobal('Image', Picture);
  vi.stubGlobal('document', { createElement: () => {
    const c: Canvas = { width: 0, height: 0, from: [], heard: {}, getContext: () => ({ drawImage: (...a) => { c.from.push(a); } }) };
    made.push(c);
    return Object.assign(c, { addEventListener: (type: string, f: () => void) => { c.heard[type] = f; } });
  } });
});
afterEach(() => vi.unstubAllGlobals());
const art = () => import('../render/art32');

it('draws a zone from one canvas holding its whole sheet', async () => {
  const { loadArt, sheetImage } = await art();
  expect(sheetImage('deep'), 'nothing before the art is loaded').toBeUndefined();
  await loadArt();
  const deep = sheetImage('deep')! as unknown as Canvas;
  expect([deep.width, deep.height]).toEqual([1536, 1025]);
  expect(deep.from).toHaveLength(1);
  const [picture, ...at] = deep.from[0];
  expect((picture as Picture).url).toContain('zone-deep');
  expect(at).toEqual([0, 0]);
  for (let frame = 0; frame < 100; frame++) expect(sheetImage('deep')).toBe(deep);
  expect(sheetImage('keep')).not.toBe(deep);
  expect(made).toHaveLength(2);
  expect(sheetImage('no such sheet')).toBeUndefined();
});

it('copies the sheet afresh for every floor, and holds one zone at a time', async () => {
  const { loadArt, sheetImage } = await art(), { buildBackground32 } = await import('../render/world32');
  await loadArt();
  const world = { w: 4, h: 4, tiles: new Uint8Array(16), rooms: [] }, floor = (zone: string) => buildBackground32(world as never, { zone, decor: [], decals: [] } as never)!;
  const first = floor('deep'), sheet = sheetImage('deep')! as unknown as Canvas;
  expect(sheet.width).toBe(1536);
  first.release();
  expect(sheet.width * sheet.height).toBe(0);
  const second = floor('deep'), copy = sheetImage('deep')! as unknown as Canvas;
  expect(copy).not.toBe(sheet);
  expect([copy.width, copy.from.length]).toEqual([1536, 1]);
  second.release();
  floor('keep');
  expect(made.filter((c) => c.width === 1536)).toHaveLength(1);
});

it('copies the sheet again when the graphics process restarted and wiped it', async () => {
  const { loadArt, sheetImage } = await art();
  await loadArt();
  const deep = sheetImage('deep')! as unknown as Canvas;
  deep.heard.contextrestored();
  expect(deep.from).toHaveLength(2);
  expect(deep.from[1]).toEqual(deep.from[0]);
});

it('gives the sheets back when the rider leaves, and copies them again next time', async () => {
  const { loadArt, sheetImage, clearDerivedArtCache } = await art();
  await loadArt();
  const zones = ['keep', 'deep'].map((z) => sheetImage(z)! as unknown as Canvas);
  expect(zones.every((c) => c.width > 0)).toBe(true);
  clearDerivedArtCache();
  expect(zones.map((c) => c.width * c.height)).toEqual([0, 0]);
  const again = sheetImage('deep')! as unknown as Canvas;
  expect(zones).not.toContain(again);
  expect(again.width).toBe(1536);
});
