// Upgraded towers are cheap to draw: the still parts of all their levels are joined, and nothing is lost by it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BAKED_LEVELS } from '../sim/baked';

// a canvas that paints nothing: the towers' textures are drawn in code as their modules load
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paint }) });
const { World3D } = await import('../render3d/world');
const { SHADOW_ONLY, hookShadowOnly } = await import('../render3d/shadow');
const env = await import('../render3d/env'), { useLevel } = env;
const { matPrint, PRINT_SKIP } = await import('../render3d/util');
const { TeslaTower } = await import('../render3d/tesla');
const { Flamethrower, Mortar, PrismLens } = await import('../render3d/towers');

const KINDS = ['tesla', 'flamer', 'lens', 'mortar'] as const, LEVELS = [1, 2, 3, 4, 5];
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

/** what the camera and the shadow map are given of a tower as it stands */
function drawn(t: Tower) {
  const main: THREE.Mesh[] = [], shadow: THREE.Mesh[] = [], stand = [...SHADOW_ONLY].filter((o) => o.userData.on);
  for (const o of stand) o.visible = true;
  t.root.traverseVisible((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; if (!SHADOW_ONLY.has(m)) main.push(m); if (m.castShadow) shadow.push(m); });
  for (const o of stand) o.visible = false;
  return { main, shadow };
}
/** the triangles of some meshes, summed up where they stand in the world: how many, and where they are on average */
function shape(ms: THREE.Mesh[]) {
  let n = 0; const sum = new THREE.Vector3(), p = new THREE.Vector3(), at = new THREE.Matrix4();
  for (const m of ms) {
    const g = m.geometry, a = g.attributes.position, end = Math.min(g.drawRange.start + g.drawRange.count, g.index?.count ?? a.count), im = m as THREE.InstancedMesh;
    for (let k = 0; k < (im.isInstancedMesh ? im.count : 1); k++) {
      at.copy(m.matrixWorld); if (im.isInstancedMesh) { const one = new THREE.Matrix4(); im.getMatrixAt(k, one); at.multiply(one); }
      for (let i = g.drawRange.start; i < end; i++) { sum.add(p.fromBufferAttribute(a, g.index ? g.index.getX(i) : i).applyMatrix4(at)); n++; }
    }
  }
  return { n, mean: sum.divideScalar(Math.max(1, n)) };
}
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

describe('joined towers', () => {
  // (as loose parts a level-5 tower took 54/47/107/63 draws and 41/34/21/53 more into the shadow map)
  it.each([['tesla', 27, 3], ['flamer', 42, 8], ['lens', 92, 4], ['mortar', 58, 8]] as Array<[Kind, number, number]>)('a level-5 %s takes at most %i draws and %i into the shadow map', (kind, most, casts) => {
    const e = make(kind); e.t.setLevel(5);
    const d = drawn(e.t);
    expect(d.main.length).toBeGreaterThan(10); expect(d.shadow.length).toBeGreaterThan(0);
    expect(d.main.length).toBeLessThanOrEqual(most); expect(d.shadow.length).toBeLessThanOrEqual(casts);
  });
  it.each(KINDS)('a %s still shows and casts every part it is built of, at every level', (kind) => {
    const e = make(kind), at = e.t.root.position.clone();
    const raw: Tower = kind === 'tesla' ? new TeslaTower(scene, at) : kind === 'flamer' ? new Flamethrower(scene, at) : kind === 'lens' ? new PrismLens(scene, at) : new Mortar(scene, at);
    if (raw instanceof PrismLens) { raw.staticReflections(); raw.solidGlass(); }
    raw.root.scale.copy(e.t.root.scale);
    for (const t of [raw, e.t]) for (const l of LEVELS) { t.setLevel(l); run({ t }, l, 12); } // (lightning keeps its last strike as an afterimage)
    const seen = new Set<number>();
    for (const l of [...LEVELS, 2, 4, 1]) {
      for (const t of [raw, e.t]) { t.setLevel(l); run({ t }, 3, 4); t.root.updateMatrixWorld(true); }
      const a = drawn(raw), b = drawn(e.t);
      for (const k of ['main', 'shadow'] as const) { const p = shape(a[k]), q = shape(b[k]); expect(q.n, `${k} at level ${l}`).toBe(p.n); expect(q.mean.distanceTo(p.mean)).toBeLessThan(1e-4); }
      seen.add(shape(b.main).n);
    }
    expect(seen.size).toBe(5); // (each level does show something else)
    scene.remove(raw.root);
  });
  it('towers of a kind draw from the same buffers, freed with the last of them', () => {
    const [a, b] = [make('mortar', 0), make('mortar', 3)]; a.t.setLevel(5); b.t.setLevel(5);
    const of = (e: Entry) => new Set(drawn(e.t).main.map((m) => m.geometry.attributes.position)), [ga, gb] = [of(a), of(b)], both = [...ga].filter((x) => gb.has(x));
    expect(both.length).toBeGreaterThan(3);
    const freed = new Set<unknown>(); for (const m of drawn(b.t).main) m.geometry.addEventListener('dispose', () => freed.add(m.geometry.attributes.position));
    drop(a); expect(both.some((x) => freed.has(x))).toBe(false); expect(drawn(b.t).main.length).toBeGreaterThan(10);
    drop(b); expect(both.every((x) => freed.has(x))).toBe(true); expect(SHADOW_ONLY.size).toBe(0);
    // and the next one is whole again
    const c = make('mortar', 1); c.t.setLevel(5); expect(drawn(c.t).main.length).toBeGreaterThan(10); expect(drawn(c.t).shadow.length).toBeGreaterThan(0);
  });
  it('two worlds share no buffers: one goes, the other stays whole', () => {
    // (Restart and a live update build the new world while the old one still stands)
    const other = { ...world, scene: new THREE.Scene(), shapes: new Map() }, a = make('lens'), b = makeTower.call(other, 'lens', 0); a.t.setLevel(5); b.t.setLevel(5);
    const of = (e: Entry) => new Set(drawn(e.t).main.map((m) => m.geometry)), mine = of(a), theirs = of(b), freed = new Set<unknown>();
    expect(mine.size).toBeGreaterThan(10); expect(theirs.size).toBe(mine.size); expect([...mine].filter((g) => theirs.has(g))).toEqual([]);
    for (const g of [...mine, ...theirs]) g.addEventListener('dispose', () => freed.add(g));
    dropTower.call(other, b); expect([...theirs].every((g) => freed.has(g))).toBe(true); expect([...mine].some((g) => freed.has(g))).toBe(false); expect(other.shapes.size).toBe(0);
  });
  it.each(KINDS)('every %s is built alike, wherever it stands: they can draw from the same buffers', (kind) => {
    const print = () => {
      const e = { tesla: TeslaTower, flamer: Flamethrower, lens: PrismLens, mortar: Mortar }[kind], at = env.PADS[seen.length % env.PADS.length].clone(), t = new e(scene, at), out: string[] = []; if (t instanceof PrismLens) { t.staticReflections(); t.solidGlass(); }
      t.root.position.set(0, 0, 0); t.root.traverse((o) => {
        const m = o as THREE.InstancedMesh, g = m.geometry; let h = 0; o.updateMatrix();
        for (const a of g ? [...Object.values(g.attributes), ...(g.index ? [g.index] : []), ...(m.isInstancedMesh ? [m.instanceMatrix] : [])] : []) for (const x of (a as THREE.BufferAttribute).array) h = (h * 31 + Math.round(x * 1e4)) | 0;
        const mats = g ? [m.material].flat().map((x) => matPrint(x as THREE.Material, new Set([...PRINT_SKIP, 'envMap'])) ?? 'own') : [];
        out.push([o.type, o.visible, o.castShadow, o.matrix.elements.map((x) => x.toFixed(5)).join(), h, ...mats].join('|'));
      });
      scene.remove(t.root); seen.push(out); return out;
    };
    const seen: string[][] = [], first = print(); expect(first.length).toBeGreaterThan(200);
    for (const l of Object.values(BAKED_LEVELS).slice(1, 4)) { useLevel(l); expect(print()).toEqual(first); }
    useLevel(Object.values(BAKED_LEVELS)[0]);
  });
  it('towers still cast after the graphics context was lost and came back', () => {
    make('mortar'); const stand = [...SHADOW_ONLY].filter((o) => o.userData.on), cast: number[] = [];
    const map = () => ({ enabled: true, autoUpdate: true, needsUpdate: false, render: () => { cast.push(stand.filter((o) => o.visible).length); } });
    const renderer = { domElement: new EventTarget(), shadowMap: map() }; hookShadowOnly(renderer as unknown as THREE.WebGLRenderer); renderer.shadowMap.render();
    renderer.shadowMap = map(); renderer.domElement.dispatchEvent(new Event('webglcontextrestored')); renderer.shadowMap.render(); // (three makes a new one)
    expect(stand.length).toBeGreaterThan(0); expect(cast).toEqual([stand.length, stand.length]); expect(stand.some((o) => o.visible)).toBe(false);
  });
});
