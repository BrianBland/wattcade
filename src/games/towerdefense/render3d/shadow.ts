// Shadow-only stand-ins: a depth pass needs only the shape, so the parts of many materials can cast as one draw.
// A stand-in is hidden from every camera and shown only while three draws the shadow maps; the meshes it stands in
// for stop casting. The depth it writes is the same as theirs: same depth material, same face side.
import * as THREE from 'three';

/** does three draw this material's shadow with the plain depth material (no cut-outs, displacement or clipping)? */
export function depthPlain(m: THREE.Material): boolean {
  const s = m as THREE.MeshStandardMaterial;
  return !(s.displacementMap && s.displacementScale !== 0) && !((s.alphaMap || s.map) && m.alphaTest > 0) && !m.alphaToCoverage && !(m.clippingPlanes && m.clippingPlanes.length);
}
const depthMats = new Map<string, THREE.Material>();
export function depthOnly(side: THREE.Side, shadowSide: THREE.Side | null): THREE.Material {
  const k = side + '|' + shadowSide; let m = depthMats.get(k);
  if (!m) { m = new THREE.MeshBasicMaterial({ side }); m.shadowSide = shadowSide; depthMats.set(k, m); }
  return m;
}
/** meshes drawn only into shadow maps: hidden from every camera, shown (when `userData.on`) while three draws the
 *  shadow maps. `hookShadowOnly(renderer)` once per renderer */
export const SHADOW_ONLY = new Set<THREE.Object3D>();
export function hookShadowOnly(renderer: THREE.WebGLRenderer) {
  const hook = () => {
    const sm = renderer.shadowMap, base = sm.render.bind(sm);
    sm.render = (lights, scene, camera) => {
      if (!sm.enabled || (!sm.autoUpdate && !sm.needsUpdate)) return base(lights, scene, camera);
      for (const o of SHADOW_ONLY) o.visible = !!o.userData.on;
      try { base(lights, scene, camera); } finally { for (const o of SHADOW_ONLY) o.visible = false; }
    };
  };
  hook(); renderer.domElement.addEventListener('webglcontextrestored', hook); // (three makes a new shadow map then)
}
