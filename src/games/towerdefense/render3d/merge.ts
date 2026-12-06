// Draw-call reduction for code-built models: after a model is built, run it through its motions (`exercise`) and
// watch which objects ever change transform, visibility, geometry or material. Every mesh that never moves relative
// to its nearest moving ancestor (the "anchor": a turret head, a level group, the root) is baked into one merged
// mesh per anchor and material. The originals stay in the tree, hidden, so code that reads their world positions
// keeps working. Phones pay per draw call (and again for each shadow and transmission pass), so a 250-mesh tower
// built from rivets, bolts and plates collapses to a few dozen draws with identical pixels.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Sig = string;
const sig = (o: THREE.Object3D): Sig => {
  o.updateMatrix();
  const m = o as THREE.Mesh, e = o.matrix.elements;
  let s = (o.visible ? 'v' : 'h') + e.map((x) => x.toFixed(5)).join(',');
  if (m.isMesh) {
    const g = m.geometry, a = g.attributes.position as THREE.BufferAttribute;
    const im = m as THREE.InstancedMesh; if (im.isInstancedMesh) s += '|i' + im.count + ':' + im.instanceMatrix.version + ':' + (im.instanceColor ? im.instanceColor.version : '-');
    s += '|' + g.uuid + ':' + (a ? a.version + ':' + a.count : '') + ':' + (g.index ? g.index.version : '') + ':' + g.drawRange.start + ':' + g.drawRange.count + '|' + (Array.isArray(m.material) ? 'arr' : m.material.uuid);
  }
  return s;
};

/** a material's look as a string: two materials built separately with the same settings and textures print the same,
 *  so their meshes can share one draw. Shader materials and patched shaders stay unique */
const SKIP = new Set(['uuid', 'id', 'name', 'version', 'userData', '_listeners', 'needsUpdate']);
function matPrint(m: THREE.Material): string {
  const sm = m as THREE.ShaderMaterial;
  if (sm.isShaderMaterial || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return m.uuid;
  const r = m as unknown as Record<string, unknown>, out: string[] = [m.type];
  for (const k of Object.keys(r).sort()) {
    if (SKIP.has(k) || k.startsWith('_')) continue;
    const v = r[k];
    if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') out.push(k + '=' + v);
    else if ((v as THREE.Color).isColor) out.push(k + '=' + (v as THREE.Color).getHexString());
    else if ((v as THREE.Texture).isTexture) out.push(k + '=' + (v as THREE.Texture).uuid);
    else if ((v as THREE.Vector2).isVector2) out.push(k + '=' + (v as THREE.Vector2).x + ',' + (v as THREE.Vector2).y);
    else if ((v as THREE.Euler).isEuler) out.push(k + '=' + (v as THREE.Euler).toArray().join(','));
    else return m.uuid; // anything else (arrays, plain objects): don't guess
  }
  return out.join(';');
}

/** objects whose state changed at any point while `exercise` ran (it calls `check` between steps), and the materials
 *  whose settings changed (they animate, so each keeps its own draws) */
function watch(roots: THREE.Object3D[], exercise: (check: () => void) => void): { moved: Set<THREE.Object3D>; live: Set<THREE.Material> } {
  const base = new Map<THREE.Object3D, Sig>(), moved = new Set<THREE.Object3D>(), mats = new Map<THREE.Material, string>(), live = new Set<THREE.Material>();
  const matsOf = (o: THREE.Object3D) => { const m = (o as THREE.Mesh).material; return !m ? [] : Array.isArray(m) ? m : [m]; };
  for (const root of roots) root.traverse((o) => { base.set(o, sig(o)); for (const m of matsOf(o)) mats.set(m, matPrint(m)); });
  const check = () => {
    const done = new Set<THREE.Material>(live); // a shared material is printed once per check, a live one never again
    for (const root of roots) root.traverse((o) => {
      if (!moved.has(o)) { const b = base.get(o); if (b === undefined || b !== sig(o)) moved.add(o); }
      for (const m of matsOf(o)) { if (done.has(m)) continue; done.add(m); const p = mats.get(m); if (p === undefined || p !== matPrint(m)) live.add(m); }
    });
  };
  exercise(check); check();
  return { moved, live };
}

const KEEP = ['position', 'normal', 'uv'];
function prep(m: THREE.Mesh, toAnchor: THREE.Matrix4): THREE.BufferGeometry | null {
  const im = m as THREE.InstancedMesh;
  if (!im.isInstancedMesh) return prepOne(m.geometry, toAnchor);
  // a still instanced mesh (a ring of rivets): every instance baked in where it sits
  const parts: THREE.BufferGeometry[] = [], one = new THREE.Matrix4(), xf = new THREE.Matrix4();
  for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, one); const g = prepOne(m.geometry, xf.multiplyMatrices(toAnchor, one)); if (!g) { parts.forEach((x) => x.dispose()); return null; } parts.push(g); }
  const out = parts.length ? mergeGeometries(parts, false) : null; parts.forEach((x) => x.dispose()); return out;
}
function prepOne(src: THREE.BufferGeometry, toAnchor: THREE.Matrix4): THREE.BufferGeometry | null {
  if (src.morphAttributes && Object.keys(src.morphAttributes).length) return null;
  const g = new THREE.BufferGeometry();
  const n = src.attributes.position.count;
  for (const k of KEEP) {
    const a = src.attributes[k] as THREE.BufferAttribute | undefined;
    if (a) g.setAttribute(k, a.clone());
    else if (k === 'uv') g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (!g.attributes.normal) { g.setIndex(src.index ? src.index.clone() : null); g.computeVertexNormals(); }
  const idx = src.index ? Array.from(src.index.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i);
  g.setIndex(idx);
  g.applyMatrix4(toAnchor);
  // a mirrored transform flips the winding; swap it back so faces stay front-facing
  if (toAnchor.determinant() < 0) { const ia = g.index!.array as Uint32Array | Uint16Array; for (let i = 0; i < ia.length; i += 3) { const t = ia[i + 1]; ia[i + 1] = ia[i + 2]; ia[i + 2] = t; } }
  return g;
}

export interface MergeStats { before: number; after: number; reasons: Record<string, number> }

/** bake every static mesh under `root` into one mesh per (anchor, material, shadow flags); see the file comment */
export function mergeStatic(root: THREE.Object3D, exercise: (check: () => void) => void = () => {}, skip?: (o: THREE.Object3D) => boolean, freeze = false): MergeStats {
  return mergeStaticAll([root], exercise, skip, freeze);
}
/** stop recomputing what the exercise showed never moves: a still object keeps its local matrix (no recompose), and a
 *  subtree with nothing moving in it is marked `userData.frozen` (an updateMatrixWorld override can skip it unless
 *  an ancestor moved: three's own matrixWorldAutoUpdate would skip it even then). Only for models whose
 *  every motion is in the exercise (towers; not aliens, whose gibs move parts the exercise never did) */
function freezeStill(root: THREE.Object3D, moved: Set<THREE.Object3D>) {
  root.updateMatrixWorld(true);
  // an object that manages its own matrix may rely on its ancestors recomposing (which forces its world update), so
  // its ancestors keep recomposing and its subtree is never marked frozen
  const still = (o: THREE.Object3D): { all: boolean; manual: boolean } => {
    let all = !moved.has(o), manual = !o.matrixAutoUpdate;
    for (const c of o.children) { const r = still(c); if (!r.all) all = false; if (r.manual) manual = true; }
    if (manual) all = false;
    if (!moved.has(o) && !manual) { o.updateMatrix(); o.matrixAutoUpdate = false; }
    if (all && o !== root) o.userData.frozen = true;
    return { all, manual };
  };
  still(root);
}
/** the same for a model made of several top-level objects that move together (an alien's segments, legs and parts):
 *  one exercise for all of them, each merged under its own root */
export function mergeStaticAll(roots: THREE.Object3D[], exercise: (check: () => void) => void = () => {}, skip?: (o: THREE.Object3D) => boolean, freeze = false): MergeStats {
  const { moved, live } = watch(roots, exercise);
  return mergeWith(roots, moved, live, skip, freeze);
}

/** what an exercise showed for one kind of model, by traversal index: replayed for the next model of the same kind */
interface Plan { n: number; moved: number[]; live: Array<[number, number]> }
const PLANS = new Map<string, Plan | null>();
const nodesOf = (roots: THREE.Object3D[]) => { const a: THREE.Object3D[] = []; for (const r of roots) r.traverse((o) => { a.push(o); }); return a; };
const matsAt = (o: THREE.Object3D) => { const m = (o as THREE.Mesh).material; return !m ? [] : Array.isArray(m) ? m : [m]; };
/**
 * mergeStatic for models built many times from the same code (a tower kind): the first of a `kind` runs the exercise
 * and remembers which nodes moved and which materials animated; later ones of that kind replay it without exercising
 * (the exercise is most of a tower's build time, a visible hitch when a rider builds mid-ride). Only kinds whose
 * exercise adds or removes no nodes are remembered (the tree must line up node for node); others always exercise.
 */
export function mergeStaticKind(kind: string, root: THREE.Object3D | THREE.Object3D[], exercise: (check: () => void) => void, skip?: (o: THREE.Object3D) => boolean, freeze = false): MergeStats {
  const roots = Array.isArray(root) ? root : [root], plan = PLANS.get(kind), list = nodesOf(roots);
  if (plan && plan.n === list.length) {
    const moved = new Set(plan.moved.map((i) => list[i])), live = new Set<THREE.Material>();
    for (const [i, j] of plan.live) { const m = matsAt(list[i])[j]; if (m) live.add(m); }
    return mergeWith(roots, moved, live, skip, freeze);
  }
  const { moved, live } = watch(roots, exercise), after = nodesOf(roots);
  if (plan === undefined) {
    const same = after.length === list.length && after.every((o, i) => o === list[i]);
    if (!same) PLANS.set(kind, null);
    else {
      const index = new Map(list.map((o, i) => [o, i] as const)), lv: Array<[number, number]> = [];
      list.forEach((o, i) => matsAt(o).forEach((m, j) => { if (live.has(m)) lv.push([i, j]); }));
      PLANS.set(kind, { n: list.length, moved: [...moved].map((o) => index.get(o)!).filter((i) => i !== undefined), live: lv });
    }
  }
  return mergeWith(roots, moved, live, skip, freeze);
}

/** whether a kind's exercise is already remembered (or known not to replay) */
export const planned = (kind: string) => PLANS.has(kind);

function mergeWith(roots: THREE.Object3D[], moved: Set<THREE.Object3D>, live: Set<THREE.Material>, skip?: (o: THREE.Object3D) => boolean, freeze = false): MergeStats {
  const prints = new Map<THREE.Material, string>();
  for (const o of moved) o.userData.moves = true; // the skin binds a still part to the moving part it rides on
  const total: MergeStats = { before: 0, after: 0, reasons: {} };
  for (const root of roots) {
    const r = mergeUnder(root, moved, live, prints, skip);
    total.before += r.before; total.after += r.after; for (const k in r.reasons) total.reasons[k] = (total.reasons[k] ?? 0) + r.reasons[k];
  }
  if (freeze) for (const root of roots) freezeStill(root, moved);
  return total;
}
function mergeUnder(root: THREE.Object3D, moved: Set<THREE.Object3D>, live: Set<THREE.Material>, prints: Map<THREE.Material, string>, skip?: (o: THREE.Object3D) => boolean): MergeStats {
  const matKey = (m: THREE.Material) => { if (live.has(m)) return m.uuid; let p = prints.get(m); if (p === undefined) prints.set(m, (p = matPrint(m))); return p; };
  const skipped = new Set<THREE.Object3D>();
  if (skip) root.traverse((o) => { if (skip(o)) o.traverse((c) => skipped.add(c)); });
  const groups = new Map<string, { anchor: THREE.Object3D; mat: THREE.Material; meshes: THREE.Mesh[]; cast: boolean; recv: boolean; order: number }>();
  let before = 0; const reasons: Record<string, number> = {};
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    before++;
    const why = (r: string) => { reasons[r] = (reasons[r] ?? 0) + 1; };
    if (moved.has(m)) return why('moves');
    if (m.children.length) return why('children');
    if (skipped.has(m) || Array.isArray(m.material) || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    const im = m as THREE.InstancedMesh; if (im.isInstancedMesh && (im.instanceColor || im.count > 256)) return why('instanced');
    if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return why('hook');
    // see-through surfaces are depth-sorted per object; merged, their facets would draw in a different order
    const mm = m.material as THREE.MeshPhysicalMaterial; if (mm.transparent || mm.transmission > 0) return why('see-through');
    // climb to the nearest ancestor that moves (or the root); every object between must be still and visible
    let a = m.parent!;
    while (a !== root && !moved.has(a)) { if (!a.visible) break; a = a.parent!; }
    if (a !== root && !moved.has(a)) return why('hidden'); // under a hidden, still group: leave it alone
    const key = `${a.uuid}|${matKey(m.material)}|${m.castShadow}|${m.receiveShadow}|${m.renderOrder}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { anchor: a, mat: m.material, meshes: [], cast: m.castShadow, recv: m.receiveShadow, order: m.renderOrder }));
    g.meshes.push(m);
  });
  let saved = 0;
  const inv = new THREE.Matrix4(), rel = new THREE.Matrix4();
  for (const g of groups.values()) {
    const inst = g.meshes.some((m) => (m as THREE.InstancedMesh).isInstancedMesh); // even alone: a batch can't take an InstancedMesh
    if (g.meshes.length < 2 && !inst) { reasons.alone = (reasons.alone ?? 0) + 1; continue; }
    g.anchor.updateWorldMatrix(true, true); inv.copy(g.anchor.matrixWorld).invert();
    const geos: THREE.BufferGeometry[] = [], used: THREE.Mesh[] = [];
    for (const m of g.meshes) { const p = prep(m, rel.multiplyMatrices(inv, m.matrixWorld)); if (p) { geos.push(p); used.push(m); } }
    if (geos.length < 2 && !inst) continue;
    const merged = mergeGeometries(geos, false); geos.forEach((x) => x.dispose());
    if (!merged) continue;
    const out = new THREE.Mesh(merged, g.mat); out.name = 'merged'; out.castShadow = g.cast; out.receiveShadow = g.recv; out.renderOrder = g.order;
    g.anchor.add(out);
    for (const m of used) { m.visible = false; m.userData.merged = true; } // baked for good: the Batcher leaves these out
    saved += used.length - 1;
  }
  return { before, after: before - saved, reasons };
}
