import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createMeshPool } from './threeFx';

describe('games/kit/threeFx MeshPool', () => {
  it('caches geometries per key, reuses released meshes without allocating new ones, and disposes cleanly', () => {
    let built = 0;
    const pool = createMeshPool<'box' | 'sphere'>((kind) => {
      built++;
      return kind === 'box' ? new THREE.BoxGeometry(1, 1, 1) : new THREE.SphereGeometry(0.5, 6, 6);
    });
    const matA = new THREE.MeshBasicMaterial({ color: '#ff0000' });
    const matB = new THREE.MeshBasicMaterial({ color: '#00ff00' });

    const m1 = pool.acquire('box', matA);
    const m2 = pool.acquire('box', matB);
    expect(built).toBe(1);
    expect(m1.geometry).toBe(m2.geometry);

    pool.release(m1);
    expect(m1.visible).toBe(false);
    expect(pool.freeCount).toBe(1);

    const m3 = pool.acquire('sphere', matB);
    expect(m3).toBe(m1); // exact same THREE.Mesh reused from pool!
    expect(m3.visible).toBe(true);
    expect(m3.material).toBe(matB);
    expect(built).toBe(2);

    const spy = vi.spyOn(m3.geometry, 'dispose');
    pool.dispose();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(pool.freeCount).toBe(0);
    matA.dispose();
    matB.dispose();
  });
});
