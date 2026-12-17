import * as THREE from 'three';
import { BAND_COLORS } from './blocks';
import { craftGeometry, type Craft } from './craft';
import { shader } from './look';

/**
 * Triad's mixer meters (Art Lab ships r1f1 / r2f3): left pod = low, top = mid, right pod = high, like a desk. Each nozzle
 * lip wears a 12-segment VU ring that fills with its band meter, its jet is its band's colour and its length is the
 * meter. A band below the line (dropped out of the music): the ring empties to a blinking red pip, the jet coughs grey
 * and short, grey smoke puffs. Lives inside the craft's hull group (disposed with the craft).
 */
const SEG = 12, RING = 1.5, PUFFS = 8;
/** Triad engine order (left pod, right pod, top) → band. */
const TRIAD_BAND = [0, 2, 1] as const;
const GREY = new THREE.Color(0.25, 0.25, 0.28), DEAD_RED = new THREE.Color(1, 0.06, 0.04), WHITE = new THREE.Color(1, 1, 1);
const JET_VS = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const JET_FS = /* glsl */ `
uniform vec3 uCol; uniform float uPow; uniform float uDead; varying vec2 vUv;
void main() {
  float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.7);
  float cough = mix(1.0, step(0.75, hash11(floor(uTime * 16.0) + uCol.r * 31.0)) * 0.8, uDead);
  gl_FragColor = vec4(uCol * a * uPow * cough, 1.0);
}`;

export interface MixerView { meters: readonly number[]; low: number }

export class MixerRig {
  private segs: THREE.InstancedMesh; private puffs: THREE.InstancedMesh;
  private jets: Array<{ jet: THREE.Mesh; u: { uCol: { value: THREE.Color }; uPow: { value: number }; uDead: { value: number } }; core: THREE.Mesh; r: number }>;
  private engines: ReturnType<typeof craftGeometry>['engines'];
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private col = new THREE.Color();
  private added: THREE.Object3D[] = [];

  constructor(readonly craft: Craft) {
    const engines = this.engines = craftGeometry('triad').engines;
    craft.setExhaust(false); // band jets replace the shared flames and glow sprites (they bloom the rings away)
    const Z = new THREE.Vector3(0, 0, 1), { m, q, p, s } = this;
    this.segs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), engines.length * SEG);
    engines.forEach(([x, y, r, z], e) => {
      for (let k = 0; k < SEG; k++) {
        const a = -Math.PI / 2 + ((k + 0.5) / SEG) * Math.PI * 2, rr = r * RING;
        q.setFromAxisAngle(Z, a);
        this.segs.setMatrixAt(e * SEG + k, m.compose(p.set(x + Math.cos(a) * rr, y + Math.sin(a) * rr, z + 0.02), q, s.set(r * 0.5, r * 0.55, 0.05)));
        this.segs.setColorAt(e * SEG + k, this.col.setRGB(0, 0, 0));
      }
      // dark backing ring so the meter reads against bloom
      const back = new THREE.Mesh(new THREE.RingGeometry(r * 1.12, r * (RING + 0.4), 32), new THREE.MeshBasicMaterial({ color: '#020205', toneMapped: false, side: THREE.DoubleSide }));
      back.position.set(x, y, z - 0.01); this.add(back);
    });
    this.segs.frustumCulled = false; this.add(this.segs);
    const jetGeo = new THREE.ConeGeometry(1, 1, 16, 1, true); jetGeo.translate(0, 0.5, 0); jetGeo.rotateX(Math.PI / 2);
    this.jets = engines.map(([x, y, r, z], e) => {
      const u = { uCol: { value: BAND_COLORS[TRIAD_BAND[e]].clone() }, uPow: { value: 1 }, uDead: { value: 0 } };
      const jet = new THREE.Mesh(jetGeo, shader(JET_VS, JET_FS, u, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      jet.position.set(x, y, z - 0.02); jet.frustumCulled = false; this.add(jet);
      const core = new THREE.Mesh(new THREE.CircleGeometry(r * 0.7, 18), new THREE.MeshBasicMaterial({ toneMapped: false }));
      core.position.set(x, y, z - 0.12); this.add(core);
      return { jet, u, core, r };
    });
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, opacity: 0.85 }), engines.length * PUFFS);
    this.puffs.frustumCulled = false; this.add(this.puffs);
  }
  private add(o: THREE.Object3D) { this.craft.hull.add(o); this.added.push(o); }

  /** Per frame: meters, each band's energy 0..1 (flare), the beat pulse; `t` = seconds. */
  update(t: number, v: MixerView, energy: THREE.Vector3, beat: number) {
    const { m, q, p, s, col } = this, blink = 0.5 + 0.5 * Math.sign(Math.sin(t * 18));
    this.engines.forEach(([x, y, , z], e) => {
      const b = TRIAD_BAND[e], lvl = v.meters[b] ?? 1, dead = lvl < v.low, hit = energy.getComponent(b), band = BAND_COLORS[b];
      const lit = Math.round(lvl * SEG);
      for (let k = 0; k < SEG; k++) {
        const rank = Math.min(k, SEG - 1 - k) * 2 + (k < SEG / 2 ? 0 : 1); // fill from the bottom up both sides
        if (dead) col.copy(rank < 2 ? DEAD_RED : GREY).multiplyScalar(rank < 2 ? 1.6 * blink : 0.15);
        else if (rank < lit) col.copy(band).multiplyScalar(1.3 + 1.0 * hit).lerp(WHITE, rank >= SEG - 2 ? 0.5 : 0);
        else col.copy(band).multiplyScalar(0.08);
        this.segs.setColorAt(e * SEG + k, col);
      }
      const J = this.jets[e];
      J.u.uDead.value = dead ? 1 : 0;
      J.u.uCol.value.copy(dead ? GREY : band);
      J.u.uPow.value = dead ? 0.35 : 0.3 + 0.3 * hit + 0.1 * beat;
      J.jet.scale.set(J.r * 0.85, J.r * 0.85, 2.4 * (dead ? 0.3 : (0.35 + lvl) * (1 + 0.4 * hit + 0.15 * beat)));
      (J.core.material as THREE.MeshBasicMaterial).color.copy(dead ? GREY : band).multiplyScalar(dead ? 0.3 : 1.2 + 1.2 * hit);
      for (let i = 0; i < PUFFS; i++) {
        const a = (t * 1.6 + i / PUFFS) % 1, sz = dead ? 0.05 + 0.14 * a : 0;
        this.puffs.setMatrixAt(e * PUFFS + i, m.compose(p.set(x + Math.sin(i * 7.3 + t * 3) * 0.25 * a, y + a * 0.5, z + 0.2 + a * 1.4), q.identity(), s.setScalar(sz)));
        this.puffs.setColorAt(e * PUFFS + i, col.setScalar(0.12 * (1 - a) + 0.03));
      }
    });
    if (this.segs.instanceColor) this.segs.instanceColor.needsUpdate = true;
    this.puffs.instanceMatrix.needsUpdate = true; if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true;
  }

  /** Take the meters off (the craft keeps going): restore the shared exhaust. */
  remove() {
    for (const o of this.added) {
      this.craft.hull.remove(o);
      o.traverse((x) => { const mesh = x as THREE.Mesh; mesh.geometry?.dispose(); const mt = mesh.material as THREE.Material | undefined; mt?.dispose(); });
    }
    this.added = [];
    this.craft.setExhaust(true);
  }
}
