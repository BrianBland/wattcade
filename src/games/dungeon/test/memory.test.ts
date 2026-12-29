// @vitest-environment jsdom
// Purgatour's floor and sprites are cached in canvases, shared by every renderer of the module. A module never leaves the page,
// and each live art update brings another one, so what a renderer leaves behind is memory gone for the rest of the ride.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_INSETS, type GameRenderer } from '../../../contracts';
import { createGameSession, makeRng, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import type { DungeonSnapshot } from '../sim/types';
import { DESCENT, floorRoomCount } from '../sim/descent';
import { generateWorld, TILE } from '../sim/world';

vi.setConfig({ testTimeout: 20_000 }); // a second or two each, more on a busy machine

/** Answers any property or call with itself: a stand-in for a 2D context. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, set: () => true });
let made: HTMLCanvasElement[] = [];
const held = () => made.filter((c) => c.width * c.height > 0), MB = (cs: HTMLCanvasElement[]) => cs.reduce((n, c) => n + c.width * c.height * 4, 0) / 2 ** 20;
/** 8x8-tile pieces of the floor. */
const chunks = () => held().filter((c) => c.width === 256 && c.height === 256);

class Picture { width = 1536; height = 1025; onload: (() => void) | null = null; set src(_u: string) { queueMicrotask(() => this.onload?.()); } }

beforeEach(() => {
  made = [];
  vi.resetModules(); // caches of its own for every test
  vi.stubGlobal('Image', Picture);
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
  const create = Document.prototype.createElement;
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
    const el = create.call(document, tag, o); if (tag === 'canvas') made.push(el as HTMLCanvasElement); return el;
  }) as typeof document.createElement);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

const ride = () => {
  const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { autopilot: true, skipCamp: true, skills: 'none' } });
  s.step(300);
  return s;
};
const mounted = async (): Promise<GameRenderer> => {
  const { createRenderer } = await import('../render/renderer');
  const r = createRenderer(), host = document.body.appendChild(document.createElement('div'));
  r.mount(host, { profile: testProfile(), insets: NO_INSETS } as Parameters<GameRenderer['mount']>[1]);
  await r.ready?.();
  return r;
};
/** Draws until the whole floor is painted (it is filled in a few pieces a frame). */
const draw = (r: GameRenderer, s: ReturnType<typeof ride>, snap: unknown = s.sim.snapshot()) => {
  for (let i = 0, last = -1; i < 400 && (i < 5 || chunks().length > last); i++) { last = chunks().length; r.render(snap, s.ctx.bike(), s.ctx.input()); }
};

describe('leaving Purgatour', () => {
  it('frees the floor and every sprite', async () => {
    const s = ride(), r = await mounted();
    draw(r, s);
    expect(chunks().length).toBeGreaterThan(20);
    expect(held().length).toBeGreaterThan(chunks().length + 10); // sprites and words too
    r.unmount();
    expect(chunks()).toHaveLength(0);
    expect(MB(held())).toBeLessThan(0.1); // a few 32 px helpers
    expect(document.querySelector('canvas')).toBeNull();
  });

  it('keeps them while another renderer is up, and frees them with the last', async () => {
    const s = ride(), a = await mounted(), b = await mounted();
    draw(a, s); draw(b, s);
    const sprites = held().filter((c) => c.width < 256).length;
    expect(sprites).toBeGreaterThan(10);
    a.unmount(); a.unmount(); // twice must not count twice
    expect(held().filter((c) => c.width < 256).length).toBeGreaterThan(sprites / 2);
    expect(chunks().length).toBeGreaterThan(20);
    draw(b, s);
    b.unmount();
    expect(MB(held())).toBeLessThan(0.1);
  });

  it('can be left before it is mounted, and entered again', async () => {
    const { createRenderer } = await import('../render/renderer');
    createRenderer().unmount();
    const s = ride();
    for (let i = 0; i < 2; i++) { const r = await mounted(); draw(r, s); expect(chunks().length).toBeGreaterThan(20); r.unmount(); expect(MB(held())).toBeLessThan(0.1); }
  });
});

it('drops the picture behind the DNF banner once the banner is over', async () => {
  const s = ride(), r = await mounted(), run = s.sim.snapshot() as DungeonSnapshot;
  r.resize!(1600, 1200); // big enough that the scene is drawn smaller and scaled up: only this picture has the view's size
  const start = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: {} }).sim.snapshot() as DungeonSnapshot;
  const camp = (t: number): DungeonSnapshot => ({ ...start, t: run.t + t, camp: { ...start.camp!, lastDeath: { floor: 1, banked: 0 } } });
  draw(r, s);
  const view = document.querySelector('canvas')!, full = () => held().filter((c) => c !== view && c.width === view.width && c.height === view.height).length;
  expect(full()).toBe(0);
  draw(r, s, camp(0.1)); expect(full()).toBe(1);
  draw(r, s, camp(2)); expect(full()).toBe(1);
  draw(r, s, camp(3)); expect(full()).toBe(0);
  r.unmount();
});

it.each(DESCENT.map((p) => [p.floor, p.zone] as const))('floor %i: pieces of solid rock have no canvas, and every other piece is drawn', async (floor, theme) => {
  const { loadArt, ATLAS } = await import('../render/art32'), { buildBackground32, floorInfo } = await import('../render/world32');
  await loadArt();
  const w = generateWorld(makeRng(floor), floor, { theme, rooms: floorRoomCount(floor, 1, 4) }), info = floorInfo(w), bg = buildBackground32(w, info)!;
  const cols = Math.ceil(w.w / 8), rows = Math.ceil(w.h / 8), drawn = new Set<number>();
  bg.draw({ drawImage: (_c: unknown, x: number, y: number) => drawn.add((y / 256) * cols + x / 256) } as never, 0, 0, w.w * 32, w.h * 32);
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < w.w && y < w.h && w.tiles[y * w.w + x] !== TILE.WALL, rects = ATLAS.zones[info.zone].rects;
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    // a wall shows art up to one tile from the open floor, two above it (the wall face); props stand up into the wall
    let art = false;
    for (let y = cy * 8 - 1; y < cy * 8 + 10; y++) for (let x = cx * 8 - 1; x < cx * 8 + 9; x++) art ||= open(x, y);
    for (const d of info.decor) { const r = rects['decor:' + d.name], x = d.cx - (r[2] >> 1), y = d.foot - r[3]; art ||= x < (cx + 1) * 256 && x + r[2] > cx * 256 && y < (cy + 1) * 256 && d.foot > cy * 256; }
    if (art) expect(drawn, `piece ${cx},${cy}`).toContain(cy * cols + cx);
  }
  expect(drawn.size).toBeLessThan(cols * rows * 0.8);
  expect(chunks().length).toBeLessThanOrEqual(drawn.size + 1); // and one spare to paint on
});
