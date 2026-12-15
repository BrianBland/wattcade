// Crowd rendering for the code-built models: a full wave is ~66 aliens of ~120 rigid parts and 13 towers of ~100,
// which is far too many draw calls for a phone. The Batcher takes over drawing every eligible mesh of the models it
// is given: identical geometry (by content) is stored once, identical materials (by settings and texture pixels) are
// shared, and each material draws all its parts in one BatchedMesh call (one more for its shadows). The models keep
// their own object trees and animation code; the originals move to a hidden layer, and `sync()` copies each part's
// world matrix and visibility into its instance every frame. Gib parts flying loose keep working, since they are
// still the same objects.
//
// Transparent parts batch too and are sorted back to front within their batch. Not batched: refracting glass (its own
// pass), custom shaders, sprites, lines,
// and any mesh whose geometry is replaced at runtime (lightning bolts): those draw as they always did.
import * as THREE from 'three';
import { SHADOW_ONLY, depthOnly, depthPlain } from './shadow';
import { painted } from './util';

const HIDDEN_LAYER = 31;
const SKIP = new Set(['uuid', 'id', 'name', 'version', 'userData', 'needsUpdate']);

/** FNV-1a over a typed array's bytes, sampled when large (enough to tell distinct generated geometry apart) */
function hashArray(a: ArrayLike<number> & { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }, h = 2166136261): number {
  const u = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2), step = u.length > 200000 ? 7 : 1;
  for (let i = 0; i < u.length; i += step) { h ^= u[i]; h = Math.imul(h, 16777619) >>> 0; }
  return (h ^ u.length) >>> 0;
}

interface Entry { mesh: THREE.Mesh; geo: THREE.BufferGeometry; batch: THREE.BatchedMesh; id: number; sb?: THREE.BatchedMesh; sid?: number; dyn: number; ver: number; vis?: boolean; bounds?: { box: THREE.Box3; sphere: THREE.Sphere } }

export class Batcher {
  readonly batches: THREE.BatchedMesh[] = [];
  private entries: Entry[] = [];
  private texKey = new Map<THREE.Texture, string>();
  private normGeo = new Map<THREE.BufferGeometry, { g: THREE.BufferGeometry; hash: string }>();
  /** parts handed back to the normal renderer so far (their geometry was replaced at runtime) */
  handbacks = 0;
  stats = { meshes: 0, batched: 0, geometries: 0, batches: 0, skipped: {} as Record<string, number> };
  constructor(private scene: THREE.Scene) {}
  private culls: THREE.BatchedMesh[] = []; private culling = true;
  /** per-part culling off when the view holds the whole scene: nothing is outside it, and culling each part costs a
   *  loop over the batch and a re-upload of its draw list for every pass (the shadows and the view), every frame */
  setCulling(on: boolean) {
    if (on === this.culling) return; this.culling = on;
    if (!this.culls.length) this.culls = this.batches.filter((b) => b.perObjectFrustumCulled);
    for (const b of this.culls) { b.perObjectFrustumCulled = on; (b as unknown as { _visibilityChanged: boolean })._visibilityChanged = true; }
  }

  private textureKey(t: THREE.Texture): string {
    let k = this.texKey.get(t);
    if (k) return k;
    painted(t); // its pixels are the key: finish it if it is still being painted
    const img = t.image as HTMLCanvasElement | undefined;
    if (img && typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
      const d = img.getContext('2d')?.getImageData(0, 0, img.width, img.height).data;
      k = d ? `px${img.width}x${img.height}:${hashArray(d)}:${t.repeat.x},${t.repeat.y}:${t.wrapS}:${t.colorSpace}` : t.uuid;
    } else k = t.uuid;
    this.texKey.set(t, k); return k;
  }
  /** a material's look as a string: separately built but identical materials (and textures) print the same */
  matKey(m: THREE.Material): string {
    const r = m as unknown as Record<string, unknown>, out: string[] = [m.type];
    for (const k of Object.keys(r).sort()) {
      if (SKIP.has(k) || k.startsWith('_')) continue;
      const v = r[k];
      if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') out.push(k + '=' + v);
      else if ((v as THREE.Color).isColor) out.push(k + '=' + (v as THREE.Color).getHexString());
      else if ((v as THREE.Texture).isTexture) out.push(k + '=' + this.textureKey(v as THREE.Texture));
      else if ((v as THREE.Vector2).isVector2) out.push(k + '=' + (v as THREE.Vector2).toArray().join(','));
      else if ((v as THREE.Euler).isEuler) out.push(k + '=' + (v as THREE.Euler).toArray().join(','));
      else if (typeof v === 'function') out.push(k + '=' + v.toString()); // a shader patch: same code, same look
      else if (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype) out.push(k + '=' + JSON.stringify(v));
      else return m.uuid;
    }
    return out.join(';');
  }
  /** the geometry as a batch wants it (position, normal, uv; indexed), and its content hash */
  private norm(src: THREE.BufferGeometry) {
    let n = this.normGeo.get(src);
    if (n) return n;
    const g = new THREE.BufferGeometry(), count = src.attributes.position.count;
    g.setAttribute('position', (src.attributes.position as THREE.BufferAttribute).clone());
    if (src.attributes.normal) g.setAttribute('normal', (src.attributes.normal as THREE.BufferAttribute).clone());
    g.setAttribute('uv', src.attributes.uv ? (src.attributes.uv as THREE.BufferAttribute).clone() : new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    const idx = src.index ? new Uint32Array(src.index.array as ArrayLike<number>) : Uint32Array.from({ length: count }, (_, i) => i);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position.array as Float32Array, N = g.attributes.normal.array as Float32Array, U = g.attributes.uv.array as Float32Array;
    const hash = `${count}:${idx.length}:${hashArray(P)}:${hashArray(N)}:${hashArray(U)}:${hashArray(idx)}`;
    n = { g, hash }; this.normGeo.set(src, n); return n;
  }
  private eligible(o: THREE.Object3D): string | null {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.BatchedMesh).isBatchedMesh) return 'type';
    if (Array.isArray(m.material)) return 'multi-material';
    const mat = m.material as THREE.MeshPhysicalMaterial;
    if ((mat as unknown as THREE.ShaderMaterial).isShaderMaterial || !(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial && !(mat as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial && !(mat as unknown as THREE.MeshLambertMaterial).isMeshLambertMaterial) return 'shader';
    if (mat.transmission > 0) return 'see-through'; // refraction has its own pass
    // per-frame geometry turns culling off: a tube reshaped in place can batch (re-uploaded when it changes); one with
    // a different layout (lightning bolts, rebuilt as new geometry each strike) can't
    if (!m.frustumCulled && !this.dynOk(m.geometry)) return 'dynamic';
    if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return 'hook';
    if (!m.geometry.attributes.position || (m.geometry.morphAttributes && Object.keys(m.geometry.morphAttributes).length)) return 'geometry';
    return null;
  }

  private dynOk(g: THREE.BufferGeometry) {
    const names = Object.keys(g.attributes).sort().join(',');
    if (names === 'position,uv' && g.index) g.computeVertexNormals(); // not shaped yet: give it its normals now
    return Object.keys(g.attributes).sort().join(',') === 'normal,position,uv' && !!g.index;
  }
  /** take over drawing every eligible mesh under `roots` (call once, after the models are built). `keyOf` can name a
   *  material's look as it was when built, so copies that drifted apart while animating still share a batch */
  build(roots: THREE.Object3D[], keyOf?: Map<THREE.Material, string>) {
    type Pending = { mesh: THREE.Mesh; n: { g: THREE.BufferGeometry; hash: string }; dyn: boolean };
    const groups = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; items: Pending[] }>();
    const seen = new Set<THREE.Object3D>();
    for (const root of roots) root.traverse((o) => {
      if (seen.has(o)) return; seen.add(o);
      if (!(o as THREE.Mesh).isMesh || o.userData.merged || o.userData.skinned) return; // baked into a merged mesh: never drawn again
      this.stats.meshes++;
      const why = this.eligible(o);
      if (why) { this.stats.skipped[why] = (this.stats.skipped[why] ?? 0) + 1; return; }
      const m = o as THREE.Mesh, mat = m.material as THREE.Material, key = `${keyOf?.get(mat) ?? this.matKey(mat)}|${m.castShadow}|${m.receiveShadow}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { mat: m.material as THREE.Material, cast: m.castShadow, recv: m.receiveShadow, items: [] }));
      const dyn = !m.frustumCulled;
      g.items.push({ mesh: m, n: dyn ? { g: m.geometry, hash: 'dyn:' + m.uuid } : this.norm(m.geometry), dyn });
    });
    for (const g of groups.values()) {
      const uniq = new Map<string, THREE.BufferGeometry>();
      for (const it of g.items) if (!uniq.has(it.n.hash)) uniq.set(it.n.hash, it.n.g);
      let verts = 0, idx = 0; for (const geo of uniq.values()) { verts += geo.attributes.position.count; idx += geo.index!.count; }
      const b = new THREE.BatchedMesh(g.items.length, verts, idx, g.mat);
      b.castShadow = g.cast; b.receiveShadow = g.recv; b.frustumCulled = false; b.name = 'batch';
      b.sortObjects = (g.mat as THREE.Material).transparent; // see-through parts draw back to front; solid ones need no sort
      if (g.items.every((it) => it.dyn)) b.perObjectFrustumCulled = false; // reshaped every frame: no bounds kept
      const ids = new Map<string, number>(); for (const [h, geo] of uniq) ids.set(h, b.addGeometry(geo));
      for (const it of g.items) {
        const id = b.addInstance(ids.get(it.n.hash)!);
        this.entries.push({ mesh: it.mesh, geo: it.mesh.geometry, batch: b, id, dyn: it.dyn ? ids.get(it.n.hash)! : -1, ver: it.dyn ? (it.mesh.geometry.attributes.position as THREE.BufferAttribute).version : 0, bounds: it.dyn ? looseBounds(it.mesh.geometry) : undefined });
        it.mesh.layers.set(HIDDEN_LAYER);
      }
      this.scene.add(b); this.batches.push(b);
      this.stats.geometries += uniq.size;
    }
    this.buildShadows(groups);
    this.stats.batched = this.entries.length; this.stats.batches = this.batches.length;
  }
  /** the shadows of every still-shaped, plainly cast batch, one depth-only batch per face side (shadow.ts):
   *  each part gets a second instance there, and its own batch stops casting */
  private buildShadows(groups: Map<string, { mat: THREE.Material; cast: boolean; items: Array<{ mesh: THREE.Mesh; n: { g: THREE.BufferGeometry; hash: string }; dyn: boolean }> }>) {
    const byEntry = new Map<THREE.Mesh, Entry>(); for (const e of this.entries) byEntry.set(e.mesh, e);
    const sides = new Map<string, { mat: THREE.Material; items: Array<{ e: Entry; n: { g: THREE.BufferGeometry; hash: string } }>; batches: THREE.BatchedMesh[] }>();
    for (const g of groups.values()) {
      if (!g.cast || !depthPlain(g.mat) || g.items.some((it) => it.dyn)) continue;
      const k = g.mat.side + '|' + g.mat.shadowSide; let sd = sides.get(k); if (!sd) sides.set(k, (sd = { mat: depthOnly(g.mat.side, g.mat.shadowSide), items: [], batches: [] }));
      for (const it of g.items) sd.items.push({ e: byEntry.get(it.mesh)!, n: it.n });
      sd.batches.push(byEntry.get(g.items[0].mesh)!.batch);
    }
    for (const sd of sides.values()) {
      const uniq = new Map<string, THREE.BufferGeometry>(); for (const it of sd.items) if (!uniq.has(it.n.hash)) uniq.set(it.n.hash, it.n.g);
      let verts = 0, idx = 0; for (const geo of uniq.values()) { verts += geo.attributes.position.count; idx += geo.index!.count; }
      const b = new THREE.BatchedMesh(sd.items.length, verts, idx, sd.mat); b.name = 'batch shadow';
      b.castShadow = true; b.receiveShadow = false; b.frustumCulled = false; b.sortObjects = false; b.visible = false; b.userData.on = true;
      const ids = new Map<string, number>(); for (const [h, geo] of uniq) ids.set(h, b.addGeometry(geo));
      for (const it of sd.items) { it.e.sb = b; it.e.sid = b.addInstance(ids.get(it.n.hash)!); }
      for (const mb of sd.batches) mb.castShadow = false;
      this.scene.add(b); this.batches.push(b); SHADOW_ONLY.add(b);
    }
  }
  /** copy every part's world matrix and visibility into its instance; call after the scene's matrices update */
  sync() {
    const scene = this.scene;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i], m = e.mesh;
      if (m.geometry !== e.geo) { // replaced at runtime: hand it back to the normal renderer
        e.batch.setVisibleAt(e.id, false); e.sb?.setVisibleAt(e.sid!, false); m.layers.set(0); if (e.sb) m.castShadow = true; this.handbacks++; this.entries[i] = this.entries[this.entries.length - 1]; this.entries.pop(); i--; continue;
      }
      let o: THREE.Object3D | null = m, vis = true;
      while (o && o !== scene) { if (!o.visible) { vis = false; break; } o = o.parent; }
      if (o !== scene) vis = false;
      // most parts keep their visibility from frame to frame (and most of the wave's are hidden: far forms, spares)
      if (vis !== e.vis) { e.vis = vis; e.batch.setVisibleAt(e.id, vis); if (e.sb) e.sb.setVisibleAt(e.sid!, vis); }
      if (!vis) continue;
      // only a pose that changed is written: a write re-uploads the batch's whole matrix texture this frame
      const d = (e.batch as unknown as { _matricesTexture: THREE.DataTexture })._matricesTexture.image.data as Float32Array, me = m.matrixWorld.elements, o16 = e.id * 16;
      let same = true; for (let k = 0; k < 16; k++) if (d[o16 + k] !== Math.fround(me[k])) { same = false; break; }
      if (!same) { e.batch.setMatrixAt(e.id, m.matrixWorld); if (e.sb) e.sb.setMatrixAt(e.sid!, m.matrixWorld); }
      if (e.dyn >= 0) { const v = (m.geometry.attributes.position as THREE.BufferAttribute).version; if (v !== e.ver) { e.ver = v; reshape(e); } }
    }
  }
}

/** a part reshaped in place: its index, uvs and vertex count stay, so only the positions and normals are copied
 *  (setGeometryAt copies and re-uploads every attribute and the index, one element at a time) */
function reshape(e: Entry) {
  const b = e.batch, info = (b as unknown as { _geometryInfo: Array<{ vertexStart: number; vertexCount: number }> })._geometryInfo[e.dyn], g = e.mesh.geometry;
  if (!info || info.vertexCount !== g.attributes.position.count) { b.setGeometryAt(e.dyn, g); keepBounds(e); return; }
  for (const name of ['position', 'normal']) {
    const src = g.attributes[name] as THREE.BufferAttribute | undefined, dst = b.geometry.attributes[name] as THREE.BufferAttribute | undefined;
    if (!src || !dst || src.array.constructor !== dst.array.constructor) continue;
    (dst.array as Float32Array).set(src.array as Float32Array, info.vertexStart * dst.itemSize);
    dst.addUpdateRange(info.vertexStart * dst.itemSize, src.count * dst.itemSize); dst.needsUpdate = true;
  }
  (b as unknown as { _visibilityChanged: boolean })._visibilityChanged = true;
}
/** a reshaped part's bounds, taken once with room to flex: setGeometryAt drops a batch's cached bounds, and recomputing
 *  them from every vertex for each culling pass (wings, flames) cost milliseconds a frame */
function looseBounds(g: THREE.BufferGeometry) {
  g.computeBoundingSphere(); const sphere = g.boundingSphere!.clone(); sphere.radius *= 1.6;
  const box = new THREE.Box3().setFromCenterAndSize(sphere.center, new THREE.Vector3().setScalar(sphere.radius * 2));
  return { box, sphere };
}
function keepBounds(e: Entry) {
  const info = (e.batch as unknown as { _geometryInfo: Array<{ boundingBox: THREE.Box3 | null; boundingSphere: THREE.Sphere | null }> })._geometryInfo[e.dyn];
  if (info && e.bounds) { info.boundingBox = e.bounds.box; info.boundingSphere = e.bounds.sphere; }
}
