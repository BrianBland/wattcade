// Warms Spin-Fu's scene behind the loading screen as kit/warmScene does (its notes say why and how), minus its cost here:
// a draw of the whole scene per material, though 9 in 10 of those built no shader. One object of each kind gets a draw of
// its own, since that may build shaders. The rest only have shapes and textures to send, so they share draws.
import type * as THREE from 'three';
import { pace } from '../../kit/keptContext';
import { nextFrame } from '../../kit/sliced';
import { warmGroups } from '../../kit/warmScene';

const materialsOf = (o: THREE.Object3D): THREE.Material[] => [(o as THREE.Mesh).material ?? []].flat();
const isLight = (o: THREE.Object3D) => !!(o as THREE.Light).isLight;

/** What a material can change without another shader: names, values the shader reads as it runs, depth switches. */
const FREE = new Set(['uuid', 'name', 'version', 'userData', '_listeners', 'color', 'emissive', 'emissiveIntensity', 'opacity', 'uniforms', 'depthTest', 'depthWrite']);

/**
 * Objects of one kind share their shaders. It holds everything three.js picks a shader by (WebGLPrograms.getParameters,
 * WebGLShadowMap.getDepthMaterial) and, on purpose, whatever isn't known to be free: a new sort of object is then a kind
 * of its own, which costs one draw. `test/warm.test.ts` fails if this ever takes two kinds for one.
 */
export function shaderKind(o: THREE.Object3D): string {
  const d = o as THREE.InstancedMesh & { isSkinnedMesh?: boolean; isBatchedMesh?: boolean }, g = d.geometry;
  const value = (m: THREE.Material, v: unknown) => {
    const t = v as THREE.VideoTexture | null;
    if (t?.isTexture) return [!!t.isVideoTexture, t.channel, t.mapping, t.colorSpace, t.format].join();
    if (typeof v !== 'object') return String(v);
    try { return JSON.stringify(v); } catch { return m.uuid; }
  };
  const look = (m: THREE.Material) => Object.entries(m).map(([k, v]) => (FREE.has(k) ? '' : `${k}=${value(m, v)}`)).join() + m.customProgramCacheKey();
  return [
    o.type, d.isInstancedMesh, !!d.instanceColor, !!d.morphTexture, d.isSkinnedMesh, d.isBatchedMesh, o.castShadow, o.customDepthMaterial?.uuid, o.customDistanceMaterial?.uuid,
    Object.entries(g.attributes).map(([k, a]) => k + a.itemSize).sort(), Object.entries(g.morphAttributes).map(([k, a]) => k + a?.length), ...materialsOf(o).map(look),
  ].join('|');
}

/** One draw with only `list` showing (hidden ones too, lights as they are now). Everything is put back after it. */
function drawOnly(scene: THREE.Scene, list: readonly THREE.Object3D[], draw: () => void): void {
  const undo: Array<() => void> = [], lit = new Set<THREE.Object3D>(), on = new Set(list.flatMap(materialsOf)), seen = new Set<THREE.Material>();
  const set = <K extends 'visible' | 'frustumCulled'>(x: Record<K, boolean>, k: K, v: boolean) => { const was = x[k]; if (was !== v) { undo.push(() => { x[k] = was; }); x[k] = v; } };
  scene.traverseVisible((o) => { if (isLight(o)) lit.add(o); });
  scene.traverse((o) => {
    if (isLight(o) && !lit.has(o)) set(o, 'visible', false);
    for (const m of materialsOf(o)) if (!seen.has(m)) { seen.add(m); set(m, 'visible', on.has(m)); }
  });
  for (const o of list) { set(o, 'frustumCulled', false); for (let p: THREE.Object3D | null = o; p; p = p.parent) set(p, 'visible', true); }
  try { draw(); } finally { for (const u of undo.reverse()) u(); }
}

/** Most objects in one draw, and the milliseconds they may add to it before the next one gets half as many. */
const MOST = 16, EXTRA_MS = 16;
/** Frames to wait, all told, for a graphics context the browser took away before loading goes on without it. */
const LOST_FRAMES = 150;

/** Draw every material of `scene` (shown or hidden) at least once, one draw a frame (more after a Restart, whose shaders are
 *  there already). Resolves when done or cancelled. */
export async function warm(r: Pick<THREE.WebGLRenderer, 'render' | 'info' | 'getContext'>, scene: THREE.Scene, camera: THREE.Camera, cancelled: () => boolean): Promise<void> {
  const reps = warmGroups(scene).map((g) => g[0]!), kinds = new Set<string>(), first: THREE.Object3D[] = [], rest: THREE.Object3D[] = [];
  await nextFrame(); // whatever the caller just built had this frame already
  for (const o of reps) { const k = shaderKind(o); (kinds.has(k) ? rest : first).push(o); kinds.add(k); }
  const all = [...first, ...rest];
  const { budgetMs = 0 } = pace(r);
  let frame = -Infinity; // when the frame we are in began
  let single = 0; // the longest draw of one object that built nothing: what a draw costs on this device
  for (let i = 0, n = 0, lost = 0; i < all.length;) { // the first draw shows nothing: only the background and the empty shadow map
    if (performance.now() - frame >= budgetMs) { await nextFrame(); frame = performance.now(); }
    if (cancelled()) return;
    if (r.getContext().isContextLost()) { // what was sent is gone with it: start over once it is back
      if (++lost > LOST_FRAMES) return;
      i = n = 0; frame = -Infinity; continue;
    }
    const programs = r.info.programs?.length, start = performance.now();
    drawOnly(scene, all.slice(i, i + n), () => r.render(scene, camera));
    const ms = performance.now() - start, built = r.info.programs?.length !== programs;
    if (n === 1 && (!built || budgetMs)) single = Math.max(single, ms);
    i += n;
    // Back to one at a time after a shader nobody expected: more of its kind may follow. After a Restart three's side of a shader is all there is to build.
    n = !n || (!budgetMs && (i < first.length || built)) ? 1 : ms > single + EXTRA_MS ? Math.ceil(n / 2) : Math.min(MOST, n * 2);
  }
}
