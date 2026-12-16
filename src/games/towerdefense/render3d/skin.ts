// One draw per material for a whole crowd alien. An alien is ~70 separately moving meshes (plates, leg pieces, eyes);
// batched, each is still its own GPU draw on Safari (its WebGL runs a multi-draw as one draw per item), twice a frame
// with shadows: thousands of draws for a wave. Here every rigid mesh of the alien becomes a "bone" of one skinned mesh
// per material: its vertices are bound with weight 1 to the mesh they came from, and each frame the bone matrices are
// the original meshes' own world matrices. The originals keep running the animation (and gibs, which only move them);
// they just move to a hidden layer. A hidden original gets a zero matrix, so its vertices vanish with it.
import { finish, type Work } from '../../kit/sliced';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHADOW_ONLY, depthOnly, depthPlain } from './shadow';

const HIDDEN_LAYER = 31;

// every vertex here follows exactly one bone and the bind matrix is the identity, so the stock 4-bone blend (16 texel
// fetches and two extra matrix products per vertex, in every pass) collapses to one matrix. These are the only skinned
// meshes on the page, so the chunks are patched once, for everything.
// Half-rate aliens: each bone keeps two poses in the texture (slot 1 + 2i the one before, 2 + 2i the latest; texel 0
// holds the frame's parity). An alien posed every other frame is drawn at the midpoint of its last two poses on the
// frame it was posed and at the latest pose on the next, so it moves smoothly at 60 Hz, one frame behind, while its
// animation and matrices run at 30 Hz. skinIndex.y says which frames an alien is posed on (0: every frame)
THREE.ShaderChunk.skinbase_vertex = `#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( 2.0 + 2.0 * skinIndex.x );
	if ( skinIndex.y > 0.5 && abs( skinIndex.y - 1.0 - texelFetch( boneTexture, ivec2( 0 ), 0 ).x ) < 0.5 ) boneMatX = 0.5 * ( boneMatX + getBoneMatrix( 1.0 + 2.0 * skinIndex.x ) );
#endif
`;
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

interface Bone { o: THREE.Object3D; inv: THREE.Matrix4 | null; mesh: number[]; alien: number; vis: boolean }

export class AlienSkin {
  readonly meshes: THREE.SkinnedMesh[] = [];
  readonly bones: Bone[] = [];
  private skeleton: THREE.Skeleton | null = null;
  private byGroup: Array<THREE.SkinnedMesh | null> = []; private shown = true; private live: boolean[] = [];
  /** take over drawing the eligible meshes under each alien's top-level objects (`aliens[i]`), adding the skinned
   *  meshes to `scene`. `half[i]`: 0 if alien i is posed every frame, else 1 or 2, posed when (frame + half) is even */
  /** The build, in pieces (see kit/sliced): done in the constructor unless `defer`red to whoever runs it. */
  readonly work: Work;
  constructor(scene: THREE.Scene, aliens: THREE.Object3D[][], private half: number[], defer = false) {
    this.work = this.build(scene, aliens, half);
    if (!defer) finish(this.work);
  }
  private *build(scene: THREE.Scene, aliens: THREE.Object3D[][], half: number[]): Work {
    const groups: Groups = new Map();
    const _s = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();
    aliens.forEach((roots, ai) => { for (const root of roots) root.updateWorldMatrix(false, true); });
    const anchorBone = new Map<THREE.Object3D, number>(), _rel = new THREE.Matrix4(), _inv = new THREE.Matrix4();
    for (let ai = 0; ai < aliens.length; ai++) { const roots = aliens[ai]!, q = half[ai] ? (half[ai] & 1) + 1 : 0; for (const root of roots) root.traverse((o) => {
      const m = o as THREE.Mesh; if (!eligible(m)) return;
      m.updateMatrix();
      // a part that never moves on the one it rides on (mergeStatic's exercise marks the ones that do) is baked into
      // that part's bone: fewer bones, and its own matrices never need computing again
      let a: THREE.Object3D = m, shown = m.visible;
      if (!m.userData.moves && !m.children.length) { a = m.parent!; while (!a.userData.moves && !roots.includes(a) && a.parent) { shown &&= a.visible; a = a.parent; } }
      if (a !== m) {
        if (!shown) return; // hidden for good under a still group: never drawn
        let bi = anchorBone.get(a);
        if (bi === undefined) { bi = this.bones.length; anchorBone.set(a, bi); this.bones.push({ o: a, inv: null, mesh: [], alien: ai, vis: false }); }
        _rel.multiplyMatrices(_inv.copy(a.matrixWorld).invert(), m.matrixWorld);
        const g = prep(m.geometry, _rel, bi, q, m.matrixWorld.determinant() < 0); if (!g) return;
        this.add(groups, m, g, bi);
        m.userData.baked = true; // skipped by the wave's world-matrix pass
        return;
      }
      const bi = this.bones.length;
      // the mesh's own scale goes into its vertices (and the inverse into its bone), so the skinned normals stay right
      // under a non-uniform scale: a skinned normal is only rotated, never inverse-transposed
      m.matrix.decompose(_p, _q, _s);
      const uniform = Math.abs(_s.x - _s.y) < 1e-6 && Math.abs(_s.y - _s.z) < 1e-6;
      const g = prep(m.geometry, uniform ? null : new THREE.Matrix4().makeScale(_s.x, _s.y, _s.z), bi, q, m.matrixWorld.determinant() < 0); if (!g) return;
      this.bones.push({ o: m, inv: uniform ? null : new THREE.Matrix4().makeScale(1 / _s.x, 1 / _s.y, 1 / _s.z), mesh: [], alien: ai, vis: false });
      this.add(groups, m, g, bi);
    }); yield; }
    if (!this.bones.length) return;
    const slots = 1 + 2 * this.bones.length, dummy = new THREE.Bone(), ident = new THREE.Matrix4();
    this.skeleton = new THREE.Skeleton(new Array(slots).fill(dummy), new Array(slots).fill(ident));
    this.skeleton.computeBoneTexture();
    this.skeleton.update = () => {}; // filled by sync(), before the renderer culls
    for (const gr of groups.values()) {
      const geo = mergeGeometries(gr.geos, false); if (!geo) { this.byGroup.push(null); continue; }
      const sm = new THREE.SkinnedMesh(geo, gr.vars.length > 1 ? this.variants(gr.vars) : gr.mat); sm.name = gr.shadow ? 'alien skin shadow' : 'alien skin';
      sm.bind(this.skeleton, new THREE.Matrix4()); sm.frustumCulled = false; sm.castShadow = gr.cast; sm.receiveShadow = !gr.shadow;
      sm.matrixAutoUpdate = false; scene.add(sm); this.byGroup.push(sm);
      if (gr.shadow) { sm.visible = false; sm.userData.on = true; SHADOW_ONLY.add(sm); } else this.meshes.push(sm);
      yield;
    }
    for (const gr of groups.values()) gr.geos.forEach((x) => x.dispose());
  }
  /** one material standing in for several that differ only in colour, emissive and its strength: each vertex picks
   *  its own from uniform arrays refreshed every frame from the originals (which keep animating) */
  private variants(vars: THREE.Material[]): THREE.Material {
    const mat = vars[0].clone(), n = vars.length, diff = vars.map(() => new THREE.Color()), emis = vars.map(() => new THREE.Color());
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDiff = { value: diff }; sh.uniforms.uEmis = { value: emis };
      sh.vertexShader = `attribute float aVar;\nuniform vec3 uDiff[${n}];\nuniform vec3 uEmis[${n}];\nflat varying vec3 vDiff;\nflat varying vec3 vEmis;\n` + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tint vVar = int( aVar + 0.5 ); vDiff = uDiff[ vVar ]; vEmis = uEmis[ vVar ];');
      sh.fragmentShader = 'flat varying vec3 vDiff;\nflat varying vec3 vEmis;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vDiff, opacity );').replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vEmis;');
    };
    mat.customProgramCacheKey = () => 'skinvar' + n;
    this.vary.push({ mat, vars, diff, emis });
    return mat;
  }
  private vary: Array<{ mat: THREE.Material; vars: THREE.Material[]; diff: THREE.Color[]; emis: THREE.Color[] }> = [];
  private add(groups: Groups, m: THREE.Mesh, g: THREE.BufferGeometry, bi: number) {
    const mat = m.material as THREE.Material, bm = this.bones[bi].mesh;
    // its shadow goes into one depth-only skin per face side, for every material at once (a depth pass only needs the
    // shape), unless the material shapes the depth itself (cut-outs, displacement)
    const own = m.castShadow && !depthPlain(mat), into = (key: string, gmat: THREE.Material, cast: boolean, shadow: boolean) => {
      let gr = groups.get(key); if (!gr) groups.set(key, (gr = { mat: gmat, cast, geos: [], id: groups.size, shadow, vars: [] }));
      if (!shadow) { // materials that differ only in colours share a skin: each part says which one it wears
        let vi = gr.vars.indexOf(mat); if (vi < 0) { vi = gr.vars.length; gr.vars.push(mat); }
        (g.attributes.aVar.array as Float32Array).fill(vi);
      }
      gr.geos.push(g); if (!bm.includes(gr.id)) bm.push(gr.id); // a shared bone can sit in several skins
    };
    let look = lookKey(mat) + '|' + own;
    const lg = groups.get(look); if (lg && lg.vars.length >= MAX_VARS && !lg.vars.includes(mat)) look = mat.uuid + '|' + own;
    into(look, mat, own, false);
    if (m.castShadow && !own) { const side = mat.shadowSide ?? -1; into('shadow|' + mat.side + '|' + side, depthOnly(mat.side, mat.shadowSide), true, true); }
    m.layers.set(HIDDEN_LAYER); m.userData.skinned = true;
  }
  setVisible(v: boolean) { this.shown = v; for (const m of this.byGroup) if (m) { if (m.userData.on !== undefined) m.userData.on = v; else m.visible = v; } }
  /** bone matrices from the originals' world matrices: call once a frame after the scene's updateMatrixWorld and
   *  before rendering, with the wave's frame count. A half-rate alien's bones move on the frames it was posed (the
   *  latest pose becomes the one before); a part that is hidden or shown again jumps straight there. A skinned mesh
   *  none of whose originals is visible (every alien using that material is dead or hidden) is switched off */
  sync(frame: number) {
    const sk = this.skeleton; if (!sk || !this.shown) return;
    const out = sk.boneMatrices!, _m = TMP, live = this.live, first = this.lastFrame < 0; live.length = this.byGroup.length; live.fill(false);
    const posed = this.posed; for (let a = 0; a < this.half.length; a++) { const h = this.half[a]; posed[a] = first || !h || ((frame + h) & 1) === 0; }
    if (frame !== this.lastFrame) { out[0] = frame & 1; this.lastFrame = frame; } // a frozen frame keeps drawing its pose
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i], { o, inv } = b, cur = 32 + i * 32, prev = cur - 16;
      let p: THREE.Object3D | null = o, vis = true; while (p) { if (!p.visible) { vis = false; break; } p = p.parent; }
      if (vis) for (const k of b.mesh) live[k] = true;
      if (!vis) { if (b.vis || first) { out.set(ZERO.elements, prev); out.set(ZERO.elements, cur); b.vis = false; } continue; }
      if (!posed[b.alien] && b.vis) continue; // between poses: the shader eases from the pose before to the latest
      const e = inv ? _m.multiplyMatrices(o.matrixWorld, inv).elements : o.matrixWorld.elements;
      if (b.vis) out.copyWithin(prev, cur, cur + 16); else out.set(e, prev); // just shown: no easing in from nowhere
      out.set(e, cur); b.vis = true;
    }
    // the variants' colours as three would upload them (emissive times its strength); each skin has its own material,
    // so three re-uploads its uniforms at every draw
    for (const v of this.vary) {
      v.vars.forEach((m, i) => { const s = m as THREE.MeshStandardMaterial; v.diff[i].copy(s.color); if (s.emissive) v.emis[i].copy(s.emissive).multiplyScalar(s.emissiveIntensity); });
    }
    this.byGroup.forEach((m, i) => { if (!m) return; if (m.userData.on !== undefined) m.userData.on = live[i]; else m.visible = live[i]; });
    if (sk.boneTexture) sk.boneTexture.needsUpdate = true;
  }
  private posed: boolean[] = []; private lastFrame = -1;
  /** the bone matrices sync() filled (the animation worker sends them to the page) */
  boneArray(): Float32Array | null { return this.skeleton?.boneMatrices ?? null; }
  /** the page's side of the worker: draw with bone matrices another copy of this skin filled (sync() there), instead
   *  of sync() here. The array is used as it is (the bone texture's data); the one it replaces is returned. A hidden
   *  part's bone holds the zero matrix, so which skinned meshes have anything to draw follows from the matrices */
  swapIn(arr: Float32Array): Float32Array | null {
    const sk = this.skeleton; if (!sk || !this.shown || arr.length !== sk.boneMatrices!.length) return null;
    const old = sk.boneMatrices!; sk.boneMatrices = arr; if (sk.boneTexture) sk.boneTexture.image.data = arr;
    const out = arr, live = this.live; live.length = this.byGroup.length; live.fill(false);
    for (let i = 0; i < this.bones.length; i++) { const c = 32 + i * 32; if (out[c] !== 0 || out[c + 1] !== 0 || out[c + 2] !== 0) for (const k of this.bones[i].mesh) live[k] = true; }
    for (const v of this.vary) v.vars.forEach((m, i) => { const s = m as THREE.MeshStandardMaterial; v.diff[i].copy(s.color); if (s.emissive) v.emis[i].copy(s.emissive).multiplyScalar(s.emissiveIntensity); });
    this.byGroup.forEach((m, i) => { if (!m) return; if (m.userData.on !== undefined) m.userData.on = live[i]; else m.visible = live[i]; });
    if (sk.boneTexture) sk.boneTexture.needsUpdate = true;
    return old;
  }
}
const TMP = new THREE.Matrix4();
const MAX_VARS = 16;
/** a material's settings apart from its colours (colour, emissive, emissive strength): materials that print the same
 *  can share one skin with per-vertex colours. Textures by identity; anything unusual keeps the material apart */
const LOOK_SKIP = new Set(['uuid', 'id', 'name', 'version', 'userData', '_listeners', 'needsUpdate', 'color', 'emissive', 'emissiveIntensity']);
function lookKey(m: THREE.Material): string {
  const r = m as unknown as Record<string, unknown>, out: string[] = [m.type];
  for (const k of Object.keys(r).sort()) {
    if (LOOK_SKIP.has(k) || k.startsWith('_')) continue;
    const v = r[k];
    if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') out.push(k + '=' + v);
    else if ((v as THREE.Color).isColor) out.push(k + '=' + (v as THREE.Color).getHexString());
    else if ((v as THREE.Texture).isTexture) out.push(k + '=' + (v as THREE.Texture).uuid);
    else if ((v as THREE.Vector2).isVector2) out.push(k + '=' + (v as THREE.Vector2).x + ',' + (v as THREE.Vector2).y);
    else if ((v as THREE.Euler).isEuler) out.push(k + '=' + (v as THREE.Euler).toArray().join(','));
    else if (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype) out.push(k + '=' + JSON.stringify(v)); // defines
    else return m.uuid;
  }
  return out.join(';');
}
type Groups = Map<string, { mat: THREE.Material; cast: boolean; geos: THREE.BufferGeometry[]; id: number; shadow: boolean; vars: THREE.Material[] }>;


const KEEP = ['position', 'normal', 'uv'] as const;
function prep(src: THREE.BufferGeometry, xf: THREE.Matrix4 | null, bone: number, phase: number, mirrored: boolean): THREE.BufferGeometry | null {
  const n = src.attributes.position.count, g = new THREE.BufferGeometry();
  for (const k of KEEP) {
    const a = src.attributes[k] as THREE.BufferAttribute | undefined;
    if (a) g.setAttribute(k, a.clone());
    else if (k === 'uv') g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  g.setIndex(src.index ? Array.from(src.index.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i));
  if (!g.attributes.normal) g.computeVertexNormals();
  if (xf) { // bake a transform into the vertices: positions by it, normals by its inverse transpose
    g.attributes.position.applyMatrix4(xf);
    (g.attributes.normal as THREE.BufferAttribute).applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(xf)); // (normalized)
  }
  // a mirrored mesh draws with its front faces flipped by the renderer; skinned, nothing flips them, so the winding does
  if (mirrored) { const ia = g.index!.array as Uint32Array | Uint16Array; for (let i = 0; i < ia.length; i += 3) { const t = ia[i + 1]; ia[i + 1] = ia[i + 2]; ia[i + 2] = t; } }
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bone; si[i * 4 + 1] = phase; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('aVar', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  return g;
}
