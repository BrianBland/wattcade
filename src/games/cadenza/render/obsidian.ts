import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sampleAt } from '../sim/track';
import { shader, U } from './look';
import { newFrame, type Path } from './path';

/**
 * The obsidian road (art pass; Art Lab track r2f1): black glass with crisp etched lanes, the song ahead glowing faintly
 * in the lanes from a baked spectrogram (24 bins × 20 Hz over this window, so a drop is visible coming), the shipped
 * beat wave, low VU ladders on the shoulders, an iris portal at every phrase that opens as you arrive, and speaker-cone
 * ribs pumping on the kick through tunnels. Replaces the ribbon, walls, pylons, arches and tunnel tubes.
 */
const BINS = 24, HZ = 20;
/** 0..1 from two integers (an integer mix: the spectrum bake calls it ~130k times a window, `Math.sin` hashes cost ms). */
const hash = (a: number, b: number) => { let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const DECAY = [8, 9, 13];

/** Spectrogram rows (program time) × 24 bins (8 per band): the band level plus decaying onset envelopes. */
export function bakeSpectrum(path: Path, fromS: number, toS: number): { tex: THREE.DataTexture; rows: number; ons: THREE.DataTexture; onsRows: number } {
  const t = path.track, rows = Math.max(2, Math.ceil((toS - fromS) * HZ));
  const env = [new Float32Array(rows), new Float32Array(rows), new Float32Array(rows)];
  for (const o of t.onsets) {
    if (o.t < fromS - 1 || o.t > toS) continue;
    const r0 = Math.ceil((o.t - fromS) * HZ);
    for (let r = Math.max(0, r0); r < Math.min(rows, r0 + 8); r++) env[o.band][r] = Math.max(env[o.band][r], o.s * Math.exp(-(r / HZ + fromS - o.t) * DECAY[o.band]));
  }
  const data = new Uint8Array(BINS * rows), lv = new Float32Array(3);
  for (let r = 0; r < rows; r++) {
    const time = fromS + r / HZ;
    for (let k = 0; k < 3; k++) lv[k] = sampleAt(t.bands[k], t.hz, time) * 0.34 + env[k][r] * 0.95;
    for (let b = 0; b < BINS; b++) {
      const shape = 0.55 + 0.45 * hash(b, Math.floor(time * 6 + b * 0.37));
      data[r * BINS + b] = Math.round(255 * Math.min(1, lv[b >> 3] * shape + 0.05 * hash(b, r)));
    }
  }
  const tex = new THREE.DataTexture(data, BINS, rows, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.unpackAlignment = 1; tex.needsUpdate = true;
  return { tex, rows, ...bakeOnsets(path, fromS, toS) };
}

/** Onset texture rows a second (sharp enough for a kick to read as a rung a metre or two long). */
const ONS_HZ = 60;
/** How fast each band's onset envelope decays (per second): kick rungs, snare flashes, hat dashes (long enough to see). */
const ONS_DECAY = [30, 16, 14];
/**
 * Onset envelopes for `roadPulse` (program time rows at 60 Hz, 1 px wide, RGBA): r kicks, g snares, b hats, each the
 * onset's strength jumping in at its time and decaying; a the bass level. The road reads them at each point's own time,
 * so a kick is drawn where the ship will be when it plays.
 */
export function bakeOnsets(path: Path, fromS: number, toS: number): { ons: THREE.DataTexture; onsRows: number } {
  const t = path.track, rows = Math.max(2, Math.ceil((toS - fromS) * ONS_HZ));
  const env = new Float32Array(rows * 3);
  for (const o of t.onsets) {
    if (o.t < fromS - 0.3 || o.t > toS) continue;
    const b = Math.max(0, Math.min(2, o.band)), r0 = Math.max(0, Math.ceil((o.t - fromS) * ONS_HZ)), s = Math.min(1, o.s * 1.3);
    for (let r = r0; r < Math.min(rows, r0 + 18); r++) { const e = s * Math.exp(-(fromS + r / ONS_HZ - o.t) * ONS_DECAY[b]); if (e > env[r * 3 + b]) env[r * 3 + b] = e; }
  }
  const data = new Uint8Array(rows * 4);
  for (let r = 0; r < rows; r++) {
    for (let b = 0; b < 3; b++) data[r * 4 + b] = Math.round(255 * Math.min(1, env[r * 3 + b]));
    data[r * 4 + 3] = Math.round(255 * Math.min(1, sampleAt(t.bands[0], t.hz, fromS + r / ONS_HZ)));
  }
  const ons = new THREE.DataTexture(data, 1, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  ons.magFilter = ons.minFilter = THREE.LinearFilter; ons.needsUpdate = true;
  return { ons, onsRows: rows };
}

const DECL = /* glsl */ `
uniform sampler2D uSpec; uniform float uSpecFrom; uniform float uSpecRows; uniform float uNow;
uniform vec4 uKickD; uniform vec4 uKickA; uniform vec2 uRip; uniform vec3 uLive; uniform vec4 uRings;
uniform sampler2D uOns; uniform float uOnsRows; uniform float uPulse; uniform vec4 uSect; uniform float uDropM; uniform float uFill;
float spec(float x, float t) { return texture2D(uSpec, vec2(x, ((t - uSpecFrom) * ${HZ.toFixed(1)} + 0.5) / uSpecRows)).r; }
vec4 ons(float t) { return texture2D(uOns, vec2(0.5, ((t - uSpecFrom) * ${ONS_HZ.toFixed(1)} + 0.5) / uOnsRows)); }
float bin(float i) { return (clamp(i, 0.0, 23.0) + 0.5) / 24.0; }
float kicks(float rel, float k) { vec4 q = exp(-abs(vec4(rel) - uKickD) * k) * uKickA; return (q.x + q.y + q.z + q.w) * step(-6.0, rel); }
float ripple(float rel) { return uRip.y * exp(-abs(rel - uRip.x) * 0.09); }
`;
const GLOW: Partial<THREE.ShaderMaterialParameters> = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const STRIP_VS = /* glsl */ `
attribute float aT; varying vec2 vUv; varying float vDepth; varying float vT;
void main() { vUv = uv; vT = aT; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
const VARY = 'varying vec2 vUv; varying float vDepth; varying float vT;\n';
const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o; };

const DECK_FS = (W: number, inner: number) => VARY + /* glsl */ `
float etch(float d, float w) { float aa = clamp(fwidth(d), 0.006, 0.25); return (1.0 - smoothstep(w, w + aa, abs(d))) * min(1.0, w * 3.0 / aa); }
void main() {
  float x = vUv.x, ax = abs(x), m = vUv.y, rel = m - uCraftM;
  float fx = clamp((x + ${W.toFixed(2)}) / ${(2 * W).toFixed(2)}, 0.0, 0.999), c24 = fx * 24.0;
  float inLane = step(ax, ${inner.toFixed(2)}), shoulder = 1.0 - inLane;
  float sx = clamp((ax - ${inner.toFixed(2)}) / ${(W - inner).toFixed(2)}, 0.0, 1.0);
  bool vuPx = uPulse > 0.5 && shoulder > 0.5; // pulse: shoulders read their VU bin (lows left, highs right) in the one fetch
  float lv = spec(vuPx ? bin(x < 0.0 ? 2.0 + 4.0 * sx : 21.0 - 4.0 * sx) : bin(floor(c24)), vT);
  // roadPulse (uPulse): the song's onsets at the time the ship reaches this point (r kick, g snare, b hat, a bass)
  vec4 on = uPulse > 0.5 ? ons(vT) : vec4(0.0);
  float Pk = uPulse * step(0.0, rel), P = uPulse * smoothstep(4.0, 20.0, rel); // line modulation stays off where you steer
  float mk = clamp(uMotion * 1.4, 0.2, 1.0); // calm in recoveries, full in drops (and reduced motion)
  // the song's structure on the road: the build's stretch ahead goes dark, the drop's stretch is already flooded
  float inBuild = uPulse * step(uSect.x, vT) * step(vT, uSect.y), inDrop = uPulse * step(uSect.z, vT) * step(vT, uSect.w);
  float bp = clamp((vT - uSect.x) / max(1.0, uSect.y - uSect.x), 0.0, 1.0); // how far into the build this point is
  float col = smoothstep(0.0, 0.18, fract(c24)) * smoothstep(1.0, 0.82, fract(c24));
  // glass: near-black, a long soft sheen that leans with the curve
  float angle = 1.0 - exp(-max(0.0, vDepth) * 0.08);
  float broad = exp(-abs(x + sin(m * 0.028) * 1.3) * 0.5);
  float sw = sin(x * 0.67 + m * 0.029);
  vec3 sheen = mix(uAcc, uAcc2, mix(0.4 + 0.3 * sw, smoothstep(0.2, 0.8, 0.5 + 0.5 * sw), uPulse)); // pulse: bands of one accent, not their grey average
  // pulse: the bassline down the glass (louder when calm), ducking on the kick, gone in the build's blackout
  vec3 c = vec3(0.012, 0.013, 0.022) + uFog * 0.12 + sheen * broad * (0.035 + 0.06 * angle) * (1.0 + uPulse * ((1.6 + (1.0 - mk) * 1.25) * on.a - 0.4 + uBands.x * (1.0 - mk))) * (1.0 - 0.4 * uPulse * uHits.x) * (1.0 - 0.85 * inBuild);
  // glass at a grazing angle mirrors the stage's sky (and the drop's flash): the far road melts into the horizon
  float graze = angle * angle * angle;
  c += (uSky * (0.16 + 0.1 * uBands.x) * (1.0 - 0.6 * inBuild) + (uSky + uAcc * 0.5) * uFlash * 0.5) * graze;
  // spectrogram heat (the song ahead): deep accent2 -> accent; lanes dim, shoulders brighter
  vec3 heat = mix(uAcc2 * 0.5, uAcc, smoothstep(0.45, 0.85, lv)) * smoothstep(0.12, 0.6, lv) * col;
  // black glass under the ship, the song ahead (pulse: dark through the build's stretch, flooded through the drop's;
  // the shoulders become white VU bars instead, lows left, highs right, with strong snares lighting the whole row)
  float lanesHeat = 0.10 * smoothstep(6.0, 55.0, rel) * (1.0 + 2.2 * inDrop - 0.6 * inBuild) * mix(1.0, mix(2.0, 1.0, mk), uPulse); // calm: the song's spectrum is a soft waterfall in the glass
  float vu = vuPx ? lv : 0.0;
  float cell = step(0.12, fract(m / 3.2)) * step(0.22, fract(sx * 3.0)); // 3.2 m cells: under 15 a second at drop speed
  float vuTop = vu * 1.15 - 0.05, vuLit = step(sx, vuTop) * cell, vuCap = vuLit * step(vuTop - 0.34, sx); // the top lit cell is a white peak
  vec3 vuCol = (mix(vec3(0.85, 0.92, 1.0), uAcc2, 0.35) * vuLit * 0.75 + vec3(1.0) * vuCap * 0.35 + mix(vec3(0.85, 0.92, 1.0), vec3(1.0, 0.4, 0.1), inBuild) * smoothstep(0.55, 0.9, on.g) * 0.45 * cell) * mk;
  c += heat * (inLane * lanesHeat + shoulder * 0.5 * (1.0 - uPulse)) + shoulder * vuCol * Pk * (1.0 - smoothstep(60.0, 160.0, rel));
  // etched lane lines + seams: thin cool white, a touch brighter on hats
  float lc = (x + ${inner.toFixed(2)}) / 3.2;
  float lane = etch(fract(lc + 0.5) - 0.5, 0.016 + 0.03 * on.b * P) * step(ax, ${(inner + 0.2).toFixed(2)}); // pulse: hats widen the line
  float seam = etch(ax - ${inner.toFixed(2)}, 0.05), edge = etch(ax - ${(W - 0.1).toFixed(2)}, 0.07);
  vec3 white = vec3(0.6, 0.8, 0.95);
  // pulse: hats dash the lane lines where they will fall (solid near the ship); lines dim through the build's stretch
  float dash = mix(1.0, 0.4 + 1.6 * on.b, P);
  c += mix(white, sheen, 0.3) * (lane * 0.55 * dash + seam * 0.7) * (0.85 + uHits.z * 0.4 * (1.0 - uPulse)) * mix(1.0, 0.7 + 0.6 * on.a, uPulse) * (1.0 - inBuild * (0.35 + 0.5 * bp));
  c += vec3(1.0, 0.4, 0.1) * seam * inBuild * bp * 0.8; // the build's seams heat up toward the drop
  c += uAcc * edge * (0.7 + uLive.x * 0.8);
  // glass panel joints: the deck stays black near the ship, but you see it move
  c += white * etch(fract(m / 12.0 + 0.5) - 0.5, 0.004) * inLane * 0.10 * (1.0 - smoothstep(40.0, 120.0, rel));
  // the shipped beat wave: one soft ring of light runs forward from the craft on every beat; phrase ripple
  float wave = exp(-abs(rel - uRings.x) * 0.6) * uRings.y * (1.0 - uPulse); // offsets and gains worked out once a frame (uRings)
  c += mix(uAcc, vec3(1.0), 0.25) * wave * 0.3;
  // pulse: an ice-white rung across the lanes wherever a kick will land (a sharp edge, a short tail ahead), brightening
  // as it reaches the ship (the moment it plays) and caught under it for a beat; hot orange through the build's
  // stretch (not the gauge's ceiling red). Faded far off, where rungs would shimmer.
  float rung = max(smoothstep(0.2, 0.65, on.r), 0.65 * smoothstep(0.5, 0.9, on.g) * (1.0 - smoothstep(0.1, 0.3, on.a))); // with no bass playing (breaks), snares lay softer rungs
  if (inBuild > 0.5) { vec4 o0 = ons(vT - ${(1 / ONS_HZ).toFixed(5)}); rung = smoothstep(0.12, 0.4, max(on.r - o0.r, on.g - o0.g)) * (0.35 + 0.65 * bp); } // the build: a thin line at each hit's leading edge, heating up toward the drop
  rung *= inLane * Pk * (1.0 - smoothstep(60.0 - 15.0 * inBuild, 140.0 - 40.0 * inBuild, rel));
  vec3 rungCol = mix(mix(uAcc, vec3(1.0), 0.75 - 0.35 * inDrop), mix(vec3(1.0, 0.4, 0.1), vec3(1.0, 0.85, 0.6), bp * bp * bp), inBuild * 0.85); // white-hot only near the drop
  c += rungCol * (rung * (0.4 + 0.5 * inDrop + (0.8 - 0.4 * inBuild) * exp(-rel * 0.35) * uMotion) + uPulse * uHits.x * exp(-abs(rel) * 0.5) * 0.5 * inLane * mk);
  // the drop's stretch floods with colour (clear around the ship), pumping on every kick and breathing with the bass
  c += sheen * inDrop * inLane * 0.16 * (0.5 + 0.5 * on.a + 2.5 * on.r * mk) * (1.0 + 0.8 * uHits.x * mk * exp(-rel * 0.03)) * smoothstep(3.0, 14.0, rel);
  c += mix(uAcc2, vec3(1.0), 0.4) * ripple(rel) * 0.3;
  // the drop lands: one big white ring races down the road ahead (uFlash already honours reduced motion / flash)
  c += mix(uAcc, vec3(1.0), 0.6) * exp(-abs(rel - uRings.z) * 0.3) * uRings.w;
  // the drop's line (pulse): a wall of light across the road where the drop starts, a 2 m hot edge and ~15 m of glow,
  // on the horizon by the countdown and drawn through the fog
  float dm = m - uDropM, fogK = fogF(vDepth);
  float wall = Pk * step(0.0, dm) * (exp(-max(dm, 0.0) * 0.5) + 0.35 * exp(-max(dm, 0.0) * 0.06)) * (1.0 - smoothstep(350.0, 700.0, rel));
  gl_FragColor = vec4(mix(c, uFog, fogK) + mix(uAcc, vec3(1.0), 0.4) * wall * 1.8 * (1.0 - 0.5 * fogK), 1.0);
}`;
const LADDER_FS = VARY + /* glsl */ `
void main() {
  float h = vUv.x, m = vUv.y, rel = m - uCraftM;
  float col = floor(m / 1.3), seg = floor(h * 8.0);
  float shape = step(fract(m / 1.3), 0.55) * step(fract(h * 8.0), 0.7);
  float lv = spec(bin(floor(hash11(col * 1.31) * 24.0)), vT) * 1.25 + uLive.x * exp(-max(rel, 0.0) * 0.02) * 0.35;
  float lit = step(seg / 8.0, lv), peak = step(abs(seg - floor(min(lv, 0.999) * 8.0) - 1.0), 0.4);
  vec3 base = mix(uAcc, uAcc2, smoothstep(0.25, 0.75, h));
  float glint = step(0.92, hash11(col * 7.0 + seg * 13.0 + floor(uTime * 16.0))) * uHits.z;
  vec3 c = base * (lit * 0.3 + 0.02 + ripple(rel) * 0.7 + kicks(rel, 0.3) * 0.2) + vec3(1.0) * (peak * 0.22 + glint * 1.0);
  c *= mix(0.2, 1.0, smoothstep(24.0, 30.0, rel)) * smoothstep(3.0, 12.0, vDepth); // quiet beside the gauge and at the lens
  gl_FragColor = vec4(c * shape * (1.0 - fogF(vDepth)), 1.0);
}`;
const IRIS_RING_VS = /* glsl */ `attribute float aRing; varying float vRing; varying float vDepth; varying vec2 vP;
void main() { vRing = aRing; vP = position.xy; vec3 p = position; p.xy *= 1.0 + uHits.x * 0.05 * aRing + uHits.y * 0.02;
  vec4 mv = modelViewMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
const IRIS_RING_FS = /* glsl */ `uniform float uOpen; uniform float uDropG; varying float vRing; varying float vDepth; varying vec2 vP;
void main() {
  float a = atan(vP.y, vP.x) / 6.2831853 + 0.5;
  float dash = step(fract(a * (16.0 + vRing * 16.0) + uTime * (0.4 - vRing * 0.35)), 0.55 + uOpen * 0.4);
  vec3 c = mix(uAcc2, uAcc, vRing * 0.5) * (0.3 + dash * 0.7 + uOpen * 0.7 + uBeat * 0.35);
  // the drop gate's rings run hot with the build, flaring on the snare
  c = mix(c, mix(vec3(1.0, 0.4, 0.1), vec3(1.0, 0.85, 0.6), vRing * 0.3 + uFill * 0.3) * (0.35 + dash * 0.4 + uFill * 0.35 + uHits.y * 0.3), uDropG);
  gl_FragColor = vec4(mix(c, uFog, fogF(vDepth) * (0.7 - 0.4 * uDropG)), 1.0);
}`;
const IRIS_BLADE_VS = /* glsl */ `varying vec2 vP; varying float vDepth;
void main() { vP = position.xy; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
const IRIS_BLADE_FS = /* glsl */ `uniform float uOpen; uniform float uDropG; varying vec2 vP; varying float vDepth;
void main() {
  float r = length(vP) / 7.8, hole = (0.06 - 0.06 * uDropG) + uOpen * 0.93;
  if (r < hole) discard;
  float a = atan(vP.y, vP.x) / 6.2831853 + 0.5 + (r - hole) * 0.45 + uOpen * 0.2;
  float f = fract(a * 12.0), seam = smoothstep(0.07, 0.0, min(f, 1.0 - f));
  float lip = exp(-(r - hole) * 28.0);
  vec3 c = uAcc * (seam * 0.6 + f * f * 0.08) + mix(uAcc2, vec3(1.0), 0.35) * lip * 1.2;
  float fade = 1.0 - fogF(vDepth);
  if (uDropG > 0.5) {
    // the drop gate (road pulse): shut, a wall of hot VU cells filling bottom-up with the build (uFill), flaring on
    // the snare; it bursts open as you arrive on the drop. Seen through the fog from the build's start.
    vec2 q = vP / 7.8 * vec2(8.0, 9.0) + vec2(8.0, 9.0);
    vec2 cf = fract(q); float col = floor(q.x), h = 1.0 - r; // fills from the rim in: a shrinking dark pupil
    float cell = step(0.16, cf.x) * step(cf.x, 0.84) * step(0.24, cf.y);
    float lvl = uFill * (0.8 + 0.2 * hash11(col * 3.7 + floor(uTime * 7.5))) + uLive.y * 0.08;
    float lit = step(h, lvl) * cell, top = lit * step(lvl - 0.08, h);
    vec3 hot = mix(mix(vec3(1.0, 0.4, 0.1), uAcc, 0.4), vec3(1.0, 0.8, 0.55), smoothstep(0.35, 1.0, h));
    c = hot * lit * (0.5 + 0.5 * uHits.y) + vec3(1.0) * top * 0.7 + vec3(1.0, 0.4, 0.1) * cell * 0.06 + mix(vec3(1.0, 0.4, 0.1), vec3(1.0), 0.5) * lip * 1.5;
    fade = (1.0 - fogF(vDepth) * 0.5) * (1.0 + 2.5 * uOpen * (1.0 - uOpen)) / (1.0 - uOpen * 0.5); // flares as it bursts
  }
  gl_FragColor = vec4(c * fade * (1.0 - uOpen * 0.5), 1.0);
}`;
const CONE_VS = /* glsl */ `attribute float aPart; attribute vec4 aI; varying vec2 vUv; varying float vPart; varying float vDepth; varying float vRel;
void main() {
  vUv = uv; vPart = aPart; vRel = aI.w - uCraftM;
  float pump = clamp(uHits.x + uBeat * 0.6 + uBands.x * 0.3, 0.0, 1.3) * (0.7 + 0.3 * sin(aI.w * 0.35)) * uMotion;
  vec3 p = position;
  if (aPart < 0.5) { p.z *= 1.0 + pump * 0.6; p.xy *= 1.0 - pump * 0.09 * step(p.z, 0.0); }
  if (aPart > 0.5 && aPart < 1.5) { p.xy *= 1.0 - pump * 0.09; p.z -= pump * 0.65; }
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const CONE_FS = /* glsl */ `varying vec2 vUv; varying float vPart; varying float vDepth; varying float vRel;
void main() {
  vec3 c;
  float w = kicks(vRel, 0.12) + ripple(vRel);
  if (vPart < 0.5) {
    float corr = pow(0.5 + 0.5 * cos(vUv.y * 6.2831853 * 4.0), 6.0);
    float rad = step(fract(vUv.x * 36.0), 0.04);
    c = uFog * 0.4 + mix(uAcc2, uAcc, vUv.y) * (0.025 + corr * (0.12 + w * 0.5 + uBeat * 0.15) + rad * 0.04);
  } else if (vPart < 1.5) c = mix(uAcc, vec3(1.0), 0.25) * (0.5 + uBeat * 0.9 + w);
  else c = uAcc2 * (0.1 + 0.22 * pow(0.5 + 0.5 * cos(vUv.y * 6.2831853), 8.0) + w * 0.5);
  gl_FragColor = vec4(mix(c, uFog, fogF(vDepth) * 0.85), 1.0);
}`;
/** Speaker-cone ribs: a slot every 8 m from just behind the ship, shown inside tunnels only. */
const CONE_SLOTS = 44, CONE_STEP = 8;

export class ObsidianTrack {
  readonly group = new THREE.Group();
  private u = {
    uSpec: { value: null as THREE.Texture | null }, uSpecFrom: { value: 0 }, uSpecRows: { value: 1 }, uNow: { value: 0 },
    uKickD: { value: new THREE.Vector4(999, 999, 999, 999) }, uKickA: { value: new THREE.Vector4() },
    uRip: { value: new THREE.Vector2(999, 0) }, uLive: { value: new THREE.Vector3() },
    /** Beat ring (offset ahead of the craft m, gain) and drop ring (offset, gain). */
    uRings: { value: new THREE.Vector4(999, 0, 999, 0) },
    uOns: { value: null as THREE.Texture | null }, uOnsRows: { value: 1 }, uPulse: { value: 0 },
    /** Pulse: the current or next build (t0, t1) and drop (t0, t1), program seconds. */
    uSect: { value: new THREE.Vector4(1e6, 1e6, 1e6, 1e6) }, uDropM: { value: 1e9 },
    /** Pulse: how far the run-up to the next drop has got (0..1; the build's progress), filling the drop gate. */
    uFill: { value: 0 },
  };
  private gates: Array<{ t: number; d: number; o: THREE.Object3D; open: { value: number }; drop: { value: number } }> = [];
  private cones: THREE.InstancedMesh; private coneInfo: THREE.InstancedBufferAttribute; private coneFirst = NaN;
  private kickOn: Array<{ t: number; s: number }>; private dropT = 1e6;
  private fr = newFrame(); private m = new THREE.Matrix4(); private b = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private s = new THREE.Vector3();
  private tex: THREE.DataTexture; private ons: THREE.DataTexture;

  /** `spec`: this window's `bakeSpectrum`, when it was baked ahead (a frame of its own while prebuilding). */
  constructor(private path: Path, fromS: number, toS: number, spec = bakeSpectrum(path, fromS, toS)) {
    const t = path.track, W = path.halfWidth, inner = path.inner;
    this.tex = spec.tex; this.ons = spec.ons; this.u.uSpec.value = spec.tex; this.u.uOns.value = spec.ons; this.u.uOnsRows.value = spec.onsRows; this.u.uSpecFrom.value = fromS; this.u.uSpecRows.value = spec.rows;
    const mat = (vs: string, fs: string, extra: Record<string, THREE.IUniform> = {}, opts: Partial<THREE.ShaderMaterialParameters> = {}) =>
      shader(DECL + vs, DECL + fs, { ...this.u, ...extra }, { side: THREE.DoubleSide, ...opts });
    const first = Math.max(0, Math.min(path.n - 2, Math.floor(fromS * t.hz))), last = Math.max(first + 1, Math.min(path.n - 1, Math.ceil(toS * t.hz)));
    // deck + VU ladders (ribbons along the path)
    // a column at every lane line and seam (and at most 2 m apart): a two-column strip kinks its UVs along each quad's
    // diagonal on curves, so the etched lines zigzag
    const xs = new Set<number>([-W, W, -inner, inner]);
    for (let x = -inner; x <= inner + 1e-6; x += 3.2) xs.add(Math.round(x * 1000) / 1000);
    const cols = [...xs].sort((a, b) => a - b);
    for (let i = cols.length - 1; i > 0; i--) { const gap = cols[i] - cols[i - 1], n = Math.ceil(gap / 2); for (let k = 1; k < n; k++) cols.splice(i - 1 + k, 0, cols[i - 1] + (gap * k) / n); }
    this.group.add(mesh(this.strip([cols.map((x): [number, number, number] => [x, 0, x])], first, last), mat(STRIP_VS, DECK_FS(W, inner))));
    this.group.add(mesh(this.strip([[[-W - 0.25, 0.05, 0], [-W - 0.85, 1.9, 1]], [[W + 0.25, 0.05, 0], [W + 0.85, 1.9, 1]]], first, last), mat(STRIP_VS, LADDER_FS, {}, GLOW)));
    // iris portals at every phrase in the window
    const rings = mergeGeometries([0, 1, 2].map((i) => {
      const tg = new THREE.TorusGeometry(8 + i * 1.5, 0.3 - i * 0.07, 6, 72);
      tg.setAttribute('aRing', new THREE.BufferAttribute(new Float32Array(tg.attributes.position.count).fill(i), 1));
      return tg;
    }))!;
    const blades = new THREE.RingGeometry(0.01, 7.8, 72, 1);
    for (const ph of t.phrases) {
      if (ph <= 1 || ph < fromS || ph > toS) continue;
      const open = { value: 0 }, drop = { value: 0 }, o = new THREE.Group(), d = path.distAt(ph);
      o.add(mesh(rings, mat(IRIS_RING_VS, IRIS_RING_FS, { uOpen: open, uDropG: drop })), mesh(blades, mat(IRIS_BLADE_VS, IRIS_BLADE_FS, { uOpen: open, uDropG: drop }, GLOW)));
      o.matrixAutoUpdate = false; o.matrix.copy(this.place(d, 0, 2));
      this.gates.push({ t: ph, d, o, open, drop }); this.group.add(o);
    }
    if (!this.gates.length) { rings.dispose(); blades.dispose(); }
    // speaker-cone ribs (tunnels)
    const R = W + 3.2;
    const cone = new THREE.CylinderGeometry(R, R - 2.4, 2.2, 48, 1, true); cone.rotateX(Math.PI / 2);
    const rim = new THREE.TorusGeometry(R - 2.4, 0.22, 4, 48); rim.translate(0, 0, -1.1);
    const surround = new THREE.TorusGeometry(R, 0.55, 5, 48); surround.translate(0, 0, 1.1);
    const tag = (geo: THREE.BufferGeometry, v: number) => (geo.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(v), 1)), geo);
    const rib = mergeGeometries([tag(cone, 0), tag(rim, 1), tag(surround, 2)])!;
    [cone, rim, surround].forEach((g) => g.dispose());
    this.coneInfo = new THREE.InstancedBufferAttribute(new Float32Array(CONE_SLOTS * 4), 4);
    rib.setAttribute('aI', this.coneInfo);
    this.cones = new THREE.InstancedMesh(rib, mat(CONE_VS, CONE_FS), CONE_SLOTS); this.cones.frustumCulled = false;
    for (let i = 0; i < CONE_SLOTS; i++) this.cones.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    this.group.add(this.cones);
    this.kickOn = t.onsets.filter((o) => o.band === 0 && o.s >= 0.45 && o.t >= fromS - 3 && o.t <= toS).map((o) => ({ t: o.t, s: o.s }));
  }

  /** A ribbon along the path: cross-sections [x (m), height (m), u]; uv = (u, metres), aT = program time. */
  private strip(sections: Array<Array<[number, number, number]>>, first: number, last: number) {
    const { path } = this, t = path.track, rows = path.rows(first, last), fr = newFrame();
    // typed arrays sized up front (number[] pushes and the copy into Float32Arrays cost several ms a window)
    const nv = sections.reduce((a, sec) => a + sec.length, 0) * rows.length;
    const nq = sections.reduce((a, sec) => a + sec.length - 1, 0) * Math.max(0, rows.length - 1);
    const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), at = new Float32Array(nv);
    const idx = nv > 65535 ? new Uint32Array(nq * 6) : new Uint16Array(nq * 6);
    let v = 0, q = 0;
    for (const sec of sections) {
      const base = v, w = sec.length;
      for (let row = 0; row < rows.length; row++) {
        const fi = rows[row], { p: P, r: R, u: Up } = path.frameAt(fi, fr), dj = path.sample(t.dist, fi), ft = fi / t.hz;
        for (let k = 0; k < w; k++, v++) {
          const [x, h, u] = sec[k];
          pos[v * 3] = P.x + R.x * x + Up.x * h; pos[v * 3 + 1] = P.y + R.y * x + Up.y * h; pos[v * 3 + 2] = P.z + R.z * x + Up.z * h;
          uv[v * 2] = u; uv[v * 2 + 1] = dj; at[v] = ft;
          if (row && k) { const a = base + (row - 1) * w + k - 1, b = base + row * w + k - 1; idx[q++] = a; idx[q++] = b; idx[q++] = a + 1; idx[q++] = a + 1; idx[q++] = b; idx[q++] = b + 1; }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aT', new THREE.BufferAttribute(at, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
  /** Matrix at distance d, x metres right, h metres up (x right, y up, +z back toward the ship). */
  private place(d: number, x: number, h: number) {
    const fr = this.fr; this.path.at(d, fr);
    this.v.copy(fr.p).addScaledVector(fr.r, x).addScaledVector(fr.u, h);
    this.b.makeBasis(fr.r, fr.u, this.s.copy(fr.f).negate()); this.q.setFromRotationMatrix(this.b);
    return this.m.compose(this.v, this.q, this.s.setScalar(1));
  }
  private timeAt(d: number) {
    const t = this.path.track; let lo = 0, hi = t.dist.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t.dist[m] <= d) lo = m; else hi = m; }
    return (lo + (d - t.dist[lo]) / (t.dist[hi] - t.dist[lo] || 1)) / t.hz;
  }

  /** Per frame: program time `p` (kick fronts, phrase ripple, live levels, gates, tunnel ribs). */
  /** `pulse`: tunable `roadPulse` (the road drawn from the song's onsets: kick rungs, hat dashes, VU shoulders). */
  update(p: number, pulse = false) {
    const u = this.u, path = this.path, t = path.track, craft = path.distAt(p);
    u.uNow.value = p; u.uPulse.value = pulse ? 1 : 0;
    if (pulse) {
      let b0 = 1e6, b1 = 1e6, d0 = 1e6, d1 = 1e6;
      for (const z of t.zones) {
        if (z.t1 <= p) continue;
        if (z.kind === 'build' && b0 === 1e6) { b0 = z.t0; b1 = z.t1; } else if (z.kind === 'drop' && d0 === 1e6) { d0 = z.t0; d1 = z.t1; }
        if (b0 !== 1e6 && d0 !== 1e6) break;
      }
      u.uSect.value.set(b0, b1, d0, d1); u.uDropM.value = d0 < 1e6 ? path.distAt(d0) : 1e9;
      // the run-up: the build that leads into the drop, else the last 12 s before it
      const lead = Math.abs(b1 - d0) < 0.5 ? Math.max(4, d0 - b0) : 12;
      u.uFill.value = d0 < 1e6 ? Math.min(1, Math.max(0, 1 - (d0 - p) / lead)) : 0;
      this.dropT = d0;
    } else this.dropT = 1e6;
    // the last four strong kicks, rolling forward from the craft
    const d = u.uKickD.value, a = u.uKickA.value; d.set(999, 999, 999, 999); a.set(0, 0, 0, 0);
    let n = 0;
    for (let i = this.kickOn.length - 1; i >= 0 && n < 4; i--) {
      const o = this.kickOn[i]; if (o.t > p) continue;
      const age = p - o.t; if (age >= 2.5) break;
      d.setComponent(n, age * 75); a.setComponent(n, o.s * Math.exp(-age * 1.7)); n++;
    }
    let ph = -1; for (const x of t.phrases) { if (x > p) break; if (x > 1) ph = x; }
    if (ph >= 0) { const age = p - ph; u.uRip.value.set(path.distAt(ph) - craft + age * 160, Math.exp(-age * 1.1)); } else u.uRip.value.set(999, 0);
    const B = U.uBands.value, H = U.uHits.value, beat = U.uBeat.value, ba = U.uBeatAge.value, fl = U.uFlash.value;
    // the beat ring runs forward at 70 m/s fading; the drop's white ring races out at 140 m/s while the flash decays
    const dropAge = -Math.log(Math.max(fl, 0.002)) / 1.8;
    u.uRings.value.set(ba * 70, Math.exp(-ba * 1.6) * U.uMotion.value, 6 + dropAge * 140, fl >= 0.002 ? Math.min(1, fl * 3) * 1.6 : 0);
    u.uLive.value.set(Math.min(1, 0.55 * B.x + 0.6 * H.x + 0.12 * beat), Math.min(1, 0.55 * B.y + 0.6 * H.y + 0.12 * beat), Math.min(1, 0.55 * B.z + 0.6 * H.z + 0.12 * beat));
    // gates open over the last ~110 m; the drop's gate (pulse) stays shut, seen from further, and bursts open over
    // the last ~30 m
    for (const g of this.gates) {
      const rel = g.d - craft, drop = Math.abs(g.t - this.dropT) < 0.3;
      g.drop.value = drop ? 1 : 0;
      g.o.visible = rel > -12 && rel < (drop ? 900 : 620);
      const x = Math.min(1, Math.max(0, drop ? (30 - rel) / 24 : (120 - rel) / 105)); g.open.value = x * x * (3 - 2 * x);
    }
    // tunnel ribs slide with the craft
    const f = Math.floor((craft - 10) / CONE_STEP);
    if (f !== this.coneFirst) {
      this.coneFirst = f;
      for (let j = 0; j < CONE_SLOTS; j++) {
        const dd = (f + j) * CONE_STEP, inTunnel = path.at(dd, this.fr).tunnel > 0.5;
        this.cones.setMatrixAt(j, inTunnel ? this.place(dd, 0, 2) : this.m.makeScale(0, 0, 0));
        this.coneInfo.setXYZW(j, this.timeAt(dd), 0, 0, dd);
      }
      this.cones.instanceMatrix.needsUpdate = true; this.coneInfo.needsUpdate = true;
    }
  }
  dispose() { this.tex.dispose(); this.ons.dispose(); }
}
