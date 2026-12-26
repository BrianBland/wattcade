// @vitest-environment jsdom
// The gate is made ready while the rider stands at the fan, so riding on doesn't freeze. The real cavern, gate and view
// on a stand-in for the graphics chip that needs new shaders when three.js would.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Answers any property, call or `new` with itself: canvases, paths and matrices nobody looks at here. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, construct: () => anything, set: () => true });
vi.mock('three', async (original) => {
  const T = await original<typeof import('three')>(), { programKey } = await vi.importActual<typeof import('../../kit/warmScene')>('../../kit/warmScene');
  type Drawn = import('three').Mesh;
  const isLit = (o: Drawn) => (o.material as import('three').Material).type === 'MeshLambertMaterial';
  class WebGLRenderer {
    /** Shaders there are; those a frame had to stop for; how many things were drawn ahead. */
    has = new Set<string>(); missed: string[] = []; ahead = 0; private asked = new Set<string>();
    lights = ''; lost = false; shadowMap = {}; info = { reset() {}, render: {} };
    private drawn = new WeakMap<object, { needsLights: boolean }>(); properties = { get: (m: object) => this.drawn.get(m) ?? {} };
    private target: unknown = null;
    /** The single pixels things are drawn on ahead, until they are let go. */ pixels = new Set<unknown>();
    getRenderTarget() { return this.target; }
    setRenderTarget(t: import('three').WebGLRenderTarget | null) {
      this.target = t;
      if (t?.width === 1 && !this.pixels.has(t)) { this.pixels.add(t); t.addEventListener('dispose', () => this.pixels.delete(t)); }
    }
    getContext() { return { isContextLost: () => this.lost }; }
    setPixelRatio() {} setSize() {} dispose() {}
    private count(scene: import('three').Scene) {
      const n: Record<string, number> = {};
      scene.traverseVisible((l) => { if ((l as import('three').Light).isLight) n[l.type] = (n[l.type] ?? 0) + 1; });
      return Object.keys(n).sort().map((k) => `${k} ${n[k]}`).join(', ');
    }
    /** The shader `o` is drawn with: its kind, what it is drawn into and, if it is lit, how many lights there are. */
    private key(o: Drawn, lights: string) { return `${programKey(o)} ${this.target ? 'in' : 'on screen'} ${isLit(o) ? lights : ''}`; }
    compile(o: Drawn, _camera: unknown, scene: import('three').Scene) { this.asked.add(this.key(o, this.count(scene))); }
    render(scene: import('three').Scene) {
      if (!scene.fog) return; // (a pass over the finished picture)
      const lights = this.count(scene), out = (this.target as { width: number }).width === 1; // one thing, out of sight
      if (!out) this.lights = lights;
      scene.traverseVisible((x) => {
        const o = x as Drawn;
        if (!o.material) return;
        const k = this.key(o, lights);
        if (out) { expect(this.asked.has(k)).toBe(true); this.has.add(k); this.ahead++; return; }
        this.drawn.set(o.material, { needsLights: isLit(o) });
        if (!this.has.has(k)) { this.has.add(k); this.missed.push(k); }
      });
    }
  }
  return { ...T, WebGLRenderer };
});
import * as THREE from 'three';
import { CavernSet } from '../render/cavern';
import { WorldView } from '../render/worldView';
import { cavernWorld } from '../world/cavern';
import { sessionAt } from './fixtures';

const world = cavernWorld();
let canvases = 0, noCanvas = false;
beforeEach(() => {
  canvases = 0; noCanvas = false;
  vi.stubGlobal('Path2D', anything); vi.stubGlobal('DOMMatrix', anything);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { canvases++; return noCanvas ? null : anything; });
  let ms = 0; vi.spyOn(performance, 'now').mockImplementation(() => (ms += 1)); // every piece takes a millisecond
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const fan = sessionAt('fan').snap(), gate = sessionAt('toGate').snap();
function cavern() {
  const view = new WorldView(document.createElement('canvas'), world, { workers: 0, pixelRatio: 1 }), { stage } = view;
  view.terrain.update = () => {}; view.resize(800, 600);
  const gl = stage.renderer as unknown as { missed: string[]; ahead: number; lights: string; lost: boolean; pixels: Set<unknown> };
  const onStage = () => stage.scene.children.length + stage.camera.children.length, before = onStage(), set = new CavernSet(view);
  let t = 0;
  /** Draw a frame of a scene. What it had to stop for: shaders, and props (meshes and canvases). */
  const frame = (id: string, progress: number) => {
    const s = id === 'fan' ? fan : gate, built = stage.stats.length + canvases;
    gl.missed = [];
    set.frame({ ...s, sceneId: id, scene: { ...s.scene, progress } }, t += 1 / 30, 1 / 30, 85);
    return { shaders: gl.missed.length, props: stage.stats.length + canvases - built };
  };
  const frames = (n: number, id: string, progress: number) => Array.from({ length: n }, () => frame(id, progress));
  /** Stand at the fan until the gate begins to be sent to the graphics chip. */
  const untilSent = () => { const out: Array<ReturnType<typeof frame>> = []; while (!gl.ahead && out.length < 1500) out.push(frame('fan', 0.1)); return out; };
  return { set, gl, stage, frame, frames, untilSent, left: () => onStage() - before };
}
const NOTHING = { shaders: 0, props: 0 };

vi.setConfig({ testTimeout: 30_000 }); // about a second each; a busy machine once took over 5

it('has everything the gate needs before the rider leaves the fan, and stops for nothing after that', () => {
  const r = cavern(), first = r.frame('fan', 0.1), lights = r.gl.lights;
  expect(first.shaders).toBeGreaterThan(5); // the cavern's own
  const rest = r.untilSent();
  // land that fades in while the gate is being sent counts too
  r.stage.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial())); expect(r.frame('fan', 0.1).shaders).toBe(1);
  rest.push(...r.frames(1501 - rest.length, 'fan', 0.1)); // 50 s at 30 frames a second
  expect(rest.filter((f) => f.shaders)).toEqual([]); // nothing of the gate is seen yet, nor its lights
  expect(r.gl.lights).toBe(lights);
  expect(rest.filter((f) => f.props).length).toBeGreaterThan(20); // spread out
  expect(rest.at(-1)).toEqual(NOTHING);
  const ahead = r.gl.ahead;
  expect(r.frame('toGate', 0)).toEqual(NOTHING);
  expect(r.gl.lights).not.toBe(lights); // the gate's lights are on: without them compiled in, every shader is a new one
  expect(r.gl.ahead).toBe(ahead);
  // and for the drill, with its lamp: the land near the wall too
  r.stage.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial())); r.frames(100, 'toGate', 0.5);
  expect(r.frames(200, 'toGate', 0.92).filter((f) => f.shaders)).toEqual([]);
  const without = r.gl.lights;
  expect(r.frame('toGate', 0.97)).toEqual(NOTHING);
  expect(r.gl.lights).not.toBe(without);
});

it('builds what is missing at once for a rider who gets there early', () => {
  const late = cavern(); late.frame('bridge', 0.5);
  const whole = late.frame('toGate', 0); // never stood at the fan
  expect(whole.shaders).toBeGreaterThan(10); expect(whole.props).toBeGreaterThan(20); // what the stop at the gate used to be
  const r = cavern(), ahead = r.frames(200, 'fan', 0.1).reduce((n, f) => n + f.props, 0);
  expect(ahead).toBeGreaterThan(0);
  expect(ahead + r.frame('toGate', 0).props).toBe(whole.props);
  expect(r.left()).toBe(late.left());
  expect(r.frame('toGate', 0.01)).toEqual(NOTHING);
}, 15_000); // two whole gates, 3 s on a busy machine

it('leaves nothing behind, however far it had come', () => {
  for (const stage of ['not begun', 'made in part', 'sent in part']) {
    const r = cavern();
    if (stage === 'made in part') r.frames(200, 'fan', 0.1);
    if (stage === 'sent in part') { r.untilSent(); expect(r.gl.pixels.size).toBe(1); }
    r.set.dispose();
    expect([r.left(), r.gl.pixels.size], stage).toEqual([0, 0]);
  }
});

it('asks nothing of a lost graphics context, and goes on when it is back', () => {
  const r = cavern();
  r.frame('fan', 0.1); r.gl.lost = true;
  r.frames(1500, 'fan', 0.1);
  expect(r.gl.ahead).toBe(0);
  r.gl.lost = false;
  expect(r.frame('toGate', 0).props).toBe(0); // the props were made all the same
  expect(r.frame('toGate', 0.01)).toEqual(NOTHING);
});

it('starts over at the gate when it could not be built ahead', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), r = cavern();
  noCanvas = true; r.frames(30, 'fan', 0.1); noCanvas = false;
  expect(warn).toHaveBeenCalledTimes(1);
  r.frames(30, 'fan', 0.1);
  expect(r.frame('toGate', 0).props).toBeGreaterThan(20);
  expect(r.frame('toGate', 0.01)).toEqual(NOTHING);
});
