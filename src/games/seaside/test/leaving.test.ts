// @vitest-environment jsdom
// Seaside's world may be loaded behind the lobby for a rider who then picks another game: its graphics memory goes back at once.
import { afterEach, expect, it, vi } from 'vitest';

/** Answers any property or call with itself: a stand-in for what a view does with its renderer. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, set: () => true });
const log = vi.hoisted(() => [] as string[]);
vi.mock('three', async (original) => {
  class WebGLRenderer {
    domElement: HTMLCanvasElement;
    constructor(o: { canvas: HTMLCanvasElement }) {
      this.domElement = o.canvas;
      return new Proxy(this, { get: (t, k) => (k in t ? Reflect.get(t, k) : k === 'info' ? {} : anything), set: () => true });
    }
    getContext() { return { isContextLost: () => log.includes('context lost') }; }
    dispose() { log.push('disposed'); }
    forceContextLoss() { log.push('context lost'); }
  }
  return { ...(await original<object>()), WebGLRenderer };
});
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { SeasideRenderer } from '../render/renderer';
import { WorldView } from '../render/worldView';
import { flatWorld } from './fixtures';

afterEach(() => { log.length = 0; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('gives the graphics memory of its world back the moment the rider leaves', () => {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  const view = new WorldView(canvas, flatWorld(), { workers: 0 });
  view.resize(800, 600);
  expect(log).toEqual([]);
  view.dispose();
  expect(log).toEqual(['disposed', 'context lost']);
  expect([canvas.width, canvas.height, canvas.isConnected]).toEqual([1, 1, false]);
});

it('stops where it is when the load is called off, and leaves no worker and no graphics memory behind', async () => {
  let workers = 0;
  vi.stubGlobal('Worker', class { constructor() { workers++; } postMessage() {} terminate() { workers--; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => anything);
  const profile = { ...testProfile(), gameData: { seaside: { v: 1, rides: 0, chapterSelect: false, checkpoint: { sceneId: 'highway', progress: 0.5 } } } };
  const snap = createGameSession({ game: module, profile, input: new NullInput(), fake: {}, simOpts: { skipMenu: true } }).sim.snapshot();
  const frames = (n: number) => new Promise<void>((r) => { const f = () => { if (n-- > 0) requestAnimationFrame(f); else r(); }; f(); });
  let most = 0;
  for (const wait of [0, 1, 4, 16]) {
    const host = document.body.appendChild(document.createElement('div')), r = new SeasideRenderer();
    Object.defineProperties(host, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    r.mount(host, { profile });
    let ready = false; const load = r.prepare(snap).then(() => { ready = true; });
    await frames(wait);
    expect(ready).toBe(false);
    most = Math.max(most, workers);
    r.stopLoading();
    await frames(3);
    expect(ready, `after ${wait} frames`).toBe(true);
    await load; r.unmount();
    expect([workers, log.splice(0), host.querySelector('canvas')], `after ${wait} frames`).toEqual([0, ['disposed', 'context lost'], null]);
  }
  expect(most).toBeGreaterThan(0); // (the last ones had come as far as the workers)
});
