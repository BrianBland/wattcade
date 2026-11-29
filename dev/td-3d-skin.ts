// One draw per material for a whole crowd alien. An alien is ~70 separately moving meshes (plates, leg pieces, eyes);
// batched, each is still its own GPU draw on Safari (its WebGL runs a multi-draw as one draw per item), twice a frame
// with shadows: thousands of draws for a wave. Here every rigid mesh of the alien becomes a "bone" of one skinned mesh
// per material: its vertices are bound with weight 1 to the mesh they came from, and each frame the bone matrices are
// the original meshes' own world matrices. The originals keep running the animation (and gibs, which only move them);
// they just move to a hidden layer. A hidden original gets a zero matrix, so its vertices vanish with it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HIDDEN_LAYER = 31;

// every vertex here follows exactly one bone (weight 1 on skinIndex.x) and the bind matrix is the identity, so the
// stock 4-bone blend (16 texel fetches and two extra matrix products per vertex, in every pass) collapses to one
// matrix. These are the only skinned meshes on the page, so the chunks are patched once, for everything.
THREE.ShaderChunk.skinbase_vertex = '#ifdef USE_SKINNING\n\tmat4 boneMatX = getBoneMatrix( skinIndex.x );\n#endif\n';
THREE.ShaderChunk.skinning_vertex = '#ifdef USE_SKINNING\n\ttransformed = ( boneMatX * vec4( transformed, 1.0 ) ).xyz;\n#endif\n';
THREE.ShaderChunk.skinnormal_vertex = '#ifdef USE_SKINNING\n\tobjectNormal = mat3( boneMatX ) * objectNormal;\n\t#ifdef USE_TANGENT\n\t\tobjectTangent = mat3( boneMatX ) * objectTangent;\n\t#endif\n#endif\n';
const ZERO = new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1);

function eligible(m: THREE.Mesh): boolean {
  if (!m.isMesh || m.userData.merged || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as unknown as THREE.BatchedMesh).isBatchedMesh) return false;
  if (Array.isArray(m.material)) return false;
  const mat = m.material as THREE.MeshPhysicalMaterial;
  if ((mat as unknown as THREE.ShaderMaterial).isShaderMaterial || mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial && !(mat as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial) return false;
  if (mat.transparent || mat.transmission > 0) return false; // see-through parts sort per object: leave them to the batches
  if (!m.frustumCulled) return false; // reshaped every frame (wings, tubes)
  if (m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  const g = m.geometry; if (!g.attributes.position || (g.morphAttributes && Object.keys(g.morphAttributes).length)) return false;
  return true;
}

interface Bone { o: THREE.Mesh; inv: THREE.Matrix4 | null; mesh: number }

export class AlienSkin {
  readonly meshes: THREE.SkinnedMesh[] = [];
  readonly bones: Bone[] = [];
  private skeleton: THREE.Skeleton | null = null;
  private byGroup: Array<THREE.SkinnedMesh | null> = []; private shown = true; private live: boolean[] = [];
  /** take over drawing the eligible meshes under `roots` (one alien's top-level objects), adding the skinned meshes to `scene` */
  constructor(scene: THREE.Scene, roots: THREE.Object3D[]) {
    const groups = new Map<string, { mat: THREE.Material; cast: boolean; geos: THREE.BufferGeometry[]; id: number }>();
    const _s = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();
    for (const root of roots) root.updateWorldMatrix(false, true);
    for (const root of roots) root.traverse((o) => {
      const m = o as THREE.Mesh; if (!eligible(m)) return;
      m.updateMatrix();
      const bi = this.bones.length;
      // the mesh's own scale goes into its vertices (and the inverse into its bone), so the skinned normals stay right
      // under a non-uniform scale: a skinned normal is only rotated, never inverse-transposed
      m.matrix.decompose(_p, _q, _s);
      const uniform = Math.abs(_s.x - _s.y) < 1e-6 && Math.abs(_s.y - _s.z) < 1e-6;
      const g = prep(m.geometry, uniform ? null : _s, bi, m.matrixWorld.determinant() < 0); if (!g) return;
      this.bones.push({ o: m, inv: uniform ? null : new THREE.Matrix4().makeScale(1 / _s.x, 1 / _s.y, 1 / _s.z), mesh: -1 });
      const mat = m.material as THREE.Material, key = mat.uuid + '|' + m.castShadow;
      let gr = groups.get(key); if (!gr) groups.set(key, (gr = { mat, cast: m.castShadow, geos: [], id: groups.size }));
      gr.geos.push(g); this.bones[bi].mesh = gr.id;
      m.layers.set(HIDDEN_LAYER); m.userData.skinned = true;
    });
    if (!this.bones.length) return;
    const ident = this.bones.map(() => new THREE.Matrix4());
    this.skeleton = new THREE.Skeleton(this.bones.map((b) => b.o) as unknown as THREE.Bone[], ident);
    this.skeleton.update = () => {}; // filled by sync(), before the renderer culls
    for (const gr of groups.values()) {
      const geo = mergeGeometries(gr.geos, false); gr.geos.forEach((x) => x.dispose()); if (!geo) { this.byGroup.push(null); continue; }
      const sm = new THREE.SkinnedMesh(geo, gr.mat); sm.name = 'alien skin';
      sm.bind(this.skeleton, new THREE.Matrix4()); sm.frustumCulled = false; sm.castShadow = gr.cast; sm.receiveShadow = true;
      sm.matrixAutoUpdate = false; scene.add(sm); this.meshes.push(sm); this.byGroup.push(sm);
    }
  }
  setVisible(v: boolean) { this.shown = v; for (const m of this.meshes) m.visible = v; }
  /** bone matrices from the originals' world matrices: call once a frame after the scene's updateMatrixWorld and
   *  before rendering. A skinned mesh none of whose originals is visible (every alien using that material is dead or
   *  hidden) is switched off, so it costs no vertex work */
  sync() {
    const sk = this.skeleton; if (!sk || !this.shown) return;
    const out = sk.boneMatrices!, _m = TMP, live = this.live; live.length = this.byGroup.length; live.fill(false);
    for (let i = 0; i < this.bones.length; i++) {
      const { o, inv, mesh } = this.bones[i];
      let p: THREE.Object3D | null = o, vis = true; while (p) { if (!p.visible) { vis = false; break; } p = p.parent; }
      if (!vis) { out.set(ZERO.elements, i * 16); continue; }
      live[mesh] = true;
      out.set(inv ? _m.multiplyMatrices(o.matrixWorld, inv).elements : o.matrixWorld.elements, i * 16);
    }
    this.byGroup.forEach((m, i) => { if (m) m.visible = live[i]; });
    if (sk.boneTexture) sk.boneTexture.needsUpdate = true;
  }
}
const TMP = new THREE.Matrix4();

const KEEP = ['position', 'normal', 'uv'] as const;
function prep(src: THREE.BufferGeometry, scale: THREE.Vector3 | null, bone: number, mirrored: boolean): THREE.BufferGeometry | null {
  const n = src.attributes.position.count, g = new THREE.BufferGeometry();
  for (const k of KEEP) {
    const a = src.attributes[k] as THREE.BufferAttribute | undefined;
    if (a) g.setAttribute(k, a.clone());
    else if (k === 'uv') g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  g.setIndex(src.index ? Array.from(src.index.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i));
  if (!g.attributes.normal) g.computeVertexNormals();
  if (scale) {
    const P = g.attributes.position.array as Float32Array, N = g.attributes.normal.array as Float32Array;
    for (let i = 0; i < n; i++) {
      P[i * 3] *= scale.x; P[i * 3 + 1] *= scale.y; P[i * 3 + 2] *= scale.z;
      const nx = N[i * 3] / scale.x, ny = N[i * 3 + 1] / scale.y, nz = N[i * 3 + 2] / scale.z, l = Math.hypot(nx, ny, nz) || 1;
      N[i * 3] = nx / l; N[i * 3 + 1] = ny / l; N[i * 3 + 2] = nz / l;
    }
  }
  // a mirrored mesh draws with its front faces flipped by the renderer; skinned, nothing flips them, so the winding does
  if (mirrored) { const ia = g.index!.array as Uint32Array | Uint16Array; for (let i = 0; i < ia.length; i += 3) { const t = ia[i + 1]; ia[i + 1] = ia[i + 2]; ia[i + 2] = t; } }
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return g;
}
