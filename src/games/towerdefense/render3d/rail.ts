// dev-only: the Railgun's holes. A slug bores a straight hole through every body part on its line, on hits as well as
// kills. Each struck mesh gets its own copy of its material, patched in the fragment shader:
//   - surface inside the slug's cylinder is discarded, on both walls, so where entry and exit line up you see through;
//   - a ring of seared carapace with a glowing lip surrounds each opening (drawn on the near wall too, which for the
//     inward-wound shells is otherwise not drawn, so the entry reads as a round hole rather than a stripe);
//   - looking in through an opening you see the bore's charred inside, glowing deepest where it is hottest.
// One colour: violet like the slug, fresh and bright, cooling through deep purple to a dark cauterized rim in about
// six seconds. Holes are stored in the part's local space, so they move and bend with the body; elsewhere the shells
// keep their own look and glow.
import * as THREE from 'three';

const MAX = 4;
interface Hole { p: THREE.Vector3; d: THREE.Vector3; r: number; heat: number; t0: number; t1: number }
type V4s = { value: THREE.Vector4[] };
interface Holed {
  mesh: THREE.Mesh; src: THREE.Material; mat: THREE.MeshStandardMaterial; holes: Hole[];
  u: { uHoleP: V4s; uHoleD: V4s; uHoleE: V4s; uHoleX: V4s; uHoleN: { value: number }; uView: { value: THREE.Vector3 } };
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
      // the span of the surface the cylinder passes through (entry and exit along the line); none: it misses
      const span = this.span(m.geometry, lp, ld, r / sc); if (!span) return;
      const h = this.holed.get(m) ?? this.adopt(m);
      if (h.holes.length >= MAX) h.holes.shift();
      h.holes.push({ p: lp, d: ld, r: r / sc, heat: 1, t0: span[0], t1: span[1] }); n++;
    });
    return n;
  }
  private span(g: THREE.BufferGeometry, p: THREE.Vector3, d: THREE.Vector3, r: number): [number, number] | null {
    const pos = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(); let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).sub(p); const t = v.dot(d);
      if (v.addScaledVector(d, -t).lengthSq() < r * r * 1.5) { lo = Math.min(lo, t); hi = Math.max(hi, t); }
    }
    return lo <= hi ? [lo, hi] : null;
  }
  private adopt(mesh: THREE.Mesh): Holed {
    const src = mesh.material as THREE.MeshStandardMaterial, mat = src.clone(); mat.side = THREE.DoubleSide;
    const v4 = () => ({ value: Array.from({ length: MAX }, () => new THREE.Vector4()) });
    const u = { uHoleP: v4(), uHoleD: v4(), uHoleE: v4(), uHoleX: v4(), uHoleN: { value: 0 }, uView: { value: new THREE.Vector3(0, -1, 0) } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vHoleW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = `varying vec3 vHoleW;\nuniform vec4 uHoleP[${MAX}];\nuniform vec4 uHoleD[${MAX}];\nuniform vec4 uHoleE[${MAX}];\nuniform vec4 uHoleX[${MAX}];\nuniform int uHoleN;\nuniform vec3 uView;\n` + sh.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  float holeIn = 0.0, holeRim = 0.0, holeHeat = 0.0, holeDepth = 1.0;
  vec3 toCam = -uView;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uHoleN) break;
    vec3 P = uHoleP[i].xyz, D = uHoleD[i].xyz, w0 = vHoleW - P;
    float r = uHoleP[i].w, wob = 1.0 + 0.08 * sin(vHoleW.x * 120.0 + vHoleW.z * 90.0) * sin(vHoleW.y * 110.0 + vHoleW.x * 50.0), R = r * wob;
    float self = length(w0 - D * dot(D, w0));
    if (self < R) discard; // the bore itself: nothing left
    float k = 1.0 - smoothstep(R, R * 1.6, self);
    if (k > holeRim) { holeRim = k; holeHeat = max(holeHeat, uHoleD[i].w); }
    // looking in through the entry or the exit opening: this is the inside of the bore
    for (int j = 0; j < 2; j++) {
      vec3 O = j == 0 ? uHoleE[i].xyz : uHoleX[i].xyz, w = O - vHoleW;
      float t = dot(w, toCam);
      if (t > R * 0.25 && length(w - toCam * t) < R) { holeIn = 1.0; holeDepth = min(holeDepth, t); holeHeat = max(holeHeat, uHoleD[i].w); }
    }
  }
  // the near walls of inward-wound shells are only drawn around the openings, so the rest keeps its original look
  if (!gl_FrontFacing && holeRim <= 0.0 && holeIn <= 0.0) discard;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (holeIn > 0.0 || holeRim > 0.0) {
    // violet like the slug: white-hot violet when fresh, deep purple as it cools, then a dark cauterized carapace
    vec3 hot = mix(vec3(0.95, 0.1, 0.79), vec3(2.6, 0.71, 2.29), smoothstep(0.6, 1.0, holeHeat)) * smoothstep(0.03, 0.45, holeHeat);
    vec3 seared = vec3(0.04, 0.025, 0.03);
    if (holeIn > 0.0 && holeRim < 0.5) {
      float deep = exp(-holeDepth * 10.0);
      diffuseColor.rgb = seared;
      totalEmissiveRadiance = hot * (0.12 + 0.55 * (1.0 - deep)) + vec3(0.04, 0, 0.03) * (1.0 - holeHeat);
    } else {
      float ring = smoothstep(0.0, 0.4, holeRim), lip = smoothstep(0.8, 1.0, holeRim);
      diffuseColor.rgb = mix(diffuseColor.rgb, seared, ring * 0.92);
      totalEmissiveRadiance = mix(totalEmissiveRadiance * (1.0 - ring * 0.95), hot * 1.6, lip);
    }
  }`);
    };
    mat.customProgramCacheKey = () => 'railholes4';
    mesh.material = mat;
    const h: Holed = { mesh, src, mat, holes: [], u };
    this.holed.set(mesh, h); return h;
  }
  /** cool the holes, move them with their parts, and copy the live look (char, tetany tint, glow pulses) from the
   *  shared material; `camera` gives the view direction the openings are looked into along */
  update(dt: number, camera: THREE.Camera) {
    const view = camera.getWorldDirection(new THREE.Vector3()), P = new THREE.Vector3(), D = new THREE.Vector3(), E = new THREE.Vector3();
    for (const h of this.holed.values()) {
      const s = h.src as THREE.MeshStandardMaterial, mw = h.mesh.matrixWorld, sc = mw.getMaxScaleOnAxis();
      h.mat.color.copy(s.color); h.mat.emissive.copy(s.emissive); h.mat.emissiveIntensity = s.emissiveIntensity;
      h.u.uView.value.copy(view);
      h.holes.forEach((o, i) => {
        o.heat = Math.max(0, o.heat - dt * 0.17); // bright ~1.5 s, purple to ~4.5 s, cauterized by ~6 s
        P.copy(o.p).applyMatrix4(mw); D.copy(o.d).transformDirection(mw);
        h.u.uHoleP.value[i].set(P.x, P.y, P.z, o.r * sc); h.u.uHoleD.value[i].set(D.x, D.y, D.z, o.heat);
        E.copy(o.d).multiplyScalar(o.t0).add(o.p).applyMatrix4(mw); h.u.uHoleE.value[i].set(E.x, E.y, E.z, 0);
        E.copy(o.d).multiplyScalar(o.t1).add(o.p).applyMatrix4(mw); h.u.uHoleX.value[i].set(E.x, E.y, E.z, 0);
      });
      h.u.uHoleN.value = h.holes.length;
    }
  }
  clear() { for (const h of this.holed.values()) { h.mesh.material = h.src; h.mat.dispose(); } this.holed.clear(); }
  get count() { let n = 0; for (const h of this.holed.values()) n += h.holes.length; return n; }
}

/** the slug's trace: a crisp white-hot core, layered violet plasma sheath, and two muzzle shock rings that swell and fade */
export class RailTrace {
  readonly group = new THREE.Group();
  private core: THREE.Mesh; private halo: THREE.Mesh; private aura: THREE.Mesh; private muzzleFlare: THREE.Mesh;
  private rings: THREE.Mesh[]; private ringMats: THREE.MeshBasicMaterial[];
  private t = 1; private len = 1;
  constructor() {
    const add = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.6), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    const tube = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.core = new THREE.Mesh(tube, add(0xfff0fa, 1));
    this.halo = new THREE.Mesh(tube, add(0xff6ae0, 0.45));
    this.aura = new THREE.Mesh(tube, add(0xc828b8, 0.16));
    this.muzzleFlare = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), add(0xffe6f9, 0.9));
    const ringGeo = new THREE.TorusGeometry(1, 0.12, 6, 24);
    this.ringMats = [add(0xffd6f4, 0.85), add(0xff6ae0, 0.55)];
    this.rings = this.ringMats.map((m) => new THREE.Mesh(ringGeo, m));
    this.group.add(this.core, this.halo, this.aura, this.muzzleFlare, ...this.rings);
    this.group.visible = false;
  }
  fire(a: THREE.Vector3, b: THREE.Vector3) {
    this.len = Math.max(0.1, a.distanceTo(b)); this.t = 0; this.group.visible = true;
    this.group.position.copy(a); this.group.lookAt(b);
    this.core.scale.set(0.032, 0.032, this.len);
    this.halo.scale.set(0.09, 0.09, this.len);
    this.aura.scale.set(0.18, 0.18, this.len);
    this.muzzleFlare.scale.set(0.18, 0.18, 0.28);
  }
  step(dt: number) {
    this.t += dt; const k = Math.max(0, 1 - this.t / 0.55); this.group.visible = k > 0; if (!k) return;
    const p = 1 - k;
    this.core.scale.set(0.032 * k, 0.032 * k, this.len);
    this.halo.scale.set(0.085 + 0.11 * p, 0.085 + 0.11 * p, this.len);
    this.aura.scale.set(0.17 + 0.22 * p, 0.17 + 0.22 * p, this.len);
    const fk = Math.max(0, 1 - p * 2.2);
    this.muzzleFlare.scale.set(0.16 * fk + 0.03, 0.16 * fk + 0.03, 0.28 * fk + 0.05);
    (this.muzzleFlare.material as THREE.MeshBasicMaterial).opacity = 0.85 * fk;
    (this.halo.material as THREE.MeshBasicMaterial).opacity = 0.45 * k * k;
    (this.aura.material as THREE.MeshBasicMaterial).opacity = 0.18 * k;
    this.rings.forEach((ring, i) => {
      const rp = Math.min(1, p * (1.7 + i * 0.5));
      const r = 0.12 + rp * (0.55 + i * 0.35);
      ring.position.set(0, 0, 0.12 + i * 0.55 + rp * (0.85 + i * 0.75));
      ring.scale.set(r, r, r * 0.5);
      this.ringMats[i].opacity = (1 - rp) * (i === 0 ? 0.8 : 0.5);
    });
  }
}
