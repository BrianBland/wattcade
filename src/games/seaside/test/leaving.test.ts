// @vitest-environment jsdom
// Seaside's world may be loaded behind the lobby for a rider who then picks another game: its graphics memory goes back at once.
import { expect, it, vi } from 'vitest';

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
import { WorldView } from '../render/worldView';
import { flatWorld } from './fixtures';

it('gives the graphics memory of its world back the moment the rider leaves', () => {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  const view = new WorldView(canvas, flatWorld(), { workers: 0 });
  view.resize(800, 600);
  expect(log).toEqual([]);
  view.dispose();
  expect(log).toEqual(['disposed', 'context lost']);
  expect([canvas.width, canvas.height, canvas.isConnected]).toEqual([1, 1, false]);
});
