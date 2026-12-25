import type * as THREE from 'three';
import { expect, it } from 'vitest';
import { voxelMaterial } from '../voxel/three';
import { TerrainLOD } from '../world/terrainLOD';
import { flatCorridor, flatWorld } from './fixtures';

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
const CHUNKS = ['begin_vertex', 'lights_fragment_end', 'clipping_planes_fragment', 'color_fragment'].map((c) => `#include <${c}>`).join('\n');
/** What three.js gets from a material when it asks for its shader. */
function compile(m: THREE.Material): Shader {
  const sh: Shader = { uniforms: {}, vertexShader: CHUNKS, fragmentShader: CHUNKS };
  m.onBeforeCompile(sh as never, null as never);
  return sh;
}

/** three.js's bookkeeping: a shader is compiled for the first material drawn with its key and thrown away with the last one disposed. */
class Shaders {
  compiled = 0;
  users = new Map<string, number>();
  drawn = new Map<THREE.Material, Shader>();
  draw(m: THREE.Material) {
    if (this.drawn.has(m)) return;
    const key = m.type + m.customProgramCacheKey(), n = this.users.get(key) ?? 0;
    if (!n) this.compiled++;
    this.users.set(key, n + 1);
    this.drawn.set(m, compile(m));
    const gone = () => {
      m.removeEventListener('dispose', gone);
      this.drawn.delete(m);
      const left = this.users.get(key)! - 1;
      if (left) this.users.set(key, left); else this.users.delete(key);
    };
    m.addEventListener('dispose', gone);
  }
}

const meshes = (g: THREE.Object3D) => { const out: THREE.Mesh[] = []; g.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); }); return out; };

it('compiles each shader once over a stretch of riding, however many patches of land dissolve', async () => {
  const world = flatWorld({ bounds: { x0: -32, x1: 32, z0: -96, z1: 16 }, corridor: { ...flatCorridor, range: 60, graded: { end: 40 } } });
  const T = new TerrainLOD(world, { workers: 0, water: { time: { value: 0 }, amp: 0 } }), gpu = new Shaders();
  const seen = new Set<string>(), patchOf = new WeakMap<THREE.Material, THREE.Object3D>(), progress = new Map<THREE.Object3D, THREE.Vector2>();
  let dissolves = 0, most = 0, still = 0, kept = 0;
  for (let i = 0; i < 120; i++) { // 12 s at 7 m/s
    T.update({ x: 0, y: 1.5, z: -i * 0.7 }, i * 0.1, { routeS: i * 0.7, speed: 7 });
    if (!i) await T.whenReady();
    const users = new Set<THREE.Material>(), now = new Map<THREE.Object3D, THREE.Vector2>();
    for (const m of meshes(T.root)) {
      const mat = m.material as THREE.Material, patch = m.parent!;
      gpu.draw(mat);
      seen.add(mat.customProgramCacheKey());
      const u = gpu.drawn.get(mat)!.uniforms;
      expect(u.uVox.value).toBe(m.userData.voxel);
      if (!u.uFade) continue;
      expect(users.has(mat), 'a dissolve material on two meshes').toBe(false);
      users.add(mat);
      expect(patchOf.get(mat) ?? patch, 'three.js draws in the order materials were made: a used one changes the picture').toBe(patch);
      patchOf.set(mat, patch);
      const f = (u.uFade.value as THREE.Vector2).clone(), before = progress.get(patch);
      if (now.has(patch)) { expect(f, 'one patch, one progress').toEqual(now.get(patch)); continue; }
      now.set(patch, f);
      if (before?.y === f.y) expect(f.x).toBeCloseTo(before.x + 0.2, 5); // 0.1 s of a 0.5 s dissolve
      else { dissolves++; expect(f.x, 'starts from nothing').toBe(0); }
    }
    progress.clear(); now.forEach((v, k) => progress.set(k, v));
    most = Math.max(most, now.size);
    if (!now.size) { still++; kept = Math.max(kept, [...gpu.drawn.values()].filter((sh) => sh.uniforms.uFade).length); }
  }
  expect(dissolves).toBeGreaterThan(20);
  expect(most, 'some at the same time').toBeGreaterThan(2);
  expect(still, 'and moments without any').toBeGreaterThan(10);
  expect(gpu.compiled, 'no shader is compiled twice').toBe(seen.size);
  expect(kept, 'one finished dissolve material for each shader').toBe(2);
  expect(seen.size).toBe(4); // road and land, plain and dissolving
  T.dispose();
  expect(gpu.drawn.size, 'materials left behind').toBe(0);
  expect(gpu.users.size, 'shaders left behind').toBe(0);
});

it('shares a shader only between materials with the same shader text', () => {
  const time = { value: 0 }, fade = { value: null as never }, texts = new Map<string, string>();
  let shared = 0;
  for (const size of [0.25, 8]) for (const jitter of [0, 0.1]) for (const baked of [false, true]) for (const frame of [false, true])
    for (const f of [undefined, fade]) for (const wave of [undefined, { time, amp: 0.05 }, { time, amp: 0.09 }]) for (const detail of [undefined, false]) {
      const m = voxelMaterial({ size, jitter, baked, frame, fade: f, wave, detail }), sh = compile(m), key = m.customProgramCacheKey(), text = sh.vertexShader + sh.fragmentShader;
      expect(sh.uniforms.uVox.value).toBe(size);
      if (texts.has(key)) { shared++; expect(texts.get(key)).toBe(text); } else texts.set(key, text);
    }
  expect(texts.size).toBe(2 * 2 * 2 * 3);
  expect(new Set(texts.values()).size).toBe(texts.size);
  expect(shared).toBe(texts.size * 7);
});
