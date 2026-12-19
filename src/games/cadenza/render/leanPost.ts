import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * The lean post chain (tunable `leanPost`): built for a tile GPU that pays for every full-screen pass.
 *  1. the scene, once, into a half-float target (optionally multisampled: tunable `msaa`);
 *  2. bloom at quarter resolution and below: a 4-tap box prefilter with a soft threshold, four dual-filter
 *     downsamples and four tent upsamples (nine passes, together under a tenth of the scene's pixels);
 *  3. one pass to the canvas: chromatic aberration, bloom, dropout grey and tearing, scanlines, grain, vignette,
 *     hurt edge, ACES tone mapping, sRGB and the screen flash.
 * The old chain (UnrealBloomPass at half resolution, then lens, then output) read and wrote the full screen five times.
 */
const VS = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PREFILTER = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold; uniform float uKnee;
varying vec2 vUv;
vec3 bright(vec3 c) {
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee); soft = soft * soft / (4.0 * uKnee + 1e-4);
  return c * max(soft, l - uThreshold) / max(l, 1e-4);
}
void main() {
  // four bilinear taps one texel off centre cover a 4×4 block: an exact box downsample by four
  vec3 a = bright(min(texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb, vec3(24.0)));
  vec3 b = bright(min(texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb, vec3(24.0)));
  vec3 c = bright(min(texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb, vec3(24.0)));
  vec3 d = bright(min(texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb, vec3(24.0)));
  gl_FragColor = vec4((a + b + c + d) * 0.25, 1.0);
}`;
const DOWN = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec2 h = uTexel;
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0 + texture2D(tSrc, vUv - h).rgb + texture2D(tSrc, vUv + h).rgb
    + texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture2D(tSrc, vUv - vec2(h.x, -h.y)).rgb;
  gl_FragColor = vec4(s * 0.125, 1.0);
}`;
const UP = /* glsl */ `
uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uBase; varying vec2 vUv;
void main() {
  vec2 h = uTexel;
  vec3 s = texture2D(tSrc, vUv + vec2(-2.0 * h.x, 0.0)).rgb + texture2D(tSrc, vUv + vec2(2.0 * h.x, 0.0)).rgb
    + texture2D(tSrc, vUv + vec2(0.0, 2.0 * h.y)).rgb + texture2D(tSrc, vUv + vec2(0.0, -2.0 * h.y)).rgb
    + 2.0 * (texture2D(tSrc, vUv + h).rgb + texture2D(tSrc, vUv - h).rgb + texture2D(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture2D(tSrc, vUv + vec2(-h.x, h.y)).rgb);
  gl_FragColor = vec4(s / 12.0 + texture2D(tBase, vUv).rgb * uBase, 1.0);
}`;
const FINAL = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform vec2 uBloomTexel;
uniform float uBloom; uniform float uAberr; uniform float uHurt; uniform float uGray; uniform float uTime; uniform float uVignette; uniform float uScan;
uniform vec3 uFlashCol; uniform float uFlash; uniform float uFade;
uniform vec3 uGain; uniform vec3 uLift; uniform float uSat; uniform float uToe;
varying vec2 vUv;
float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031 + fract(uTime * 0.618)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 uv = vUv;
  // underpowered: the signal fails (torn scanline bands slip sideways, colour drains to grey, noise and dark creep in)
  if (uGray > 0.0) {
    float tear = step(1.0 - 0.12 * uGray * uGray, rnd(vec2(floor(uv.y * 48.0), floor(uTime * 14.0))));
    uv.x += tear * (rnd(vec2(floor(uv.y * 48.0), 3.0)) - 0.5) * 0.06 * uGray;
  }
  vec2 d = uv - 0.5; float r = length(d);
  vec2 off = d * min((uAberr + 0.006 * uGray) * 4.0 * r * r, 0.002); // fringes only toward the edges, capped (a retina window must not split into three colours)
  vec3 c = vec3(texture2D(tScene, uv + off).r, texture2D(tScene, uv).g, texture2D(tScene, uv - off).b);
  vec2 h = uBloomTexel * 0.5;
  vec3 b = texture2D(tBloom, uv + h).rgb + texture2D(tBloom, uv - h).rgb + texture2D(tBloom, uv + vec2(h.x, -h.y)).rgb + texture2D(tBloom, uv - vec2(h.x, -h.y)).rgb;
  c += b * (0.25 * 2.4 * uBloom); // matched by eye to the old UnrealBloom chain at the same strength
  c *= uFade; // stage changes dip through dark
  // grade: a toe that keeps blacks black (silhouettes read as cut-outs), then a little extra saturation
  c = c * c / (c + uToe);
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  c = max(mix(vec3(luma), c, uSat), vec3(0.0)) * uGain + uLift; // per-stage grade (art pass)
  c = mix(c, vec3(luma) * (1.0 - 0.35 * uGray), min(1.0, uGray * 1.1));
  c *= 1.0 - (uScan + 0.25 * uGray) * abs(fract(vUv.y * 143.24) - 0.5) * 2.0; // scanlines (a triangle wave: no per-pixel sin)
  float n = rnd(gl_FragCoord.xy) - 0.5;
  c *= 1.0 + n * 0.08; // film grain on the light, not lifted blacks
  c += n * 0.12 * uGray; // the failing signal's snow
  c *= mix(1.0, (1.0 - smoothstep(0.2, 0.85, r)), uVignette * (0.55 + 0.4 * uGray));
  c = mix(c, vec3(1.0, 0.05, 0.1), uHurt * smoothstep(0.25, 0.75, r) * 0.7);
  gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFlashCol, uFlash);
}`;

const LEVELS = 5; // quarter … sixty-fourth resolution
/** Weight of each level's own detail as the upsample climbs back (tight core … wide haze). */
const BASE = [0.7, 0.8, 0.7, 0.45] as const;

/** A colour grade: per-channel gain, a lift added after it, saturation and the toe's knee (blacks crush below it). */
export interface Grade { gain: readonly [number, number, number]; lift: readonly [number, number, number]; sat: number; toe: number }
export const NEUTRAL_GRADE: Grade = { gain: [1, 1, 1], lift: [0, 0, 0], sat: 1.2, toe: 0.015 };
export interface LeanPostSettings { grade?: Grade; bloom: number; aberr: number; hurt: number; time: number; gray?: number; flash?: number; flashColor?: THREE.Color; /** 0..1 brightness (stage transitions). */ fade?: number }

export class LeanPost {
  private scene: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = []; private up: THREE.WebGLRenderTarget[] = [];
  private quad = new FullScreenQuad();
  private pre: THREE.ShaderMaterial; private dn: THREE.ShaderMaterial; private upM: THREE.ShaderMaterial; private fin: THREE.ShaderMaterial;
  private w = 1; private h = 1;
  constructor(private renderer: THREE.WebGLRenderer, private world: THREE.Scene, private camera: THREE.Camera, readonly msaa = 0) {
    const rt = (samples = 0, depth = false) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: depth, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.scene = rt(renderer.capabilities.isWebGL2 ? msaa : 0, true);
    for (let i = 0; i < LEVELS; i++) this.down.push(rt());
    for (let i = 0; i < LEVELS - 1; i++) this.up.push(rt());
    const mat = (fs: string, uniforms: Record<string, THREE.IUniform>, toneMapped = false) =>
      new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped });
    this.pre = mat(PREFILTER, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.0 }, uKnee: { value: 0.25 } });
    this.dn = mat(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.upM = mat(UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uBase: { value: 1 } });
    this.fin = mat(FINAL, {
      tScene: { value: this.scene.texture }, tBloom: { value: null }, uBloomTexel: { value: new THREE.Vector2() },
      uBloom: { value: 0.5 }, uAberr: { value: 0.0015 }, uHurt: { value: 0 }, uGray: { value: 0 }, uTime: { value: 0 }, uVignette: { value: 0.9 }, uScan: { value: 0.05 },
      uFlashCol: { value: new THREE.Color(1, 1, 1) }, uFlash: { value: 0 }, uFade: { value: 1 },
      uGain: { value: new THREE.Vector3(1, 1, 1) }, uLift: { value: new THREE.Vector3() }, uSat: { value: 1.2 }, uToe: { value: 0.015 },
    }, true);
  }
  /** Drawing-buffer pixels (the canvas size, already scaled by the pixel ratio). */
  setSize(w: number, h: number) {
    this.w = Math.max(1, Math.round(w)); this.h = Math.max(1, Math.round(h));
    this.scene.setSize(this.w, this.h);
    for (let i = 0; i < LEVELS; i++) this.down[i].setSize(Math.max(1, Math.round(this.w / (4 << i))), Math.max(1, Math.round(this.h / (4 << i))));
    for (let i = 0; i < LEVELS - 1; i++) this.up[i].setSize(this.down[i].width, this.down[i].height);
  }
  set(o: LeanPostSettings) {
    const u = this.fin.uniforms;
    u.uBloom.value = o.bloom; u.uAberr.value = o.aberr; u.uHurt.value = o.hurt; u.uTime.value = o.time; u.uGray.value = o.gray ?? 0;
    u.uFlash.value = o.flash ?? 0; u.uFade.value = o.fade ?? 1; if (o.flashColor) (u.uFlashCol.value as THREE.Color).copy(o.flashColor);
    const g = o.grade ?? NEUTRAL_GRADE;
    (u.uGain.value as THREE.Vector3).fromArray(g.gain); (u.uLift.value as THREE.Vector3).fromArray(g.lift); u.uSat.value = g.sat; u.uToe.value = g.toe;
  }
  private pass(m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = m; this.renderer.setRenderTarget(target); this.quad.render(this.renderer);
  }
  render() {
    const r = this.renderer;
    r.setRenderTarget(this.scene); r.render(this.world, this.camera);
    this.pre.uniforms.tSrc.value = this.scene.texture; this.pre.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this.pass(this.pre, this.down[0]);
    for (let i = 1; i < LEVELS; i++) {
      const src = this.down[i - 1];
      this.dn.uniforms.tSrc.value = src.texture; this.dn.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.pass(this.dn, this.down[i]);
    }
    let src = this.down[LEVELS - 1];
    for (let i = LEVELS - 2; i >= 0; i--) {
      this.upM.uniforms.tSrc.value = src.texture; this.upM.uniforms.uTexel.value.set(0.5 / src.width, 0.5 / src.height);
      this.upM.uniforms.tBase.value = this.down[i].texture; this.upM.uniforms.uBase.value = BASE[i];
      this.pass(this.upM, this.up[i]); src = this.up[i];
    }
    this.fin.uniforms.tBloom.value = src.texture; this.fin.uniforms.uBloomTexel.value.set(1 / src.width, 1 / src.height);
    this.pass(this.fin, null);
  }
  dispose() {
    this.scene.dispose(); for (const t of [...this.down, ...this.up]) t.dispose();
    for (const m of [this.pre, this.dn, this.upM, this.fin]) m.dispose();
    this.quad.dispose();
  }
}
