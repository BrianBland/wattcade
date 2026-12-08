import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createMeshPool, fogDensityForDistance, fogRangeForDistance } from './threeFx';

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

  it('fogDensityForDistance() preserves optical depth on portrait pullback and enforces optional cap', () => {
    const base = 0.02;
    const land = fogDensityForDistance(base, 68, 68);
    const port = fogDensityForDistance(base, 68, 108.8); // 1.6x portrait pullback
    expect(land).toBeCloseTo(base, 6);
    expect(port).toBeLessThan(land);
    expect(port * 108.8).toBeCloseTo(land * 68, 5);
    // Optional cap keeps heavy fog silhouettes legible
    const capped = fogDensityForDistance(0.05, 68, 108.8, 1.4);
    expect(capped * 108.8).toBeCloseTo(1.4, 5);
  });

  it('fogRangeForDistance() shifts linear fog outward by camera pullback while keeping span intact', () => {
    const land = fogRangeForDistance(380, 1150, 145, 145);
    const port = fogRangeForDistance(380, 1150, 145, 200);
    expect(land).toEqual({ near: 380, far: 1150 });
    expect(port).toEqual({ near: 435, far: 1205 });
    expect(port.near - 200).toBe(land.near - 145);
    expect(port.far - port.near).toBe(land.far - land.near);
  });
});
