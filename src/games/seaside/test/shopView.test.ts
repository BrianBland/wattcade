// @vitest-environment jsdom
// A shop is built in slices on the way to its door. three's own renderer runs on a stand-in graphics context that
// counts what it is sent; the picture itself is compared pixel for pixel in a browser.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_INSETS } from '../../../contracts';
import { ShopDiorama, shopNear } from '../render/shopView';
import type { ShopId } from '../sim/economy';
import { STORY } from '../sim/story';
import { shopGrid } from '../stills/shopStill';
import { VoxelGrid } from '../voxel/grid';
import { buildClusteredMeshes } from '../voxel/three';
import { PAL } from './fixtures';

const SHOPS: ShopId[] = ['shop1', 'pierStand'];
const sent = { shaders: 0, buffers: 0, draws: 0 };
/** Answers any property or call with itself: a stand-in for a 2D context. */
const paint: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : paint), apply: () => paint, set: () => true });
/** As much of WebGL2 as three needs to draw; `lost` is what the browser would say. */
function fakeGl(canvas: HTMLCanvasElement) {
  const names: string[] = [];
  const gl: any = new Proxy({
    canvas, lost: false, isContextLost: () => gl.lost, getContextAttributes: () => ({}), getSupportedExtensions: () => [], getProgramInfoLog: () => '', getShaderInfoLog: () => '',
    getExtension: (n: string) => (n === 'WEBGL_lose_context' ? { loseContext: () => { gl.lost = true; } } : null),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }), checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    getParameter: (k: number) => { const n = names[k / 1000]!; return n.endsWith('VERSION') ? 'WebGL 2.0' : /BOX|VIEWPORT/.test(n) ? [0, 0, 1, 1] : n.startsWith('MAX') ? 4096 : 0; },
    getProgramParameter: (_p: object, k: number) => (/^ACTIVE/.test(names[k / 1000]!) ? 0 : true),
    linkProgram: () => { sent.shaders++; }, bufferData: () => { sent.buffers++; }, drawElements: () => { sent.draws++; },
  } as Record<string, unknown>, { get: (t, k: string) => {
    if (k in t) return t[k];
    if (/^[A-Z][A-Z0-9_]+$/.test(k)) return (t[k] = 1000 * (names.push(k) - 1));
    return (t[k] = () => ({}));
  } });
  return gl;
}

const contexts = new Map<HTMLCanvasElement, any>();
beforeEach(() => {
  contexts.clear();
  vi.useFakeTimers();
  let t = 0; vi.spyOn(performance, 'now').mockImplementation(() => (t += 1)); // a piece "takes" 1 ms: the count of slices doesn't hang on this machine
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
    if (kind === '2d') return paint;
    if (!contexts.has(this)) contexts.set(this, fakeGl(this));
    return contexts.get(this);
  } as never;
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

const parts = (d: ShopDiorama) => d as unknown as { stage: { scene: THREE.Scene; renderer: THREE.WebGLRenderer } | null; build: unknown; send: unknown; canvas: HTMLCanvasElement };
const meshes = (d: ShopDiorama) => { const all: THREE.Mesh[] = []; parts(d).stage!.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh); }); return all; };
function open() { const canvas = document.createElement('canvas'); document.body.append(canvas); return new ShopDiorama(canvas); }
const show = (d: ShopDiorama, kind: ShopId, w = 1180, h = 820) => d.show(kind, w, h, NO_INSETS);
/** One frame on the way to `kind`. */
async function frame(d: ShopDiorama, kind: ShopId | null) { d.tend(kind); await vi.advanceTimersByTimeAsync(16); }
async function ready(d: ShopDiorama, kind: ShopId) { let n = 0; do { await frame(d, kind); n++; } while ((parts(d).build || parts(d).send) && n < 2000); return n; }
/** Everything a scene draws, in drawing order, as one number per mesh. */
const look = (d: ShopDiorama) => meshes(d).map((m) => {
  let h = 0;
  for (const a of [...Object.values(m.geometry.attributes), m.geometry.index!]) for (const v of a.array) h = (Math.imul(h, 31) + Math.round(v * 4096)) | 0;
  return `${m.visible} ${h}`;
});

describe('when a shop is started', () => {
  const at = (sceneId: string, progress: number) => shopNear({ sceneId, scene: { progress } } as never);
  it('is close to its door, and never anywhere else', () => {
    for (const [i, sc] of STORY.entries()) for (const p of [0, 0.5, 0.9, 0.999]) {
      const leftS = (1 - p) * sc.planS, next = STORY[i + 1];
      const want = sc.kind === 'shop' ? sc.id : next?.kind === 'shop' && leftS < 20 ? next.id : null;
      expect(at(sc.id, p), `${sc.id} at ${p}`).toBe(want);
    }
    expect([at('rollers', 0.999), at('pier', 0.999)]).toEqual(SHOPS);
  });
});

describe('a shop built on the way', () => {
  it.each(SHOPS)('%s is the one built at the door, and opening it finds everything sent', async (kind) => {
    const atOnce = open(); show(atOnce, kind);
    const d = open(), frames = await ready(d, kind), { style } = parts(d).canvas;
    expect(frames).toBeGreaterThan(60); // in many small pieces
    expect(look(d)).toEqual(look(atOnce));
    expect([style.visibility, style.display]).toEqual(['hidden', 'block']); // WebKit crashes on a draw to a `display: none` canvas
    Object.assign(sent, { shaders: 0, buffers: 0, draws: 0 });
    show(d, kind);
    expect(style.visibility).toBe('');
    expect(sent).toEqual({ shaders: 0, buffers: 0, draws: expect.any(Number) });
    expect(sent.draws).toBeGreaterThan(meshes(d).length); // the whole shop, and its shadows
    const once = sent.draws; show(d, kind);
    expect(sent.draws).toBe(once); // a still picture: drawn once
  });

  it('is finished at once when the rider is there first', async () => {
    const atOnce = open(); show(atOnce, 'pierStand'); const whole = look(atOnce);
    for (const frames of [1, 60]) {
      const d = open(); for (let i = 0; i < frames; i++) await frame(d, 'pierStand');
      const early = meshes(d).length;
      show(d, 'pierStand');
      expect(look(d), `after ${frames} frames (${early} meshes)`).toEqual(whole);
      expect(parts(d).build).toBeNull();
    }
  });

  it('is started over at the door when it could not be built ahead', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const d = open(); for (let i = 0; i < 20; i++) await frame(d, 'pierStand');
    (parts(d).build as Generator).next = () => { throw new Error('no memory'); };
    for (let i = 0; i < 5; i++) await frame(d, 'pierStand');
    expect(parts(d).stage).toBeNull();
    expect(warned).toHaveBeenCalledTimes(1);
    const atOnce = open(); show(atOnce, 'pierStand'); show(d, 'pierStand');
    expect(look(d)).toEqual(look(atOnce));
  });

  it('is given back when the rider goes elsewhere, and when the ride ends', async () => {
    for (const leave of [(d: ShopDiorama) => d.tend(null), (d: ShopDiorama) => d.remove()]) for (const frames of [30, 150]) {
      const d = open(); for (let i = 0; i < frames; i++) await frame(d, 'pierStand');
      const freed = vi.fn(), all = meshes(d), gl = contexts.get(parts(d).canvas);
      expect(all.length).toBeGreaterThan(0);
      for (const m of all) m.geometry.addEventListener('dispose', freed);
      leave(d);
      expect(freed).toHaveBeenCalledTimes(all.length);
      expect(parts(d).stage).toBeNull();
      expect(gl.lost).toBe(true); // the browser has the memory back
    }
    expect(document.querySelectorAll('canvas')).toHaveLength(2); // a fresh one each for the rides that go on, none for those that ended
  });

  it('is sent and drawn again after a lost graphics context', async () => {
    const d = open(); for (let i = 0; i < 90; i++) await frame(d, 'pierStand');
    const { canvas } = parts(d), gl = contexts.get(canvas);
    const lose = () => { gl.lost = true; canvas.dispatchEvent(new Event('webglcontextlost')); }, back = () => { gl.lost = false; canvas.dispatchEvent(new Event('webglcontextrestored')); };
    lose(); for (let i = 0; i < 20; i++) await frame(d, 'pierStand');
    show(d, 'pierStand');
    back(); sent.draws = 0; show(d, 'pierStand');
    expect(sent.draws).toBeGreaterThan(meshes(d).length);
    lose(); back(); sent.draws = 0; show(d, 'pierStand');
    expect(sent.draws).toBeGreaterThan(meshes(d).length);
  });
});

it('draws the faces of a grid in the order one big mesh did', () => {
  const g = new VoxelGrid(0.03), opts = { palette: PAL.linear, jitter: 0.03 };
  for (let x = -64; x < 64; x += 2) for (let z = -64; z < 64; z++) for (let y = 0; y < 1 + (z & 1); y++) g.set(x, y, z, 1 + ((x + y + z) & 1));
  const scene = new THREE.Scene(); for (const _ of shopGrid(scene, g, opts)) { /* piece by piece */ }
  const of = (list: THREE.Object3D[], name: string) => list.flatMap((m) => [...(m as THREE.Mesh).geometry.getAttribute(name).array]);
  const triangles = (list: THREE.Object3D[]) => { let base = 0; return list.flatMap((m) => { const { index, attributes } = (m as THREE.Mesh).geometry, a = [...index!.array].map((i) => i + base); base += attributes.position.count; return a; }); };
  const old = buildClusteredMeshes(g, opts, new THREE.MeshBasicMaterial()).meshes, now = scene.children;
  expect(old).toHaveLength(4);
  expect(now.length).toBeGreaterThan(4);
  for (const name of ['position', 'normal', 'color']) expect(of(now, name).every(((want) => (v: number, i: number) => v === want[i])(of(old, name))), name).toBe(true);
  expect(triangles(now).every(((want) => (v: number, i: number) => v === want[i])(triangles(old)))).toBe(true);
  expect(triangles(now)).toHaveLength(triangles(old).length);
});
