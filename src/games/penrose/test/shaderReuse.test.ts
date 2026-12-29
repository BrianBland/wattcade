// @vitest-environment jsdom
// Every level of Penrose uses the same few shaders. They are compiled once a ride, not again at each new level, and nothing
// else of a finished level stays behind.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NO_INSETS, type GameRenderer } from '../../../contracts';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as penrose } from '../index';
import { PenroseRenderer } from '../render/renderer';

/** Answers any property or call with itself: a stand-in for a 2D context. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : anything), apply: () => anything, set: () => true });

/** Just enough WebGL for three.js to draw with; it keeps count of the shader programs. */
class Gl {
  linked: string[] = [];
  alive = new Set<object>();
  private ids = new Map<string, number>();
  private source = new WeakMap<object, string>();
  readonly context: any;
  constructor(canvas: HTMLCanvasElement) {
    const id = (k: string) => this.ids.get(k) ?? this.ids.set(k, this.ids.size + 1).get(k)!;
    const calls: Record<string, (...a: any[]) => unknown> = {
      getContextAttributes: () => ({ alpha: true, antialias: true }),
      getExtension: () => null,
      getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
      getParameter: (p) => (p === id('VERSION') ? 'WebGL 2.0' : p === id('SCISSOR_BOX') || p === id('VIEWPORT') ? [0, 0, 1, 1] : 16),
      isContextLost: () => false,
      createShader: () => ({}),
      shaderSource: (s, text) => { this.source.set(s, text); },
      createProgram: () => { const p = {}; this.alive.add(p); this.source.set(p, ''); return p; },
      attachShader: (p, s) => { this.source.set(p, this.source.get(p)! + this.source.get(s)); },
      linkProgram: (p) => { this.linked.push(this.source.get(p)!); },
      deleteProgram: (p) => { this.alive.delete(p); },
      getProgramParameter: (_p, what) => (what === id('LINK_STATUS') ? true : 0),
      getProgramInfoLog: () => '',
      getShaderInfoLog: () => '',
      checkFramebufferStatus: () => id('FRAMEBUFFER_COMPLETE'),
    };
    this.context = new Proxy({ canvas }, { get: (t, k) => (k === 'canvas' ? t.canvas : typeof k !== 'string' ? undefined : /^[A-Z][A-Z0-9_]+$/.test(k) ? id(k) : (calls[k] ?? (/^create/.test(k) ? () => ({}) : () => null))) });
  }
}

let gl: Gl;
beforeEach(() => {
  const real = new WeakMap<HTMLCanvasElement, Gl>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
    if (kind === '2d') return anything;
    if (!real.has(this)) real.set(this, (gl = new Gl(this)));
    return real.get(this)!.context;
  } as never);
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

function ride() {
  const session = createGameSession({ game: penrose, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, simOpts: { autopilot: true, level: 0 } });
  const view: GameRenderer = new PenroseRenderer(), host = document.body.appendChild(document.createElement('div'));
  view.mount(host, { profile: session.ctx.profile, send: () => {}, insets: NO_INSETS } as never);
  return {
    view,
    level(index: number) {
      session.sim.receive?.({ type: 'goto', index });
      for (let i = 0; i < 3; i++) { session.step(20); view.render(session.sim.snapshot(), session.bikeStore.get(), session.ctx.input(), 0); }
    },
  };
}
const kept = (view: GameRenderer) => (view as unknown as { bin: { kept: Set<unknown> } }).bin.kept.size;

it('compiles each shader once, whichever levels are ridden', () => {
  const { view, level } = ride();
  for (let i = 0; i < 42; i++) level(i);
  const kinds = new Set(gl.linked).size;
  expect(kinds).toBeGreaterThan(6);
  expect(gl.linked.length, 'shaders compiled').toBe(kinds);
  for (const i of [0, 41, 7, 20, 0]) level(i);
  expect(gl.linked.length, 'and none going back').toBe(kinds);
  expect(kept(view), 'materials of finished levels kept').toBeLessThanOrEqual(kinds);
  view.unmount();
  expect(gl.alive.size, 'shaders left behind').toBe(0);
});

it('can leave before anything was drawn', () => {
  const { view } = ride();
  view.unmount();
  expect(() => view.unmount()).not.toThrow();
  expect(gl.alive.size).toBe(0);
});
