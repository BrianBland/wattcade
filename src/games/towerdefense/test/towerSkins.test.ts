// A tower built mid-ride wears the metal its kind already has: no painting while the rider pedals.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BAKED_LEVELS } from '../sim/baked';

// a canvas that paints nothing, and counts how many were asked for
let canvases = 0;
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => { canvases++; return { width: 1, height: 1, style: {}, getContext: () => paint }; } });
const { World3D } = await import('../render3d/world');
const { useLevel } = await import('../render3d/env');
const { matPrint, PRINT_SKIP } = await import('../render3d/util');
const { Flamethrower, Mortar, PrismLens } = await import('../render3d/towers');

type Tower = InstanceType<typeof Flamethrower | typeof PrismLens | typeof Mortar>;
interface Entry { t: Tower }
useLevel(Object.values(BAKED_LEVELS)[0]);
const { makeTower, dropTower } = World3D.prototype as unknown as { makeTower(kind: string, pad: number): Entry; dropTower(e: Entry): void };
const camera = new THREE.PerspectiveCamera(), up: Array<() => void> = [];
/** one ride's battlefield */
function ride() {
  const none = { add() {}, delete() {}, adopt: () => [] }, world = { scene: new THREE.Scene(), camera, glows: none, lights: none, shapes: new Map() };
  const drop = (e: Entry) => dropTower.call(world, e);
  return { drop, build: (kind: string, pad: number) => { const e = makeTower.call(world, kind, pad); up.push(() => drop(e)); return e; } };
}
afterEach(() => { for (const drop of up.splice(0)) drop(); });

const materials = (e: Entry) => { const all = new Set<THREE.MeshStandardMaterial>(); e.t.root.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) all.add(m as THREE.MeshStandardMaterial); }); return all; };
const painted = (e: Entry) => [...new Set([...materials(e)].flatMap((m) => m.map?.uuid ?? []))].sort();
const both = (a: Entry, b: Entry) => { const other = materials(b); return [...materials(a)].filter((m) => other.has(m)); };
const look = (m: THREE.Material) => matPrint(m, new Set(PRINT_SKIP), () => null) ?? m.type;
/** put a tower to work at every level: aiming, heating up, charging, firing */
function work({ t }: Entry) {
  const aim = new THREE.Vector3();
  for (let l = 1; l <= 5; l++) {
    t.setLevel(l);
    for (let i = 0; i < 90; i++) {
      const s = l * 10 + i / 60; aim.set(Math.sin(s) * 2, 0.1, Math.cos(s) * 2);
      if (t instanceof Flamethrower) t.update(s, 1 / 60, aim, i < 60, 1.2);
      else if (t instanceof PrismLens) { if (i === 0) t.fire(() => aim, () => {}); t.update(s, 1 / 60, camera); }
      else { if (i % 40 === 0) t.fire(); t.update(s, 1 / 60, aim); }
    }
  }
}

describe.each(['flamer', 'lens', 'mortar'])('a %s built mid-ride', (kind) => {
  it('paints nothing: it wears the metal the first one had painted', () => {
    const r = ride(), before = canvases, first = r.build(kind, 0);
    expect(canvases).toBeGreaterThan(before);
    const ready = canvases, second = r.build(kind, 1), third = r.build(kind, 2);
    expect(canvases).toBe(ready);
    expect(painted(second)).toEqual(painted(first)); expect(painted(third)).toEqual(painted(first));
  });
  it('leaves what it shares alone while it works, and when it is sold', () => {
    const r = ride(), a = r.build(kind, 0), b = r.build(kind, 1), shared = both(a, b), was = shared.map(look);
    expect(shared.filter((m) => m.map).length).toBeGreaterThan(0);
    const freed = vi.fn(); for (const m of shared) { m.addEventListener('dispose', freed); m.map?.addEventListener('dispose', freed); }
    work(b);
    expect(shared.map(look)).toEqual(was);
    r.drop(a);
    expect(freed).not.toHaveBeenCalled();
    const before = canvases, c = r.build(kind, 0);
    expect(canvases).toBe(before); expect(painted(c)).toEqual(painted(b));
  });
  it('keeps its metal to its own ride', () => {
    const a = ride().build(kind, 0), before = canvases, b = ride().build(kind, 0);
    expect(canvases).toBeGreaterThan(before);
    expect(painted(b)).not.toEqual(painted(a));
  });
});
