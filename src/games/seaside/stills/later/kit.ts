// Shared kit for the later-story stills: one palette, a voxel-by-callback filler, lit + glowing layers, FP bars.
import * as THREE from 'three';
import { VoxelGrid } from '../../voxel/grid';
import { hash2 as rnd } from '../../voxel/noise';
import { clusteredMeshesWork, voxelMaterial } from '../../voxel/three';
import { finish, type Work } from '../../../kit/sliced';
import { LATER, L } from '../../world/laterPalette';
import { addGridWork, type Stage } from '../stage';

export { L };

/** Lit voxels: greedy-merged, per-cube noise in the shader. */
export function addLit(...a: Parameters<typeof addLitWork>) { return finish(addLitWork(...a)); }
/** `addLit` in pieces (see kit/sliced). */
export function addLitWork(st: Stage, name: string, g: VoxelGrid, jitter = 0.08, shadows = { cast: true, receive: true }, parent: THREE.Object3D = st.scene) {
  return addGridWork(st, name, g, { palette: LATER.linear, greedy: true }, parent, shadows, voxelMaterial({ size: g.size, jitter, origin: g.origin }));
}

/** Glowing voxels: unlit and brighter than white (the post bloom turns them into light). */
export function addGlow(...a: Parameters<typeof addGlowWork>) { return finish(addGlowWork(...a)); }
/** `addGlow` in pieces (see kit/sliced). */
export function* addGlowWork(st: Stage, name: string, g: VoxelGrid, intensity = 2.2, parent: THREE.Object3D = st.scene): Work<THREE.Group> {
  const pal = LATER.linear.map((v) => v * intensity);
  const built = yield* clusteredMeshesWork(g, { palette: pal, greedy: true }, new THREE.MeshBasicMaterial({ vertexColors: true }));
  const grp = new THREE.Group(); built.meshes.forEach((m) => grp.add(m)); parent.add(grp);
  st.stats.push(`${name}: ${built.faces.toLocaleString()} glow faces`);
  return grp;
}

export { rnd };

/** Instanced glowing (or lit) cubes for particles; call set(i, …) each frame, then commit(n). */
export class Particles {
  readonly mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private sc = new THREE.Vector3(); private c = new THREE.Color();
  constructor(st: Stage, max: number, opts: { lit?: boolean; intensity?: number; parent?: THREE.Object3D } = {}) {
    const mat = opts.lit ? new THREE.MeshLambertMaterial({ color: 0xffffff }) : new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(opts.intensity ?? 2.2), fog: false });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, max);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    (opts.parent ?? st.scene).add(this.mesh);
  }
  /** Cube at p, size s (or [sx,sy,sz]), optional rotation (Euler y/x), palette colour index. */
  set(i: number, p: readonly number[], s: number | readonly number[], colorIdx: number, rot: readonly number[] = [0, 0, 0]) {
    this.v.set(p[0], p[1], p[2]);
    this.q.setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
    if (typeof s === 'number') this.sc.setScalar(s); else this.sc.set(s[0], s[1], s[2]);
    this.m.compose(this.v, this.q, this.sc);
    this.mesh.setMatrixAt(i, this.m);
    this.c.setRGB(LATER.linear[colorIdx * 3], LATER.linear[colorIdx * 3 + 1], LATER.linear[colorIdx * 3 + 2], THREE.LinearSRGBColorSpace);
    this.mesh.setColorAt(i, this.c);
  }
  commit(n: number) { this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true; }
}

/** Scale the brightness of every unlit glow material under a group (for pulsing). */
export function setGlow(grp: THREE.Object3D, k: number) {
  grp.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; if (m && (m as THREE.Material).type === 'MeshBasicMaterial') m.color.setScalar(k); });
}

/** A deterministic smooth wobble in [-1, 1] (sum of sines), for shakes and flicker. */
export const wob = (t: number, seed = 0) => (Math.sin(t * 7.1 + seed) + Math.sin(t * 13.3 + seed * 2.1) * 0.6 + Math.sin(t * 23.7 + seed * 3.7) * 0.3) / 1.9;
