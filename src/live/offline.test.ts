import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameModule, GameRenderer } from '../contracts';
import { keepRenderersLoadable, live, loadWhenOnline, NoConnection } from './client';

const BASE = 'https://c-01234567-wattcade.example.dev/', MANIFEST = `${BASE}live/manifest.json`;
const lost = () => new TypeError('Failed to fetch dynamically imported module: https://x/assets/renderer-1.js');
const renderer = {} as GameRenderer;
let up: boolean, published: boolean, asked: string[];

beforeEach(() => {
  vi.useFakeTimers(); up = false; published = true; asked = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(url);
    if (!up || (url === MANIFEST && !published)) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify({ games: {} }));
  }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A game whose own files can't be loaded; `copy` is what this build's published copy does. */
function game(id: string, error: Error, copy: () => Promise<GameRenderer> = async () => renderer) {
  const own = vi.fn(() => Promise.reject(error)), g = { id, title: 'Game', loadRenderer: own } as unknown as GameModule;
  vi.spyOn(live, 'module').mockImplementation(async () => ({ id, loadRenderer: copy }) as unknown as GameModule);
  keepRenderersLoadable([g], BASE);
  return { g, own };
}

describe('a game whose files fail to load while the line is down', () => {
  it('says so, waits with growing pauses, and loads by itself when the line is back', async () => {
    const { g, own } = game('a', lost()), onWait = vi.fn();
    await expect(g.loadRenderer()).rejects.toThrow("Game couldn't load: no connection.");
    asked.length = 0;
    let got: unknown; void loadWhenOnline(g, () => false, onWait).then((r) => { got = r; });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onWait).toHaveBeenCalled(); expect(got).toBeUndefined();
    const tries = asked.filter((u) => u === MANIFEST).length;
    expect(tries).toBeGreaterThan(10); expect(tries).toBeLessThan(17);
    up = true; await vi.advanceTimersByTimeAsync(5000);
    expect(got).toBe(renderer);
    expect(own).toHaveBeenCalledTimes(1);   // a browser never gets a lost module again
  });
  it('stops asking when the rider leaves', async () => {
    const { g } = game('b', lost()); let gone = false;
    const end = loadWhenOnline(g, () => gone, () => {}).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(10_000);
    gone = true; asked.length = 0; up = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await end).toBeInstanceOf(NoConnection); expect(asked).toEqual([]);
  });
  it('repairs a lost stylesheet too, which a second try would skip in silence', async () => {
    const { g, own } = game('c', new Error('Unable to preload CSS for /assets/renderer-1.css'));
    up = true;
    expect(await g.loadRenderer()).toBe(renderer); expect(await g.loadRenderer()).toBe(renderer);
    expect(own).toHaveBeenCalledTimes(1);
  });
});

describe('a game that needs a reload says why', () => {
  it('the app was updated, and its published copy is gone (no CORS headers, so it looks like a dead line)', async () => {
    const { g } = game('d', lost()); up = true; published = false;
    await expect(loadWhenOnline(g, () => false, () => {})).rejects.toThrow("Game couldn't load: the app was updated since this page opened. Reload to play it.");
  });
  it('the line dropped while the copy was loading as well', async () => {
    const { g } = game('e', lost(), () => Promise.reject(lost())); up = true;
    await expect(loadWhenOnline(g, () => false, () => {})).rejects.toThrow("Game couldn't load: the connection dropped. Reload to play it.");
  });
});
