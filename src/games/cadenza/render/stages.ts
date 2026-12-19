import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../../../core/rng';
import type { MediaOnset } from '../../../contracts';
import type { Track } from '../sim/track';
import { City } from './city';
import { cameraPitch, REST_PITCH } from './camera';
import { roadClearanceFor } from './cityPlacement';
import { disposeObjects } from './dispose';
import { shader, U } from './look';
import { newFrame, type Path } from './path';

/**
 * Stages (art pass): the world around the track, picked per song. `city` = the shipped megacity; `eclipse` = a backlit
 * black skyline under a black sun that wears the whole mix as a circular spectrum (Art Lab scenery r1f1); `jaws` =
 * analyser bars growing from the floor and hanging from a ceiling that closes in the build and blows open on the drop,
 * a giant speaker in the gap firing a ring across the sky on every kick (scenery r2f2).
 * Everything reads the shared uniforms (`uBands`, `uHits`, `uDrop`, `uBuild`, `uFlash`, …); a stage keeps a "far"
 * group (sky, centrepiece, stars, rain) around the camera, facing down the track.
 */
export type StageKind = 'city' | 'eclipse' | 'jaws';
/** Songs cycle through this order (from a per-set offset): every stage equally often, never twice in a row. */
export const STAGE_ORDER: readonly StageKind[] = ['eclipse', 'city', 'jaws'];
/** Each stage's colour grade (art pass; swapped at the dip through dark): sodium-warm city, cold airy eclipse, punchy jaws. */
export const STAGE_GRADE = {
  city: { gain: [1.04, 0.99, 0.94], lift: [0.004, 0.0015, 0], sat: 1.2, toe: 0.015 },
  eclipse: { gain: [0.95, 0.98, 1.06], lift: [0, 0.001, 0.005], sat: 1.12, toe: 0.012 },
  jaws: { gain: [1.02, 1, 1], lift: [0, 0, 0], sat: 1.22, toe: 0.025 },
} as const satisfies Record<StageKind, { gain: readonly [number, number, number]; lift: readonly [number, number, number]; sat: number; toe: number }>;
/** The stage for song `song` of a set (deterministic per set: the offset comes from the set's length). */
export function stageFor(track: Pick<Track, 'durationS'>, song: number): StageKind {
  const offset = Math.floor(track.durationS) % STAGE_ORDER.length;
  return STAGE_ORDER[(Math.max(0, song) + offset) % STAGE_ORDER.length];
}

/**
 * Brightness (0..1) around a stage change at the song boundary `edge` (program s): dips over the last 0.4 s of the old
 * stage and recovers over the first 0.8 s of the new one, so the swap reads as a cut through dark, not a pop.
 * `depth` is how dark it gets (0 = no dip).
 */
export function stageFade(p: number, edge: number, depth = 0.85): number {
  const d = p - edge;
  if (d < -0.4 || d > 0.8) return 1;
  const k = d < 0 ? (d + 0.4) / 0.4 : 1 - d / 0.8;
  return 1 - depth * k * k * (3 - 2 * k);
}

/** What a stage needs each frame besides the shared uniforms. */
export interface StageFrame { p: number; phase: 'build' | 'launch' | 'drop' | 'break' | 'other'; since: number; onsets: ReadonlyArray<MediaOnset>; /** City tower stretch scale (tunable `cityStretch`). */ stretch?: number }
export interface Stage {
  readonly kind: StageKind;
  addTo(scene: THREE.Scene): void;
  /** `keep`: leave the GPU resources alive (call `dispose` later, once the next world has drawn a frame). */
  removeFrom(scene: THREE.Scene, keep?: boolean): void;
  dispose(): void;
  follow(camera: THREE.Camera, fwd: THREE.Vector3, t: number): void;
  update(f: StageFrame): void;
}

/** `art`: the art pass is on (the city then wears its art pass too; the other stages only exist in it). */
export function makeStage(kind: StageKind, path: Path, fromS: number, toS: number, art = false): Stage {
  if (kind === 'eclipse') return new EclipseStage(path, fromS, toS);
  if (kind === 'jaws') return new JawsStage(path, fromS, toS);
  const city = new City(path, 1, fromS, toS, art);
  return { kind, addTo: (s) => city.addTo(s), removeFrom: (s, keep) => city.removeFrom(s, keep), dispose: () => city.dispose(), follow: (c, f, t) => city.follow(c, f, t), update: (f) => city.update(f.stretch ?? 1) };
}

// ===== shared machinery =====
const smooth = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };

interface Spot { x: number; y: number; z: number; yaw: number; w: number; dp: number; band: number; seed: number; d: number; amp: number }
interface Row { off: number; jitter: number; w: number; dp: number; amp: number; band: number; skip?: number }
/** Towers in rows beside the road every `step` metres of track (this window), kept clear of every pass of the road. */
function spots(path: Path, fromS: number, toS: number, step: number, rows: Row[], seed: number): Spot[] {
  const fr = newFrame(), W = path.halfWidth, clear = roadClearanceFor(path), out: Spot[] = [];
  const from = Math.max(0, path.distAt(fromS) - 150), to = path.distAt(toS) + 600;
  for (let d = Math.floor(from / step) * step; d < to; d += step) {
    const rng = makeRng(seed * 977 + Math.round(d / step) * 131);
    path.at(d, fr);
    const flat = new THREE.Vector3(-fr.f.z, 0, fr.f.x).normalize(), yaw = Math.atan2(-fr.f.x, -fr.f.z);
    for (const side of [-1, 1]) for (const row of rows) {
      const skip = rng() < (row.skip ?? 0), off = W + row.off + rng() * row.jitter, sd = rng(), wob = 0.55 + 0.45 * rng() ** 0.6;
      if (skip) continue;
      const x = fr.p.x + flat.x * side * off, z = fr.p.z + flat.z * side * off, w = row.w * (0.75 + 0.5 * sd);
      if (!clear.allows(x, z, Math.hypot(w, row.dp) / 2, W)) continue;
      out.push({ x, y: fr.p.y, z, yaw, w, dp: row.dp, band: row.band, seed: sd, d, amp: row.amp * wob });
    }
  }
  return out;
}
/** Unit box (y 0..1) tagged with a part number; optionally scaled in x/z. */
function part(tag: number, sx = 1, sz = 1) {
  const g = new THREE.BoxGeometry(sx, 1, sz).translate(0, 0.5, 0);
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(tag), 1));
  return g;
}
function towers(list: Spot[], parts: THREE.BufferGeometry[], mat: THREE.ShaderMaterial): THREE.InstancedMesh {
  const geo = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  const info = new Float32Array(Math.max(1, list.length) * 4), size = new Float32Array(Math.max(1, list.length) * 2);
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  list.forEach((t, k) => {
    mesh.setMatrixAt(k, m.compose(v.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.yaw), s.set(t.w, 1, t.dp)));
    info.set([t.band, t.seed, t.d, t.amp], k * 4); size.set([t.w, t.dp], k * 2);
  });
  geo.setAttribute('aI', new THREE.InstancedBufferAttribute(info, 4));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2));
  mesh.count = list.length; mesh.frustumCulled = false;
  return mesh;
}
/** Vertex shader shared by all towers: `body` sets y (metres from road height) and vH (lit column height) from e. */
const towerVS = (body: string) => /* glsl */ `
attribute vec4 aI; attribute vec2 aSize; attribute float aPart;
uniform float uGap;
varying vec2 vUv; varying vec3 vN; varying float vDepth; varying float vE; varying float vPart; varying float vSeed; varying float vBand; varying float vW; varying float vH;
void main() {
  float band = aI.x, seed = aI.y, d = aI.z, amp = aI.w;
  float lvl = band < 0.5 ? uBands.x : band < 1.5 ? uBands.y : uBands.z;
  float hit = band < 0.5 ? uHits.x : band < 1.5 ? uHits.y : uHits.z;
  float wave = 0.5 + 0.5 * sin(d * 0.05 - uTime * 8.0 + seed * 2.5);
  float e = clamp(lvl * (0.15 + 0.6 * fract(seed * 7.3)) + hit * (0.15 + 0.75 * wave * wave), 0.0, 1.15);
  vec3 p = position; float y = 0.0, h = 1.0;
  ${body}
  vE = e; vH = h; vUv = uv; vN = normal; vPart = aPart; vSeed = seed; vBand = band;
  vW = abs(normal.x) > 0.5 ? aSize.y : aSize.x;
  vec4 local = instanceMatrix * vec4(p.x, 0.0, p.z, 1.0); local.y += y;
  vec4 mv = modelViewMatrix * local; vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const TOWER_HEAD = /* glsl */ `
varying vec2 vUv; varying vec3 vN; varying float vDepth; varying float vE; varying float vPart; varying float vSeed; varying float vBand; varying float vW; varying float vH;
vec3 bandCol() { return vBand < 0.5 ? uAcc2 : vBand < 1.5 ? uAcc : mix(uAcc, vec3(1.0), 0.22); }
`;
const SKY_VS = /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
function sky(body: string, extra: Record<string, THREE.IUniform> = {}) {
  const fs = `varying vec3 vDir;\n${body.replace('gl_FragColor = vec4(c, 1.0);', 'gl_FragColor = vec4(c * mix(0.06, 1.0, smoothstep(-0.22, 0.0, vDir.y)), 1.0);')}`;
  // after the opaque world (inside the far plane): the depth test skips every pixel the skyline already covers
  const m = new THREE.Mesh(new THREE.SphereGeometry(1800, 48, 32), shader(SKY_VS, fs, extra, { side: THREE.BackSide, depthWrite: false }));
  m.renderOrder = 10; m.frustumCulled = false;
  return m;
}
/** Stars on the dome; hats make some flare. */
function stars(n: number, size: number, seed: number) {
  const rng = makeRng(seed), pos = new Float32Array(n * 3), sd = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const az = (rng() - 0.5) * Math.PI * 1.7, el = 0.03 + rng() ** 1.4 * 0.9;
    pos.set([Math.sin(az) * Math.cos(el) * 820, Math.sin(el) * 820, -Math.cos(az) * Math.cos(el) * 820], i * 3); sd[i] = rng();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const p = new THREE.Points(g, shader(
    /* glsl */ `attribute float aSeed; varying float vT;
    void main() { float tw = step(0.72, fract(aSeed * 17.0 + floor(uTime * 9.0) * 0.137)) * uHits.z;
      vT = 0.25 + 0.3 * uBands.z + 3.5 * tw; gl_PointSize = ${size.toFixed(1)} * (0.6 + aSeed + 2.0 * tw);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    /* glsl */ `varying float vT; void main() { vec2 q = gl_PointCoord - 0.5; float a = max(0.0, 1.0 - 2.0 * length(q)) + 0.6 * max(0.0, 1.0 - 14.0 * min(abs(q.x), abs(q.y))) * (1.0 - 2.0 * max(abs(q.x), abs(q.y)));
      gl_FragColor = vec4(mix(vec3(1.0), uAcc, 0.35) * vT * a, 1.0); }`,
    {}, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  p.renderOrder = -9; p.frustumCulled = false;
  return p;
}
/** Falling light streaks ahead of the camera; hats make them flare. */
function rain(n: number, seed: number) {
  const rng = makeRng(seed), pos = new Float32Array(n * 6), end = new Float32Array(n * 2), sd = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = (rng() - 0.5) * 150, z = -12 - rng() * 150, y = rng(), s = rng();
    pos.set([x, y, z, x, y, z], i * 6); end.set([0, 1], i * 2); sd.set([s, s], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const l = new THREE.LineSegments(g, shader(
    /* glsl */ `attribute float aEnd; attribute float aSeed; varying float vA;
    void main() { vec3 p = position; p.y = fract(position.y - uTime * (0.5 + 0.4 * aSeed)) * 70.0 - 12.0 + aEnd * (1.5 + 3.5 * uHits.z);
      vA = aEnd * (0.12 + 0.2 * uBands.z + 1.4 * uHits.z * step(0.5, aSeed));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    /* glsl */ `varying float vA; void main() { gl_FragColor = vec4(mix(uAcc, vec3(1.0), 0.45) * vA, 1.0); }`,
    {}, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  l.renderOrder = -7; l.frustumCulled = false;
  return l;
}
/** A camera-facing disc far away: `q` is in units of `radius`, the quad reaches `reach` radii. */
function disc(radius: number, reach: number, body: string) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * reach, 2 * reach),
    shader(/* glsl */ `varying vec2 q; void main() { q = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      `varying vec2 q;\n${body}`, {}, { transparent: true, depthWrite: false }));
  m.scale.setScalar(radius); m.renderOrder = -8; m.frustumCulled = false;
  return m;
}

/** Base: world-space towers (`near`) plus the far group that rides with the camera, facing down the track. */
abstract class BaseStage implements Stage {
  abstract readonly kind: StageKind;
  protected near = new THREE.Group(); protected far = new THREE.Group();
  addTo(scene: THREE.Scene) { scene.add(this.near, this.far); }
  removeFrom(scene: THREE.Scene, keep = false) { scene.remove(this.near, this.far); if (!keep) this.dispose(); }
  dispose() { disposeObjects(this.near, this.far); }
  private pitch = 0; private lastT = -1; private dir = new THREE.Vector3();
  follow(camera: THREE.Camera, fwd: THREE.Vector3, t = 0) {
    this.far.position.copy(camera.position);
    // dives pitch the camera down; tip the far set down with it (damped) so the sun / speaker stays clear of the top.
    // The camera's own pitch (the track frame's forward is horizontal); 0.12 rad is its resting look-down on the flat
    const dt = this.lastT < 0 ? 1 : Math.min(0.1, Math.max(0, t - this.lastT)); this.lastT = t;
    const target = Math.max(-0.26, Math.min(0, 0.85 * (cameraPitch(camera, this.dir) + REST_PITCH)));
    this.pitch += (target - this.pitch) * (1 - Math.exp(-3 * dt));
    this.far.rotation.order = 'YXZ';
    if (fwd.x * fwd.x + fwd.z * fwd.z > 1e-6) this.far.rotation.set(this.pitch, Math.atan2(-fwd.x, -fwd.z), 0);
  }
  update(_f: StageFrame) {}
}

// ===== eclipse: backlit black skyline, a black sun wearing the whole mix =====
const CENTRE_ECLIPSE = new THREE.Vector3(0, 100, -700);
const SIL_FS = /* glsl */ `
void main() {
  // no lit edges at all: the sky does the drawing; distance lifts them into haze (near / mid / far)
  vec3 haze = uSky * (0.3 + 0.07 * uBands.x);
  haze = mix(haze, vec3(0.35, 0.02, 0.02), uBuild * 0.7);
  float fog = smoothstep(60.0, 720.0, vDepth);
  vec3 c = mix(vec3(0.0025, 0.0015, 0.007), haze, fog * fog * 0.55 + fog * 0.3);
  // backlit: a thin rim of sky light along the roofline (crowns only), stronger as the drop opens the sky
  if (vPart > 0.5 && vPart < 1.5 && abs(vN.y) < 0.5 && vUv.y > 0.97 - 0.05 * uFlash) c += uSky * (0.5 + 0.9 * uDrop);
  c += uSky * smoothstep(0.85, 1.0, vUv.y) * (0.10 * uDrop + 0.25 * uFlash) * smoothstep(60.0, 260.0, vDepth) * (1.0 - fog); // only the drop wraps light round them (near ones stay cut-outs)
  if (vPart > 1.5 && vUv.y > 0.82) c = vec3(1.0, 0.25, 0.2) * (0.5 + 4.0 * uHits.z * step(0.4, fract(vSeed * 23.0 + floor(uTime * 8.0) * 0.31)));
  gl_FragColor = vec4(c, 1.0);
}`;
const ECLIPSE_SKY_FS = /* glsl */ `
uniform vec3 uCentre;
void main() {
  float el = vDir.y, az = atan(vDir.x, -vDir.z);
  vec3 c = vec3(0.003, 0.001, 0.012);
  vec3 glow = uSky * 1.4;
  float tight = mix(10.0, 28.0, uBuild);
  c += mix(glow, vec3(1.0, 0.07, 0.03), uBuild) * exp(-max(el, 0.0) * tight) * (0.2 + 0.14 * uBands.x + 0.1 * uBeat);
  c += uAcc * exp(-pow((el - 0.16) * 8.0, 2.0)) * 0.05;
  // drop: colour wheel of god rays bursts out from behind the eclipse
  float dist = acos(clamp(dot(vDir, uCentre), -1.0, 1.0));
  // (the costly layers are skipped where they cannot show: no drop, too far from the sun, outside the aurora band)
  if (uDrop > 0.001 && dist < 1.6) {
    vec3 d = normalize(vDir - uCentre * dot(vDir, uCentre));
    vec3 rt = normalize(cross(uCentre, vec3(0.0, 1.0, 0.0))), up = cross(rt, uCentre);
    float a = atan(dot(d, up), dot(d, rt));
    float ray = pow(clamp(0.5 + 0.5 * sin(a * 14.0 + uTime * 0.7), 0.0, 1.0), 5.0) + 0.6 * pow(clamp(0.5 + 0.5 * sin(a * 23.0 - uTime * 1.1), 0.0, 1.0), 9.0);
    vec3 hue = uAcid > 0.0 ? mix(uAcc, hue2rgb(fract(a / 6.2831853 + uTime * 0.07)), 0.25 * uAcid) : uAcc;
    c += hue * ray * exp(-dist * 2.6) * smoothstep(0.1, 0.24, dist) * uDrop * (0.11 + 0.22 * uHits.y + 0.07 * uBands.y);
  }
  // drop: aurora curtains open the sky (mids drive them)
  if (uDrop > 0.001 && el > 0.1 && el < 0.8) for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float h = 0.2 + 0.085 * fi + 0.055 * sin(az * 3.0 + uTime * 0.6 + fi * 2.0) + 0.028 * sin(az * 9.0 - uTime * 0.9 + fi);
    float curtain = smoothstep(h - 0.012, h + 0.004, el) * exp(-max(0.0, el - h) * 11.0);
    float rays = 0.55 + 0.45 * sin(az * (55.0 + fi * 17.0) + sin(az * 8.0 + uTime) * 4.0);
    vec3 col = mix(mix(uAcc, uAcc2, fi * 0.5), hue2rgb(fract(az * 0.25 + uTime * 0.06 + fi * 0.2)), uAcid * 0.45);
    c += col * curtain * rays * uDrop * (0.2 + 0.2 * uBands.y + 0.3 * uHits.y);
  }
  c += vec3(1.0) * uFlash * exp(-dist * 4.0) * 0.45;
  // the drop's diamond ring: an anamorphic streak of light through the sun, flaring as it lands
  float cEl = asin(clamp(uCentre.y, -1.0, 1.0)), azRel = atan(vDir.x, -vDir.z) - atan(uCentre.x, -uCentre.z);
  c += mix(vec3(1.0), uAcc, 0.25) * exp(-abs(el - cEl) * 90.0) * exp(-abs(azRel) * 1.4) * (2.5 * uFlash + 0.12 * uDrop);
  gl_FragColor = vec4(c, 1.0);
}`;
const ECLIPSE_FS = /* glsl */ `
void main() {
  float k = uHits.x, r = length(q) / (1.0 + 0.1 * k - 0.15 * uBuild), a = atan(q.x, -q.y);
  float f = abs(a) / 3.14159265;
  float n = 40.0, bin = floor(f * n), x = fract(f * n);
  float fb = (bin + 0.5) / n * 2.0;
  float lvl = fb < 1.0 ? mix(uBands.x, uBands.y, fb) : mix(uBands.y, uBands.z, fb - 1.0);
  float hit = fb < 1.0 ? mix(uHits.x, uHits.y, fb) : mix(uHits.y, uHits.z, fb - 1.0);
  float e = lvl * (0.2 + 0.8 * hash11(bin + 1.0)) + hit * (0.35 + 0.65 * hash11(bin * 3.0 + floor(uTime * 12.0)));
  float len = 0.05 + 0.55 * clamp(e, 0.0, 1.2) * (1.0 - 0.4 * uBuild);
  vec3 col = mix(mix(uAcc2, uAcc, f), vec3(1.0, 0.1, 0.05), uBuild * 0.7);
  col = mix(col, hue2rgb(fract(f * 0.7 + uTime * 0.1)), uAcid * 0.45);
  float bar = step(0.6, r) * step(r, 0.6 + len) * smoothstep(0.1, 0.22, x) * smoothstep(0.9, 0.78, x);
  float corona = exp(-abs(r - 0.54) * 55.0);
  float halo = exp(-max(0.0, r - 0.54) * 5.5) * step(0.54, r) * (0.1 + 0.18 * k);
  vec3 c; float alpha;
  if (r < 0.525) { c = vec3(0.002, 0.0, 0.006) + col * pow(clamp(r / 0.525, 0.0, 1.0), 22.0) * (0.12 + 0.35 * k); alpha = 1.0; }
  else {
    c = col * (bar * (0.55 + 0.45 * e)) + mix(col, vec3(1.0), 0.35) * corona * (0.75 + 0.6 * k) + col * halo * 0.5;
    alpha = clamp(bar + corona + halo, 0.0, 1.0);
    c /= max(alpha, 0.35);
  }
  gl_FragColor = vec4(c, alpha);
}`;

class EclipseStage extends BaseStage {
  readonly kind = 'eclipse' as const;
  constructor(path: Path, fromS: number, toS: number) {
    super();
    const list = [
      ...spots(path, fromS, toS, 21, [{ off: 14, jitter: 12, w: 12, dp: 12, amp: 18, band: 0, skip: 0.2 }], 21),
      ...spots(path, fromS, toS, 24, [{ off: 52, jitter: 26, w: 18, dp: 16, amp: 46, band: 1, skip: 0.1 }], 23),
      ...spots(path, fromS, toS, 30, [{ off: 130, jitter: 90, w: 22, dp: 20, amp: 100, band: 2 }], 29),
    ];
    const vs = towerVS(/* glsl */ `
    float top = amp * (0.3 + 0.7 * e);
    float crown = amp * 0.16 * (0.4 + fract(seed * 13.0));
    if (aPart < 0.5) { h = top + 30.0; y = -30.0 + p.y * h; }
    else if (aPart < 1.5) { y = top + p.y * crown; }
    else { float ant = step(0.55, fract(seed * 5.0)); p.xz *= ant; y = top + crown + p.y * amp * 0.22 * ant; }`);
    this.near.add(towers(list, [part(0), part(1, 0.55, 0.55), part(2, 0.07, 0.07)], shader(vs, TOWER_HEAD + SIL_FS, { uGap: { value: 0 } })));
    this.far.add(sky(ECLIPSE_SKY_FS, { uCentre: { value: CENTRE_ECLIPSE.clone().normalize() } }));
    this.far.add(stars(600, 2.2, 7));
    const e = disc(120, 2.0, ECLIPSE_FS); e.position.copy(CENTRE_ECLIPSE); this.far.add(e);
    this.far.add(rain(220, 17));
  }
}

// ===== jaws: floor and ceiling analyser bars, a giant speaker in the gap =====
const CENTRE_JAWS = new THREE.Vector3(0, 55, -700);
const CONE_FS = /* glsl */ `
void main() {
  float k = uHits.x, r = length(q) / (1.0 + 0.14 * k - 0.1 * uBuild), a = atan(q.y, q.x);
  vec3 col = mix(uAcc2, vec3(1.0, 0.16, 0.08), uBuild * 0.7);
  vec3 c = vec3(0.004, 0.002, 0.012); float alpha = 1.0;
  float light = 0.5 + 0.5 * dot(normalize(q + 1e-4), vec2(-0.55, 0.83));
  if (r < 0.34) {
    float z = sqrt(max(0.0, 1.0 - r * r / 0.1156));
    vec3 n = normalize(vec3(q / 0.34, z + 0.05));
    float spec = pow(max(0.0, dot(n, normalize(vec3(-0.5, 0.65, 0.6)))), 10.0);
    c += col * (0.05 + 0.2 * z + 1.1 * k * z) + mix(col, vec3(1.0), 0.6) * spec * (0.45 + 1.4 * k) + col * smoothstep(0.31, 0.335, r) * (0.8 + 2.0 * k);
  } else if (r < 0.82) {
    float s = (r - 0.34) / 0.48;
    c += col * s * (0.05 + 0.2 * light + 0.25 * k);
    c += col * pow(clamp(0.5 + 0.5 * cos(s * 31.0), 0.0, 1.0), 26.0) * (0.14 + 0.3 * uBands.x);
    float ripple = exp(-abs(s - uBeatAge * 2.6) * 14.0) * exp(-uBeatAge * 2.5);
    c += mix(col, vec3(1.0), 0.3) * ripple * 1.2;
  } else if (r < 1.0) {
    float s = (r - 0.82) / 0.18;
    c += col * sin(s * 3.14159) * (0.04 + 0.22 * light);
    c += mix(uAcc, col, 0.3) * (exp(-abs(r - 0.99) * 110.0) * (1.3 + 2.2 * k) + exp(-abs(r - 0.825) * 130.0) * 0.9);
    float screw = smoothstep(0.028, 0.012, length(vec2((fract(a / 0.7854) - 0.5) * 0.7854 * r, r - 0.91)));
    c += vec3(0.7) * screw * (0.4 + uHits.z);
  } else {
    float w = exp(-abs(r - (1.02 + uBeatAge * 2.0)) * 34.0) * exp(-uBeatAge * 4.0);
    float glow = exp(-(r - 1.0) * 5.0) * (0.12 + 0.35 * k);
    alpha = clamp(w + glow, 0.0, 1.0); c = col * (1.0 + 1.6 * w);
  }
  gl_FragColor = vec4(c, alpha);
}`;
const JAWS_SKY_FS = /* glsl */ `
uniform vec3 uCentre; uniform vec2 uKicks[6];
void main() {
  float el = vDir.y, az = atan(vDir.x, -vDir.z);
  float dist = acos(clamp(dot(vDir, uCentre), -1.0, 1.0));
  vec3 col = mix(uSky * 1.6, vec3(1.0, 0.14, 0.06), uBuild);
  vec3 c = mix(uFog * 1.1, vec3(0.002, 0.0, 0.01), smoothstep(0.0, 0.5, el));
  c += col * exp(-dist * 5.0) * (0.16 + 0.3 * uHits.x + 0.3 * uBuild);
  // every kick sends a shockwave ring out of the speaker, big enough to leave the frame
  for (int i = 0; i < 6; i++) {
    float age = uKicks[i].x, s = uKicks[i].y;
    if (s <= 0.0 || age > 2.0) continue;
    float rad = 0.07 + age * 0.75;
    c += mix(col, uAcc, clamp(age * 1.6, 0.0, 1.0)) * exp(-abs(dist - rad) * (110.0 - 60.0 * clamp(age, 0.0, 1.0))) * exp(-age * 3.2) * s * 1.1;
  }
  // drop: aurora ribbons in the opened sky (only where they can show)
  if (uDrop > 0.001 && el > 0.15 && el < 0.85) for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float h = 0.22 + 0.13 * fi + 0.07 * sin(az * 2.5 + uTime * 0.5 + fi * 3.0) + 0.03 * sin(az * 8.0 - uTime + fi);
    float band = smoothstep(h - 0.06, h, el) * exp(-max(0.0, el - h) * 9.0) * (1.0 - uFlash); // soft edges; after the flash
    c += mix(uAcc, hue2rgb(fract(az * 0.3 + uTime * 0.08 + fi * 0.4)), 0.35) * band * (0.55 + 0.45 * sin(az * 60.0 + sin(az * 9.0 + uTime) * 3.0)) * uDrop * (0.25 + 0.3 * uHits.y);
  }
  c += mix(vec3(1.0, 0.9, 0.95), col, 0.5) * uFlash * exp(-dist * 2.2) * 0.8;
  gl_FragColor = vec4(c, 1.0);
}`;
const barFs = (hang: boolean) => TOWER_HEAD + /* glsl */ `
void main() {
  vec3 col = mix(bandCol(), vec3(1.0, 0.12, 0.06), uBuild * 0.75);
  float lw = max(0.2, vDepth * 0.0017);
  // distance (m) to the free end of the bar
  float dv = ${hang ? 'vUv.y' : '(1.0 - vUv.y)'} * vH, du = min(vUv.x, 1.0 - vUv.x) * vW;
  vec3 c = vec3(0.004, 0.002, 0.011);
  if (abs(vN.y) > 0.5) c += col * (0.05 + 0.3 * vE);
  else {
    float tip = 1.0 - smoothstep(lw, lw * 2.0, dv);
    float face = abs(vN.x) > 0.5 ? 0.45 : 1.0; // the two faces read as a solid
    float side = (1.0 - smoothstep(lw * 0.5, lw * 1.2, du)) * max(0.0, 1.0 - dv / mix(22.0, 45.0, uBuild)) * face; // the build's outlines reach further: teeth closing in
    // LED tiles burning hottest at the free end, reaching further with the band; dark in the build (wireframe teeth
    // closing in), flooding on the drop; near bars calmer
    float led = step(0.25, fract(dv / 1.2)) * step(0.15, fract(vUv.x * max(1.0, floor(vW / 3.0)))) * step(lw * 2.0, du)
      * face * mix(0.45, 1.0, uDrop) * (1.0 - 0.9 * uBuild) * (1.0 + 1.5 * uFlash) * mix(0.5, 1.0, smoothstep(20.0, 160.0, vDepth));
    c += col * (tip * (0.8 + 2.0 * vE) + side * (0.25 + 0.8 * vE) + led * (0.02 + 0.55 * exp(-dv / (3.0 + 9.0 * vE))));
  }
  float fog = smoothstep(40.0, 520.0, vDepth);
  gl_FragColor = vec4(mix(c, uFog * 1.5 + uSky * 0.08, fog * 0.92), 1.0);
}`;

class JawsStage extends BaseStage {
  readonly kind = 'jaws' as const;
  private uGap = { value: 120 };
  private kicks = Array.from({ length: 6 }, () => new THREE.Vector2(9, 0));
  private kickSrc: ReadonlyArray<MediaOnset> | null = null; private kickOn: MediaOnset[] = [];
  constructor(path: Path, fromS: number, toS: number) {
    super();
    const rows: Row[] = [
      { off: 13, jitter: 3, w: 7, dp: 6, amp: 14, band: 0 },
      { off: 38, jitter: 8, w: 10, dp: 8, amp: 30, band: 1 },
      { off: 78, jitter: 20, w: 12, dp: 10, amp: 56, band: 2 },
    ];
    const floor = spots(path, fromS, toS, 19, rows, 31);
    const ceil = spots(path, fromS, toS, 19, rows.map((r) => ({ ...r, off: r.off + 4 })), 37).map((s) => ({ ...s, amp: s.amp * 0.8 }));
    const mat = (body: string, hang: boolean) => shader(towerVS(body), barFs(hang), { uGap: this.uGap }, { side: THREE.DoubleSide });
    this.near.add(towers(floor, [part(0)], mat(/* glsl */ `
      float top = amp * (0.12 + 0.88 * e) * (1.0 - 0.35 * uBuild);
      h = top + 30.0; y = -30.0 + p.y * h;`, false)));
    this.near.add(towers(ceil, [part(0)], mat(/* glsl */ `
      float tip = uGap + amp * 0.7 * (1.0 - e);
      h = 190.0; y = tip + p.y * h;`, true)));
    this.far.add(sky(JAWS_SKY_FS, { uCentre: { value: CENTRE_JAWS.clone().normalize() }, uKicks: { value: this.kicks } }));
    this.far.add(stars(600, 2.4, 41));
    const cone = disc(95, 2.1, CONE_FS); cone.position.copy(CENTRE_JAWS).setY(52); this.far.add(cone);
  }
  update(f: StageFrame) {
    // the ceiling closes through the build and is ripped open by the drop
    this.uGap.value = f.phase === 'build' ? 120 - 93 * U.uBuild.value ** 1.4
      : f.phase === 'launch' || f.phase === 'drop' ? 27 + 1500 * smooth(f.since / 1.4)
        : f.phase === 'break' ? 160 : 120;
    if (f.onsets !== this.kickSrc) { this.kickSrc = f.onsets; this.kickOn = f.onsets.filter((o) => o.band === 0).sort((a, b) => a.t - b.t); }
    const on = this.kickOn;
    let lo = 0, hi = on.length - 1, i = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (on[m].t <= f.p) { i = m; lo = m + 1; } else hi = m - 1; }
    for (let k = 0; k < this.kicks.length; k++) { const o = on[i - k]; if (o) this.kicks[k].set(f.p - o.t, Math.min(1, o.s * 1.4)); else this.kicks[k].set(9, 0); }
  }
}
