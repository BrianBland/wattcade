import * as THREE from 'three';
import { makeRng } from '../../../core/rng';
import { disposeObjects } from './dispose';
import { shader, U } from './look';
import { roadClearanceFor } from './cityPlacement';
import { newFrame, type Path } from './path';
import { cameraPitch, REST_PITCH } from './camera';

/**
 * The world around the track: a megacity of geometric skyscrapers whose heights stretch with the music's bands,
 * windows flicker, roofs pulse on the beat; a hazy sky dome (Blade Runner orange under neon), a giant ring on the
 * horizon that breathes with the bass, and sweeping searchlights.
 * Art pass (`art`): windows are VU meters (lit from the ground up to their band's level, a hot peak row on top), a
 * build blacks the city out tower by tower outward from the ship, the drop lights every window and snaps the
 * searchlights up into the sky, and the tallest towers carry masts whose red lights blink on the hats. `uStretch`
 * (tunable `cityStretch`) scales the stretch so static towers can be playtested.
 */
const CITY_DECL = /* glsl */ `uniform float uArt; uniform float uStretch;
float towerStretch(float band, float seed) {
  float e = band < 0.5 ? uBands.x : band < 1.5 ? uBands.y : uBands.z;
  return (e * (0.35 + 0.45 * sin(uTime * 0.7 + seed * 40.0)) + 0.25 * uBeat * step(0.7, fract(seed * 7.0))) * mix(1.0, uStretch, uArt);
}
`;
const TOWER_VS = CITY_DECL + /* glsl */ `
attribute float aBand; attribute float aSeed; attribute float aAbove;
varying vec2 vUv; varying vec3 vSize; varying float vSeed; varying float vDepth; varying float vStretch; varying vec3 vN; varying float vE; varying float vOff;
varying float vLit; varying float vWave; varying float vAbove; varying vec3 vFogC;
void main() {
  vUv = uv; vSeed = aSeed; vN = normal;
  vE = aBand < 0.5 ? uBands.x : aBand < 1.5 ? uBands.y : uBands.z;
  float stretch = towerStretch(aBand, aSeed);
  vStretch = stretch;
  vec3 p = position; p.y *= 1.0 + stretch;
  float baseH = length(instanceMatrix[1].xyz);
  vSize = vec3(length(instanceMatrix[0].xyz), baseH * (1.0 + stretch), length(instanceMatrix[2].xyz));
  vAbove = aAbove + baseH * stretch; // visible height above the road (the box runs far down to the shared ground plane)
  // build blackout (art pass): towers go dark one by one, nearest the ship first, spreading to the horizon
  float baseD = -(modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).z;
  vOff = uArt * step(fract(aSeed * 17.31) * 0.5 + clamp(baseD / 650.0, 0.0, 1.0) * 0.5, uBuild * 1.15 - 0.05);
  // the drop (art pass): a lights-up front races out from the ship at 380 m/s; towers beyond it stay dark
  float waveOn = uArt * step(0.002, uFlash), front = -log(max(uFlash, 0.002)) / 1.8 * 380.0;
  vLit = waveOn * step(baseD, front);
  vOff = max(vOff, waveOn - vLit);
  vWave = waveOn * exp(-abs(baseD - front) / 22.0);
  vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
  // art: far towers melt into the very sky behind them (same horizon glow as SKY_FS, by elevation from the camera);
  // per vertex: it only shows on far, small towers
  float el = normalize(wp.xyz - cameraPosition).y;
  vFogC = uArt > 0.5 ? 0.8 * (mix(uFog * 1.4, vec3(0.005, 0.0, 0.015), smoothstep(0.0, 0.5, el))
      + uSky * (0.5 + 0.3 * uBands.x) * exp(-abs(el) * 9.0) * (1.0 - 0.3 * uBuild))
    : uFog * 1.6 + uWarm * 0.04;
  vec4 mv = viewMatrix * wp; vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const TOWER_FS = CITY_DECL + /* glsl */ `
varying vec2 vUv; varying vec3 vSize; varying float vSeed; varying float vDepth; varying float vStretch; varying vec3 vN; varying float vE; varying float vOff;
varying float vLit; varying float vWave; varying float vAbove; varying vec3 vFogC;
// sin-free hash (one per window; the other per-window randoms are derived from it)
float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031 + vSeed * 7.31); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  float fog = smoothstep(uNear * 0.5, uFar * 1.3, vDepth);
  vec3 fogC = vFogC;
  if (fog > 0.985) { gl_FragColor = vec4(mix(vec3(0.012, 0.012, 0.02), fogC, fog * 0.92), 1.0); return; } // lost in the smog
  bool roof = abs(vN.y) > 0.5;
  float w = abs(vN.x) > 0.5 ? vSize.z : vSize.x;
  float cw = 2.4 * (1.0 + uArt * (step(0.5, fract(vSeed * 29.0)) + step(0.8, fract(vSeed * 29.0)))); // art: wider bays on some towers
  vec2 cell = vec2(vUv.x * w / cw, vUv.y * vSize.y / 3.0);
  vec2 f = fract(cell), id = floor(cell);
  float win = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.7);
  win = mix(win, 0.2, smoothstep(0.2, 0.55, max(fwidth(cell.x), fwidth(cell.y)))); // sub-pixel windows: their average, no moire
  float r0 = h2(id), r1 = fract(r0 * 37.17 + 0.13), r2 = fract(r0 * 91.31 + 0.71);
  float flick = uArt > 0.5 ? 0.85 + 0.15 * r1 : 0.7 + 0.3 * sin(uTime * (1.0 + r1 * 4.0) + r0 * 20.0);
  float rnd = step(0.62 - 0.3 * uDrop * uArt, r0);
  // VU windows (art pass): lit up to the band's level, the top lit row burns as the peak; the drop lights them all
  // measured in metres of the visible tower (the box's UV spans the buried part too)
  float down = (1.0 - vUv.y) * vSize.y, up = 1.0 - down / max(vAbove, 1.0);
  float level = 0.1 + 0.9 * clamp(vE, 0.0, 1.0), rowH = 3.0 / max(vAbove, 1.0);
  if (uArt > 0.5) { float ch = h2(vec2(floor(id.x * 0.5), 91.0)); level *= 0.55 + 0.45 * sin(uTime * (3.0 + 4.0 * ch) + ch * 40.0); } // each column pair its own meter
  float below = step(up, level), peak = below * step(level - rowH, up);
  float on = mix(rnd, max(below * step(0.3, r2), rnd * 0.1), uArt);
  on = max(on, vLit * min(1.0, uFlash * 2.5));
  float nearK = smoothstep(30.0, 220.0, vDepth);
  float lights = (1.0 - vOff) * mix(1.0, mix(0.5, 1.0, nearK), uArt), glow = mix(1.0, 0.07, vOff); // near facades don't out-shout the road
  vec3 warm = mix(mix(uWarm, vec3(1.0, 0.72, 0.45), uArt), mix(vec3(0.3, 0.9, 1.0), mix(uAcc2, vec3(1.0), 0.3), uArt), step(0.6, fract(vSeed * 13.0)));
  float edge = mix(1.0 - smoothstep(0.0, 0.02, min(min(vUv.x, 1.0 - vUv.x), 1.0 - vUv.y)),
    1.0 - smoothstep(0.0, 0.4 + vDepth * 0.0015, min(min(vUv.x, 1.0 - vUv.x) * w, down)), uArt);
  float cap = mix(smoothstep(0.985, 1.0, vUv.y), 1.0 - smoothstep(0.0, 1.2, down), uArt);
  float hueA = fract(vSeed + uTime * 0.15);
  vec3 acc = uAcid > 0.0 ? mix(uAcc, hue2rgb(uArt > 0.5 ? 0.5 + 0.45 * hueA : hueA), uAcid * 0.8) : uAcc; // art: cyan..pink only (green is the gauge's)
  float burn = mix(1.0, mix(0.35, 1.0, smoothstep(level - 0.45, level, up)), uArt); // art: the top of the meter burns, lower floors dim
  float edgeK = uArt > 0.5 ? (0.06 + 1.8 * vStretch) * mix(0.45, 1.0, nearK) * (1.0 - 0.75 * smoothstep(260.0, 520.0, vDepth)) : 0.5 + vStretch * 1.5; // art: stretching towers wear the lit edge
  vec3 c = vec3(0.012, 0.012, 0.02) + (warm * win * on * flick * 0.9 * burn + vec3(1.0, 0.95, 0.85) * win * peak * uArt * 0.7) * lights
    + (acc * edge * edgeK + uAcc2 * cap * (0.6 + 2.0 * uBeat)) * glow
    + vec3(1.0, 0.95, 0.9) * (win * 2.5 + edge * 1.5) * vWave // the white-hot ring of the front
    + vec3(1.0, 0.1, 0.05) * win * peak * vOff * 0.6 * uArt; // blacked out, the red peak row keeps dancing (a pilot light)
  if (roof) {
    float hot = step(0.9, fract(vSeed * 5.0)) * glow;
    // art: a roof seen from the elevated road is a dark lid with a lit rim, not a flat slab of colour
    float rim = 1.0 - smoothstep(0.0, 0.8, min(min(vUv.x, 1.0 - vUv.x) * vSize.x, min(vUv.y, 1.0 - vUv.y) * vSize.z));
    c = vec3(0.01) + uAcc2 * (0.3 + 1.5 * uBeat) * hot * mix(1.0, 0.08 + rim, uArt);
  }
  gl_FragColor = vec4(mix(c, fogC, fog * 0.92), 1.0);
}`;
/** Masts on the tallest towers (art pass), riding the tower's stretch. */
const MAST_VS = CITY_DECL + /* glsl */ `
attribute float aBand; attribute float aSeed; attribute float aTop; varying float vDepth;
void main() {
  vec4 w = instanceMatrix * vec4(position, 1.0); w.y += aTop * (1.0 + towerStretch(aBand, aSeed)); // on the stretched roof
  vec4 mv = modelViewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const MAST_FS = /* glsl */ `varying float vDepth;
void main() { float fog = smoothstep(uNear * 0.5, uFar * 1.3, vDepth); gl_FragColor = vec4(mix(vec3(0.03, 0.03, 0.045) + uAcc * 0.05, uFog * 1.6, fog * 0.92), 1.0); }`;
/** Red mast lights: a slow aviation blink, and a random half of them flash on each hat (screen-sized points). */
const BEACON_VS = CITY_DECL + /* glsl */ `
attribute float aBand; attribute float aSeed; attribute float aTop; varying float vA; varying float vDepth;
void main() {
  vec3 p = position; p.y += aTop * (1.0 + towerStretch(aBand, aSeed));
  vec4 mv = modelViewMatrix * vec4(p, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv;
  float hat = uHits.z * step(0.5, fract(aSeed * 3.7 + floor(uTime * 6.0) * 0.618));
  vA = 1.0 + 1.0 * step(0.86, fract(uTime * 0.45 + aSeed * 5.0)) + 3.0 * hat;
  gl_PointSize = clamp(4200.0 / max(vDepth, 1.0), 5.0, 15.0) * (1.0 + 0.4 * hat);
}`;
const BEACON_FS = /* glsl */ `varying float vA; varying float vDepth;
void main() {
  float r = length(gl_PointCoord - 0.5), a = smoothstep(0.5, 0.0, r);
  float fog = smoothstep(uNear, uFar * 1.6, vDepth);
  gl_FragColor = vec4(vec3(1.0, 0.1, 0.06) * vA * a * 1.4 * (1.0 - fog * 0.6), 1.0);
}`;
/** Masts: towers rising at least this far above the road (m), and this share of them. */
const MAST_MIN_H = 60, MAST_SHARE = 0.55;

const SKY_VS = /* glsl */ `varying vec3 vDir; void main() { vDir = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; }`;
const SKY_FS = /* glsl */ `uniform float uArt;
varying vec3 vDir;
void main() {
  float y = vDir.y;
  float horizon = exp(-abs(y) * 9.0);
  vec3 c = mix(uFog * 1.4, vec3(0.005, 0.0, 0.015), smoothstep(0.0, 0.5, y));
  c += mix(uWarm * 0.22 + uAcc * (0.12 + 0.25 * uBands.x), uSky * (0.5 + 0.3 * uBands.x), uArt) * horizon;
  c *= 1.0 - 0.3 * uBuild * uArt; // the build darkens the smog glow with the city
  c += (uSky + uAcc * 0.5) * horizon * uFlash * uArt * 0.6;
  c += vec3(1.0) * step(0.9985, fract(sin(dot(floor(vDir.xz * 300.0), vec2(12.9, 78.2))) * 43758.5)) * step(0.15, y) * 0.5; // a few stars through the smog
  gl_FragColor = vec4(c, 1.0);
}`;

const BEAM_VS = /* glsl */ `varying vec2 vUv; varying vec3 vNv; varying float vDepth;
void main() { vUv = uv; vNv = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
const BEAM_FS = /* glsl */ `
uniform vec3 uCol; uniform float uArt; uniform float uOdd; varying vec2 vUv; varying vec3 vNv; varying float vDepth;
void main() {
  float a = (uArt > 0.5 ? pow(1.0 - vUv.y, 0.6) : 1.0 - vUv.y) * 0.9 * (0.4 + 0.8 * uBands.y + 0.6 * uHits.y * uDrop * uArt); // art: the drop's fan flashes on snares
  // classic: half the cylinder lit; art: a volume of light, brightest where you look through the most of it
  a *= uArt > 0.5 ? abs(vNv.z) * smoothstep(30.0, 140.0, vDepth) * (1.0 - smoothstep(0.0, 0.5, uBuild)) * (1.0 + 0.6 * uDrop + 1.2 * uFlash)
    : pow(max(0.0, sin(vUv.x * 3.14159)), 2.0);
  vec3 col = uArt > 0.5 ? mix(uAcc2, uAcc, uOdd) : uCol;
  gl_FragColor = vec4(col * a * (uArt > 0.5 ? 0.45 + 0.5 * uDrop : 0.35), 1.0);
}`;

export class City {
  readonly group = new THREE.Group();
  readonly sky: THREE.Mesh; readonly ring: THREE.Mesh;
  private beams: THREE.Mesh[] = [];
  private flat = new THREE.Vector3(); private right = new THREE.Vector3(); private dir = new THREE.Vector3();
  /** Shared by every city material: art pass on (1) / off (0), and the tower stretch scale. */
  private u = { uArt: { value: 0 }, uStretch: { value: 1 } };
  constructor(path: Path, seed: number, fromS = 0, toS = path.track.durationS, readonly art = false) {
    this.u.uArt.value = art ? 1 : 0;
    const fr = newFrame(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    const W = path.halfWidth;
    const spots: Array<{ pos: THREE.Vector3; size: THREE.Vector3; rot: number; band: number; seed: number; above: number }> = [];
    const clearance = roadClearanceFor(path);
    for (let d = Math.max(0, Math.floor((path.distAt(fromS) - 400) / 16) * 16); d < path.distAt(toS) + 400; d += 16) {
      const rng = makeRng(seed * 31 + 5 + Math.floor(d / 16) * 1009);
      path.at(d, fr);
      for (const side of [-1, 1]) for (let row = 0; row < 2; row++) {
        if (rng() < 0.25) continue;
        const off = W + 38 + row * 85 + rng() * 70, h = 18 + rng() ** 2 * (row ? 220 : 120);
        const flat = new THREE.Vector3(-fr.f.z, 0, fr.f.x).normalize();
        v.copy(fr.p).addScaledVector(flat, side * off); v.y = fr.p.y - 30 - rng() * 10;
        const size = new THREE.Vector3(6 + rng() * 20, h + 30, 6 + rng() * 20);
        const rot = rng() * Math.PI, band = Math.floor(rng() * 3), towerSeed = rng();
        if (!clearance.allows(v.x, v.z, Math.hypot(size.x, size.z) / 2, W)) continue;
        // Anchor every tower to the same ground plane, even beside elevated road.
        size.y += v.y - clearance.groundY; v.y = clearance.groundY;
        spots.push({ pos: v.clone(), size, rot, band, seed: towerSeed, above: h });
      }
    }
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const band = new Float32Array(spots.length), sd = new Float32Array(spots.length), above = new Float32Array(spots.length);
    const towers = new THREE.InstancedMesh(geo, shader(TOWER_VS, TOWER_FS, this.u), Math.max(1, spots.length));
    towers.count = spots.length;
    spots.forEach((b, k) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot);
      towers.setMatrixAt(k, m.compose(b.pos, q, s.copy(b.size)));
      band[k] = b.band; sd[k] = b.seed; above[k] = b.above;
    });
    geo.setAttribute('aAbove', new THREE.InstancedBufferAttribute(above, 1));
    geo.setAttribute('aBand', new THREE.InstancedBufferAttribute(band, 1));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 1));
    towers.frustumCulled = false;
    this.group.add(towers);
    if (art) this.addMasts(spots);

    // drawn after the opaque world (inside the far plane) so the depth test skips every pixel the city already covers
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), shader(SKY_VS, SKY_FS, this.u, { side: THREE.BackSide, depthWrite: false }));
    this.sky.renderOrder = 10;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(260, 3.2, 8, 96), shader(BEAM_VS, /* glsl */ `uniform float uArt; varying vec2 vUv; void main() { float h = fract(vUv.x + uTime * 0.1); gl_FragColor = vec4(mix(uAcc2, hue2rgb(uArt > 0.5 ? 0.5 + 0.45 * h : h), uAcid) * (0.8 + 2.0 * uBands.x + 1.2 * uDown), 1.0); }`, this.u));
    for (let i = 0; i < 6; i++) {
      const col = i % 2 ? new THREE.Color('#ff8a3d') : new THREE.Color('#3dd8ff');
      // art: a real searchlight, narrow at the lamp and fanning out as it fades (classic: wide at the base). Kept
      // slim and single-sided: a fat double-sided additive cone filled a quarter of the screen twice over
      const beam = new THREE.Mesh(art ? new THREE.CylinderGeometry(14, 1.2, 520, 12, 1, true).translate(0, 260, 0) : new THREE.CylinderGeometry(1.5, 22, 520, 16, 1, true).translate(0, 260, 0),
        shader(BEAM_VS, BEAM_FS, { ...this.u, uCol: { value: col }, uOdd: { value: i % 2 } }, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: art ? THREE.FrontSide : THREE.DoubleSide }));
      this.beams.push(beam);
    }
  }

  /**
   * Masts + red beacons on a share of the tallest towers (art pass): one on each mast tip, and a pair on opposite
   * corners every 25 m down the tower (the tips sit above a portrait frame; the corner lights are always in view).
   */
  private addMasts(spots: Array<{ pos: THREE.Vector3; size: THREE.Vector3; rot: number; band: number; seed: number; above: number }>) {
    const tall = spots.filter((b) => b.above >= MAST_MIN_H && fract(b.seed * 23.7) < MAST_SHARE);
    if (!tall.length) return;
    const mastGeo = new THREE.BoxGeometry(0.7, 1, 0.7); mastGeo.translate(0, 0.5, 0);
    const masts = new THREE.InstancedMesh(mastGeo, shader(MAST_VS, MAST_FS, this.u), tall.length);
    const band = new Float32Array(tall.length), sd = new Float32Array(tall.length), top = new Float32Array(tall.length);
    const bp: number[] = [], bBand: number[] = [], bSeed: number[] = [], bTop: number[] = [];
    // a beacon: offsets from the tower's (stretched) roof centre; its own seed so neighbours blink apart
    const beacon = (b: (typeof tall)[number], x: number, y: number, z: number, k: number) => {
      bp.push(b.pos.x + x, b.pos.y + y, b.pos.z + z); bBand.push(b.band); bSeed.push(fract(b.seed * 7.13 + k * 0.381)); bTop.push(b.size.y);
    };
    const m = new THREE.Matrix4();
    tall.forEach((b, k) => {
      const h = 10 + 16 * fract(b.seed * 51.3);
      masts.setMatrixAt(k, m.makeScale(1, h, 1).setPosition(b.pos));
      band[k] = b.band; sd[k] = b.seed; top[k] = b.size.y;
      beacon(b, 0, h + 0.6, 0, 0);
      const c = Math.cos(b.rot), sn = Math.sin(b.rot), hx = b.size.x * 0.51, hz = b.size.z * 0.51;
      for (let lv = 1; lv <= 8 && 25 * lv < b.above - 8; lv++) for (const sg of [-1, 1]) {
        // corner (±hx, ±hz) of the tower box, turned by its yaw (THREE's Y rotation: x' = x cos + z sin, z' = −x sin + z cos)
        beacon(b, sg * (hx * c + hz * sn), -25 * lv, sg * (-hx * sn + hz * c), lv * 2 + (sg > 0 ? 1 : 0));
      }
    });
    mastGeo.setAttribute('aBand', new THREE.InstancedBufferAttribute(band, 1));
    mastGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 1));
    mastGeo.setAttribute('aTop', new THREE.InstancedBufferAttribute(top, 1));
    masts.frustumCulled = false;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
    bg.setAttribute('aBand', new THREE.Float32BufferAttribute(bBand, 1));
    bg.setAttribute('aSeed', new THREE.Float32BufferAttribute(bSeed, 1));
    bg.setAttribute('aTop', new THREE.Float32BufferAttribute(bTop, 1));
    const beacons = new THREE.Points(bg, shader(BEACON_VS, BEACON_FS, this.u, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    beacons.frustumCulled = false;
    this.group.add(masts, beacons);
  }
  /** Per frame: the tower stretch scale (tunable `cityStretch`, art pass only). */
  update(stretch: number) { this.u.uStretch.value = stretch; }

  /** Keep the sky, ring and searchlights around the camera; sweep the lights (allocation-free). */
  follow(camera: THREE.Camera, fwd: THREE.Vector3, t: number) {
    this.sky.position.copy(camera.position);
    this.ring.visible = !this.art; // art: towers hide all but stray arcs of it
    const dive = this.art ? Math.min(0, Math.tan(cameraPitch(camera, this.dir) + REST_PITCH)) : 0;
    this.flat.set(fwd.x, 0, fwd.z);
    if (this.flat.lengthSq() > 1e-6) this.flat.normalize(); else this.flat.set(0, 0, -1);
    this.ring.position.copy(camera.position).addScaledVector(this.flat, 700);
    this.ring.position.y += 120;
    this.ring.lookAt(camera.position);
    this.right.set(-this.flat.z, 0, this.flat.x);
    for (let i = 0; i < this.beams.length; i++) {
      const b = this.beams[i], side = i % 2 ? 1 : -1, k = i >> 1;
      // art: lamps in the corridor over the road far ahead (the only sky a canyon of towers has); classic: off to the sides
      const ahead = this.art ? 520 + k * 130 : 200 + k * 140, lateral = this.art ? 26 + 22 * k : 140 + 30 * k;
      b.position.copy(camera.position).addScaledVector(this.flat, ahead).addScaledVector(this.right, side * lateral);
      b.position.y -= this.art ? 20 - ahead * dive : 60; // art: lamps seated on the road as it dives away
      const sweep = this.art ? 1 - 0.85 * Math.max(0, (U.uDrop.value - 0.35) / 0.65) : 1; // the drop snaps them up into the sky together
      b.visible = !this.art || U.uBuild.value < 0.5; // dark in the build: skip the fill entirely
      const splay = this.art ? side * (0.18 + 0.1 * k) * (1 - sweep) : 0; // ...splayed into a fan over the vanishing point
      b.rotation.set(0.45 * Math.sin(t * 0.5 + i) * sweep, 0, 0.4 * Math.sin(t * 0.37 + i * 1.7) * side * sweep + splay);
    }
  }
  addTo(scene: THREE.Scene) { scene.add(this.group, this.sky, this.ring, ...this.beams); }
  /** `keep`: leave the GPU resources alive (call `dispose` later, once the next world has drawn a frame). */
  removeFrom(scene: THREE.Scene, keep = false) { scene.remove(this.group, this.sky, this.ring, ...this.beams); if (!keep) this.dispose(); }
  dispose() { disposeObjects(this.group, this.sky, this.ring, ...this.beams); }
}
const fract = (x: number) => x - Math.floor(x);
