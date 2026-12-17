// Lightweight single-draw-call biome ambient particle layer (embers, spores, fireflies, sparks, canyon dust).
// One InstancedMesh of soft camera-facing billboards with zero per-frame allocations; respects reducedMotion.
import * as THREE from './three';
import type { ZoneId } from './zones';
import { rng } from './util';

export interface AtmoStyle {
  count: number;
  colorA: number;
  colorB: number;
  additive: boolean;
  opacity: number;
  sizeMin: number;
  sizeMax: number;
  vx: number;
  vy: number;
  vz: number;
  sway: number;
  pulse: number;
  maxH: number;
}

export const ATMO_STYLES: Record<ZoneId, AtmoStyle> = {
  outpost:   { count: 54, colorA: 0xe6cfa8, colorB: 0xffe4b4, additive: false, opacity: 0.32, sizeMin: 0.06, sizeMax: 0.12, vx: 0.24, vy: 0.05, vz: 0.14, sway: 0.28, pulse: 0.2,  maxH: 2.6 },
  scrapyard: { count: 64, colorA: 0xff9a3e, colorB: 0xffdf9c, additive: true,  opacity: 0.55, sizeMin: 0.05, sizeMax: 0.11, vx: 0.18, vy: 0.30, vz: 0.10, sway: 0.35, pulse: 0.45, maxH: 2.8 },
  badlands:  { count: 60, colorA: 0xe8cda0, colorB: 0xfff0cc, additive: false, opacity: 0.34, sizeMin: 0.07, sizeMax: 0.14, vx: 0.52, vy: 0.04, vz: 0.24, sway: 0.22, pulse: 0.15, maxH: 2.4 },
  volcanic:  { count: 78, colorA: 0xff6e1a, colorB: 0xffcc52, additive: true,  opacity: 0.78, sizeMin: 0.06, sizeMax: 0.13, vx: 0.16, vy: 0.46, vz: 0.12, sway: 0.42, pulse: 0.5,  maxH: 3.2 },
  overgrown: { count: 64, colorA: 0xb6ee64, colorB: 0xffe680, additive: true,  opacity: 0.58, sizeMin: 0.06, sizeMax: 0.12, vx: 0.10, vy: 0.08, vz: 0.08, sway: 0.48, pulse: 0.55, maxH: 2.4 },
  blight:    { count: 76, colorA: 0xc258ff, colorB: 0xf4a6ff, additive: true,  opacity: 0.68, sizeMin: 0.06, sizeMax: 0.14, vx: 0.12, vy: 0.22, vz: 0.10, sway: 0.45, pulse: 0.45, maxH: 2.9 },
};

let glowTex: THREE.CanvasTexture | null = null;
function moteTex(): THREE.CanvasTexture | null {
  if (glowTex || typeof document === 'undefined') return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.32, 'rgba(255,255,255,0.72)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.18)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  return (glowTex = new THREE.CanvasTexture(c));
}

interface Mote { x0: number; y0: number; z0: number; size: number; phase: number; speed: number; }

const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _col = new THREE.Color();
const _cA = new THREE.Color();
const _cB = new THREE.Color();

export class BiomeAtmosphere {
  readonly mesh: THREE.InstancedMesh;
  readonly style: AtmoStyle;
  private readonly motes: Mote[] = [];
  private readonly x0: number; private readonly dx: number;
  private readonly z0: number; private readonly dz: number;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly geo: THREE.PlaneGeometry;

  constructor(
    zone: ZoneId,
    bounds: { x0: number; x1: number; z0: number; z1: number },
    private readonly groundAt: (x: number, z: number) => number,
    seed = 701,
  ) {
    this.style = ATMO_STYLES[zone] ?? ATMO_STYLES.outpost;
    this.x0 = bounds.x0; this.dx = Math.max(1, bounds.x1 - bounds.x0);
    this.z0 = bounds.z0; this.dz = Math.max(1, bounds.z1 - bounds.z0);
    const R = rng(seed);
    this.geo = new THREE.PlaneGeometry(1, 1);
    this.mat = new THREE.MeshBasicMaterial({
      map: moteTex(),
      color: 0xffffff,
      transparent: true,
      opacity: this.style.opacity,
      depthWrite: false,
      blending: this.style.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, this.style.count);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 4;
    _cA.setHex(this.style.colorA); _cB.setHex(this.style.colorB);
    for (let i = 0; i < this.style.count; i++) {
      this.motes.push({
        x0: R(),
        y0: R(),
        z0: R(),
        size: this.style.sizeMin + R() * (this.style.sizeMax - this.style.sizeMin),
        phase: R() * Math.PI * 2,
        speed: 0.72 + R() * 0.56,
      });
      _col.copy(_cA).lerp(_cB, R());
      // Boost additive embers/spores slightly above 1.0 so the bloom pass gives them a soft halo
      if (this.style.additive) _col.multiplyScalar(1.35);
      this.mesh.setColorAt(i, _col);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(t: number, camera: THREE.Camera, reducedMotion = false) {
    const st = this.style, q = camera.quaternion;
    const effT = reducedMotion ? t * 0.05 : t;
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i], tm = effT * m.speed;
      const ux = ((m.x0 + (tm * st.vx) / this.dx) % 1 + 1) % 1;
      const uz = ((m.z0 + (tm * st.vz) / this.dz) % 1 + 1) % 1;
      const uy = ((m.y0 + (tm * st.vy) / st.maxH) % 1 + 1) % 1;
      const x = this.x0 + ux * this.dx + Math.sin(tm * 1.15 + m.phase) * st.sway;
      const z = this.z0 + uz * this.dz + Math.cos(tm * 0.92 + m.phase * 1.3) * st.sway;
      const g = this.groundAt(x, z);
      const y = g + 0.14 + uy * st.maxH;
      // Smooth fade in near ground and fade out near ceiling so particles never pop
      const edgeFade = Math.sin(uy * Math.PI);
      const flicker = reducedMotion ? 0.9 : 1 - st.pulse * 0.5 + st.pulse * 0.5 * Math.sin(tm * 3.8 + m.phase * 2.1);
      const s = m.size * (0.25 + 0.75 * edgeFade) * flicker;
      _pos.set(x, y, z);
      _scl.set(s, s, s);
      _mat.compose(_pos, q, _scl);
      this.mesh.setMatrixAt(i, _mat);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
