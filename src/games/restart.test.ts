// @vitest-environment jsdom
// Restarting a 3D game while it still loads: the next ride gets the same canvas and context (kit/keptContext.ts), as clean as a
// new one, and leaving gives them back. Switched off, each ride has a renderer of its own, as ever.
import type * as THREE from 'three';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { NO_INSETS, type GameModule, type GameRenderer } from '../contracts';
import { createGameSession, NullInput, testProfile } from '../core';
import { takeDown } from './kit/keptContext';
import { collect, contexts, fakeGl, FakeRef, type FakeGl } from './kit/testGl';
import { warmScene } from './kit/warmScene';

const games: Record<string, () => Promise<{ module: GameModule }>> = {
  cadenza: () => import('./cadenza'), lighthouse: () => import('./lighthouse'), spinfu: () => import('./spinfu'), penrose: () => import('./penrose'),
  watershed: () => import('./watershed'), starfighter: () => import('./starfighter'), cloudcup: () => import('./cloudcup'), seaside: () => import('./seaside'),
};
/** Answers any property or call with itself: a stand-in for a 2D context. */
const paint: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : paint), apply: () => paint, set: () => true });
let listening: [HTMLCanvasElement, string][] = [];
const restart = (r: GameRenderer) => { takeDown(() => r.unmount(), true); collect(); };

beforeAll(() => {
  const of = new WeakMap<HTMLCanvasElement, FakeGl>(), { addEventListener, removeEventListener } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) { if (kind === '2d') return paint; if (!of.has(this)) of.set(this, fakeGl(this)); return of.get(this)!; } as never;
  HTMLCanvasElement.prototype.addEventListener = function (this: HTMLCanvasElement, ...a: any[]) { listening.push([this, a[0]]); addEventListener.apply(this, a as never); };
  HTMLCanvasElement.prototype.removeEventListener = function (this: HTMLCanvasElement, ...a: any[]) { const i = listening.findIndex(([c, t]) => c === this && t === a[0]); if (i >= 0) listening.splice(i, 1); removeEventListener.apply(this, a as never); };
  vi.stubGlobal('WeakRef', FakeRef);
  HTMLImageElement.prototype.decode = () => Promise.resolve();
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(() => f(0), 0));
});
beforeEach(() => { contexts.length = 0; listening = []; document.body.innerHTML = ''; history.replaceState(null, '', '/?quickrestart'); });

/** These only dispose their renderer while quick Restarts are switched off; the browser clears the context away later. */
const DISPOSED = ['cadenza', 'lighthouse', 'spinfu'];
it.each(Object.keys(games))('%s, switched off', async (id) => {
  history.replaceState(null, '', '/');
  const { module: game } = await games[id]!(), profile = testProfile();
  for (let i = 0; i < 2; i++) {
    const r: GameRenderer = await game.loadRenderer(), host = document.body.appendChild(document.createElement('div')); contexts.length = 0;
    const { sim } = createGameSession({ game, profile, input: new NullInput(), fake: {} }), load = (r.mount(host, { profile, insets: NO_INSETS }), r.resize?.(1180, 820), r.prepare?.(id === 'seaside' ? { ...sim.snapshot() as object, menu: null, sceneId: 'wings' } : sim.snapshot()));
    const gl = contexts.find((c) => c.canvas.isConnected)!;
    expect(gl).toBeTruthy(); expect('getUniformIndices' in gl && Object.hasOwn(gl, 'getUniformIndices')).toBe(false); // which only the keeper asks for
    restart(r); expect(gl.canvas.isConnected).toBe(false); if (id !== 'seaside') expect(gl.lost).toBe(!DISPOSED.includes(id)); // (Seaside may do either)
    await load;
  }
});

it.each(Object.keys(games))('%s', async (id) => {
  const { module: game } = await games[id]!(), profile = testProfile(), loads: Promise<void>[] = [];
  const start = async () => {
    const r: GameRenderer = await game.loadRenderer(), host = document.body.appendChild(document.createElement('div'));
    const { sim } = createGameSession({ game, profile, input: new NullInput(), fake: {} });
    r.mount(host, { profile, insets: NO_INSETS }); r.resize?.(1180, 820);
    const snap = id === 'seaside' ? { ...sim.snapshot() as object, menu: null, sceneId: 'wings' } : sim.snapshot(); // a scene of Seaside's with its world on show and no set to build
    loads.push(Promise.resolve(r.prepare?.(snap))); // not waited for: the rider restarts right away
    const gl = contexts.find((c) => c.canvas.isConnected && !c.lost)!, attrs = () => [...gl.canvas.attributes].map((a: Attr) => `${a.name}=${a.value}`).sort();
    return { r, gl, attrs: attrs(), listeners: () => listening.filter(([c]) => c === gl.canvas).map(([, t]) => t).sort() };
  };
  const a = await start(), listeners = a.listeners(); restart(a.r);
  expect(a.gl.lost).toBe(false); expect(a.gl.canvas.isConnected).toBe(false);
  expect(a.listeners()).toEqual(['webglcontextlost', 'webglcontextrestored']); // the keeper's own
  const b = await start();
  expect(b.gl === a.gl).toBe(true);
  expect(b.attrs).toEqual(a.attrs); expect(b.listeners()).toEqual(listeners);
  await loads[0]; // the old load gives up by itself, and touches nothing
  expect(b.gl.canvas.isConnected).toBe(true); expect(b.attrs).toEqual(a.attrs);
  takeDown(() => b.r.unmount(), false);
  expect(contexts.every((c) => c.lost || !c.linked)).toBe(true); expect(b.gl.lost).toBe(true);
  await loads[1];
});

it('Spin-Fu gets its second ride ready in a few draws, and leaves nothing for the ride to build or send', async () => {
  const { module: game } = await games.spinfu!(), profile = testProfile();
  const load = async () => {
    const r = await game.loadRenderer(); r.mount(document.body, { profile, insets: NO_INSETS });
    const { renderer, scene, camera } = r as unknown as { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera }, gl = renderer.getContext() as unknown as FakeGl, render = renderer.render; let draws = 0;
    renderer.render = (...a) => { draws++; render.apply(renderer, a); };
    await r.prepare!(createGameSession({ game, profile, input: new NullInput(), fake: {} }).sim.snapshot());
    return { r, gl, draws, left: async () => { const has = () => [gl.linked, ...Object.values(gl.alive).map((x) => x.size)], before = has(); await warmScene(scene, () => render.call(renderer, scene, camera), { budgetMs: 1000, maxPerFrame: 1000 }); return [before, has()]; } };
  };
  const a = await load(), linked = a.gl.linked; restart(a.r);
  const b = await load(), [before, after] = await b.left();
  expect(b.gl === a.gl).toBe(true); expect(b.gl.linked).toBe(linked); expect(linked).toBeGreaterThan(15);
  expect(after).toEqual(before); expect(b.draws).toBeLessThan(a.draws / 1.3);
  takeDown(() => b.r.unmount(), false);
});
