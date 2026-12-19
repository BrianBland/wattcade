import * as THREE from 'three';
import { craftGeometry, type Craft } from './craft';
import { U } from './look';

/**
 * Waveform ribbons (art pass; Art Lab ships r1f3 / r1f4): flat additive ribbons trailing back from the engines, drawn
 * by the music. Each keeps a 40 Hz history of its band's hit envelope (`U.uHits`), so the trail is the waveform.
 * Lancer: left engine = lows in the accent, right = mids in accent 2. Manta: inner pair = lows in the accent, outer pair
 * = hats in white. Lancer also throws white sparks off both wing tips on every hat, so it reads all three bands like
 * Triad's meters. Lives in the craft's hull group (disposed with the craft).
 */
const N = 48, STEP = 0.13, RATE = 40;
const WHITE = new THREE.Color(0.9, 0.95, 1);
/** Hat sparks: pool size, life (s), and the rise in the hat envelope that counts as a new hat. */
const SPARKS = 36, SPARK_LIFE = 0.32, HAT_RISE = 0.2;

interface Ribbon { geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; hist: Float32Array; x: number; y: number; z: number; band: 0 | 1 | 2; width: number; amp: number; color: () => THREE.Color }

export const hasRibbons = (kind: string) => kind === 'lancer' || kind === 'manta';

export class ShipRibbons {
  private ribbons: Ribbon[] = []; private meshes: THREE.Mesh[] = []; private acc = 0; private phase = 0;
  private mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  private sparks?: { pts: THREE.Points; pos: Float32Array; col: Float32Array; vel: Float32Array; age: Float32Array; tips: Array<[number, number, number]>; next: number; lastHat: number };
  constructor(readonly craft: Craft, kind: 'lancer' | 'manta') {
    const e = craftGeometry(kind).engines, acc = () => U.uAcc.value, acc2 = () => U.uAcc2.value;
    if (kind === 'lancer') {
      this.add(e[0][0], e[0][1], e[0][3] + 0.1, 0, 0.13, acc, 0.8);
      this.add(e[1][0], e[1][1], e[1][3] + 0.1, 1, 0.13, acc2, 0.7);
      this.addSparks(craftGeometry(kind).tipX);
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
  private addSparks(tipX: number) {
    const pos = new Float32Array(SPARKS * 3), col = new Float32Array(SPARKS * 3), geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({ // round soft glints (a PointsMaterial draws squares)
      vertexShader: `attribute vec3 aCol; varying vec3 vC; void main() { vC = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = 110.0 / max(1.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main() { float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vC * a * a * 1.8, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.craft.hull.add(pts);
    this.sparks = { pts, pos, col, vel: new Float32Array(SPARKS * 3), age: new Float32Array(SPARKS).fill(SPARK_LIFE), tips: [[-tipX, -0.02, 0.8], [tipX, -0.02, 0.8]], next: 0, lastHat: 0 };
  }
  /** Spawn a few sparks per wing tip on a new hat; drift them back and out, fading (allocation-free). */
  private updateSparks(dt: number, hat: number, motion: number) {
    const sp = this.sparks; if (!sp) return;
    if (hat - sp.lastHat > HAT_RISE && motion > 0) {
      const n = Math.round(2 + 3 * Math.min(1, hat));
      for (const [tx, ty, tz] of sp.tips) for (let k = 0; k < n; k++) {
        const i = sp.next; sp.next = (sp.next + 1) % SPARKS;
        const out = Math.sign(tx), h = Math.sin(i * 12.9898 + this.phase) * 0.5 + 0.5;
        sp.pos.set([tx, ty, tz], i * 3); sp.age[i] = 0;
        sp.vel.set([out * (1.2 + 2.2 * h) * motion, (0.6 + 1.6 * ((i * 7) % 5) / 5) * motion, (3 + 4 * h) * motion], i * 3);
      }
    }
    sp.lastHat = hat;
    for (let i = 0; i < SPARKS; i++) {
      const a = sp.age[i] = Math.min(SPARK_LIFE, sp.age[i] + dt), f = 1 - a / SPARK_LIFE;
      for (let c = 0; c < 3; c++) sp.pos[i * 3 + c] += sp.vel[i * 3 + c] * dt;
      sp.col.set([WHITE.r * f * f, WHITE.g * f * f, WHITE.b * f * f], i * 3);
    }
    sp.pts.geometry.attributes.position.needsUpdate = true; sp.pts.geometry.attributes.aCol.needsUpdate = true;
  }
  /** Per frame; `motion` scales the swing (reduced motion / recovery calm it). */
  /** `roll` 0..1: the launch barrel roll thins them so the stage shows. */
  update(dt: number, motion: number, roll = 0) {
    this.acc += dt; this.phase += dt * 9;
    const hits = U.uHits.value;
    while (this.acc > 1 / RATE) {
      this.acc -= 1 / RATE;
      for (const r of this.ribbons) { r.hist.copyWithin(1, 0, N - 1); r.hist[0] = hits.getComponent(r.band) * Math.sin(this.phase * (r.band === 2 ? 3 : r.band === 1 ? 1.6 : 1)); }
    }
    if (this.acc > 1) this.acc = 0; // a long stall: don't replay it
    this.updateSparks(dt, hits.z, motion);
    for (const r of this.ribbons) {
      const c = r.color();
      for (let i = 0; i < N; i++) {
        // the waveform swings sideways (a chase camera can't see a vertical swing), tapers, and burns white at the head
        const zz = r.z + i * STEP, xx = r.x + r.hist[i] * r.amp * 0.6 * motion, w = r.width * (1 - 0.7 * i / N);
        const fade = Math.pow(1 - i / N, 2.6) * 0.9 * (1 - 0.6 * roll), hot = Math.pow(1 - i / N, 6);
        const cr = (c.r + (WHITE.r - c.r) * hot) * fade, cg = (c.g + (WHITE.g - c.g) * hot) * fade, cb = (c.b + (WHITE.b - c.b) * hot) * fade;
        r.pos.set([xx - w, r.y, zz, xx + w, r.y, zz], i * 6);
        r.col.set([cr, cg, cb, cr, cg, cb], i * 6);
      }
      r.geo.attributes.position.needsUpdate = true; r.geo.attributes.color.needsUpdate = true;
    }
  }
  remove() {
    for (const m of this.meshes) { this.craft.hull.remove(m); m.geometry.dispose(); }
    if (this.sparks) { this.craft.hull.remove(this.sparks.pts); this.sparks.pts.geometry.dispose(); (this.sparks.pts.material as THREE.Material).dispose(); this.sparks = undefined; }
    this.mat.dispose(); this.meshes = []; this.ribbons = [];
  }
}
