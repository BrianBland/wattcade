// dev-only: the Railgun's through-holes. A slug punches a straight tunnel through every body part on its line:
// each struck mesh gets its own copy of its material, patched to discard fragments inside the slug's cylinder
// (in the mesh's local space, so the hole moves with the part). Holed parts draw both sides and paint the inside
// as dark flesh, so you look into a tunnel; the rim glows white-violet, then cools to char.
import * as THREE from 'three';

const MAX = 4;
interface Holed { mesh: THREE.Mesh; src: THREE.Material; mat: THREE.MeshStandardMaterial; holes: Array<{ p: THREE.Vector3; d: THREE.Vector3; r: number; heat: number }>; u: { uHoleP: { value: THREE.Vector4[] }; uHoleD: { value: THREE.Vector4[] }; uHoleN: { value: number } } }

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
    const u = { uHoleP: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, uHoleD: { value: Array.from({ length: MAX }, () => new THREE.Vector4()) }, uHoleN: { value: 0 } };
    mat.side = THREE.DoubleSide;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = 'varying vec3 vHoleL;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleL = transformed;');
      sh.fragmentShader = `varying vec3 vHoleL;\nuniform vec4 uHoleP[${MAX}];\nuniform vec4 uHoleD[${MAX}];\nuniform int uHoleN;\n` + sh.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  float holeRim = 0.0, holeHeat = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uHoleN) break;
    vec3 q = vHoleL - uHoleP[i].xyz; float dist = length(q - uHoleD[i].xyz * dot(q, uHoleD[i].xyz));
    float r = uHoleP[i].w, wob = 1.0 + 0.1 * sin(vHoleL.x * 70.0 + vHoleL.y * 53.0) * sin(vHoleL.z * 61.0 + vHoleL.y * 40.0);
    if (dist < r * wob) discard;
    float k = 1.0 - smoothstep(r * wob, r * wob * 1.6, dist);
    if (k > holeRim) { holeRim = k; holeHeat = uHoleD[i].w; }
  }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (!gl_FrontFacing) { diffuseColor.rgb = vec3(0.16, 0.03, 0.04); totalEmissiveRadiance = vec3(0.12, 0.01, 0.03); }
  diffuseColor.rgb *= 1.0 - 0.9 * smoothstep(0.0, 0.5, holeRim);
  totalEmissiveRadiance *= 1.0 - smoothstep(0.0, 0.6, holeRim);
  float band = smoothstep(0.78, 1.0, holeRim);
  totalEmissiveRadiance += mix(vec3(0.6, 0.15, 1.0), vec3(3.0, 2.4, 4.0), holeHeat) * band * (0.15 + 1.4 * holeHeat);`);
    };
    mat.customProgramCacheKey = () => 'railholes';
    mesh.material = mat;
    const h: Holed = { mesh, src, mat, holes: [], u };
    this.holed.set(mesh, h); return h;
  }
  /** cool the rims and copy the live look (char, tetany tint, glow pulses) from the shared material every frame */
  update(dt: number) {
    for (const h of this.holed.values()) {
      const s = h.src as THREE.MeshStandardMaterial;
      h.mat.color.copy(s.color); h.mat.emissive.copy(s.emissive); h.mat.emissiveIntensity = s.emissiveIntensity;
      h.holes.forEach((o, i) => { o.heat = Math.max(0, o.heat - dt * 0.7); h.u.uHoleP.value[i].set(o.p.x, o.p.y, o.p.z, o.r); h.u.uHoleD.value[i].set(o.d.x, o.d.y, o.d.z, o.heat); });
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
