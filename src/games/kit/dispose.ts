import * as THREE from 'three';
import { keepContext, quickRestart } from './keptContext';

/** Frees everything drawable under `roots` once (geometry, materials and their textures, instance buffers) and detaches the roots. */
export function disposeTree(...roots: THREE.Object3D[]): void {
  const owned = new Set<{ dispose(): void }>();
  for (const root of roots) {
    root.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh;
      if (geometry) owned.add(geometry);
      for (const m of material ? [material].flat() : []) {
        owned.add(m);
        for (const value of Object.values(m)) if (value instanceof THREE.Texture) owned.add(value);
      }
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    root.removeFromParent();
  }
  owned.forEach((x) => x.dispose());
}

/**
 * Give back everything a game's WebGL renderer holds, the moment the rider leaves (nothing to do before it is mounted).
 * `dispose()` alone isn't enough: three's shared lighting texture (standard materials) and sprite geometry keep every
 * renderer that ever drew them reachable, so its graphics memory would stay until the page closes.
 * On a Restart the context stays for the ride that starts next (keptContext.ts).
 */
export function releaseRenderer(renderer: THREE.WebGLRenderer | null | undefined): void {
  if (!renderer || keepContext(renderer)) return;
  const canvas = renderer.domElement;
  renderer.dispose(); // first: it takes off three's own "context lost" handler
  canvas.remove(); // off the page before it goes blank, and no longer holding on to the page around it
  canvas.width = canvas.height = 1; // before the loss: a lost context ignores a resize
  if (!renderer.getContext().isContextLost()) renderer.forceContextLoss(); // the browser may have taken it already
}

/** For the games that only disposed their renderer before quick Restarts: they still do with those switched off. */
export function endRenderer(renderer: THREE.WebGLRenderer | null | undefined): void {
  if (quickRestart()) { releaseRenderer(renderer); return; }
  renderer?.dispose();
  renderer?.domElement.remove();
}
