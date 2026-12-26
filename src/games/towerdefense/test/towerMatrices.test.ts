// A tower's world matrices are worked out only where something moved, and come out as three's own walk has them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BAKED_LEVELS } from '../sim/baked';

// a canvas that paints nothing: the towers' textures are drawn in code as their modules load
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paint }) });
const { World3D } = await import('../render3d/world');
const { useLevel } = await import('../render3d/env');
const { TeslaTower } = await import('../render3d/tesla');
const { Flamethrower, Mortar, PrismLens } = await import('../render3d/towers');

const KINDS = ['tesla', 'flamer', 'lens', 'mortar'] as const;
type Kind = (typeof KINDS)[number];
type Tower = InstanceType<typeof TeslaTower | typeof Flamethrower | typeof PrismLens | typeof Mortar>;
interface Entry { t: Tower }
useLevel(Object.values(BAKED_LEVELS)[0]);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), none = { add() {}, delete() {}, adopt: () => [] }, world = { scene, camera, glows: none, lights: none, shapes: new Map() };
const { makeTower, dropTower } = World3D.prototype as unknown as { makeTower(kind: string, pad: number): Entry; dropTower(e: Entry): void };
const up: Entry[] = [];
const make = (kind: Kind, pad = 0) => { const e = makeTower.call(world, kind, pad); up.push(e); return e; };
const drop = (e: Entry) => { up.splice(up.indexOf(e), 1); dropTower.call(world, e); };
afterEach(() => { for (const e of [...up]) drop(e); });

const aim = new THREE.Vector3();
function run(e: Entry, from: number, steps: number) {
  const t = e.t, at = t.root.position;
  for (let i = 0; i < steps; i++) {
    const tt = from + i / 60; aim.set(at.x + Math.sin(tt) * 2, 0.1, at.z + Math.cos(tt) * 2);
    if (t instanceof TeslaTower) t.update(tt, () => 0.4, true);
    else if (t instanceof Flamethrower) t.update(tt, 1 / 60, aim, true, 1.2);
    else if (t instanceof PrismLens) { if (i % 60 === 0) t.fire(() => aim, () => {}); t.update(tt, 1 / 60, camera); }
    else { if (i % 60 === 0) t.fire(); t.update(tt, 1 / 60, aim); }
  }
}

/** how many matrix products a frame's walk over the scene takes */
function products() {
  const spy = vi.spyOn(THREE.Matrix4.prototype, 'multiplyMatrices'); scene.updateMatrixWorld();
  const n = spy.mock.calls.length; spy.mockRestore(); return n;
}

describe('settled towers', () => {
  it.each(KINDS)('a %s at rest costs next to nothing, and a busy one only its moving parts', (kind) => {
    const e = make(kind); e.t.setLevel(5); run(e, 0, 30); scene.updateMatrixWorld();
    expect(products()).toBeLessThan(20);
    let all = 0; e.t.root.traverse(() => { all++; }); run(e, 1, 9); const busy = products();
    expect(all).toBeGreaterThan(400); expect(busy).toBeGreaterThan(1); expect(busy).toBeLessThan(all / 2);
    // a spare, hidden until it is built, is not walked at all (a Prism has a beam of its own in the scene); taken, it is whole where it lands
    e.t.root.visible = false; run(e, 2, 9); expect(products()).toBeLessThan(20);
    e.t.root.visible = true; e.t.root.position.x += 3; expect(products()).toBeGreaterThan(all / 2);
  });
  it.each(KINDS)('the parts of a %s are placed as three would place them, running, upgraded and dropping in', (kind) => {
    const e = make(kind); let moves = 0; const was = new Map<THREE.Object3D, string>();
    for (const l of [1, 3, 5, 4]) {
      e.t.setLevel(l);
      for (let i = 0; i < 12; i++) {
        run(e, l * 10 + i / 6, 10); if (i === 6) e.t.root.position.y += 0.3;
        scene.updateMatrixWorld();
        const mine = new Map<THREE.Object3D, string>(); e.t.root.traverseVisible((o) => { mine.set(o, o.matrixWorld.elements.join()); });
        THREE.Object3D.prototype.updateMatrixWorld.call(e.t.root, true);
        for (const [o, m] of mine) { expect(o.matrixWorld.elements.join()).toBe(m); if (was.has(o) && was.get(o) !== m) moves++; was.set(o, m); }
      }
    }
    expect(moves).toBeGreaterThan(100);
  });
});
