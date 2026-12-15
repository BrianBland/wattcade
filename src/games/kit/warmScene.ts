// Warm a three.js scene a little at a time, so loading a game never freezes the page that is still running.
// Renderer-only (imports three types): sims must NEVER import src/games/kit/*.
//
// The first draw of a scene compiles a shader program for every distinct material it shows (plus shadow-depth and
// post-processing variants) and uploads its textures and buffers. three's `compileAsync` covers only part of that: it
// misses shadow passes, post-processing passes, the render-target variants a composer draws with (those output linear
// colour, so they are different programs) and instanced meshes before their first update (empty bounds, so culled),
// and on GPUs without KHR_parallel_shader_compile it still links every program at once on the first draw.
// `warmScene` instead draws the scene the game's own way (`draw`), showing one kind of object at a time (hidden ones
// too, so they don't stall the ride when they first appear), and spreads those draws over frames within a time
// budget. Each draw compiles exactly what a real frame will need, and the first real frame finds everything ready.
import type * as THREE from 'three';

export interface WarmSceneOpts {
  /** Milliseconds of warming per frame before yielding to the page (default 8; at least one draw per frame). */
  budgetMs?: number;
  /** At most this many draws per frame (default 2): each is a whole frame of GPU work (post-processing and all), which
   *  the page's own frame has to share the GPU with, and the CPU budget can't see. */
  maxPerFrame?: number;
  /** Stop early (the renderer was unmounted). */
  cancelled?: () => boolean;
  /** Wait for the next frame (default: requestAnimationFrame, or 50 ms when the page is hidden). */
  nextFrame?: () => Promise<void>;
  now?: () => number;
}

type Drawable = THREE.Object3D & {
  material?: THREE.Material | THREE.Material[]; geometry?: THREE.BufferGeometry;
  isMesh?: boolean; isLine?: boolean; isPoints?: boolean; isSprite?: boolean;
  isInstancedMesh?: boolean; isSkinnedMesh?: boolean; isBatchedMesh?: boolean; instanceColor?: unknown;
};

const isDrawable = (o: THREE.Object3D): o is Drawable => {
  const d = o as Drawable;
  return !!(d.isMesh || d.isLine || d.isPoints || d.isSprite);
};
const isLight = (o: THREE.Object3D) => !!(o as THREE.Object3D & { isLight?: boolean }).isLight;
const materialsOf = (o: THREE.Object3D): THREE.Material[] => {
  const m = (o as Drawable).material;
  return Array.isArray(m) ? m : m ? [m] : [];
};

/** What decides the programs an object draws with: its kind, its materials and the geometry features shaders key on. */
export function programKey(o: THREE.Object3D): string {
  const d = o as Drawable;
  const g = d.geometry;
  const geo = g ? `${Object.keys(g.morphAttributes ?? {}).join('+')}|${g.attributes?.tangent ? 't' : ''}${g.attributes?.color ? 'c' : ''}` : '';
  return [
    o.type, d.isInstancedMesh ? (d.instanceColor ? 'ic' : 'i') : '', d.isSkinnedMesh ? 's' : '', d.isBatchedMesh ? 'b' : '',
    o.castShadow ? 'cs' : '', o.receiveShadow ? 'rs' : '', geo, materialsOf(o).map((m) => m.uuid).join(','),
  ].join(':');
}

/** Every drawable object under `root` (shown or hidden), grouped by `programKey`: one group per set of programs. */
export function warmGroups(root: THREE.Object3D): THREE.Object3D[][] {
  const groups = new Map<string, THREE.Object3D[]>();
  root.traverse((o) => {
    if (!isDrawable(o) || !materialsOf(o).length) return;
    const k = programKey(o);
    const g = groups.get(k);
    if (g) g.push(o); else groups.set(k, [o]);
  });
  return [...groups.values()];
}

const defaultNextFrame = () => new Promise<void>((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; resolve(); } };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 50);
});

/**
 * Draw `roots` with `draw` (the game's own render call: composer, extra passes and all) once with nothing on, then
 * once per program group with only that group's first object showing, a draw or two per frame.
 *
 * Objects are switched off through `material.visible` (which three's shadow pass honours too), so the scene graph is
 * untouched; a hidden object being warmed has its own and its parents' `visible` turned on for its draw (lights that
 * are off now stay off, since light counts are part of every program) and frustum culling off (an instanced mesh
 * before its first update has empty bounds). Everything is put back after each draw. Resolves when done (or
 * cancelled); returns how many draws it made.
 */
export async function warmScene(roots: THREE.Object3D | THREE.Object3D[], draw: () => void, opts: WarmSceneOpts = {}): Promise<number> {
  const budget = opts.budgetMs ?? 8, maxPerFrame = Math.max(1, opts.maxPerFrame ?? 2);
  const now = opts.now ?? (() => performance.now());
  const nextFrame = opts.nextFrame ?? defaultNextFrame;
  const cancelled = opts.cancelled ?? (() => false);
  const list = Array.isArray(roots) ? roots : [roots];
  const reps: THREE.Object3D[] = [];
  const mats = new Map<THREE.Material, boolean>(); // every material in play -> its own visible flag
  const lights: THREE.Object3D[] = [];
  const litNow = new Set<THREE.Object3D>();
  for (const r of list) {
    for (const g of warmGroups(r)) {
      reps.push(g[0]!);
      for (const o of g) for (const m of materialsOf(o)) if (!mats.has(m)) mats.set(m, m.visible);
    }
    r.traverse((o) => { if (isLight(o)) lights.push(o); });
    r.traverseVisible((o) => { if (isLight(o)) litNow.add(o); });
  }
  // pass 0 draws nothing but the background and post-processing; then one group per pass
  const passes: Array<THREE.Object3D | null> = [null, ...reps];
  let frameStart = now(), drawn = 0, inFrame = 0;
  for (const rep of passes) {
    if (cancelled()) return drawn;
    const flipped: Array<[THREE.Object3D, boolean]> = [];
    const set = (o: THREE.Object3D, v: boolean) => { if (o.visible !== v) { flipped.push([o, o.visible]); o.visible = v; } };
    for (const m of mats.keys()) m.visible = false;
    let culled = false;
    if (rep) {
      for (let o: THREE.Object3D | null = rep; o; o = o.parent) set(o, true);
      for (const l of lights) if (!litNow.has(l)) set(l, false);
      for (const m of materialsOf(rep)) m.visible = true;
      culled = rep.frustumCulled; rep.frustumCulled = false;
    }
    try { draw(); } finally {
      for (const [m, v] of mats) m.visible = v;
      for (let k = flipped.length - 1; k >= 0; k--) flipped[k]![0].visible = flipped[k]![1];
      if (rep) rep.frustumCulled = culled;
    }
    drawn++; inFrame++;
    if (inFrame >= maxPerFrame || now() - frameStart >= budget) { await nextFrame(); frameStart = now(); inFrame = 0; }
  }
  return drawn;
}

/**
 * Run `frame` (the game's own render of the first snapshot) with `renderer`'s draws switched off, so whatever it builds
 * lazily on its first frame (enemies, rigs, effects) exists before `warmScene` looks at the scene.
 */
export function withoutDrawing(renderer: { render: (...args: never[]) => void }, frame: () => void): void {
  const own = Object.prototype.hasOwnProperty.call(renderer, 'render'), draw = renderer.render;
  renderer.render = () => {};
  try { frame(); } finally {
    if (own) renderer.render = draw; else delete (renderer as { render?: unknown }).render;
  }
}
