// Poses the wave's crowd off the page's thread (see td-3d-anim.ts). The page sends its ground grid once, then a tick
// per frame; each tick poses the aliens, updates their world matrices and sends one packet back. Packets are
// recycled: the page returns each one's buffer with a later tick.
import * as THREE from 'three';
import { ROAD_S, roadAt, gridGround, groundHeight, type Grid } from './td-3d-env';
import type { AnimLayout } from './td-3d-anim';
import type { Wave } from './td-3d-wave';

let wave: Wave | null = null, layout: AnimLayout | null = null;
const spare: ArrayBuffer[] = [];
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, t);

self.onmessage = async (e: MessageEvent) => {
  const m = e.data as { type: 'init'; grid: Grid; detail: number; skin: boolean } | { type: 'tick'; t: number; dt: number; back?: ArrayBuffer[] };
  if (m.type === 'init') {
    // the models paint a few canvas textures while they're built: the worker has no DOM, only OffscreenCanvas
    const g = globalThis as unknown as { document?: unknown };
    g.document ??= { createElement: () => new OffscreenCanvas(1, 1) };
    const [{ Wave }, { AnimLayout }] = await Promise.all([import('./td-3d-wave'), import('./td-3d-anim')]);
    const scene = new THREE.Scene(), grid = m.grid;
    const env = { scene, ground: (x: number, z: number) => gridGround(grid, x, z, groundHeight), path: roadAt, length: ROAD_S[ROAD_S.length - 1] };
    wave = new Wave(env, scene, new THREE.OrthographicCamera(), { detail: m.detail, batch: false, skin: m.skin, aliensOnly: true });
    layout = new AnimLayout(wave.aliens, wave.tops);
    post({ type: 'ready', sig: layout.signature(), buildMs: wave.buildMs });
    return;
  }
  if (!wave || !layout) return;
  if (m.back) spare.push(...m.back);
  const t0 = performance.now();
  wave.updateAliens(m.t, m.dt);
  for (const objs of wave.tops) for (const o of objs) o.updateMatrixWorld();
  let buf = spare.pop(); if (!buf || buf.byteLength !== layout.size * 8) buf = new ArrayBuffer(layout.size * 8);
  const out = new Float64Array(buf); layout.pack(out, wave.frame);
  post({ type: 'pose', buf, ms: performance.now() - t0 }, [buf]);
};
