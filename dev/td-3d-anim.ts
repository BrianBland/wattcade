// The crowd's animation, run in a worker (td-3d-anim.worker.ts) while the page renders. Both sides build the same
// Wave from the same seeds, so walking each alien's subtrees in order lists the same nodes, reshaped meshes,
// materials and lights on both. Each frame the worker poses its copy and packs what the page's drawing reads (world
// visibility, the world matrices of the parts the skin doesn't carry, the skin's bone matrices, material colours, the Gliders' reshaped tubes and membranes, the glow lights, each alien's
// centre) into one Float64Array (doubles, so the page gets the very numbers it would have worked out itself); the page copies it into its own copy, which it never poses itself.
import * as THREE from 'three';
import type { Alien } from './td-3d-kit';
import type { AlienSkin } from './td-3d-skin';

const MAT = 9; // colour rgb, emissive rgb, emissive strength, opacity, sprite rotation
const LIGHT = 20; // world matrix, intensity, colour rgb

export class AnimLayout {
  readonly nodes: THREE.Object3D[] = [];
  /** the nodes whose world matrices the page reads: drawn parts the skin doesn't carry (batched, sprites) */
  readonly placed: THREE.Object3D[] = [];
  readonly dyn: Array<{ pos: THREE.BufferAttribute; nrm: THREE.BufferAttribute | null; ver: number }> = [];
  readonly mats: THREE.Material[] = [];
  readonly lights: THREE.PointLight[] = [];
  /** floats in a packet */
  readonly size: number;
  private oNodes: number; private oPlaced: number; private oMats: number; private oLights: number; private oDyn: number;
  constructor(readonly aliens: Alien[], tops: THREE.Object3D[][], readonly skin: AlienSkin | null) {
    const seenM = new Set<THREE.Material>(), seenG = new Set<THREE.BufferAttribute>();
    for (const objs of tops) for (const top of objs) top.traverse((o) => {
      this.nodes.push(o);
      const r = o as THREE.Mesh & THREE.Sprite;
      if ((r.isMesh || r.isSprite || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) && !o.userData.skinned && !o.userData.baked) this.placed.push(o);
      const m = o as THREE.Mesh, mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (mat) for (const x of Array.isArray(mat) ? mat : [mat]) if (!seenM.has(x)) { seenM.add(x); this.mats.push(x); }
      if ((o as THREE.PointLight).isPointLight) this.lights.push(o as THREE.PointLight);
      // reshaped in place every frame (never culled, as Tube and the membranes are): their vertices travel too
      if (m.isMesh && !m.frustumCulled && m.geometry?.attributes.position && !seenG.has(m.geometry.attributes.position as THREE.BufferAttribute)) {
        const pos = m.geometry.attributes.position as THREE.BufferAttribute; seenG.add(pos);
        this.dyn.push({ pos, nrm: (m.geometry.attributes.normal as THREE.BufferAttribute | undefined) ?? null, ver: -1 });
      }
    });
    let o = 2 + aliens.length * 3;
    this.oNodes = o; o += this.nodes.length;
    this.oPlaced = o; o += this.placed.length * 16;
    this.oMats = o; o += this.mats.length * MAT;
    this.oLights = o; o += this.lights.length * LIGHT;
    this.oDyn = o; for (const d of this.dyn) o += 1 + d.pos.array.length + (d.nrm ? d.nrm.array.length : 0);
    this.size = o;
  }
  /** what must match between the two copies */
  signature() { return `${this.aliens.map((a) => a.name).join(',')}|${this.nodes.length}|${this.placed.length}|${this.skin?.bones.length ?? 0}|${this.mats.length}|${this.lights.length}|${this.dyn.map((d) => d.pos.array.length).join(',')}`; }

  /** worker: after posing and updating world matrices */
  pack(out: Float64Array, frame: number) {
    out[0] = frame; out[1] = this.size;
    this.aliens.forEach((a, i) => { out[2 + i * 3] = a.centre.x; out[3 + i * 3] = a.centre.y; out[4 + i * 3] = a.centre.z; });
    let k = this.oNodes;
    for (const n of this.nodes) out[k++] = n.visible ? 1 : 0;
    for (const n of this.placed) { out.set(n.matrixWorld.elements, k); k += 16; }
    for (const m of this.mats) {
      const s = m as THREE.MeshStandardMaterial & THREE.SpriteMaterial;
      out[k] = s.color ? s.color.r : 0; out[k + 1] = s.color ? s.color.g : 0; out[k + 2] = s.color ? s.color.b : 0;
      out[k + 3] = s.emissive ? s.emissive.r : 0; out[k + 4] = s.emissive ? s.emissive.g : 0; out[k + 5] = s.emissive ? s.emissive.b : 0;
      out[k + 6] = s.emissiveIntensity ?? 0; out[k + 7] = s.opacity; out[k + 8] = s.rotation ?? 0; k += MAT;
    }
    for (const l of this.lights) { l.updateWorldMatrix(true, false); out.set(l.matrixWorld.elements, k); out[k + 16] = l.intensity; out[k + 17] = l.color.r; out[k + 18] = l.color.g; out[k + 19] = l.color.b; k += LIGHT; }
    for (const d of this.dyn) {
      const changed = d.pos.version !== d.ver; d.ver = d.pos.version; out[k++] = changed ? 1 : 0;
      if (changed) { out.set(d.pos.array as Float32Array, k); if (d.nrm) out.set(d.nrm.array as Float32Array, k + d.pos.array.length); }
      k += d.pos.array.length + (d.nrm ? d.nrm.array.length : 0);
    }
  }
  /** page: copy a packet into this copy; returns the worker's frame count */
  /** `bones`: the skin's bone matrices from the worker, drawn with as they are; returns the array they replace */
  applyBones(bones: Float32Array): Float32Array | null { return this.skin?.swapIn(bones) ?? null; }
  apply(p: Float64Array): number {
    this.aliens.forEach((a, i) => { a.centre.set(p[2 + i * 3], p[3 + i * 3], p[4 + i * 3]); });
    let k = this.oNodes;
    for (const n of this.nodes) n.visible = p[k++] > 0.5;
    for (const n of this.placed) { const e = n.matrixWorld.elements; for (let j = 0; j < 16; j++) e[j] = p[k + j]; k += 16; }
    for (const m of this.mats) {
      const s = m as THREE.MeshStandardMaterial & THREE.SpriteMaterial;
      if (s.color) s.color.setRGB(p[k], p[k + 1], p[k + 2]); if (s.emissive) s.emissive.setRGB(p[k + 3], p[k + 4], p[k + 5]);
      if (s.emissiveIntensity !== undefined) s.emissiveIntensity = p[k + 6]; s.opacity = p[k + 7]; if (s.rotation !== undefined) s.rotation = p[k + 8]; k += MAT;
    }
    for (const l of this.lights) { const e = l.matrixWorld.elements; for (let j = 0; j < 16; j++) e[j] = p[k + j]; l.intensity = p[k + 16]; l.color.setRGB(p[k + 17], p[k + 18], p[k + 19]); k += LIGHT; }
    for (const d of this.dyn) {
      const changed = p[k++] > 0.5, n = d.pos.array.length, nn = d.nrm ? d.nrm.array.length : 0;
      if (changed) { (d.pos.array as Float32Array).set(p.subarray(k, k + n)); d.pos.needsUpdate = true; if (d.nrm) { (d.nrm.array as Float32Array).set(p.subarray(k + n, k + n + nn)); d.nrm.needsUpdate = true; } }
      k += n + nn;
    }
    return p[0];
  }
}
