// The glow sprites of a whole field are drawn in a handful of draws, from the numbers three would draw each with.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BAKED_LEVELS } from '../sim/baked';

// a canvas that paints nothing: the towers' textures are drawn in code as their modules load
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paint }) });
const { World3D } = await import('../render3d/world');
const { Glows } = await import('../render3d/glow');
const { useLevel } = await import('../render3d/env');
const { TeslaTower } = await import('../render3d/tesla');
const { PrismLens } = await import('../render3d/towers');

useLevel(Object.values(BAKED_LEVELS)[0]);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1.4, 0.1, 100); camera.position.set(3, 9, 12); camera.lookAt(0, 0, 0);
const glows = new Glows(scene), none = { add() {}, delete() {} }, world = { scene, camera, glows, lights: none, shapes: new Map() };
const { makeTower } = World3D.prototype as unknown as { makeTower(kind: string, pad: number): { t: InstanceType<typeof TeslaTower | typeof PrismLens>; glows: THREE.Sprite[] } };
const field = [makeTower.call(world, 'tesla', 0), makeTower.call(world, 'lens', 1), makeTower.call(world, 'tesla', 2), makeTower.call(world, 'lens', 3)];
const frame = (t: number) => {
  for (const { t: tw } of field) { if (tw instanceof TeslaTower) tw.update(t, () => 0.4, true); else { if (!tw.busy) tw.fire(() => new THREE.Vector3(1, 0, 1), () => {}); tw.update(t, 1 / 60, camera); } }
  scene.updateMatrixWorld(); glows.sync(field.map((e) => e.glows), camera);
};
const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
const pools = () => { const a: THREE.Mesh[] = []; scene.traverse((o) => { if (o.name === 'glows' && o.visible) a.push(o as THREE.Mesh); }); return a; };

describe('glow sprites', () => {
  it('a field of level-5 towers draws its sprites in at most six draws', () => {
    for (const e of field) e.t.setLevel(5);
    for (let i = 0; i < 40; i++) frame(i / 60);
    let loose = 0, lit = 0; scene.traverse((o) => { const s = o as THREE.Sprite; if (!s.isSprite || !shown(s)) return; lit++; if (s.layers.test(camera.layers)) loose++; });
    expect(lit).toBeGreaterThan(100); expect(loose).toBe(0);
    expect(pools().length).toBeGreaterThan(3); expect(pools().length).toBeLessThanOrEqual(6);
  });
  it('each lit sprite is drawn once, where it is, in its size, turn and colour, at its place in the order', () => {
    const mv = new THREE.Matrix4(), key = (order: number, map: unknown, v: number[]) => `${order}|${(map as THREE.Texture).uuid}|${v.map((x) => Math.fround(x).toPrecision(6)).join()}`;
    for (const l of [1, 3, 5]) {
      for (const e of field) e.t.setLevel(l);
      for (let i = 0; i < 25; i++) frame(l * 10 + i / 60);
      const want: string[] = [], got: string[] = [];
      for (const s of field.flatMap((e) => e.glows)) {
        if (!shown(s) || !s.scale.x || !s.material.opacity) continue;
        const m = s.matrixWorld.elements, c = s.material.color; mv.multiplyMatrices(camera.matrixWorldInverse, s.matrixWorld);
        want.push(key(s.renderOrder, s.material.map, [mv.elements[12], mv.elements[13], mv.elements[14], m[0], m[1], m[2], m[4], m[5], m[6], c.r, c.g, c.b, s.material.opacity, s.material.rotation]));
      }
      for (const p of pools()) {
        const g = p.geometry as THREE.InstancedBufferGeometry, at = ['at', 'ax', 'ay', 'tint', 'turn'].map((k) => g.attributes[k] as THREE.InterleavedBufferAttribute);
        for (let i = 0; i < g.instanceCount; i++) got.push(key(p.renderOrder, (p.material as THREE.ShaderMaterial).uniforms.map.value, at.flatMap((a) => Array.from({ length: a.itemSize }, (_, k) => a.getComponent(i, k)))));
      }
      expect(want.length).toBeGreaterThan(80); expect(got.sort()).toEqual(want.sort());
    }
  });
  it('a sprite of another kind is left to three', () => {
    const map = field[0].glows[0].material.map, make = (o: Partial<THREE.SpriteMaterialParameters>) => new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, ...o }));
    const root = new THREE.Group(), like = make({}), off = make({}); off.center.set(0.5, 0);
    root.add(like, off, make({ depthTest: false }), make({ alphaMap: map }), make({ alphaTest: 0.1 }), make({ sizeAttenuation: false }), make({ blending: THREE.NormalBlending }), make({ toneMapped: false }));
    expect(glows.adopt(root)).toEqual([like]); expect(root.children.filter((o) => o.layers.test(camera.layers))).toHaveLength(7);
  });
  it('the rays of a Prism at rest, which light nothing, are not drawn', () => {
    const e = makeTower.call(world, 'lens', 5), t = e.t as InstanceType<typeof PrismLens>; t.setLevel(5);
    const unlit = () => { let dark = 0, lit = 0; t.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (!(o as THREE.Mesh).isMesh || o.renderOrder !== 8 || !shown(o)) return; if (m!.opacity > 0) lit++; else dark++; }); return { dark, lit }; };
    for (let i = 0; i < 10; i++) t.update(i / 60, 1 / 60, camera);
    expect(unlit()).toEqual({ dark: 0, lit: 0 });
    t.fire(() => new THREE.Vector3(1, 0, 1), () => {}); for (let i = 10; i < 60; i++) t.update(i / 60, 1 / 60, camera);
    expect(unlit().lit).toBeGreaterThan(40);
  });
});
