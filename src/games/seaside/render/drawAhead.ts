// Shaders, textures and buffers for things about to come on the stage, sent to the graphics chip before they do. The
// number of lights is part of every lit shader, so a set that brings lights along means new shaders for everything in
// sight, all at once, on its first frame.
import * as THREE from 'three';
import { programKey } from '../../kit/warmScene';
import type { Work } from '../../kit/sliced';
import type { Stage } from '../stills/stage';
import { sceneTarget } from './post';

type Drawn = THREE.InstancedMesh; // (or a plain mesh, without the instance fields)

/** Work per frame on a set that is made ready (ms). */
const SLICE_MS = 2;

/** A set that can be made before it's needed: `work` builds it (out of sight), `send` then hands it to the graphics chip. */
interface AheadSet { readonly work: Work; readonly send: Work; dispose(): void }

/** A frame's share of making `set` ready. Null when it could not be built: whoever needs it then starts over. */
export function readyAhead<S extends AheadSet>(set: S, name: string): S | null {
  const until = performance.now() + SLICE_MS;
  try {
    do if (set.work.next().done) { set.send.next(); break; } while (performance.now() < until);
    return set;
  } catch (e) {
    console.warn(`Seaside: ${name} could not be built ahead`, e);
    set.dispose(); return null;
  }
}

/** A stand-in for `o`: it shares its geometry and material, and is drawn wherever the camera looks. */
function copyOf(o: Drawn): Drawn {
  const c = o.clone(false);
  c.visible = true; c.frustumCulled = false; c.count = 1;
  return c;
}

/**
 * Get everything in `arriving` ready to be shown on `stage`, in the lights that are on now: a thing a frame. First every
 * shader is asked for; then a copy of each thing, shrunk to nothing, joins the stage for one frame, so that frame does
 * what the thing's own first one would (its buffers, its shadow) without a pixel of it showing.
 */
export function* stageAhead({ renderer, scene, camera }: Pick<Stage, 'renderer' | 'scene' | 'camera'>, arriving: THREE.Object3D): Work {
  const copies: Drawn[] = [], target = sceneTarget(1, 1), lost = () => renderer.getContext().isContextLost();
  arriving.traverse((o) => { if ((o as Drawn).material) copies.push(copyOf(o as Drawn)); });
  try {
    for (const o of copies) {
      if (lost()) return; // it comes back empty: what is needed is then made as it is drawn
      const was = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      try { renderer.compile(o, camera, scene); } finally { renderer.setRenderTarget(was); }
      yield;
    }
    for (const o of copies) {
      if (lost()) return;
      o.scale.setScalar(0); scene.add(o);
      yield;
      o.removeFromParent();
    }
  } finally { // (also when it is called off half way)
    target.dispose();
    for (const o of copies) { o.removeFromParent(); if (o.isInstancedMesh) o.dispose(); } // its own few numbers
  }
}

/**
 * Draw what `stage` needs from the moment `arriving` (on it already, but hidden) is shown: a thing a piece, each alone,
 * out of sight and on a single pixel. First every shader is asked for, then every thing is drawn, so the browser has
 * had time to compile. What to draw, and in which lights, is read off the objects themselves; none of them is touched.
 * What is in sight already comes last, as it is by then: land that was still fading in has its lasting materials.
 * (For worlds without shadows: with them, the copy of the sun would want a shadow map of its own.)
 */
export function* drawAhead({ renderer, scene, camera }: Pick<Stage, 'renderer' | 'scene' | 'camera'>, arriving: THREE.Object3D): Work {
  // the lights of that moment, in a scene of their own: the stage's own light setup stays as it is
  const lit = new THREE.Scene(), light = (o: THREE.Object3D) => { if ((o as THREE.Light).isLight) lit.add(o.clone(false)); };
  lit.fog = scene.fog; lit.matrixWorldAutoUpdate = false;
  scene.traverseVisible(light);
  for (const c of arriving.children) c.traverseVisible(light);

  const copies: Drawn[] = [], pixel = sceneTarget(1, 1);
  const copy = (o: Drawn, coloured = false) => {
    const c = copyOf(o);
    if (coloured) c.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
    copies.push(c);
    return c;
  };
  const coming = () => {
    const things: Drawn[] = [];
    arriving.traverse((x) => {
      const o = x as Drawn;
      if (o.material) things.push(copy(o));
      if (o.isInstancedMesh && !o.instanceColor) things.push(copy(o, true)); // particles take their colours with their first use
    });
    return things;
  };
  const here = () => { // one of each kind; unlit ones already have the shader they keep
    const kinds = new Map<string, Drawn>();
    scene.traverseVisible((x) => {
      const o = x as Drawn;
      if (o.material && [o.material].flat().some((m) => (renderer.properties.get(m) as { needsLights?: boolean }).needsLights !== false)) kinds.set(programKey(o), o);
    });
    return [...kinds.values()].map((o) => copy(o));
  };

  try {
    for (const list of [coming, here]) {
      const things = list();
      yield;
      for (const draw of [false, true]) for (const o of things) {
        if (renderer.getContext().isContextLost()) return; // it comes back empty: what is needed is then made as it is drawn
        const was = renderer.getRenderTarget();
        renderer.setRenderTarget(pixel);
        try {
          if (draw) { lit.add(o); renderer.render(lit, camera); } else renderer.compile(o, camera, lit);
        } finally { o.removeFromParent(); renderer.setRenderTarget(was); }
        yield;
      }
    }
  } finally { // (also when it is called off half way)
    pixel.dispose();
    for (const o of copies) if (o.isInstancedMesh) o.dispose(); // its own few numbers
  }
}
