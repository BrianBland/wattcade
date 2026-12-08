// Opt-in Three.js renderer configuration and allocation-free FX mesh pooling for 3D Wattcade games.
// Renderer-only (imports three): sims must NEVER import src/games/kit/*.
import * as THREE from 'three';

export interface ThreeRendererOpts {
  /** Cap device pixel ratio to protect mobile/iPad thermals & 1% lows (default: 2). */
  maxDpr?: number;
  /** Enable soft shadow maps (default: true). */
  shadows?: boolean;
  /** Enable ACESFilmicToneMapping for punchy highlight roll-off (default: false — opt-in per art direction). */
  aces?: boolean;
  /** Tone mapping exposure when `aces` is true (default: 1.1). */
  exposure?: number;
}

/** Apply consistent, thermal-safe WebGLRenderer defaults across 3D Wattcade games. */
export function configureThreeRenderer(
  renderer: THREE.WebGLRenderer,
  width: number,
  height: number,
  opts: ThreeRendererOpts = {},
): void {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  renderer.setPixelRatio(Math.min(dpr, opts.maxDpr ?? 2));
  renderer.setSize(Math.max(1, width), Math.max(1, height));
  if (opts.shadows ?? true) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  if (opts.aces) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = opts.exposure ?? 1.1;
  }
}

/**
 * Generic zero-allocation Three.js FX mesh pool + shared geometry cache.
 * Eliminates per-frame `new BufferGeometry()` / `.dispose()` GC hitches for debris, particles, and decals.
 */
export interface MeshPool<TKey extends string> {
  /** Retrieve (or build once & cache) the shared BufferGeometry for `key`. */
  geometry(key: TKey): THREE.BufferGeometry;
  /** Borrow a pooled THREE.Mesh bound to the shared geometry for `key` and `material`. */
  acquire(key: TKey, material: THREE.Material): THREE.Mesh;
  /** Return a mesh to the free pool (hides it; never disposes the shared geometry!). */
  release(mesh: THREE.Mesh): void;
  /** Number of currently parked reusable meshes in the pool. */
  readonly freeCount: number;
  /** Dispose every cached geometry and clear the pool (call once in renderer.unmount()). */
  dispose(): void;
}

export function createMeshPool<TKey extends string>(
  buildGeo: (key: TKey) => THREE.BufferGeometry,
  opts: { receiveShadow?: boolean; castShadow?: boolean } = {},
): MeshPool<TKey> {
  const geos = new Map<TKey, THREE.BufferGeometry>();
  const free: THREE.Mesh[] = [];

  function geometry(key: TKey): THREE.BufferGeometry {
    let g = geos.get(key);
    if (!g) {
      g = buildGeo(key);
      geos.set(key, g);
    }
    return g;
  }

  return {
    geometry,
    acquire(key: TKey, material: THREE.Material): THREE.Mesh {
      const geo = geometry(key);
      const reused = free.pop();
      if (reused) {
        reused.geometry = geo;
        reused.material = material;
        reused.visible = true;
        reused.scale.set(1, 1, 1);
        reused.rotation.set(0, 0, 0);
        return reused;
      }
      const mesh = new THREE.Mesh(geo, material);
      if (opts.receiveShadow) mesh.receiveShadow = true;
      if (opts.castShadow) mesh.castShadow = true;
      return mesh;
    },
    release(mesh: THREE.Mesh): void {
      mesh.visible = false;
      free.push(mesh);
    },
    get freeCount(): number {
      return free.length;
    },
    dispose(): void {
      free.length = 0;
      for (const g of geos.values()) g.dispose();
      geos.clear();
    },
  };
}

/**
 * Scale a Three.js `FogExp2` density inversely when a camera pulls back (e.g. portrait aspect ratio or wide zoom)
 * so optical depth `density * camDist` stays constant instead of collapsing into a whiteout.
 */
export function fogDensityForDistance(
  baseDensity: number,
  baseDist: number,
  camDist: number,
  maxOpticalDepth?: number,
): number {
  if (!(baseDensity > 0)) return 0;
  const dist = Math.max(1e-3, camDist);
  const scale = baseDist > 0 ? baseDist / Math.max(baseDist, dist) : 1;
  let density = baseDensity * scale;
  if (maxOpticalDepth !== undefined && maxOpticalDepth > 0) {
    density = Math.min(density, maxOpticalDepth / dist);
  }
  return density;
}

/**
 * Shift a linear `THREE.Fog(color, near, far)` range outward when a camera pulls back (e.g. portrait aspect ratio)
 * so the subject-to-fog distance stays constant instead of pushing horizon scenery into fog.
 */
export function fogRangeForDistance(
  baseNear: number,
  baseFar: number,
  baseDist: number,
  camDist: number,
): { near: number; far: number } {
  const pullback = Math.max(0, camDist - baseDist);
  const near = Math.max(0, baseNear + pullback);
  const far = Math.max(near + 1, baseFar + pullback);
  return { near, far };
}
