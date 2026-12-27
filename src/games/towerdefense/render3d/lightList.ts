// The battlefield's lights that come and go or stand beside them: the glow where each Prism beam strikes, a shell's
// flash, burning lava, the turret's lamp. The lit shaders read them from a list instead of three's own point lights.
// three writes the number of point lights into every lit shader, so with a light per beam the first time one, two,
// three... beams burned together all of them were compiled again, mid-ride (it stood still for over a second each time).
// No number of listed lights needs a new shader, and a dark one costs nothing.
import * as THREE from 'three';

/** a Prism beam for every build pad (no level has more, sim/generator.ts STYLE_FIT), the flash, the lava, the lamp */
export const MAX_LIGHTS = 16 + 3;
/** two vec4 a light, and one that stays empty: it ends a full list */
export const LIST_VEC4S = MAX_LIGHTS * 2 + 1;

/** three's lit shader (MeshStandardMaterial, MeshPhysicalMaterial) that also sums the listed lights, each just as
 *  three sums a point light */
export function litByList(shader: THREE.ShaderLibShader, slots: Float32Array): THREE.ShaderLibShader {
  const at = '#include <lights_fragment_begin>';
  // per light: where it is (in view space) and its reach (0: the list ends here), then its colour and falloff
  // (the loop names no number of rounds: with one, drivers took a fifth longer to build the shaders, at every load)
  const pars = `uniform vec4 lightList[ ${LIST_VEC4S} ];\n`, sum = `
	for ( int i = 0; lightList[ i ].w > 0.0; i += 2 ) {
		vec4 lamp = lightList[ i ], glow = lightList[ i + 1 ];
		vec3 toLamp = lamp.xyz - geometryPosition;
		directLight.direction = normalize( toLamp );
		directLight.color = glow.rgb * getDistanceAttenuation( length( toLamp ), lamp.w, glow.w );
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}`;
  // (a typed array is shared by every material's copy of the uniforms: filling it once a frame reaches them all)
  return { ...shader, uniforms: { ...shader.uniforms, lightList: { value: slots } }, fragmentShader: pars + shader.fragmentShader.replace(at, at + sum) };
}

/** Only what this renderer draws gets the longer shader: other games on the page share three with this one. (Apart from the
 *  class so that the renderer, which our shared materials keep for good, does not keep the scene through these functions.) */
function drawLit(renderer: THREE.WebGLRenderer, slots: Float32Array) {
  const lib = THREE.ShaderLib, lit = litByList(lib.physical, slots);
  const using = <A extends unknown[], R>(draw: (...a: A) => R) => (...a: A): R => { const was = lib.physical; lib.physical = lit; try { return draw(...a); } finally { lib.physical = was; } };
  renderer.render = using(renderer.render.bind(renderer)); renderer.compile = using(renderer.compile.bind(renderer));
}

export class LightList {
  private lights = new Set<THREE.PointLight>();
  private slots = new Float32Array(LIST_VEC4S * 4);
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    drawLit(renderer, this.slots);
    const before = scene.onBeforeRender;
    scene.onBeforeRender = (...a) => { before.apply(scene, a); this.fill(a[2]); };
  }
  /** this light goes through the list from now on, not through three; at intensity 0 it takes no slot. Give it a reach
   *  (`distance`): 0 ends the list */
  add(...lights: THREE.PointLight[]) { for (const l of lights) { l.visible = false; this.lights.add(l); } }
  delete(light: THREE.PointLight) { this.lights.delete(light); }
  private at = new THREE.Vector3();
  private fill(camera: THREE.Camera) {
    const s = this.slots; let i = 0; s.fill(0);
    for (const l of this.lights) if (l.intensity > 0 && i < MAX_LIGHTS * 8) {
      const { x, y, z } = this.at.setFromMatrixPosition(l.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if (!Number.isFinite(x + y + z)) continue; // lights nothing (and three throws on a list that starts with NaN)
      s[i] = x; s[i + 1] = y; s[i + 2] = z; s[i + 3] = l.distance;
      s[i + 4] = l.color.r * l.intensity; s[i + 5] = l.color.g * l.intensity; s[i + 6] = l.color.b * l.intensity; s[i + 7] = l.decay;
      i += 8;
    }
  }
}
