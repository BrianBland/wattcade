import * as THREE from 'three';
import { BLOCK } from '../sim/sim';
import { COLOR_POINTS } from '../sim/track';
import { shader, U } from './look';
import { LW, newFrame, type Path } from './path';

/**
 * Blocks wear the track's live palette rather than a fixed rainbow: the zone accent (`uAcc`), running toward white-hot as
 * the block is worth more. Value tier 0..1 = colour index / top index (the shader gets it in instanceColor.r).
 */
export const blockTier = (color: number) => Math.max(0, color) / (COLOR_POINTS.length - 1);
/** How far the top-value block runs toward white (× tier²). */
export const BLOCK_WHITE = 0.25;
const WHITE = new THREE.Color('#ffffff');
/**
 * Band pickups (art pass): each band's colour comes from the zone palette, pushed to full saturation so a dull second
 * accent still separates: low = accent 2, mid = accent, high = accent run toward white. Updated once a frame.
 */
export const BAND_COLORS: [THREE.Color, THREE.Color, THREE.Color] = [new THREE.Color(), new THREE.Color(), new THREE.Color()];
const hsl = { h: 0, s: 0, l: 0 };
const vivid = (c: THREE.Color, l: number) => { c.getHSL(hsl); return c.setHSL(hsl.h, 1, l); };
export function updateBandColors(acc: THREE.Color, acc2: THREE.Color) {
  vivid(BAND_COLORS[0].copy(acc2), 0.5);
  vivid(BAND_COLORS[1].copy(acc), 0.55);
  vivid(BAND_COLORS[2].copy(acc), 0.6).lerp(WHITE, 0.45);
}
/** A block's colour right now (for effects that leave the shader: absorb flash, miss shards). `band` = band pickups. */
export function blockColor(color: number, out = new THREE.Color(), band?: number): THREE.Color {
  const t = blockTier(color);
  return out.copy(band === undefined ? U.uAcc.value : BAND_COLORS[band] ?? BAND_COLORS[1]).lerp(WHITE, BLOCK_WHITE * t * t);
}
/** Hazards are dark obsidian spiked mines with high-contrast strobing white/crimson tips. */
const MINE_HOT = new THREE.Color('#ffffff'), MINE_DARK = new THREE.Color('#14141e');

const CUBE_VS = /* glsl */ `
attribute float aPhase;
varying vec2 vUv; varying float vTier; varying float vDepth;
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
void main() {
  vUv = uv; vTier = instanceColor.r;
  vec3 p = rotY(uTime * 1.7 + aPhase) * position;                     // spin
  p *= 1.0 + 0.16 * uBeat;                                              // and pump on the beat
  p.y += 0.12 * sin(uTime * 3.0 + aPhase);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const CUBE_FS = /* glsl */ `
uniform float uWhite;
varying vec2 vUv; varying float vTier; varying float vDepth;
void main() {
  float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float rim = 1.0 - smoothstep(0.03, 0.16, e);
  float core = 1.0 - smoothstep(0.0, 0.5, length(vUv - 0.5));
  // the track's accent (and its drop shimmer, as the road does); worth more = hotter and brighter
  vec3 acc = mix(uAcc, hue2rgb(fract(vDepth * 0.004 + uTime * 0.12 + vTier * 0.2)), uAcid * 0.6);
  vec3 col = mix(acc, vec3(1.0), uWhite * vTier * vTier);
  // glassy: a dim tinted core and a saturated neon rim, so the hue survives bloom; value lifts the glow
  vec3 c = col * (0.18 + 0.28 * core + (0.85 + 0.35 * vTier) * rim) * (0.85 + 0.3 * vTier) * (1.0 + 0.25 * uBeat);
  gl_FragColor = vec4(mix(c, uFog, smoothstep(uNear, uFar, vDepth) * 0.9), 1.0);
}`;

/**
 * Band pickups (art pass): frosted glass in the band's colour. Low = a cube on the road that squashes on the beat;
 * mid = a faceted orb at chest height that swells with the mids; high = a tall needle up high, spinning, flicking with
 * the highs. Distinct outlines (square / round / needle) so the band reads at a glance.
 */
const BAND_Y = [0.75, 1.5, 2.6] as const;
const FROST_VS = /* glsl */ `
attribute float aPhase; attribute vec3 aBary;
uniform float uBand;
varying vec2 vUv; varying vec3 vBary; varying float vTier; varying float vDepth; varying vec3 vN; varying vec3 vView;
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
void main() {
  vUv = uv; vBary = aBary; vTier = instanceColor.r;
  vec3 p = position, n = normal;
  float bob = 0.0;
  if (uBand < 0.5) {         // low: squash on the kick
    float sq = 0.3 * uBeat * uMotion;
    p *= vec3(1.0 + 0.5 * sq, 1.0 - sq, 1.0 + 0.5 * sq); p.y -= 0.475 * sq;
    mat3 r = rotY(uTime * 0.8 + aPhase); p = r * p; n = r * n;
  } else if (uBand < 1.5) {  // mid: swell with the mids
    p *= 1.0 + 0.25 * uBands.y * uMotion;
    mat3 r = rotY(uTime * 1.2 + aPhase); p = r * p; n = r * n; bob = 0.12 * sin(uTime * 3.0 + aPhase);
  } else {                   // high: needle, flicking with the highs
    p *= vec3(0.55, 1.9, 0.55) * (0.9 + 0.35 * uBands.z * uMotion);
    mat3 r = rotY(uTime * 4.0 + aPhase); p = r * p; n = r * n; bob = 0.18 * sin(uTime * 4.5 + aPhase);
  }
  p.y += bob;
  vN = normalize(normalMatrix * n);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0); vView = mv.xyz; vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const frostFs = (rim: 'uv' | 'bary') => /* glsl */ `
uniform vec3 uCol; uniform float uWhite;
varying vec2 vUv; varying vec3 vBary; varying float vTier; varying float vDepth; varying vec3 vN; varying vec3 vView;
void main() {
  float e = ${rim === 'uv' ? 'min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y))' : 'min(vBary.x, min(vBary.y, vBary.z)) * 1.5'};
  float edge = 1.0 - smoothstep(0.03, 0.12, e);
  float ndv = abs(dot(normalize(vN), normalize(-vView))), fr = pow(1.0 - ndv, 2.0);
  float key = 0.75 + 0.25 * normalize(vN).y;
  vec3 c0 = mix(uCol, hue2rgb(fract(vDepth * 0.004 + uTime * 0.12 + vTier * 0.2)), uAcid * 0.5);
  vec3 c1 = mix(c0, vec3(1.0), uWhite * vTier * vTier);
  float glow = (1.0 + 0.25 * uBeat) * (0.85 + 0.25 * vTier);
  // milky body, denser mid-face (light scattering inside), whiter skin at grazing angles, neon rim
  vec3 c = c1 * (0.42 + 0.35 * ndv * ndv) * key * glow + mix(c1, vec3(1.0), 0.35) * fr * 0.45 + c1 * edge * (0.75 + 0.2 * vTier) * glow;
  float a = clamp(0.82 + 0.3 * fr + edge, 0.0, 1.0);
  gl_FragColor = vec4(mix(c, uFog, smoothstep(uNear, uFar, vDepth) * 0.9), a);
}`;
/** Value beads: 1–5 white beads orbiting each band pickup (instance = one bead; aOrbit = phase, slot, count, radius). */
const BEAD_VS = /* glsl */ `
attribute vec4 aOrbit;
varying float vDepth;
void main() {
  float a = uTime * 2.2 + aOrbit.x + aOrbit.y / aOrbit.z * 6.2832;
  vec3 p = position + vec3(cos(a) * aOrbit.w, 0.0, sin(a) * aOrbit.w * 0.6);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const BEAD_FS = /* glsl */ `
varying float vDepth;
void main() { gl_FragColor = vec4(mix(vec3(0.95), uFog, smoothstep(uNear, uFar, vDepth) * 0.9), 1.0); }`;
const BEAD_R = [0.95, 0.85, 0.75] as const;
function withBary(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g, c = n.getAttribute('position').count, a = new Float32Array(c * 3);
  for (let i = 0; i < c; i++) a[i * 3 + (i % 3)] = 1;
  n.setAttribute('aBary', new THREE.BufferAttribute(a, 3));
  return n;
}
const bandGeometry = (b: number) => b === 0 ? withBary(new THREE.BoxGeometry(0.95, 0.95, 0.95)) : withBary(b === 1 ? new THREE.IcosahedronGeometry(0.6, 1) : new THREE.OctahedronGeometry(0.42, 0));
const frostMaterial = (b: number) => shader(FROST_VS, frostFs(b === 0 ? 'uv' : 'bary'),
  { uBand: { value: b }, uCol: { value: BAND_COLORS[b] }, uWhite: { value: BLOCK_WHITE } }, { transparent: true, side: THREE.FrontSide });

/** Mines: a jagged stellated ball. aTip = 0 at the core, 1 at a spike's point; aEdge = 1 on a spike's edges. */
const MINE_VS = /* glsl */ `
attribute float aPhase; attribute float aTip; attribute vec3 aBary;
varying float vTip; varying vec3 vBary; varying float vDepth; varying vec3 vN; varying float vPhase;
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
void main() {
  vTip = aTip; vBary = aBary; vPhase = aPhase;
  mat3 r = rotY(uTime * 0.9 + aPhase) * rotX(uTime * 0.6 + aPhase * 2.0);  // tumbles, slower and heavier than the cubes
  float bristle = 1.0 + aTip * (0.18 * uBeat + 0.08 * sin(uTime * 9.0 + aPhase * 5.0)); // spikes bristle on the beat
  vec3 p = r * (position * bristle);
  vN = normalize(normalMatrix * (r * normal));
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const MINE_FS = /* glsl */ `
uniform vec3 uHot; uniform vec3 uDark;
varying float vTip; varying vec3 vBary; varying float vDepth; varying vec3 vN; varying float vPhase;
void main() {
  float edge = 1.0 - smoothstep(0.0, 0.06, min(vBary.x, min(vBary.y, vBary.z)));
  float strobe = step(0.5, fract(uTime * 6.0 + vPhase));                    // a hard 6 Hz warning blink
  float sheen = pow(max(0.0, 1.0 - abs(vN.z)), 3.0);
  vec3 c = uDark * (0.18 + 0.65 * sheen);
  vec3 tipCol = mix(uHot, vec3(1.0, 0.22, 0.22), 0.4 * strobe);
  c += tipCol * edge * (vTip > 0.01 ? 0.55 + 0.9 * vTip : 0.18);             // crisp wire edges: faint on dark core, hot up spikes
  c += tipCol * pow(clamp(vTip, 0.0, 1.0), 5.0) * (1.3 + 2.0 * strobe);      // strobing hazard tips
  gl_FragColor = vec4(mix(c, uFog, smoothstep(uNear, uFar, vDepth) * 0.85), 1.0);
}`;

export const mineMaterial = () => shader(MINE_VS, MINE_FS, { uHot: { value: MINE_HOT }, uDark: { value: MINE_DARK } });

/** A sea-mine / virus: a faceted core ball studded with 32 stubby three-sided spikes of uneven length. */
export function mineGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], tip: number[] = [], bary: number[] = [];
  const push = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ta: number, tb: number, tc: number) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); tip.push(ta, tb, tc); bary.push(1, 0, 0, 0, 1, 0, 0, 0, 1);
  };
  const ico1 = new THREE.IcosahedronGeometry(0.58, 1), core = ico1.index ? ico1.toNonIndexed() : ico1, cp = core.getAttribute('position');
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < cp.count; i += 3) { a.fromBufferAttribute(cp, i); b.fromBufferAttribute(cp, i + 1); c.fromBufferAttribute(cp, i + 2); push(a, b, c, 0, 0, 0); }
  // spike directions: the 12 icosahedron vertices and the 20 face centres
  const ico = new THREE.IcosahedronGeometry(1, 0), ip = ico.getAttribute('position'), dirs: THREE.Vector3[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < ip.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(ip, i).normalize(), k = v.toArray().map((x) => x.toFixed(3)).join(); if (!seen.has(k)) { seen.add(k); dirs.push(v); } }
  const flat = (ico.index ? ico.toNonIndexed() : ico).getAttribute('position'); // polyhedra are already non-indexed (no warning per window)
  for (let i = 0; i < flat.count; i += 3) dirs.push(a.fromBufferAttribute(flat, i).add(b.fromBufferAttribute(flat, i + 1)).add(c.fromBufferAttribute(flat, i + 2)).normalize().clone());
  const t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), apex = new THREE.Vector3(), base = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  dirs.forEach((d, k) => {
    const len = 1.0 + 0.28 * (((k * 7) % 5) / 4), w = 0.17;           // uneven: 1.0..1.28 m out
    t1.set(Math.abs(d.y) < 0.9 ? 0 : 1, Math.abs(d.y) < 0.9 ? 1 : 0, 0).cross(d).normalize(); t2.copy(d).cross(t1);
    for (let j = 0; j < 3; j++) { const th = (j / 3) * Math.PI * 2 + k; base[j].copy(d).multiplyScalar(0.5).addScaledVector(t1, Math.cos(th) * w).addScaledVector(t2, Math.sin(th) * w); }
    apex.copy(d).multiplyScalar(len);
    for (let j = 0; j < 3; j++) push(base[j], base[(j + 1) % 3], apex, 0.15, 0.15, 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  g.setAttribute('aBary', new THREE.Float32BufferAttribute(bary, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A whole-song instanced mesh that draws only the stretch of track near the ship. The per-instance data lives in CPU
 * masters; each frame the window's slice is copied to the front of the GPU arrays and `count` trimmed, so the GPU
 * transforms ~40 instances instead of every pickup in the song (and uploads only those).
 */
export class TrackWindow {
  private mat: Float32Array; private attrs: Array<{ attr: THREE.InstancedBufferAttribute; master: Float32Array }> = [];
  /** Prefix max / suffix min of each instance's track distance: monotone, so any instance order binary-searches. */
  private preMax: Float32Array; private sufMin: Float32Array;
  lo = 0; hi = 0; private dirty = true; private moved = true;
  constructor(readonly mesh: THREE.InstancedMesh, d: Float32Array) {
    const n = d.length;
    this.mat = new Float32Array(Math.max(1, n) * 16);
    this.preMax = new Float32Array(n); this.sufMin = new Float32Array(n);
    for (let i = 0, m = -Infinity; i < n; i++) this.preMax[i] = m = Math.max(m, d[i]);
    for (let i = n - 1, m = Infinity; i >= 0; i--) this.sufMin[i] = m = Math.min(m, d[i]);
    mesh.count = 0;
  }
  setMatrix(i: number, m: THREE.Matrix4) { m.toArray(this.mat, i * 16); if (i >= this.lo && i < this.hi) this.dirty = true; }
  /** Window a static per-instance attribute too (call once it is filled). */
  track(attr: THREE.InstancedBufferAttribute | null | undefined) {
    if (attr) { this.attrs.push({ attr, master: (attr.array as Float32Array).slice() }); this.moved = true; }
  }
  /** Show instances whose track distance lies in [dMin, dMax]. */
  sync(dMin: number, dMax: number) {
    const n = this.preMax.length;
    let a = 0, b = n; while (a < b) { const m = (a + b) >> 1; if (this.preMax[m] < dMin) a = m + 1; else b = m; }
    const lo = a; b = n; while (a < b) { const m = (a + b) >> 1; if (this.sufMin[m] <= dMax) a = m + 1; else b = m; }
    const hi = Math.max(lo, a);
    if (lo !== this.lo || hi !== this.hi) { this.moved = this.moved || lo !== this.lo; this.lo = lo; this.hi = hi; this.dirty = true; }
    const k = hi - lo;
    this.mesh.count = k;
    if (this.dirty) {
      this.dirty = false;
      const im = this.mesh.instanceMatrix;
      (im.array as Float32Array).set(this.mat.subarray(lo * 16, hi * 16));
      im.clearUpdateRanges(); im.addUpdateRange(0, Math.max(1, k) * 16); im.needsUpdate = true;
    }
    if (this.moved) {
      this.moved = false;
      for (const { attr, master } of this.attrs) {
        const sz = attr.itemSize;
        (attr.array as Float32Array).set(master.subarray(lo * sz, hi * sz));
        attr.clearUpdateRanges(); attr.addUpdateRange(0, Math.max(1, k) * sz); attr.needsUpdate = true;
      }
    }
  }
}

interface Fly { i: number; t0: number; from: THREE.Vector3 }
/**
 * A shard. World shards (mine hits) fly free. Track shards (missed blocks) live in the craft's frame: `o` metres
 * along the track from the craft, `lx`/`ly` across/up — so a miss hits an invisible, viscous wall level with the
 * ship and drifts back past it slowly while it comes apart, however the track twists.
 */
interface Shard {
  pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; life: number; max: number; size: number;
  track: boolean; o: number; lx: number; ly: number; vo: number; vx: number; vy: number;
}
/** Track shards: start drifting back at this speed (m/s), then accelerate back this hard (m/s²) as the wall gives. */
/** Pickups stay drawn this far behind the ship (dodged mines sliding past the camera). */
const BEHIND_M = 40;
const SLOW = { v0: 3, accel: 24, life: 0.5, spread: 2, drag: 1.6 };

/** Blocks on the track, collected blocks flying into the ship, misses shattering into shards. */
export class Blocks {
  readonly group = new THREE.Group();
  /** Pickup meshes: one glass cube for all (classic), or one per band (art pass: cube / orb / needle). */
  private gems: THREE.InstancedMesh[]; private mines: THREE.InstancedMesh;
  /** Band pickups' value beads, and each block's first bead (-1 = none). */
  private beads: THREE.InstancedMesh | null = null; private beadAt: Int32Array;
  /** Block index → instance index in its mesh (its gem mesh or mines). */
  private slot: Int32Array; private visible: number[];
  private shards: THREE.InstancedMesh; private pool: Shard[] = []; private free: number[] = [];
  /** Each pickup mesh drawn as a window of track near the ship. */
  private wins = new Map<THREE.InstancedMesh, TrackWindow>(); private gemWins: TrackWindow[] = [];
  private prev: Uint8Array; private flies: Fly[] = []; private primed = false;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private fr = newFrame();
  private home: Float32Array; private tier = new THREE.Color(); private c = new THREE.Color();
  constructor(private path: Path, fromS = 0, toS = path.track.durationS, private readonly banded = false) {
    const t = path.track;
    this.visible = t.blocks.flatMap((b, k) => b.t >= fromS && b.t <= toS ? [k] : []);
    const gemOf = (k: number) => (banded ? t.blocks[k].band ?? 1 : 0);
    const nGems = banded ? 3 : 1, counts = new Array<number>(nGems).fill(0);
    let nMine = 0, nBead = 0;
    for (const k of this.visible) { const b = t.blocks[k]; if (b.color < 0) nMine++; else { counts[gemOf(k)]++; if (banded) nBead += b.color + 1; } }
    this.gems = counts.map((n, g) => {
      const geo = banded ? bandGeometry(g) : new THREE.BoxGeometry(0.95, 0.95, 0.95);
      const mesh = new THREE.InstancedMesh(geo, banded ? frostMaterial(g) : shader(CUBE_VS, CUBE_FS, { uWhite: { value: BLOCK_WHITE } }), Math.max(1, n));
      mesh.frustumCulled = false;
      return mesh;
    });
    const mineGeo = mineGeometry();
    this.mines = new THREE.InstancedMesh(mineGeo, mineMaterial(), Math.max(1, nMine));
    const gemPhase = counts.map((n) => new Float32Array(Math.max(1, n))), minePhase = new Float32Array(Math.max(1, nMine));
    this.slot = new Int32Array(t.blocks.length).fill(-1);
    this.beadAt = new Int32Array(t.blocks.length).fill(-1);
    this.home = new Float32Array(t.blocks.length * 3);
    const orbit = new Float32Array(Math.max(1, nBead) * 4);
    if (banded) {
      this.beads = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09, 0), shader(BEAD_VS, BEAD_FS), Math.max(1, nBead));
      this.beads.frustumCulled = false;
    }
    // each instance's distance along the track (instances keep song order, so the window is a slice)
    const gemD = counts.map((n) => new Float32Array(n)), mineD = new Float32Array(nMine), beadD = new Float32Array(nBead);
    { const nx = new Array<number>(nGems).fill(0); let m = 0, bd = 0;
      for (const k of this.visible) {
        const b = t.blocks[k], d = path.distAt(b.t);
        if (b.color < 0) mineD[m++] = d; else { gemD[gemOf(k)][nx[gemOf(k)]++] = d; if (banded) for (let j = 0; j <= b.color; j++) beadD[bd++] = d; }
      } }
    this.gems.forEach((mesh, g) => { const w = new TrackWindow(mesh, gemD[g]); this.wins.set(mesh, w); this.gemWins.push(w); });
    this.wins.set(this.mines, new TrackWindow(this.mines, mineD));
    if (this.beads) this.wins.set(this.beads, new TrackWindow(this.beads, beadD));
    const next = new Array<number>(nGems).fill(0);
    let mi = 0, bi = 0;
    this.visible.forEach((k) => {
      const b = t.blocks[k], mine = b.color < 0, g = gemOf(k);
      const i = mine ? mi++ : next[g]++, phase = (k * 2.399) % 6.283;
      this.slot[k] = i; (mine ? minePhase : gemPhase[g])[i] = phase;
      path.point(path.distAt(b.t), b.lane, mine ? 1.0 : banded ? BAND_Y[g] : 0.75, this.fr, this.v);
      this.home.set([this.v.x, this.v.y, this.v.z], k * 3);
      this.place(k, this.v, 1);
      if (mine) return;
      const tr = blockTier(b.color); this.gems[g].setColorAt(i, this.tier.setRGB(tr, tr, tr));
      if (!this.beads) return;
      this.beadAt[k] = bi;
      for (let j = 0; j <= b.color; j++, bi++) {
        orbit.set([phase, j, b.color + 1, BEAD_R[g]], bi * 4);
        this.wins.get(this.beads)!.setMatrix(bi, this.m.makeTranslation(this.v.x, this.v.y, this.v.z));
      }
    });
    this.gems.forEach((mesh, g) => {
      if (!counts[g]) mesh.setColorAt(0, this.tier.setRGB(0, 0, 0));
      const ph = new THREE.InstancedBufferAttribute(gemPhase[g], 1);
      mesh.geometry.setAttribute('aPhase', ph);
      const w = this.wins.get(mesh)!; w.track(ph); w.track(mesh.instanceColor);
    });
    if (this.beads) {
      const ob = new THREE.InstancedBufferAttribute(orbit, 4);
      this.beads.geometry.setAttribute('aOrbit', ob); this.wins.get(this.beads)!.track(ob);
    }
    const mph = new THREE.InstancedBufferAttribute(minePhase, 1);
    mineGeo.setAttribute('aPhase', mph); this.wins.get(this.mines)!.track(mph);
    this.mines.frustumCulled = false;
    this.prev = new Uint8Array(t.blocks.length);
    const SH = 900;
    this.shards = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), SH);
    for (let i = 0; i < SH; i++) {
      this.pool.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), life: 0, max: 1, size: 0.2, track: false, o: 0, lx: 0, ly: 0, vo: 0, vx: 0, vy: 0 });
      this.free.push(SH - 1 - i); this.shards.setMatrixAt(i, this.m.makeScale(0, 0, 0)); this.shards.setColorAt(i, WHITE);
    }
    this.shards.frustumCulled = false; this.shards.count = 0; // draws only up to the highest live shard (low ids go first)
    this.group.add(...this.gems, this.mines, this.shards);
    if (this.beads) this.group.add(this.beads);
  }

  private meshOf(k: number) {
    const b = this.path.track.blocks[k];
    return b.color < 0 ? this.mines : this.gems[this.banded ? b.band ?? 1 : 0];
  }
  private place(k: number, at: THREE.Vector3, scale: number) {
    if (this.slot[k] < 0) return;
    this.wins.get(this.meshOf(k))!.setMatrix(this.slot[k], this.m.compose(at, this.q.identity(), this.s.set(scale, scale, scale)));
  }
  /** Value beads go with their pickup (hidden once it is caught or missed; back on a restart). */
  private showBeads(k: number, on: boolean) {
    const at = this.beadAt[k];
    if (at < 0 || !this.beads) return;
    const n = this.path.track.blocks[k].color + 1;
    const w = this.wins.get(this.beads)!;
    for (let j = 0; j < n; j++) w.setMatrix(at + j, on ? this.m.makeTranslation(this.home[k * 3], this.home[k * 3 + 1], this.home[k * 3 + 2]) : this.m.makeScale(0, 0, 0));
  }
  /** Colour of block k's pickup (band colour in the art pass). */
  private colorOf(k: number) { const b = this.path.track.blocks[k]; return blockColor(b.color, this.c, this.banded ? b.band : undefined); }
  private homeOf(k: number) { return this.v.set(this.home[k * 3], this.home[k * 3 + 1], this.home[k * 3 + 2]); }

  /** Burst of free-flying shards from `at` with colour `c`; `push` biases their direction (e.g. along the track). */
  shatter(at: THREE.Vector3, c: THREE.Color, count: number, speed: number, push: THREE.Vector3) {
    for (let i = 0; i < count && this.free.length; i++) {
      const id = this.free.pop()!, sh = this.pool[id];
      sh.track = false;
      sh.pos.copy(at).add(this.s.set((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6));
      sh.vel.set(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random())).add(push);
      sh.spin.set(Math.random() * 10, Math.random() * 10, Math.random() * 10); sh.rot.set(0, 0, 0);
      sh.max = sh.life = 0.6 + Math.random() * 0.6; sh.size = 0.12 + Math.random() * 0.22;
      this.shards.setColorAt(id, i % 3 === 0 ? MINE_HOT : c);
    }
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
  }

  /** A firework: a sphere of bright shards flung out from `at` (world), slow to fall, half white-hot. */
  firework(at: THREE.Vector3, c: THREE.Color) {
    for (let i = 0; i < 46 && this.free.length; i++) {
      const id = this.free.pop()!, sh = this.pool[id];
      sh.track = false; sh.pos.copy(at);
      sh.vel.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(13 + Math.random() * 5);
      sh.spin.set(Math.random() * 8, Math.random() * 8, Math.random() * 8); sh.rot.set(0, 0, 0);
      sh.max = sh.life = 1.1 + Math.random() * 0.7; sh.size = 0.35 + Math.random() * 0.3;
      this.shards.setColorAt(id, i % 2 ? MINE_HOT : c);
    }
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
  }

  /**
   * Art pass catch reward: a few white-hot sparks in the pickup's colour (bright enough to bloom) spray out of the
   * catch and drift back past the ship. `carry` is the ship's velocity, so they trail rather than vanish.
   */
  private sparkle(at: THREE.Vector3, c: THREE.Color, carry: THREE.Vector3) {
    const hot = this.c.copy(c).lerp(WHITE, 0.45).multiplyScalar(2.6);
    for (let i = 0; i < 7 && this.free.length; i++) {
      const id = this.free.pop()!, sh = this.pool[id], a = (i / 7) * Math.PI * 2 + Math.random() * 0.6;
      sh.track = false; sh.pos.copy(at);
      sh.vel.set(Math.cos(a), 0.6 + Math.random() * 0.8, Math.sin(a)).multiplyScalar(4 + Math.random() * 3).addScaledVector(carry, 0.82);
      sh.spin.set(Math.random() * 14, Math.random() * 14, Math.random() * 14); sh.rot.set(0, 0, 0);
      sh.max = sh.life = 0.28 + Math.random() * 0.2; sh.size = 0.08 + Math.random() * 0.08;
      this.shards.setColorAt(id, hot);
    }
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
  }

  /** A missed block cracks into a 3×3×3 of pieces against the viscous wall at the craft, then drifts back past it. */
  private crumble(k: number, c: THREE.Color) {
    const b = this.path.track.blocks[k], lx0 = b.lane * LW, ly0 = this.banded ? BAND_Y[b.band ?? 1] : 0.75;
    for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) for (let gz = -1; gz <= 1; gz++) {
      if (!this.free.length) break;
      const id = this.free.pop()!, sh = this.pool[id];
      sh.track = true;
      sh.o = gz * 0.32; sh.lx = lx0 + gx * 0.32; sh.ly = ly0 + gy * 0.32;
      const out = SLOW.spread * (0.5 + Math.random());
      sh.vx = gx * out + (Math.random() - 0.5) * 0.4; sh.vy = gy * out + Math.random() * 0.5; sh.vo = -SLOW.v0 + gz * out * 0.5;
      sh.spin.set((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4); sh.rot.set(0, 0, 0);
      sh.max = sh.life = SLOW.life * (0.75 + 0.5 * Math.random()); sh.size = 0.3;
      this.shards.setColorAt(id, c);
    }
    if (this.shards.instanceColor) this.shards.instanceColor.needsUpdate = true;
  }

  /**
   * Apply block state changes and animate. Calls back for the ship's reactions.
   * `craft` = ship world position; `dCraft` = its distance along the track; `fwd` = track forward.
   */
  update(state: Uint8Array, craft: THREE.Vector3, dCraft: number, fwd: THREE.Vector3, speed: number, dt: number, now: number,
    on: { absorb(c: THREE.Color): void; greyHit(): void }) {
    const t = this.path.track;
    if (this.banded) updateBandColors(U.uAcc.value, U.uAcc2.value);
    if (!this.primed) { // first frame (mount mid-ride): show the current state without replaying history
      this.primed = true;
      for (const k of this.visible) { this.prev[k] = state[k]; if (state[k] !== BLOCK.AHEAD && state[k] !== BLOCK.GREY_DODGED) { this.place(k, this.v, 0); this.showBeads(k, false); } }
    }
    for (const k of this.visible) {
      const st = state[k];
      if (st === this.prev[k]) continue;
      this.prev[k] = st;
      const b = t.blocks[k], c = b.color >= 0 ? this.colorOf(k) : MINE_DARK;
      if (b.color >= 0) this.showBeads(k, st === BLOCK.AHEAD);
      if (st === BLOCK.HIT) this.flies.push({ i: k, t0: now, from: this.homeOf(k).clone() });
      else if (st === BLOCK.MISS) { this.crumble(k, c); this.place(k, this.v, 0); }
      else if (st === BLOCK.GREY_HIT) { this.shatter(this.homeOf(k).clone(), MINE_DARK, 40, 11, this.s.copy(fwd).multiplyScalar(speed * 0.7)); this.place(k, this.v, 0); on.greyHit(); }
      else if (st === BLOCK.GREY_DODGED) { /* it stays on the track behind you */ }
      else if (st === BLOCK.AHEAD) this.place(k, this.homeOf(k), 1); // a restart
    }
    // collected blocks zip into the ship
    let live = 0;
    for (const f of this.flies) {
      const a = (now - f.t0) / 0.14;
      if (a >= 1) {
        this.place(f.i, this.v, 0); on.absorb(this.colorOf(f.i));
        if (this.banded) this.sparkle(craft, this.colorOf(f.i), this.s.copy(fwd).multiplyScalar(speed));
        continue;
      }
      this.v.copy(f.from).lerp(craft, a * a);
      this.place(f.i, this.v, 1 - 0.7 * a);
      this.flies[live++] = f;
    }
    this.flies.length = live;
    const ahead = U.uFar.value * 1.25; // beyond this the fog has swallowed them
    for (const w of this.wins.values()) w.sync(dCraft - BEHIND_M, dCraft + ahead);
    // shards: free ones tumble, fall and shrink; track ones ooze back past the ship, separating as they go
    let any = false, freed = false, top = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const sh = this.pool[i]; if (sh.life <= 0) continue;
      any = true;
      sh.life -= dt;
      if (sh.life <= 0) { this.shards.setMatrixAt(i, this.m.makeScale(0, 0, 0)); this.free.push(i); freed = true; continue; }
      top = i + 1;
      const age = 1 - sh.life / sh.max;
      if (sh.track) {
        const drag = Math.exp(-SLOW.drag * dt);
        sh.vx *= drag; sh.vy = sh.vy * drag - 0.6 * dt; sh.vo -= SLOW.accel * age * dt;
        sh.o += sh.vo * dt; sh.lx += sh.vx * dt; sh.ly = Math.max(0.1, sh.ly + sh.vy * dt);
        this.path.at(dCraft + sh.o, this.fr);
        sh.pos.copy(this.fr.p).addScaledVector(this.fr.r, sh.lx).addScaledVector(this.fr.u, sh.ly);
      } else {
        sh.vel.y -= 9 * dt; sh.vel.multiplyScalar(1 - 0.8 * dt);
        sh.pos.addScaledVector(sh.vel, dt);
      }
      sh.rot.x += sh.spin.x * dt; sh.rot.y += sh.spin.y * dt; sh.rot.z += sh.spin.z * dt;
      // track pieces start as a whole cube (touching) and shrink apart; free ones just shrink
      const sz = sh.track ? sh.size * (age < 0.08 ? 1 : 1 - 0.75 * ((age - 0.08) / 0.92) ** 1.5) : sh.size * (1 - age);
      this.shards.setMatrixAt(i, this.m.compose(sh.pos, this.q.setFromEuler(sh.rot), this.s.set(sz, sz, sz)));
    }
    if (any) {
      const im = this.shards.instanceMatrix; im.clearUpdateRanges(); im.addUpdateRange(0, Math.max(1, top) * 16); im.needsUpdate = true;
      if (freed) this.free.sort((a, b) => b - a); // hand out low ids first, so the drawn range stays short
    }
    this.shards.count = top;
  }
}
