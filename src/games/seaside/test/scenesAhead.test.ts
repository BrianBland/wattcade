// @vitest-environment jsdom
// The sunset is made ready while the rider is on the wings, and the cliff on the sunset highway, so the scene changes
// don't freeze. The real renderer, sets and view on a stand-in for the graphics chip that needs new shaders when
// three.js would, and new buffers for what it draws for the first time.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Answers any property, call or `new` with itself: canvases and paths nobody looks at here. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, construct: () => anything, set: () => true });
vi.mock('three', async (original) => {
  const T = await original<typeof import('three')>(), { programKey } = await vi.importActual<typeof import('../../kit/warmScene')>('../../kit/warmScene');
  type Drawn = import('three').Mesh;
  class WebGLRenderer {
    /** What a frame had to stop for; the lights it was drawn in; the buffers held now. */
    shaders = 0; buffers = 0; lights = ''; held = new Set<object>(); lost = false;
    shadowMap = {}; info = { reset() {}, render: {} };
    private has = new Set<string>(); private target: unknown = null;
    getRenderTarget() { return this.target; }
    setRenderTarget(t: import('three').WebGLRenderTarget | null) { this.target = t; if (t?.width === 1) this.hold(t); }
    getContext() { return { isContextLost: () => this.lost }; }
    domElement = document.createElement('canvas'); setPixelRatio() {} setSize() {} dispose() {} forceContextLoss() {}
    private hold(x: import('three').BufferGeometry | import('three').WebGLRenderTarget) {
      if (this.held.has(x)) return false;
      this.held.add(x); (x as import('three').BufferGeometry).addEventListener('dispose', () => this.held.delete(x));
      return true;
    }
    private key(o: Drawn, scene: import('three').Scene) {
      const n: Record<string, number> = {};
      scene.traverseVisible((l) => { if ((l as import('three').Light).isLight) n[l.type] = (n[l.type] ?? 0) + 1; });
      this.lights = Object.keys(n).sort().map((k) => `${k} ${n[k]}`).join(', ');
      return `${programKey(o)} ${this.target ? 'in' : 'on screen'} ${(o.material as import('three').Material).type === 'MeshLambertMaterial' ? this.lights : ''}`;
    }
    compile(o: Drawn, _camera: unknown, scene: import('three').Scene) { expect(this.lost).toBe(false); this.has.add(this.key(o, scene)); }
    render(scene: import('three').Scene) {
      if (!scene.fog) return; // (a pass over the finished picture)
      scene.traverseVisible((x) => {
        const o = x as Drawn;
        if (!o.material) return;
        const k = this.key(o, scene), shown = o.scale.x !== 0;
        if (!this.has.has(k)) { this.has.add(k); this.shaders++; }
        if (this.hold(o.geometry) && shown) this.buffers++;
      });
    }
  }
  return { ...T, WebGLRenderer };
});
import { SeasideRenderer } from '../render/renderer';
import { VoxelGrid } from '../voxel/grid';
import { Traffic } from '../render/traffic';
import { TerrainLOD } from '../world/terrainLOD';
import type { WorldView } from '../render/worldView';
import { testProfile } from '../../../core';
import { sessionAt } from './fixtures';

let canvases = 0;
beforeEach(() => {
  canvases = 0;
  vi.stubGlobal('Path2D', anything); vi.stubGlobal('DOMMatrix', anything);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { canvases++; return anything; });
  vi.spyOn(TerrainLOD.prototype, 'update').mockImplementation(() => {}); // land and cars come and go on their own
  vi.spyOn(Traffic.prototype, 'step').mockReturnValue([]);
  let ms = 0; vi.spyOn(performance, 'now').mockImplementation(() => (ms += 1)); // every piece takes a millisecond
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
vi.setConfig({ testTimeout: 20_000 }); // a second or two each, more on a busy machine

const snaps = Object.fromEntries(['reentry', 'wings', 'sunset', 'cliff'].map((id) => [id, sessionAt(id).snap()]));
function ride() {
  const r = new SeasideRenderer(), box = document.body.appendChild(document.createElement('div'));
  Object.defineProperties(box, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  r.mount(box, { profile: testProfile() });
  let t = 0;
  const view = () => (r as unknown as { view: WorldView }).view;
  const gl = () => view().stage.renderer as unknown as { shaders: number; buffers: number; lights: string; held: Set<object>; lost: boolean };
  /** Draw a frame of a scene. What it had to stop for: shaders, buffers, and props (meshes and canvases). */
  const frame = (id: string, progress: number) => {
    const made = () => (view()?.stage.stats.length ?? 0) + canvases;
    const before = made();
    if (view()) gl().shaders = gl().buffers = 0;
    r.render({ ...snaps[id], sceneT: t += 1 / 30, scene: { ...snaps[id].scene, progress } }, null as never, null as never);
    return { shaders: gl().shaders, buffers: gl().buffers, props: made() - before };
  };
  const frames = (n: number, id: string, progress: number) => Array.from({ length: n }, () => frame(id, progress));
  /** Ride a scene until things are being sent to the graphics chip: one is on the stage, shrunk to nothing. */
  const untilSent = (id: string) => { const sending = () => view().stage.scene.children.some((c) => c.scale.x === 0); for (let i = 0; i < 1500 && !sending(); i++) frame(id, 0.2); expect(sending(), id).toBe(true); };
  /** What is on the stage, and the buffers held for it. */
  const load = () => { const s = view().stage; let n = 0; s.scene.traverse(() => n++); return [n, gl().held.size]; };
  return { r, gl, frame, frames, untilSent, load };
}
const NOTHING = { shaders: 0, buffers: 0, props: 0 };

it('has the sunset and the cliff ready before the rider gets there', () => {
  const straight = ride(), cold = straight.frame('sunset', 0);
  expect(cold.shaders).toBeGreaterThan(5); expect(cold.props).toBeGreaterThan(40); // what the stops used to be made of
  const r = ride(); r.frame('reentry', 0.3);
  const burning = r.gl().lights;
  r.frame('wings', 0.2);
  const flying = r.gl().lights;
  expect(flying).not.toBe(burning); // the fire's light is off
  const wings = r.frames(1000, 'wings', 0.2); // half a minute at 30 frames a second
  expect(wings.filter((f) => f.props).length).toBeGreaterThan(20); // spread out
  expect(wings.filter((f) => f.shaders || f.buffers)).toEqual([]); // and out of sight
  expect(wings.slice(-100).filter((f) => f.props)).toEqual([]);
  expect(r.frame('sunset', 0)).toEqual(NOTHING);
  expect(r.gl().lights).toBe(flying); // another count would have meant new shaders for all the land
  const sunset = r.frames(1000, 'sunset', 0.2);
  expect(sunset.filter((f) => f.props).length).toBeGreaterThan(20);
  expect(sunset.slice(-100).filter((f) => f.props)).toEqual([]);
  for (const p of [0, 0.3, 0.6, 0.9]) expect(r.frame('cliff', p), `cliff ${p}`).toEqual(NOTHING);
  r.r.unmount(); straight.r.unmount();
});

it('builds what is missing at once for a rider who gets there early', () => {
  const late = ride(); late.frame('reentry', 0.3);
  const sunset = late.frame('sunset', 0).props, cliff = late.frame('cliff', 0.3).props, load = late.load();
  const r = ride(); r.frame('reentry', 0.3);
  const some = r.frames(12, 'wings', 0.2).reduce((n, f) => n + f.props, 0);
  expect(some).toBeGreaterThan(0);
  const rest = r.frame('sunset', 0).props;
  expect(rest).toBeGreaterThan(0); expect(some + rest).toBe(sunset);
  const more = r.frames(30, 'sunset', 0.01).reduce((n, f) => n + f.props, 0);
  expect(more).toBeGreaterThan(0);
  expect(more + r.frame('cliff', 0.3).props).toBe(cliff);
  expect(r.load()).toEqual(load);
  // and while it is being sent
  r.frame('reentry', 0.3); r.untilSent('wings');
  expect(r.frame('sunset', 0).props).toBe(0); r.untilSent('sunset');
  expect(r.frame('cliff', 0.3).props).toBe(0);
  expect(r.load()[0]).toBe(load[0]);
  r.r.unmount(); late.r.unmount();
});

it('leaves nothing behind, however far it had come', () => {
  const r = ride(); r.frame('cliff', 0); r.frame('reentry', 0.3);
  const load = r.load();
  for (const scene of ['wings', 'sunset']) for (const stage of ['made in part', 'sent in part', 'ready']) {
    if (stage === 'sent in part') r.untilSent(scene);
    else expect(r.frames(stage === 'ready' ? 1000 : 30, scene, 0.2).some((f, i) => i && f.props)).toBe(true);
    if (scene === 'wings') r.frame('cliff', 0); // (another set than the one that was made)
    r.frame('reentry', 0.3);
    expect(r.load(), `${scene}, ${stage}`).toEqual(load);
  }
  r.r.unmount();
});

it('asks nothing of a lost graphics context, and starts over when a build fails', () => {
  const r = ride(); r.frame('reentry', 0.3); r.frame('wings', 0.2);
  r.gl().lost = true; r.frames(1000, 'wings', 0.2); r.gl().lost = false;
  expect(r.frame('sunset', 0).props).toBe(0); // made all the same
  expect(r.frame('sunset', 0.01)).toEqual(NOTHING);
  r.r.unmount();

  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), again = ride();
  again.frame('reentry', 0.3); again.frame('wings', 0.2);
  vi.spyOn(VoxelGrid.prototype, 'wsegment').mockImplementationOnce(() => { throw new Error('out of memory'); });
  again.frames(1000, 'wings', 0.2);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(again.frame('sunset', 0).props).toBeGreaterThan(40);
  expect(again.frame('sunset', 0.01)).toEqual(NOTHING);
  again.r.unmount();
});
