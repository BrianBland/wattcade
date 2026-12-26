// Draw-call reduction for code-built models: after a model is built, run it through its motions (`exercise`) and
// watch which objects ever change transform, visibility, geometry or material. Every mesh that never moves relative
// to its nearest moving ancestor (the "anchor": a turret head, a level group, the root) is baked into one merged
// mesh per anchor and material. The originals stay in the tree, hidden, so code that reads their world positions
// keeps working. Phones pay per draw call (and again for each shadow and transmission pass), so a 250-mesh tower
// built from rivets, bolts and plates collapses to a few dozen draws with identical pixels.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Levels } from './levels';
import { SHADOW_ONLY, depthOnly, depthPlain } from './shadow';
import { PRINT_SKIP, matPrint } from './util';

type Sig = string;
const sig = (o: THREE.Object3D, lv?: Levels): Sig => {
  o.updateMatrix();
  const m = o as THREE.Mesh, e = o.matrix.elements, r = lv?.range(o);
  // (a level group that is on at its levels and off at the others has not moved)
  let s = ((r ? o.visible === lv!.shows(r) : o.visible) ? 'v' : 'h') + e.map((x) => x.toFixed(5)).join(',');
  if (m.isMesh) {
    const g = m.geometry, a = g.attributes.position as THREE.BufferAttribute;
    const im = m as THREE.InstancedMesh; if (im.isInstancedMesh) s += '|i' + im.count + ':' + im.instanceMatrix.version + ':' + (im.instanceColor ? im.instanceColor.version : '-');
    s += '|' + g.uuid + ':' + (a ? a.version + ':' + a.count : '') + ':' + (g.index ? g.index.version : '') + ':' + g.drawRange.start + ':' + g.drawRange.count + '|' + (Array.isArray(m.material) ? 'arr' : m.material.uuid);
  }
  return s;
};

/** a material's look as a string: two materials built separately with the same settings and textures print the same,
 *  so their meshes can share one draw. Shader materials and patched shaders stay unique */
const SKIP = new Set(PRINT_SKIP);
function lookOf(m: THREE.Material): string {
  if ((m as THREE.ShaderMaterial).isShaderMaterial || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return m.uuid;
  return matPrint(m, SKIP) ?? m.uuid; // (arrays, plain objects: don't guess)
}

/** objects whose state changed at any point while `exercise` ran (it calls `check` between steps), and the materials
 *  whose settings changed (they animate, so each keeps its own draws) */
function watch(roots: THREE.Object3D[], exercise: (check: () => void) => void, lv?: Levels): { moved: Set<THREE.Object3D>; live: Set<THREE.Material> } {
  const base = new Map<THREE.Object3D, Sig>(), moved = new Set<THREE.Object3D>(), mats = new Map<THREE.Material, string>(), live = new Set<THREE.Material>();
  for (const root of roots) root.traverse((o) => { base.set(o, sig(o, lv)); for (const m of matsAt(o)) mats.set(m, lookOf(m)); });
  const check = () => {
    const done = new Set<THREE.Material>(live); // a shared material is printed once per check, a live one never again
    for (const root of roots) root.traverse((o) => {
      if (!moved.has(o)) { const b = base.get(o); if (b === undefined || b !== sig(o, lv)) moved.add(o); }
      for (const m of matsAt(o)) { if (done.has(m)) continue; done.add(m); const p = mats.get(m); if (p === undefined || p !== lookOf(m)) live.add(m); }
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

interface MergeStats { before: number; after: number; reasons: Record<string, number> }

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
  const roots = Array.isArray(root) ? root : [root], { moved, live } = learn(kind, roots, exercise);
  return mergeWith(roots, moved, live, skip, freeze);
}
/** what moves and which materials animate in a model of this kind: from its plan, or else from the exercise */
function learn(kind: string, roots: THREE.Object3D[], exercise: (check: () => void) => void, lv?: Levels): { moved: Set<THREE.Object3D>; live: Set<THREE.Material>; plan?: Plan | null } {
  const plan = PLANS.get(kind), list = nodesOf(roots);
  if (plan && plan.n === list.length) {
    const moved = new Set(plan.moved.map((i) => list[i])), live = new Set<THREE.Material>();
    for (const [i, j] of plan.live) { const m = matsAt(list[i])[j]; if (m) live.add(m); }
    return { moved, live, plan };
  }
  const { moved, live } = watch(roots, exercise, lv), after = nodesOf(roots);
  if (plan === undefined) {
    const same = after.length === list.length && after.every((o, i) => o === list[i]);
    if (!same) PLANS.set(kind, null);
    else {
      const index = new Map(list.map((o, i) => [o, i] as const)), pairs: Array<[number, number]> = [];
      list.forEach((o, i) => matsAt(o).forEach((m, j) => { if (live.has(m)) pairs.push([i, j]); }));
      PLANS.set(kind, { n: list.length, moved: [...moved].map((o) => index.get(o)!).filter((i) => i !== undefined), live: pairs });
      return { moved, live, plan: PLANS.get(kind) };
    }
  }
  return { moved, live };
}

// ---------- models with levels ----------
/** one draw of a baked model: what it hangs on, whose material it wears (both by traversal index), and its shape at
 *  each level (null: nothing to draw). `side`: a shadow stand-in (shadow.ts), drawing with no material of its own */
interface Joined { on: number; look: number; at: Array<THREE.BufferGeometry | null>; recv: boolean; order: number; side?: [THREE.Side, THREE.Side | null] }
interface Baked { draws: Joined[]; hide: number[]; uncast: number[]; users: number }
/** the baked shapes of each kind of model standing in one world (one renderer draws them: worlds share none) */
export type Shapes = Map<string, Baked>;
interface Part { i: number; m: THREE.Mesh; on: THREE.Object3D; rel: THREE.Matrix4; min: number; max: number; see: boolean; cast: boolean; start: number; count: number }

/**
 * mergeStaticKind for one model with levels (a tower and its upgrades). A level group only switches on and off, so it
 * is no anchor of its own: the still parts of every level are baked together, one draw per anchor and material, and a
 * level change picks another stretch of the same buffers (nothing is built or uploaded in an upgrade). A depth pass
 * needs only the shape, so what an anchor carries casts as one draw whatever its materials. Every model of the kind
 * in a world draws from the same buffers (`shapes`): `releaseLevels` when one is taken down.
 */
export function mergeLevels(kind: string, root: THREE.Object3D, lv: Levels, exercise: (check: () => void) => void, shapes: Shapes): void {
  const { moved, live, plan } = learn(kind, [root], exercise, lv), list = nodesOf([root]);
  for (const o of moved) o.userData.moves = true;
  const baked = (plan && shapes.get(kind)) ?? bakeLevels(list, moved, live, lv);
  if (plan) shapes.set(kind, baked);
  baked.users++; const mine: THREE.Mesh[] = []; root.userData.joined = { baked, mine, shapes };
  for (const i of baked.hide) { list[i].visible = false; list[i].userData.merged = true; }
  for (const i of baked.uncast) list[i].castShadow = false;
  for (const d of baked.draws) {
    const m = new THREE.Mesh(d.at.find(Boolean)!, d.side ? depthOnly(...d.side) : (list[d.look] as THREE.Mesh).material); m.name = d.side ? 'merged shadow' : 'merged';
    m.castShadow = !!d.side; m.receiveShadow = d.recv; m.renderOrder = d.order; list[d.on].add(m); mine.push(m);
    if (d.side) { m.visible = false; SHADOW_ONLY.add(m); }
    lv.join(m, d.at);
  }
  // (drawn by a joined mesh from now on: out of the tree, or three would still place each of them every frame)
  for (const i of baked.hide) list[i].removeFromParent();
  lv.set(lv.level); freezeStill(root, moved);
}
/** a model made by mergeLevels is taken down: its joined parts leave it (others may still draw from their buffers),
 *  and the last one of the kind frees the buffers */
export function releaseLevels(root: THREE.Object3D) {
  const { baked, mine, shapes } = (root.userData.joined ?? {}) as { baked?: Baked; mine?: THREE.Mesh[]; shapes?: Shapes }; if (!baked || !mine || !shapes) return;
  delete root.userData.joined; for (const m of mine) { m.removeFromParent(); SHADOW_ONLY.delete(m); }
  if (--baked.users > 0) return;
  for (const d of baked.draws) for (const g of d.at) g?.dispose();
  for (const [kind, b] of shapes) if (b === baked) shapes.delete(kind);
}
function bakeLevels(list: THREE.Object3D[], moved: Set<THREE.Object3D>, live: Set<THREE.Material>, lv: Levels): Baked {
  const root = list[0], index = new Map(list.map((o, i) => [o, i] as const)), prints = new Map<THREE.Material, string>(), anchors = new Map<THREE.Object3D, Part[]>();
  const matKey = (m: THREE.Material) => { if (live.has(m)) return m.uuid; let p = prints.get(m); if (p === undefined) prints.set(m, (p = lookOf(m))); return p; };
  list.forEach((o, i) => {
    const m = o as THREE.Mesh, im = m as THREE.InstancedMesh; if (!m.isMesh || !m.visible || moved.has(m) || m.children.length || Array.isArray(m.material)) return;
    if ((im.isInstancedMesh && (im.instanceColor || im.count > 256)) || m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    // climb to the nearest ancestor that moves (or the root), through level groups; every other object between must be visible
    const rel = (m.updateMatrix(), m.matrix.clone()); let a = m.parent!, min = 1, max = lv.top;
    for (; a !== root && !moved.has(a); a = a.parent!) {
      const r = lv.range(a); if (r) { min = Math.max(min, r[0]); max = Math.min(max, r[1]); } else if (!a.visible) return;
      a.updateMatrix(); rel.premultiply(a.matrix);
    }
    // (see-through surfaces are depth-sorted per object: merged, their facets would draw in a different order)
    const mat = m.material as THREE.MeshPhysicalMaterial, see = mat.transparent || mat.transmission > 0, cast = m.castShadow;
    if (min > max || (see && !cast) || (cast && !depthPlain(mat))) return; // (a material that shapes its own shadow keeps its own draws)
    const p: Part = { i, m, on: a, rel, min, max, see, cast, start: 0, count: 0 }, ps = anchors.get(a); if (ps) ps.push(p); else anchors.set(a, [p]);
  });
  const baked: Baked = { draws: [], hide: [], uncast: [], users: 0 };
  for (const [on, all] of anchors) {
    // one vertex buffer for everything on this anchor, and one index buffer the draws share
    const geos: THREE.BufferGeometry[] = [], parts: Part[] = []; let n = 0;
    for (const p of all) { const g = prep(p.m, p.rel); if (!g) continue; p.start = n; p.count = g.index!.count; n += p.count; geos.push(g); parts.push(p); }
    const whole = mergeGeometries(geos, false); geos.forEach((g) => g.dispose()); if (!whole) continue;
    whole.computeBoundingSphere();
    const from = whole.index!.array, order: Part[] = [], ends: Array<() => void> = []; let len = 0;
    const put = (ps: Part[]) => { const at = len; for (const p of ps) { order.push(p); len += p.count; } return at; };
    /** a stretch of the index buffer for each level: the parts shown at the top level last, in the order they come in,
     *  so most levels are a slice of one list; a level that is not gets a list of its own */
    const draw = (ps: Part[], keys: string[], o: Omit<Joined, 'on' | 'at'>) => {
      const sorted = [...ps].sort((a, b) => (a.max < lv.top ? 0 : a.min) - (b.max < lv.top ? 0 : b.min)), at = put(sorted), runs: Array<[number, number] | null> = [];
      for (let l = 1; l <= lv.top; l++) {
        const on = sorted.map((p) => l >= p.min && l <= p.max), a = on.indexOf(true), b = on.lastIndexOf(true), size = (q: Part[]) => q.reduce((s, p) => s + p.count, 0);
        if (a < 0) runs.push(null);
        else if (on.slice(a, b).every(Boolean)) runs.push([at + size(sorted.slice(0, a)), size(sorted.slice(a, b + 1))]);
        else { const some = sorted.filter((_, i) => on[i]); runs.push([put(some), size(some)]); }
      }
      ends.push(() => {
        const made = new Map<string, THREE.BufferGeometry>();
        baked.draws.push({ ...o, on: index.get(on)!, at: runs.map((r) => {
          if (!r) return null;
          let g = made.get(r.join()); if (g) return g;
          g = new THREE.BufferGeometry(); for (const k of keys) g.setAttribute(k, whole.attributes[k]);
          g.setIndex(whole.index); g.setDrawRange(r[0], r[1]); g.boundingSphere = whole.boundingSphere; made.set(r.join(), g); return g;
        }) });
      });
    };
    const by = <K>(ps: Part[], key: (p: Part) => K) => { const g = new Map<K, Part[]>(); for (const p of ps) { const k = key(p), q = g.get(k); if (q) q.push(p); else g.set(k, [p]); } return g.values(); };
    for (const ps of by(parts.filter((p) => !p.see), (p) => `${matKey(p.m.material as THREE.Material)}|${p.m.receiveShadow}|${p.m.renderOrder}`)) draw(ps, KEEP, { look: ps[0].i, recv: ps[0].m.receiveShadow, order: ps[0].m.renderOrder });
    // (a shadow needs no normals, but without them three compiles one more depth program)
    for (const ps of by(parts.filter((p) => p.cast), (p) => { const m = p.m.material as THREE.Material; return `${m.side}|${m.shadowSide}`; })) { const m = ps[0].m.material as THREE.Material; draw(ps, ['position', 'normal'], { look: ps[0].i, recv: false, order: 0, side: [m.side, m.shadowSide] }); }
    const to = whole.attributes.position.count > 65535 ? new Uint32Array(len) : new Uint16Array(len); let w = 0;
    for (const p of order) for (let k = 0; k < p.count; k++) to[w++] = from[p.start + k];
    whole.setIndex(new THREE.BufferAttribute(to, 1)); for (const f of ends) f();
    for (const p of parts) { if (!p.see) baked.hide.push(p.i); if (p.cast) baked.uncast.push(p.i); }
  }
  return baked;
}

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
  const matKey = (m: THREE.Material) => { if (live.has(m)) return m.uuid; let p = prints.get(m); if (p === undefined) prints.set(m, (p = lookOf(m))); return p; };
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
