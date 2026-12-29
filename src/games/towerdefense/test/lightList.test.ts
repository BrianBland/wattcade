// Prism beams light the battlefield without changing what its shaders are made of (render3d/lightList.ts): when a beam
// did, three compiled every lit shader again in the middle of the ride. The real World3D draws here, on a stand-in for
// WebGL that accepts everything and notes the shaders made and the lights they are told of.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { LIST_VEC4S, LightList, MAX_LIGHTS, litByList } from '../render3d/lightList';
import { STYLE_FIT } from '../sim/generator';

const LIST = 'lightList';
/** a WebGL2 context that only answers; `sent` = the last list of lights given to a shader, `linked` = programs made */
function standIn() {
  const log = { sent: new Float32Array(), linked: 0 }, ids = new Map<string, number>(), text = new Map<object, string>();
  const id = (k: string) => ids.get(k) ?? (ids.set(k, ids.size + 1), ids.size);
  type Program = { lit?: boolean };
  const calls: Record<string, (...a: never[]) => unknown> = {
    getExtension: (name: string) => /multisampled/.test(name) ? null : {}, getContextAttributes: () => ({}), isContextLost: () => false, checkFramebufferStatus: () => id('FRAMEBUFFER_COMPLETE'), getError: () => 0,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }), getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getParameter: (p: number) => p === id('VERSION') ? 'WebGL 2.0' : p === id('SCISSOR_BOX') || p === id('VIEWPORT') ? [0, 0, 8, 8] : 4096,
    shaderSource: (s: object, t: string) => { text.set(s, t); }, attachShader: (p: Program, s: object) => { p.lit ||= text.get(s)!.includes(`uniform vec4 ${LIST}`); }, linkProgram: () => { log.linked++; },
    getProgramParameter: (p: Program, what: number) => what === id('ACTIVE_UNIFORMS') ? Number(!!p.lit) : what === id('ACTIVE_ATTRIBUTES') ? 0 : true,
    getActiveUniform: () => ({ name: `${LIST}[0]`, size: LIST_VEC4S, type: 0x8b52 }), getUniformLocation: () => ({}), uniform4fv: (_: unknown, v: Float32Array) => { log.sent = v.slice(); },
  };
  const gl = new Proxy({}, { get: (_, k) => typeof k !== 'string' ? undefined : /^[A-Z][A-Z0-9_]*$/.test(k) ? id(k) : calls[k] ?? (k.startsWith('create') ? () => ({}) : () => undefined) });
  const paint = new Proxy({}, { get: (_, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
  return { log, canvas: () => ({ width: 8, height: 8, style: {}, addEventListener() {}, removeEventListener() {}, remove() {}, getContext: (k: string) => k === '2d' ? paint : gl }) };
}
interface Prism { fireNow(at: () => THREE.Vector3): void; update(t: number, dt: number, camera: THREE.Camera): void }
interface Inside { scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer; composer: { render(): void }; towers: Map<number, { t: Prism }>; makeTower(kind: string, pad: number): { t: Prism }; resetRun(): void }

describe('the light of Prism beams', () => {
  const { log, canvas } = standIn();
  let world: Inside, pads = 0;
  const strike = (i: number) => new THREE.Vector3(i * 0.3 - 2, 0.1, 1);
  const draw = () => { world.scene.updateMatrixWorld(true); world.composer.render(); };
  /** draw a frame in which the first `n` Prisms burn */
  const burn = (n: number) => {
    let i = 0;
    for (const { t } of world.towers.values()) { const k = i++; if (k < n) t.fireNow(() => strike(k)); t.update(9, k < n ? 0.2 : 2, world.camera); }
    draw();
  };
  /** where the shaders were told lights are, in the world */
  const told = () => { const at: THREE.Vector3[] = []; for (let i = 0; log.sent[i + 3] > 0; i += 8) at.push(new THREE.Vector3().fromArray(log.sent, i).applyMatrix4(world.camera.matrixWorld)); return at; };
  beforeAll(async () => {
    vi.stubGlobal('document', { createElement: canvas });
    const [{ World3D }, env, { BAKED_LEVELS }] = await Promise.all([import('../render3d/world'), import('../render3d/env'), import('../sim/baked')]);
    env.useLevel(Object.values(BAKED_LEVELS).reduce((a, b) => (b.pads.length > a.pads.length ? b : a)));
    world = new World3D() as unknown as Inside; pads = env.PADS.length;
    world.camera.position.set(3, 9, 7); world.camera.lookAt(0, 0, 0); world.camera.updateMatrixWorld(true);
    world.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial())); // the ground
    for (let i = 0; i < pads; i++) world.towers.set(i, world.makeTower('lens', i));
    burn(1); burn(0); // (the loading screen draws one beam, so its own glow is ready)
  }, 60000);
  afterAll(() => vi.unstubAllGlobals());

  it('needs no new shader, however many burn', () => {
    const made = () => world.renderer.info.programs!.map((p) => p.cacheKey).sort(), before = made(), linked = log.linked;
    expect(pads).toBeGreaterThanOrEqual(14); expect(before.length).toBeGreaterThan(10);
    for (let n = 1; n <= pads; n++) burn(n);
    burn(0); burn(pads);
    expect(log.linked - linked).toBe(0); expect(made()).toEqual(before);
  });

  it('tells the shaders where every beam strikes, and forgets the beams of Prisms that are gone', () => {
    burn(0); const others = told().length;
    burn(pads); const lit = told();
    expect(lit.length).toBe(others + pads);
    for (let i = 0; i < pads; i++) expect(Math.min(...lit.map((l) => l.distanceTo(strike(i))))).toBeLessThan(0.5);
    world.resetRun(); draw();
    expect(told().length).toBe(others);
  });

  it('still draws when the camera is nowhere for a frame', () => {
    world.towers.set(0, world.makeTower('lens', 0)); burn(1); expect(told().length).toBe(1);
    const inverse = world.camera.matrixWorldInverse, was = inverse.clone(); world.camera.matrixWorldAutoUpdate = false;
    inverse.elements[12] = NaN; draw(); expect(log.sent[3]).toBe(0);
    inverse.copy(was); draw(); expect(told().length).toBe(1);
  });
});

describe('the list of lights', () => {
  it('has room for a beam on every pad a level can have', () => {
    expect(MAX_LIGHTS).toBeGreaterThanOrEqual(Math.max(...Object.values(STYLE_FIT).map((f) => f.pads[1])) + 3);
  });
  it('always ends, also with more lights than it holds', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), list = new LightList({ render() {}, compile() {} } as unknown as THREE.WebGLRenderer, scene), { slots } = list as unknown as { slots: Float32Array };
    list.add(...Array.from({ length: MAX_LIGHTS + 5 }, () => new THREE.PointLight(0xffffff, 1, 2)));
    scene.onBeforeRender(null!, scene, camera, null!, null!, null!);
    expect(slots.filter((_, i) => i % 8 === 3).reduce((n, reach) => n + Number(reach > 0), 0)).toBe(MAX_LIGHTS);
    expect([...slots.slice(-4)]).toEqual([0, 0, 0, 0]);
  });
  it('lets go of the battlefield when the ride is over, though the renderer lives on', async () => {
    // (materials every ride shares keep each renderer they were drawn with, so what a renderer holds stays for good)
    setFlagsFromString('--expose-gc'); const collect = runInNewContext('gc') as () => void;
    const renderer = { render() {}, compile() {} } as unknown as THREE.WebGLRenderer;
    const ride = () => { const scene = new THREE.Scene(); new LightList(renderer, scene).add(new THREE.PointLight()); return new WeakRef(scene); };
    const over = ride();
    await new Promise((r) => setTimeout(r)); collect();
    expect(over.deref()).toBeUndefined(); renderer.render(null!, null!);
  });
  it('is read by the lit shader of this version of three, and only while the battlefield is drawn', () => {
    const text = litByList(THREE.ShaderLib.physical, new Float32Array(LIST_VEC4S * 4)).fragmentShader;
    expect(text.split('RE_Direct( directLight').length).toBe(2);
    expect(THREE.ShaderLib.physical.fragmentShader).not.toContain(LIST);
  });
});
