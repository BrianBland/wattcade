// @vitest-environment jsdom
// The warm-up behind the loading screen: three's own renderer and the whole show on a stand-in graphics context that
// counts what it is sent, then small scenes for the slow device and the object nobody expected.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_INSETS } from '../../../contracts';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { warmGroups, warmScene } from '../../kit/warmScene';
import { module } from '../index';
import { SpinFuRenderer } from '../render/renderer';
import { shaderKind, warm } from '../render/warm';

const sent = { shaders: 0, shapes: 0, textures: 0 };
/** Answers any property or call with itself: a stand-in for a 2D context. */
const paint: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : paint), apply: () => paint, set: () => true });
/** As much of WebGL2 as three needs to draw: constants are numbers, shaders ask for every texture they name, the rest does nothing. */
function fakeGl(canvas: HTMLCanvasElement) {
  const names: string[] = [], text = new WeakMap<object, string>(), textures = (p: object) => [...new Set([...(text.get(p) ?? '').matchAll(/uniform sampler2D (\w+);/g)].map((m) => m[1]!))];
  const gl: any = new Proxy({
    canvas, isContextLost: () => false, getContextAttributes: () => ({}), getExtension: () => null, getSupportedExtensions: () => [], getProgramInfoLog: () => '', getShaderInfoLog: () => '',
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }), checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    getParameter: (k: number) => { const n = names[k / 1000]!; return n.endsWith('VERSION') ? 'WebGL 2.0' : /BOX|VIEWPORT/.test(n) ? [0, 0, 1, 1] : n.startsWith('MAX') ? 4096 : 0; },
    shaderSource: (s: object, t: string) => text.set(s, t), attachShader: (p: object, s: object) => text.set(p, (text.get(p) ?? '') + text.get(s)),
    getProgramParameter: (p: object, k: number) => ({ ACTIVE_UNIFORMS: textures(p).length, ACTIVE_ATTRIBUTES: 0 })[names[k / 1000]!] ?? true,
    getActiveUniform: (p: object, i: number) => ({ name: textures(p)[i], type: 0x8b5e, size: 1 }),
    linkProgram: () => { sent.shaders++; }, bufferData: () => { sent.shapes++; }, texSubImage2D: () => { sent.textures++; },
  } as Record<string, unknown>, { get: (t, k: string) => {
    if (k in t) return t[k];
    if (/^[A-Z][A-Z0-9_]+$/.test(k)) return (t[k] = 1000 * (names.push(k) - 1));
    return (t[k] = () => ({}));
  } });
  return gl;
}

let clock = 0;
beforeEach(() => {
  clock = 0; Object.assign(sent, { shaders: 0, shapes: 0, textures: 0 });
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => { f(0); return 0; });
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) { return kind === '2d' ? paint : fakeGl(this); } as never;
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

const materials = (scene: THREE.Object3D) => { const all = new Set<THREE.Material>(); scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) for (const x of [m].flat()) all.add(x); }); return [...all]; };

describe('the whole show', () => {
  /** The show mounted and prepared, with how many materials each draw of it showed and how many shaders it built. */
  async function load() {
    const r = new SpinFuRenderer(), profile = testProfile(), sim = createGameSession({ game: module, profile, input: new NullInput(), fake: {} }).sim, draws: Array<{ shown: number; built: number }> = [];
    r.mount(document.body, { profile, insets: NO_INSETS });
    const { renderer, scene, camera } = r as unknown as { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera }, render = renderer.render;
    renderer.render = (s, c) => { const before = sent.shaders; render.call(renderer, s, c); draws.push({ shown: materials(scene).filter((m) => m.visible).length, built: sent.shaders - before }); };
    await r.prepare(sim.snapshot());
    /** What warming one material at a time still finds to send: nothing may be left for the ride. */
    const left = async () => { Object.assign(sent, { shaders: 0, shapes: 0, textures: 0 }); const n = await warmScene(scene, () => render.call(renderer, scene, camera)); return { ...sent, draws: n }; };
    return { r, scene, draws, left };
  }

  it('sends every shader, shape and texture in a fifth of the draws', async () => {
    const { r, scene, draws, left } = await load();
    expect(sent.shaders).toBeGreaterThan(15); expect(sent.shapes).toBeGreaterThan(1000); expect(sent.textures).toBeGreaterThan(8);
    expect(draws.length).toBeLessThan(warmGroups(scene).length / 4);
    const once = await left();
    expect(once.draws).toBeGreaterThan(200); // the baseline: one draw per material
    expect(once).toMatchObject({ shaders: 0, shapes: 0, textures: 0 });
    r.unmount();
  });

  it('builds shaders only in draws of one material', async () => {
    const { r, draws } = await load();
    expect(draws.filter((d) => d.built && d.shown === 1).length).toBeGreaterThan(15);
    expect(draws.filter((d) => d.shown > 1).length).toBeGreaterThan(5);
    // Fails for a new sort of object? `shaderKind` takes it for one it isn't: add what sets it apart.
    expect(draws.filter((d) => d.built && d.shown > 1)).toEqual([]);
    r.unmount();
  });
});

describe('small scenes', () => {
  const geo = new THREE.BoxGeometry(), kindOf = (p: THREE.MeshToonMaterialParameters, set: (m: THREE.Mesh) => void = () => {}) => { const m = new THREE.Mesh(geo, new THREE.MeshToonMaterial(p)); set(m); return shaderKind(m); };
  /** `count` boxes with a material each, drawn by a stand-in that costs `base` ms plus `each` per box and builds `odd`'s shaders unannounced. */
  function boxes(count: number, { base = 0, each = 0, odd = [] as number[] } = {}) {
    const scene = new THREE.Scene(), all = Array.from({ length: count }, (_, i) => new THREE.Mesh(geo, new THREE.MeshToonMaterial({ color: i }))), programs: unknown[] = [], shown: number[][] = [];
    scene.add(...all);
    const gl = { lost: false }, r = { info: { programs }, getContext: () => ({ isContextLost: () => gl.lost }), render: () => {
      const now = all.flatMap((b, i) => (b.material.visible && b.visible ? [i] : [])); shown.push(now); clock += base + each * now.length;
      for (const i of now) if ((i === 0 || odd.includes(i)) && !programs.includes(i)) programs.push(i);
    } } as unknown as THREE.WebGLRenderer;
    return { scene, all, shown, gl, go: (cancelled = () => false) => warm(r, scene, new THREE.PerspectiveCamera(), cancelled), sizes: () => shown.map((s) => s.length) };
  }

  it('tells apart what three.js builds other shaders for, and nothing a shader is told as it runs', () => {
    const plain = kindOf({ color: 'red' }), map = new THREE.Texture();
    for (const same of [kindOf({ color: 'blue', opacity: 0.5, emissive: 'red', emissiveIntensity: 2 }), kindOf({ depthWrite: false })]) expect(same).toBe(plain);
    expect(kindOf({ map })).toBe(kindOf({ map: new THREE.Texture() }));
    const others = [kindOf({ map }), kindOf({ transparent: true }), kindOf({ side: THREE.BackSide }), kindOf({ alphaTest: 0.5 }), kindOf({ vertexColors: true }), kindOf({ fog: false }), kindOf({ gradientMap: map }),
      kindOf({}, (m) => { m.castShadow = true; }), kindOf({}, (m) => { m.material = new THREE.MeshBasicMaterial(); }), kindOf({}, (m) => { (m.material as THREE.Material).onBeforeCompile = (s) => { s.fragmentShader += ' '; }; }),
      kindOf({}, (m) => { m.geometry = new THREE.BufferGeometry().setAttribute('position', geo.attributes.position!); }), shaderKind(new THREE.InstancedMesh(geo, new THREE.MeshToonMaterial(), 1)), shaderKind(new THREE.Line(geo, new THREE.LineBasicMaterial()))];
    expect(new Set([plain, ...others]).size).toBe(others.length + 1);
  });

  it('shows more at a time while that is quick, and fewer on a device where it is not', async () => {
    const quick = boxes(100, { base: 20, each: 0.1 }), slow = boxes(100, { base: 60, each: 5 });
    await quick.go(); await slow.go();
    for (const b of [quick, slow]) expect(new Set(b.shown.flat()).size).toBe(100);
    expect(Math.max(...quick.sizes())).toBe(16); expect(quick.shown.length).toBeLessThan(15);
    expect(Math.max(...slow.sizes())).toBeLessThanOrEqual(8); // 40 ms more than one box, once; then 4 at a time or fewer
    expect(slow.sizes().filter((n) => n > 4).length).toBeLessThan(slow.shown.length / 2);
  });

  it('goes back to one at a time after a shader nobody expected', async () => {
    const b = boxes(60, { odd: [20] });
    await b.go();
    const at = b.shown.findIndex((s) => s.includes(20));
    expect(b.shown[at]!.length).toBeGreaterThan(1); expect(b.shown[at + 1]).toHaveLength(1);
    expect(new Set(b.shown.flat()).size).toBe(60);
  });

  it('opens hidden places for their draw, leaves their lights off, and puts everything back, even when a draw throws', async () => {
    const b = boxes(8), away = new THREE.Group(), lamp = new THREE.PointLight(); let lampSeen = false;
    away.visible = false; away.add(...b.all.slice(4), lamp); b.scene.add(away);
    const state = () => { const out: boolean[] = []; b.scene.traverse((o) => out.push(o.visible, o.frustumCulled)); return [...out, ...materials(b.scene).map((m) => m.visible)]; }, before = state();
    const opened: number[] = [];
    const r = { info: { programs: [] }, getContext: () => ({ isContextLost: () => false }), render: () => { b.scene.traverseVisible((o) => { if (o === lamp) lampSeen = true; const i = b.all.indexOf(o as never); if (i >= 0 && b.all[i]!.material.visible) opened.push(i); }); } };
    await warm(r as never, b.scene, new THREE.PerspectiveCamera(), () => false);
    expect(new Set(opened).size).toBe(8); expect(lampSeen).toBe(false); expect(state()).toEqual(before);
    r.render = () => { throw new Error('lost'); };
    await expect(warm(r as never, b.scene, new THREE.PerspectiveCamera(), () => false)).rejects.toThrow('lost');
    expect(state()).toEqual(before);
  });

  it('starts over when the graphics context comes back, and does not wait for one that is gone for good', async () => {
    const b = boxes(60); let asked = 0, back = 0;
    await b.go(() => { b.gl.lost = b.shown.length >= 5 && ++asked <= 10; if (b.shown.length === 5) back = asked; return false; });
    expect(back).toBeGreaterThan(9); // it waited, then sent everything once more
    expect(new Set(b.shown.slice(5).flat()).size).toBe(60);
    const gone = boxes(60); gone.gl.lost = true;
    await gone.go();
    expect(gone.shown).toHaveLength(0);
  });

  it('stops when the rider leaves', async () => {
    const b = boxes(60);
    await b.go(() => b.shown.length >= 5);
    expect(b.shown).toHaveLength(5);
  });
});
