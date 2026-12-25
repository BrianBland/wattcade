import * as THREE from 'three';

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
