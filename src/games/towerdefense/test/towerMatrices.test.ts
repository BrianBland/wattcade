// Joined tower parts are out of the tree, so three has little left to place every frame; what is in it, it places as always.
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

describe('what a standing tower costs three to place', () => {
  // (the parts that were joined, hundreds of them, are no longer placed: with them it took 482, 574, 455 and 642)
  it.each([['tesla', 150], ['flamer', 135], ['lens', 230], ['mortar', 160]] as Array<[Kind, number]>)('a level-5 %s takes at most %i matrix products a frame', (kind, most) => {
    const before = products(), e = make(kind); e.t.setLevel(5); run(e, 0, 30);
    expect(products() - before).toBeGreaterThan(50); expect(products() - before).toBeLessThanOrEqual(most);
  });
  it.each(KINDS)('a part added to a standing %s, wherever it hangs, is shown and follows it', (kind) => {
    const e = make(kind); e.t.setLevel(5); run(e, 0, 5); let n = 0; const shown: THREE.Object3D[] = []; e.t.root.traverseVisible((o) => { shown.push(o); });
    for (const on of shown) {
      const part = new THREE.Mesh(); part.position.set(0.1, 0.2, 0.3); on.add(part); e.t.root.position.x += 0.5; scene.updateMatrixWorld();
      const at = part.position.clone(); for (let o: THREE.Object3D | null = on; o; o = o.parent) at.applyMatrix4(o.matrix.compose(o.position, o.quaternion, o.scale));
      expect(new THREE.Vector3().setFromMatrixPosition(part.matrixWorld).distanceTo(at)).toBeLessThan(1e-5);
      let seen = false; e.t.root.traverseVisible((o) => { if (o === part) seen = true; }); expect(seen).toBe(true); part.removeFromParent(); n++;
    }
    expect(n).toBeGreaterThan(50);
  });
});
