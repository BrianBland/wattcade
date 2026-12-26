import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { damp } from '../../../core/feel';

/** Slow section colour grade: builds warm up, drops brighten and saturate, breaks cool and dim. Never a flash. */
const GRADE = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSat: { value: 1 }, uExp: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uTint; uniform float uSat; uniform float uExp; varying vec2 vUv;
  void main() { vec4 c = texture2D(tDiffuse, vUv); float l = dot(c.rgb, vec3(0.299, 0.587, 0.114)); vec3 g = max(mix(vec3(l), c.rgb, uSat), vec3(0.0)) * uTint * uExp; gl_FragColor = vec4(g, c.a); }`,
};
const MOODS: Record<string, [number, number, number, number, number]> = {
  intro: [1, 1, 1, 0.95, 0.97], verse: [1, 1, 1, 1, 1], build: [1.05, 1, 0.94, 1.05, 1.02], drop: [1.02, 1, 1.03, 1.16, 1.06], break: [0.93, 0.98, 1.07, 0.84, 0.93], outro: [0.96, 0.98, 1.04, 0.9, 0.95],
};

/**
 * Half-resolution bloom on bright additive things (bullets, lasers, beams). If frames keep running long it fades the bloom
 * out over a second and then skips that pass only; the colour grade and output conversion always run, so the picture
 * never changes colour abruptly.
 */
export class SquadronPost {
  private composer: EffectComposer; private bloom: UnrealBloomPass;
  private slow = 0; private last = 0; private rested = false; enabled = true; private fade = 1; private gradePass: ShaderPass; private mood = [1, 1, 1, 1, 1];
  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(400, 300), 0.34, 0.24, 0.98);
    this.composer.addPass(this.bloom);
    this.gradePass = new ShaderPass(GRADE); this.composer.addPass(this.gradePass);
    this.composer.addPass(new OutputPass());
  }
  setSize(w: number, h: number) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); this.bloom.resolution.set(w / 2, h / 2); }
  /** Ease toward the current section's grade over a few seconds; intensity nudges saturation a little. */
  grade(section: string, intensity: number, dt: number) {
    const target = MOODS[section] ?? MOODS.verse;
    const stepDt = Math.max(0, Math.min(0.1, dt));
    for (let i = 0; i < 5; i++) this.mood[i] = damp(this.mood[i], target[i], 0.72, stepDt);
    const u = this.gradePass.uniforms as typeof GRADE.uniforms;
    u.uTint.value.set(this.mood[0], this.mood[1], this.mood[2]); u.uSat.value = this.mood[3] + (intensity - 0.5) * 0.08; u.uExp.value = this.mood[4];
  }
  /** `pulse` lifts bloom a touch on the bar line (scaled to 0 when reducedMotion is active). `stood`: no sim step since the last picture. */
  render(pulse: number, now: number, stood: boolean) {
    // A ride takes a step every 33 ms, so only a paused one stands still for longer than 60: the shell then draws 10
    // pictures a second on purpose (`still`). Neither such a gap nor the one after it says anything about the device.
    const ms = now - this.last, resting = stood && ms > 60;
    if (this.last && !resting && !this.rested) { this.slow = ms > 24 ? this.slow + 1 : Math.max(0, this.slow - 2); if (this.slow > 90) this.enabled = false; }
    this.last = now; this.rested = resting;
    if (!this.enabled) this.fade = Math.max(0, this.fade - 1 / 30);
    this.bloom.enabled = this.fade > 0; this.bloom.strength = (0.34 + pulse * 0.08) * this.fade; this.composer.render();
  }
  /** One plain frame through the whole chain (bloom on), for warming shaders before the ride. */
  warmDraw() { const b = this.bloom.enabled; this.bloom.enabled = true; try { this.composer.render(); } finally { this.bloom.enabled = b; } }
  dispose() { for (const pass of this.composer.passes) pass.dispose(); this.composer.dispose(); }
}
