import * as THREE from 'three';

/**
 * Uniforms shared (by reference) by every Cadenza shader: zone colours, beat/band pulses, time, acid amount, fog.
 * The renderer updates them once per frame.
 */
export const U = {
  uAcc: { value: new THREE.Color('#00f0ff') },   // zone accent
  uAcc2: { value: new THREE.Color('#ff2bd6') },  // complementary accent
  uFog: { value: new THREE.Color('#05040c') },
  uWarm: { value: new THREE.Color('#ff8a3d') },  // Blade Runner haze orange
  uBeat: { value: 0 },      // 1 on a beat, decays
  uDown: { value: 0 },      // 1 on a downbeat, decays
  uBeatAge: { value: 9 },   // seconds since the last beat
  uBands: { value: new THREE.Vector3() }, // low / mid / high energy 0..1
  uTime: { value: 0 },
  uAcid: { value: 0 },      // 0..1: rainbow shimmer (drops)
  uMotion: { value: 1 },    // effort-driven motion / tunnel light strength
  uCraftM: { value: 0 },    // metres travelled by the craft
  uNear: { value: 60 }, uFar: { value: 560 },
  uHits: { value: new THREE.Vector3() }, // per-band onset envelopes: x kicks / lows, y snares / chords, z hats (1 on a hit, decays)
  uDrop: { value: 0 },      // 0..1: a drop (or launch) opening up, eased in
  uBuild: { value: 0 },     // 0..1: progress through a build
  uFlash: { value: 0 },     // 1 as a drop lands, decays
  uSky: { value: new THREE.Color('#1b3fb0') }, // art pass: the one horizon-glow colour of the zone's palette row
};

/**
 * Art pass palette: curated accent pairs and a sky colour per zone-hue sextant (red, yellow, green, cyan, blue,
 * magenta), so no zone hue turns the world to mud. Green is kept out of the world (the gauge owns "on target").
 */
const PALETTE: ReadonlyArray<{ acc: THREE.Color; acc2: THREE.Color; sky: THREE.Color }> = [
  ['#ff4d5e', '#2fe0ff', '#7a1030'], ['#ff9a1f', '#3d8bff', '#b8401a'], ['#19f0c8', '#ff3dc8', '#0c5a8c'],
  ['#00e5ff', '#ff2bd6', '#1b3fb0'], ['#4d9dff', '#ff4fa0', '#3a1fb0'], ['#ff3dc8', '#19f0c8', '#6a1fc0'],
].map(([a, b, c]) => ({ acc: new THREE.Color(a), acc2: new THREE.Color(b), sky: new THREE.Color(c) }));
/** The palette row for a zone hue (degrees). */
export const paletteRow = (hue: number) => PALETTE[Math.floor(((((hue + 30) % 360) + 360) % 360) / 60) % 6];

const GLSL_COMMON = /* glsl */ `
uniform vec3 uAcc; uniform vec3 uAcc2; uniform vec3 uFog; uniform vec3 uWarm;
uniform float uBeat; uniform float uDown; uniform float uBeatAge; uniform vec3 uBands; uniform float uTime; uniform float uAcid;
uniform float uCraftM; uniform float uNear; uniform float uFar; uniform float uMotion;
uniform vec3 uHits; uniform float uDrop; uniform float uBuild; uniform float uFlash; uniform vec3 uSky;
vec3 hue2rgb(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
// Contain invalid shader values before they enter half-float bloom targets.
float finiteLight(float x) { return x >= 0.0 ? min(x, 64.0) : 0.0; }
vec4 safeLight(vec4 c) { return vec4(finiteLight(c.r), finiteLight(c.g), finiteLight(c.b), clamp(c.a, 0.0, 1.0)); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
float fogF(float depth) { return smoothstep(uNear, uFar, depth); }
`;

export function shader(vertex: string, fragment: string, extra: Record<string, THREE.IUniform> = {}, opts: Partial<THREE.ShaderMaterialParameters> = {}) {
  return new THREE.ShaderMaterial({ uniforms: { ...U, ...extra }, vertexShader: GLSL_COMMON + vertex, fragmentShader: GLSL_COMMON + fragment.replace(/void\s+main\s*\(\s*\)/, 'void shade()') + '\nvoid main() { shade(); gl_FragColor = safeLight(gl_FragColor); }', toneMapped: false, ...opts });
}
