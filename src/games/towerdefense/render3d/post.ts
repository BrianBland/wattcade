// The 3D view's glow, shadow fit and GPU wait, shared by the game (world.ts) and the test page (dev/td-3d.ts).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { V } from './util';

/** only HDR-bright pixels (arcs, plasma, eye pits, glowing seams) spill light; the caller sizes the targets and sets strength and threshold */
export function glowComposer(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  // nothing reads the scene's depth afterwards, so it is not copied out of the smoothed target (an effect that wants it must turn this on)
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(800, 600, { type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.35, 1.25);
  // the bright-pass drops any NaN pixel (the transmission + dispersion shader can emit one at a glancing facet), so the
  // blur can't spread it into a black frame; done here rather than in a separate full-screen pass
  {
    const hp = (bloom as unknown as { materialHighPassFilter: THREE.ShaderMaterial }).materialHighPassFilter;
    hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.0);');
    // the glow is soft: start its blur chain at a quarter of the screen instead of half
    const ss = bloom.setSize.bind(bloom); bloom.setSize = (w: number, h: number) => ss(w / 2, h / 2);
  }
  // the glow is added in the output pass instead of blended back into the scene's target: drawing into a texture the
  // bright-pass is still reading made the phone's GPU (Apple, via Metal) wait for it, ~5 ms a frame. Same sum: the
  // blend was additive (one, one: premultiplied) into the half-float target, then tone-mapped
  const output = new OutputPass();
  // it draws to the screen, so the next frame can use the same target again and the composer's second one is never made
  // (over 100 MB at iPad size). Only right for the last pass
  output.needsSwap = false;
  {
    const bp = bloom as unknown as { renderTargetsHorizontal: THREE.WebGLRenderTarget[]; blendMaterial: THREE.ShaderMaterial; _fsQuad: { material: THREE.Material; render(r: THREE.WebGLRenderer): void } };
    // run the pass up to its composite, then skip its final draw (the blend into readBuffer)
    const quad = bp._fsQuad, draw = quad.render.bind(quad);
    quad.render = (r) => { if (quad.material !== bp.blendMaterial) draw(r); };
    output.uniforms.tBloom = { value: bp.renderTargetsHorizontal[0].texture };
    output.material.fragmentShader = output.material.fragmentShader
      .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\nuniform sampler2D tBloom;')
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = texture2D( tDiffuse, vUv );\n\t\t\tgl_FragColor.rgb += texture2D( tBloom, vUv ).rgb;');
  }
  composer.addPass(bloom); composer.addPass(output);
  return { composer, bloom };
}

const SHADOW_DENSITY = 2048 / 22, CASTER_H = 2.2, fitted = new WeakMap<THREE.DirectionalLight, string>();
const _sc = [new THREE.Vector3(), new THREE.Vector3()], _lm = new THREE.Matrix4(), _lp = new THREE.Vector3();
/** the sun's shadow map covers only what the view can see (plus whatever can cast into it from the sun's side), at the
 *  same texel density as the old fixed 22-unit square at 2048 (~93 texels a unit), so it looks the same while drawing
 *  a much smaller map. Snapped to whole texels so it doesn't shimmer; refitted only when the view or the sun moves */
export function fitShadow(sun: THREE.DirectionalLight, camera: THREE.Camera, cap: number) {
  const key = camera.matrixWorld.elements.join() + camera.projectionMatrix.elements.join() + sun.position.toArray().join();
  if (fitted.get(sun) === key) return; fitted.set(sun, key);
  _lm.lookAt(sun.position, sun.target.position, V(0, 1, 0)).setPosition(sun.position).invert(); // world to light view
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const dir = sun.position.clone().sub(sun.target.position).normalize();
  for (const nx of [-1, 1]) for (const ny of [-1, 1]) {
    _sc[0].set(nx, ny, -1).unproject(camera); _sc[1].set(nx, ny, 1).unproject(camera);
    const d = _sc[1].clone().sub(_sc[0]);
    for (const y of [0, CASTER_H]) {
      const k = Math.abs(d.y) < 1e-6 ? 0 : (y - _sc[0].y) / d.y, p = _sc[0].clone().addScaledVector(d, k);
      // the ground under the view, and the tops of anything standing up to CASTER_H toward the sun that shades it
      for (const q of [p, p.clone().addScaledVector(dir, y > 0 ? CASTER_H / Math.max(0.2, dir.y) : 0)]) {
        _lp.copy(q).applyMatrix4(_lm); x0 = Math.min(x0, _lp.x); x1 = Math.max(x1, _lp.x); y0 = Math.min(y0, _lp.y); y1 = Math.max(y1, _lp.y);
      }
    }
  }
  // a whole map in view: a 2048 map spread over it (still more texels a unit than the screen has pixels)
  const ext = Math.max(x1 - x0, y1 - y0) + 0.5, size = Math.min(cap, 2 ** Math.ceil(Math.log2(Math.max(256, ext * SHADOW_DENSITY))));
  const density = Math.min(SHADOW_DENSITY, size / ext), half = size / density / 2, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, texel = 1 / density;
  const sx = Math.round(cx / texel) * texel, sy = Math.round(cy / texel) * texel, cam = sun.shadow.camera;
  Object.assign(cam, { left: sx - half, right: sx + half, bottom: sy - half, top: sy + half, near: 1, far: 60 }); cam.updateProjectionMatrix();
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
}

const syncTargets = new WeakMap<WebGL2RenderingContext, WebGLFramebuffer>(); const PX = new Uint8Array(4);
/** wait for the GPU (a one-pixel read of a tiny target of its own, so the canvas isn't resolved) */
export function syncGpu(gl: WebGL2RenderingContext) {
  const draw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), read = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  let target = syncTargets.get(gl);
  if (!target) {
    const was = gl.getParameter(gl.TEXTURE_BINDING_2D), tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    target = gl.createFramebuffer()!; syncTargets.set(gl, target); gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindTexture(gl.TEXTURE_2D, was);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PX);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
}
