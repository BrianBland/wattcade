// @vitest-environment jsdom
// Leaving a 3D game must hand its graphics memory back at once. three.js keeps old renderers reachable for as long as the
// page is open, so one that is only disposed holds on to its WebGL context and full-screen canvas for good.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { NO_INSETS, type GameRenderer } from '../contracts';
import { defaultProfile } from '../progression';

/** Answers any property or call with itself: a stand-in for a 2D context and for the renderer parts a mount touches. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, set: () => true });
const made = vi.hoisted(() => [] as { canvas: HTMLCanvasElement; lost: number }[]);

vi.mock('three', async (original) => {
  class WebGLRenderer {
    domElement = Object.assign(document.createElement('canvas'), { width: 1180, height: 820 });
    own = { canvas: this.domElement, lost: 0 };
    constructor() {
      made.push(this.own);
      return new Proxy(this, { get: (t, k) => (k in t ? Reflect.get(t, k) : k === 'info' ? {} : anything) });
    }
    getContext() { return { isContextLost: () => this.own.lost > 0 }; }
    getPixelRatio() { return 1; }
    getSize(v: { set(x: number, y: number): unknown }) { return v.set(1180, 820); }
    getDrawingBufferSize(v: { set(x: number, y: number): unknown }) { return v.set(1180, 820); }
    dispose() {}
    forceContextLoss() { this.own.lost++; }
  }
  return { ...(await original<object>()), WebGLRenderer };
});

const games: Record<string, () => Promise<GameRenderer>> = {
  watershed: async () => new (await import('./watershed/render/renderer')).WatershedRenderer(),
  starfighter: async () => new (await import('./starfighter/render/renderer')).SfRenderer(),
  cloudcup: async () => new (await import('./cloudcup/render/renderer')).Renderer(),
  penrose: async () => new (await import('./penrose/render/renderer')).PenroseRenderer(),
};
const mountIn = (r: GameRenderer) => {
  const host = document.body.appendChild(document.createElement('div'));
  r.mount(host, { profile: defaultProfile('Test'), insets: NO_INSETS } as Parameters<GameRenderer['mount']>[1]);
  return host;
};

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
  HTMLImageElement.prototype.decode = () => Promise.resolve();
});
afterEach(() => { made.length = 0; document.body.innerHTML = ''; });

describe.each(Object.keys(games))('leaving %s', (id) => {
  it('frees its graphics memory and leaves nothing on the page', async () => {
    const r = await games[id]!(), host = mountIn(r), gl = made[0]!;
    expect(gl.canvas.isConnected).toBe(true); expect(gl.lost).toBe(0);
    r.unmount();
    expect(gl.lost).toBe(1);
    expect([gl.canvas.width, gl.canvas.height]).toEqual([1, 1]);
    expect(gl.canvas.isConnected).toBe(false);
    expect(host.querySelector('canvas')).toBeNull();
  });
  it('can be left before it is mounted, or twice', async () => {
    const early = await games[id]!();
    expect(() => early.unmount()).not.toThrow();
    expect(made).toHaveLength(0);
    const r = await games[id]!(); mountIn(r);
    r.unmount(); expect(() => r.unmount()).not.toThrow();
    expect(made[0]!.lost).toBe(1); // a second loss is a WebGL error in the console
  });
  it('gives the next renderer a canvas of its own', async () => {
    const a = await games[id]!(), b = await games[id]!();
    mountIn(a); a.unmount(); mountIn(b);
    expect(made).toHaveLength(2);
    expect(made[1]!.canvas).not.toBe(made[0]!.canvas);
    expect(made[1]!.canvas.isConnected).toBe(true); expect(made[1]!.lost).toBe(0);
    b.unmount();
  });
});
