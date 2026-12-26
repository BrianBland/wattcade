// What a shot throws about is drawn together, built once, and gone when it is over.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

// a canvas that paints nothing: the effects' textures are drawn in code as their module loads
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paint }) });
const { Lobber } = await import('../render3d/lob');

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), camera = new THREE.PerspectiveCamera();
function field() {
  const scene = new THREE.Scene(), lob = new Lobber(scene, () => 0), shapes = new Set<THREE.BufferGeometry>(), freed = new Set<THREE.BufferGeometry>();
  const see = () => { let draws = 0, casts = 0; scene.traverseVisible((o) => { const m = o as THREE.InstancedMesh; if (!m.isMesh || (m.isInstancedMesh && !m.count)) return; draws++; if (m.castShadow) casts++; if (!shapes.has(m.geometry)) { shapes.add(m.geometry); m.geometry.addEventListener('dispose', () => freed.add(m.geometry)); } }); return { draws, casts }; };
  const run = (s: number) => { for (let i = 0; i < s * 120; i++) { lob.step(1 / 120); if (i % 4 === 0) { lob.update(camera, 800); see(); } } lob.update(camera, 800); return see(); };
  return { scene, lob, run, held: () => shapes.size - freed.size };
}

describe('debris', () => {
  it('the chips of many mortar shells are one draw, and lie where they fell', () => {
    const f = field(); for (let i = 0; i < 6; i++) { f.lob.launch('mortar', V(0, 0, 0), V(i, 0, 1), 0.1, () => {}); f.run(0.2); }
    const { draws, casts } = f.run(1); // (6 scorch marks and 108 chips)
    expect(draws).toBeGreaterThan(5); expect(draws).toBeLessThan(10); expect(casts).toBe(1);
    const chips = f.scene.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh, m = new THREE.Matrix4(), p = V(0, 0, 0); expect(chips.count).toBe(108);
    for (let i = 0; i < chips.count; i++) { chips.getMatrixAt(i, m); p.setFromMatrixPosition(m); expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(0.6); expect(p.distanceTo(V(Math.floor(i / 18), p.y, 1))).toBeLessThan(3); }
    f.run(8); expect(chips.count).toBe(0); // (they last eight seconds)
  });
  it('a long fight leaves no shapes behind', () => {
    const f = field(); let after = 0;
    for (let i = 0; i < 90; i++) { f.lob.launch(i % 3 ? 'mortar' : 'fire', V(0, 0, 0), V(i % 7, 0, 1), 0.1, () => {}); f.run(0.15); if (i === 59) after = f.held(); }
    expect(after).toBeGreaterThan(5); expect(f.held()).toBeLessThanOrEqual(after + 5);
  });
  it('a fireball that lands builds no new shapes', () => {
    const f = field(); f.lob.launch('fire', V(0, 0, 0), V(1, 0, 1), 0.1, () => {}); f.run(0.2);
    const spy = vi.spyOn(THREE.BufferGeometry.prototype, 'computeVertexNormals');
    f.lob.launch('fire', V(0, 0, 0), V(2, 0, 1), 0.1, () => {}); const bomb = spy.mock.calls.length; f.run(0.2);
    expect(bomb).toBeGreaterThan(0); expect(spy.mock.calls.length).toBe(bomb); spy.mockRestore();
    expect(f.run(0.1).draws).toBeGreaterThan(20);
  });
});
