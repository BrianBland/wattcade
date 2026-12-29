import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** A canvas that forgets its picture when it is resized, as a real one does. */
class FakeCanvas {
  pixels: Uint8ClampedArray | null = null;
  constructor(private w = 300, private h = 150) {}
  get width() { return this.w; } set width(v: number) { this.w = v; this.pixels = null; }
  get height() { return this.h; } set height(v: number) { this.h = v; this.pixels = null; }
  getContext() { return { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: (img: { data: Uint8ClampedArray }) => { this.pixels = img.data.slice(); } }; }
}
beforeEach(() => {
  const page = new EventTarget();
  vi.stubGlobal('document', { createElement: () => new FakeCanvas() });
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('dispatchEvent', page.dispatchEvent.bind(page));
});
afterEach(() => vi.unstubAllGlobals());

/** One version of the game: its own copy of the module, with a skin painted as it is imported. A live one comes from
 *  another address than the page, the built-in one from the same. */
async function version(shade: number, builtIn = false) {
  vi.resetModules();
  vi.stubGlobal('location', { origin: builtIn ? 'file://' : 'https://app.test' });
  const util = await import('../render3d/util');
  const fn = vi.fn((x: number, y: number): [number, number, number] => [shade, x, y]);
  const skin = util.paint(8, 4, fn).image as unknown as FakeCanvas;
  /** what World3D.load does with paints; `inLevel` runs while it loads */
  const load = async (inLevel = () => {}) => { const release = util.deferPaints(); try { await util.paintsDone(); inLevel(); await util.paintsDone(); } finally { release(); util.endImportPaints(); } };
  return { util, fn, skin, load };
}

it('keeps its skins from ride to ride and lets go of them when a newer version loads', async () => {
  const a = await version(10);
  await a.load();
  const first = a.skin.pixels!;
  expect(first[0]).toBe(10); expect(a.fn).toHaveBeenCalledTimes(32);
  await a.load(); // the next level, or the next ride
  expect(a.skin.pixels).toBe(first); expect(a.fn).toHaveBeenCalledTimes(32);

  const b = await version(20);
  expect(a.skin.pixels).toBe(first); // only loaded, not in use yet
  await b.load();
  expect([a.skin.width, a.skin.height]).toEqual([1, 1]);
  expect(b.skin.pixels![0]).toBe(20);
});

it('leaves the built-in copy painted, and lets it load ahead without a live version losing its skins', async () => {
  const app = await version(1, true); await app.load();
  const a = await version(10); await a.load();
  const b = await version(20); await b.load();
  const [first, second] = [app.skin.pixels, b.skin.pixels];
  expect(a.skin.width).toBe(1);
  for (let ride = 0; ride < 2; ride++) { await app.load(); await b.load(); } // the lobby, then the ride
  expect(app.skin.pixels).toBe(first); expect(b.skin.pixels).toBe(second);
  expect(first![0]).toBe(1); expect(second![0]).toBe(20);
});

it('paints them again, the same, for a rider who goes back to the older version', async () => {
  const a = await version(10); await a.load();
  const first = a.skin.pixels!;
  const b = await version(20); await b.load();
  await a.load();
  expect([a.skin.width, a.skin.height]).toEqual([8, 4]);
  expect(a.skin.pixels).toEqual(first);
  expect([b.skin.width, b.skin.height]).toEqual([1, 1]);
});

it('stops painting an older version that is still loading, and lets that load end', async () => {
  const a = await version(10), waiting = a.load();
  const b = await version(20); await b.load();
  await waiting;
  expect(a.fn).not.toHaveBeenCalled();
  expect(a.skin.width).toBe(1);
});

it('leaves a level\'s own textures to the level, so they are not kept', async () => {
  const a = await version(10);
  let ground!: FakeCanvas;
  await a.load(() => { ground = a.util.paint(6, 6, () => [1, 2, 3]).image as unknown as FakeCanvas; });
  expect(ground.pixels![0]).toBe(1);
  await (await version(20)).load();
  expect(ground.width).toBe(6);
});
