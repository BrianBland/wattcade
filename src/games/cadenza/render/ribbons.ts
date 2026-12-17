import * as THREE from 'three';
import { craftGeometry, type Craft } from './craft';
import { U } from './look';

/**
 * Waveform ribbons (art pass; Art Lab ships r1f3 / r1f4): flat additive ribbons trailing back from the engines, drawn
 * by the music. Each keeps a 40 Hz history of its band's hit envelope (`U.uHits`), so the trail is the waveform.
 * Lancer: left engine = lows in the accent, right = mids in accent 2. Manta: inner pair = lows in the accent, outer pair
 * = hats in white. Lives in the craft's hull group (disposed with the craft).
 */
const N = 48, STEP = 0.22, RATE = 40;
const WHITE = new THREE.Color(0.9, 0.95, 1);

interface Ribbon { geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; hist: Float32Array; x: number; y: number; z: number; band: 0 | 1 | 2; width: number; amp: number; color: () => THREE.Color }

export const hasRibbons = (kind: string) => kind === 'lancer' || kind === 'manta';

export class ShipRibbons {
  private ribbons: Ribbon[] = []; private meshes: THREE.Mesh[] = []; private acc = 0; private phase = 0;
  private mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  constructor(readonly craft: Craft, kind: 'lancer' | 'manta') {
    const e = craftGeometry(kind).engines, acc = () => U.uAcc.value, acc2 = () => U.uAcc2.value;
    if (kind === 'lancer') {
      this.add(e[0][0], e[0][1], e[0][3] + 0.1, 0, 0.13, acc, 0.8);
      this.add(e[1][0], e[1][1], e[1][3] + 0.1, 1, 0.13, acc2, 0.7);
    } else {
      for (const [x, y, , z] of e) {
        const inner = Math.abs(x) < 0.3;
        this.add(x, y, z + 0.08, inner ? 0 : 2, inner ? 0.1 : 0.06, inner ? acc : () => WHITE, inner ? 0.7 : 0.45);
      }
    }
  }
  private add(x: number, y: number, z: number, band: 0 | 1 | 2, width: number, color: () => THREE.Color, amp: number) {
    const pos = new Float32Array(N * 6), col = new Float32Array(N * 6), idx: number[] = [];
    for (let i = 0; i + 1 < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, this.mat); mesh.frustumCulled = false;
    this.craft.hull.add(mesh); this.meshes.push(mesh);
    this.ribbons.push({ geo, pos, col, hist: new Float32Array(N), x, y, z, band, width, amp, color });
  }
  /** Per frame; `motion` scales the swing (reduced motion / recovery calm it). */
  update(dt: number, motion: number) {
    this.acc += dt; this.phase += dt * 9;
    const hits = U.uHits.value;
    while (this.acc > 1 / RATE) {
      this.acc -= 1 / RATE;
      for (const r of this.ribbons) { r.hist.copyWithin(1, 0, N - 1); r.hist[0] = hits.getComponent(r.band) * Math.sin(this.phase * (r.band === 2 ? 3 : r.band === 1 ? 1.6 : 1)); }
    }
    if (this.acc > 1) this.acc = 0; // a long stall: don't replay it
    for (const r of this.ribbons) {
      const c = r.color();
      for (let i = 0; i < N; i++) {
        const zz = r.z + i * STEP, yy = r.y + r.hist[i] * r.amp * motion, fade = Math.pow(1 - i / N, 1.4) * 0.9;
        r.pos.set([r.x - r.width, yy, zz, r.x + r.width, yy, zz], i * 6);
        r.col.set([c.r * fade, c.g * fade, c.b * fade, c.r * fade, c.g * fade, c.b * fade], i * 6);
      }
      r.geo.attributes.position.needsUpdate = true; r.geo.attributes.color.needsUpdate = true;
    }
  }
  remove() {
    for (const m of this.meshes) { this.craft.hull.remove(m); m.geometry.dispose(); }
    this.mat.dispose(); this.meshes = []; this.ribbons = [];
  }
}
