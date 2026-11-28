// dev-only: the Railgun's holes. A slug bores a straight hole through every body part on its line, on hits as well as
// kills. Each struck mesh gets its own copy of its material, patched in the fragment shader: surface inside the slug's
// cylinder is discarded, so you can see straight through; where the line of sight runs down the tunnel inside a part,
// the surface shows the bored tunnel wall instead; a ring of seared carapace surrounds each opening. Heat runs purple
// (fresh), then orange, then fades to a dark cauterized rim over about six seconds. Holes are stored in the part's
// local space, so they move and bend with the body; the shells keep their own look and glow.
import * as THREE from 'three';

const MAX = 4;
interface Hole { p: THREE.Vector3; d: THREE.Vector3; r: number; heat: number }
interface Holed {
  mesh: THREE.Mesh; src: THREE.Material; mat: THREE.MeshStandardMaterial; holes: Hole[];
  u: { uHoleP: { value: THREE.Vector4[] }; uHoleD: { value: THREE.Vector4[] }; uHoleN: { value: number }; uView: { value: THREE.Vector3 }; uPart: { value: THREE.Vector4 } };
}

export class RailHoles {
  private holed = new Map<THREE.Mesh, Holed>();
  /** punch a hole of world radius r along the line (a, dir) through every mesh under `roots` that the line passes through */
  punch(roots: Iterable<THREE.Object3D>, a: THREE.Vector3, dir: THREE.Vector3, r: number): number {
    let n = 0; const d = dir.clone().normalize(), inv = new THREE.Matrix4(), c = new THREE.Vector3();
    for (const root of roots) root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh || !(m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const bs = m.geometry.boundingSphere!; m.updateWorldMatrix(true, false);
      c.copy(bs.center).applyMatrix4(m.matrixWorld);
      const sc = m.matrixWorld.getMaxScaleOnAxis(), toC = c.clone().sub(a), along = toC.dot(d);
      if (along < 0 || toC.addScaledVector(d, -along).length() > bs.radius * sc + r) return;
      inv.copy(m.matrixWorld).invert();
      const lp = a.clone().applyMatrix4(inv), ld = d.clone().transformDirection(inv);
      // drop meshes the cylinder misses in local space too (the bounding sphere is loose)
      if (!this.hits(m.geometry, lp, ld, r / sc)) return;
      const h = this.holed.get(m) ?? this.adopt(m);
      if (h.holes.length >= MAX) h.holes.shift();
      h.holes.push({ p: lp, d: ld, r: r / sc, heat: 1 }); n++;
    });
    return n;
  }
  private hits(g: THREE.BufferGeometry, p: THREE.Vector3, d: THREE.Vector3, r: number) {
    const pos = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) { v.fromBufferAttribute(pos, i).sub(p); if (v.addScaledVector(d, -v.dot(d)).lengthSq() < r * r * 1.2) return true; }
    return false;
  }
  private adopt(mesh: THREE.Mesh): Holed {
    const src = mesh.material as THREE.MeshStandardMaterial, mat = src.clone();
    const u = { uHoleP: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, uHoleD: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, uHoleN: { value: 0 }, uView: { value: new THREE.Vector3(0, -1, 0) }, uPart: { value: new THREE.Vector4() } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vHoleW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = `varying vec3 vHoleW;\nuniform vec4 uHoleP[${MAX}];\nuniform vec4 uHoleD[${MAX}];\nuniform int uHoleN;\nuniform vec3 uView;\nuniform vec4 uPart;\n` + sh.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  // per hole: discard what lies in the bore; where the sight line back toward the camera runs down the bore inside
  // this part, show the tunnel wall; around the openings, a seared ring
  float holeIn = 0.0, holeRim = 0.0, holeHeat = 0.0, holeDepth = 0.0;
  vec3 toCam = -uView;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uHoleN) break;
    vec3 P = uHoleP[i].xyz, D = uHoleD[i].xyz, w0 = vHoleW - P;
    float r = uHoleP[i].w, b = dot(toCam, D), dd = dot(toCam, w0), e = dot(D, w0), den = max(1.0 - b * b, 1e-4);
    float wob = 1.0 + 0.08 * sin(vHoleW.x * 120.0 + vHoleW.z * 90.0) * sin(vHoleW.y * 110.0 + vHoleW.x * 50.0);
    float self = length(w0 - D * e);
    if (self < r * wob) discard;
    float t = max((b * e - dd) / den, 0.0); vec3 q = vHoleW + toCam * t;
    float sight = length(q - (P + D * dot(q - P, D)));
    bool inside = t > 0.0 && length(q - uPart.xyz) < uPart.w * 1.05;
    if (inside && sight < r * wob) { if (holeIn < 1.0 || t < holeDepth) { holeIn = 1.0; holeDepth = t; } holeHeat = max(holeHeat, uHoleD[i].w); }
    float k = 1.0 - smoothstep(r * wob, r * wob * 1.8, inside ? min(self, sight) : self);
    if (k > holeRim) { holeRim = k; holeHeat = max(holeHeat, uHoleD[i].w); }
  }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (holeIn > 0.0 || holeRim > 0.0) {
    // heat: purple while fresh, orange as it cools, then a dark cauterized carapace
    vec3 hot = mix(vec3(2.6, 0.75, 0.1), vec3(1.7, 0.45, 3.8), smoothstep(0.6, 0.9, holeHeat)) * smoothstep(0.04, 0.5, holeHeat);
    vec3 seared = vec3(0.045, 0.028, 0.022);
    if (holeIn > 0.0) {
      float deep = exp(-holeDepth * 8.0);
      diffuseColor.rgb = seared;
      totalEmissiveRadiance = hot * (0.45 + 0.75 * deep) + vec3(0.06, 0.012, 0.004) * (1.0 - holeHeat);
    } else {
      float ring = smoothstep(0.0, 0.55, holeRim), lip = smoothstep(0.6, 1.0, holeRim);
      diffuseColor.rgb = mix(diffuseColor.rgb, seared, ring * 0.9);
      totalEmissiveRadiance = mix(totalEmissiveRadiance, hot * 1.3, lip) * (1.0 - ring * (1.0 - lip) * 0.9);
    }
  }`);
    };
    mat.customProgramCacheKey = () => 'railholes3';
    mesh.material = mat;
    const h: Holed = { mesh, src, mat, holes: [], u };
    this.holed.set(mesh, h); return h;
  }
  /** cool the holes, move them with their parts, and copy the live look (char, tetany tint, glow pulses) from the
   *  shared material; `camera` gives the sight line the tunnels are traced along */
  update(dt: number, camera: THREE.Camera) {
    const view = camera.getWorldDirection(new THREE.Vector3()), P = new THREE.Vector3(), D = new THREE.Vector3(), C = new THREE.Vector3();
    for (const h of this.holed.values()) {
      const s = h.src as THREE.MeshStandardMaterial, mw = h.mesh.matrixWorld, sc = mw.getMaxScaleOnAxis(), bs = h.mesh.geometry.boundingSphere!;
      h.mat.color.copy(s.color); h.mat.emissive.copy(s.emissive); h.mat.emissiveIntensity = s.emissiveIntensity;
      h.u.uView.value.copy(view); C.copy(bs.center).applyMatrix4(mw); h.u.uPart.value.set(C.x, C.y, C.z, bs.radius * sc);
      h.holes.forEach((o, i) => {
        o.heat = Math.max(0, o.heat - dt * 0.17); // purple ~1.5 s, orange to ~4.5 s, cauterized by ~6 s
        P.copy(o.p).applyMatrix4(mw); D.copy(o.d).transformDirection(mw);
        h.u.uHoleP.value[i].set(P.x, P.y, P.z, o.r * sc); h.u.uHoleD.value[i].set(D.x, D.y, D.z, o.heat);
      });
      h.u.uHoleN.value = h.holes.length;
    }
  }
  clear() { for (const h of this.holed.values()) { h.mesh.material = h.src; h.mat.dispose(); } this.holed.clear(); }
  get count() { let n = 0; for (const h of this.holed.values()) n += h.holes.length; return n; }
}

/** the slug's trace: a white-hot core and a violet halo along the whole line that swells and fades in about half a second */
export class RailTrace {
  readonly group = new THREE.Group();
  private core: THREE.Mesh; private halo: THREE.Mesh; private t = 1;
  constructor() {
    const add = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.5), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    const tube = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.core = new THREE.Mesh(tube, add(0xf4eaff, 1)); this.halo = new THREE.Mesh(tube, add(0xa060ff, 0.3));
    this.group.add(this.core, this.halo); this.group.visible = false;
  }
  fire(a: THREE.Vector3, b: THREE.Vector3) {
    const len = a.distanceTo(b); this.t = 0; this.group.visible = true;
    this.group.position.copy(a); this.group.lookAt(b); this.group.scale.set(1, 1, len);
  }
  step(dt: number) {
    this.t += dt; const k = Math.max(0, 1 - this.t / 0.55); this.group.visible = k > 0; if (!k) return;
    this.core.scale.set(0.006 * k, 0.006 * k, 1); this.halo.scale.set(0.02 + 0.03 * (1 - k), 0.02 + 0.03 * (1 - k), 1);
    (this.halo.material as THREE.MeshBasicMaterial).opacity = 0.3 * k;
  }
}
