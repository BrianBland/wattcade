// High-craft Katamari-pop procedural 3D models for Spin-Fu!
// Uses LatheGeometry, ExtrudeGeometry, corrugated pleated BufferGeometry, and illustrated
// CanvasTextures from textures.ts, with real shadow casting and +Z striking orientations.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DebrisKind, EnemyId, FaceSplatterKind, MessKind, WaveMode, WeaponId, WeightClass } from '../sim/types';
import { BALANCE_MAX_STACK, FACTORY_GLOVE_R, FACTORY_PRESS_X, FACTORY_RIVAL_GATE_X, FACTORY_RIVAL_X } from '../sim/roster';
import { createTexBank, type TexBank, type TexId } from './textures';
import { newLimbSolve, solveTwoBone } from './ik';

export interface MatFactory {
  toon(
    color: string | number,
    opts?: {
      emissive?: string | number;
      emissiveIntensity?: number;
      transparent?: boolean;
      opacity?: number;
      tex?: TexId;
      side?: THREE.Side;
      /** Hard toon specular glint strength (0 = matte). Lacquer, chrome, glass and plastic toys. */
      gloss?: number;
    },
  ): THREE.MeshToonMaterial;
  /**
   * An unshared toon material on the same cel ramp and shader as `toon()`, for materials whose colour or
   * map changes at runtime (floors, alert screens). The caller owns and disposes it.
   */
  ownToon(params: THREE.MeshToonMaterialParameters, gloss?: number): THREE.MeshToonMaterial;
  outline(thickness?: number, color?: string): THREE.ShaderMaterial;
  /** Shared view-space light uniforms for the cel rim band and gloss; the renderer updates them per frame. */
  look: ToonLook;
  swooshTex: THREE.CanvasTexture | null;
  texBank: TexBank;
  shadowMat: THREE.MeshBasicMaterial;
  disposeAll(): void;
}

export interface ToonLook {
  rimColor: { value: THREE.Color };
  rimDir: { value: THREE.Vector3 };
  keyDir: { value: THREE.Vector3 };
  upDir: { value: THREE.Vector3 };
}

/**
 * Hue-shifted 4-band cel ramp: shadows lean cool violet (matching the purple hemisphere ground and outline
 * ink), lights lean warm. Each band keeps the luminance of the original grey ramp so readability is unchanged.
 */
export const CEL_RAMP: ReadonlyArray<readonly [number, number, number]> = [
  [100, 92, 136],
  [166, 158, 182],
  [228, 224, 232],
  [255, 253, 247],
];

function makeCelGradient(): THREE.DataTexture {
  const data = new Uint8Array(CEL_RAMP.length * 4);
  CEL_RAMP.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
  const tex = new THREE.DataTexture(data, CEL_RAMP.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Every patched toon material shares one program: the shader text is identical, only uniforms differ. */
export const TOON_PROGRAM_KEY = 'spinfu-toon-rim-v2';

/**
 * Cel rim band tuning, shared by the GLSL below and by `toonRimLight` (its CPU twin, used by tests).
 * - FRES_EDGE: how far round the silhouette a pixel must be before it joins the band.
 * - CURVE_MIN/MAX: screen-space normal change per pixel (length of fwidth(normal)) over which the band
 *   fades in. Flat faces have a constant normal (0), so a big flat face seen edge-on never floods with rim
 *   light; only genuinely curved silhouettes (heads, limbs, balls, rounded props) get the band.
 */
export const TOON_RIM_TUNING = { FRES_EDGE: 0.62, CURVE_MIN: 0.004, CURVE_MAX: 0.02 } as const;

const glslFloat = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

const TOON_PARS = /* glsl */ `
uniform vec3 uSfRimColor;
uniform vec3 uSfRimDir;
uniform vec3 uSfKeyDir;
uniform vec3 uSfUpDir;
uniform float uSfGloss;
`;

// Injected right before <opaque_fragment>: a crisp cel rim band on curved silhouette edges that face the
// back rim light (never across floors, tops or big flat faces seen edge-on), scaled by the surface's own
// albedo so dark lacquer stays dark, plus an opt-in hard toon glint from the key light.
const TOON_RIM = /* glsl */ `
{
  vec3 sfV = normalize( vViewPosition );
  float sfFres = 1.0 - clamp( dot( normal, sfV ), 0.0, 1.0 );
  float sfFacing = smoothstep( -0.2, 0.3, dot( normal, uSfRimDir ) );
  float sfNotUp = 1.0 - smoothstep( 0.82, 0.96, dot( normal, uSfUpDir ) );
  float sfCurved = smoothstep( ${glslFloat(TOON_RIM_TUNING.CURVE_MIN)}, ${glslFloat(TOON_RIM_TUNING.CURVE_MAX)}, length( fwidth( normal ) ) );
  float sfBand = step( ${glslFloat(TOON_RIM_TUNING.FRES_EDGE)}, sfFres ) * sfFacing * sfNotUp * sfCurved;
  outgoingLight += uSfRimColor * sfBand * diffuseColor.rgb;
  if ( uSfGloss > 0.0 ) {
    vec3 sfH = normalize( uSfKeyDir + sfV );
    float sfSpec = step( 0.955, dot( normal, sfH ) );
    outgoingLight += vec3( sfSpec * uSfGloss );
  }
}
`;

/** The GLSL injected into every toon material (exported so tests can check it matches the tuning). */
export const TOON_RIM_GLSL = TOON_RIM;

function smoothstep01(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * CPU twin of the rim band in TOON_RIM, for one pixel already facing the rim light and not facing up:
 * the light it adds for a given albedo, rim colour, Fresnel term and screen-space curvature.
 */
export function toonRimLight(
  albedo: readonly [number, number, number],
  rim: readonly [number, number, number],
  fres: number,
  curvature: number,
): [number, number, number] {
  const band =
    (fres >= TOON_RIM_TUNING.FRES_EDGE ? 1 : 0) * smoothstep01(TOON_RIM_TUNING.CURVE_MIN, TOON_RIM_TUNING.CURVE_MAX, curvature);
  return [rim[0] * band * albedo[0], rim[1] * band * albedo[1], rim[2] * band * albedo[2]];
}

function patchToon(mat: THREE.MeshToonMaterial, look: ToonLook, gloss: number): THREE.MeshToonMaterial {
  mat.userData.sfGloss = gloss;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSfRimColor = look.rimColor;
    shader.uniforms.uSfRimDir = look.rimDir;
    shader.uniforms.uSfKeyDir = look.keyDir;
    shader.uniforms.uSfUpDir = look.upDir;
    shader.uniforms.uSfGloss = { value: gloss };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${TOON_PARS}`)
      .replace('#include <opaque_fragment>', `${TOON_RIM}\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => TOON_PROGRAM_KEY;
  return mat;
}

function makeSwooshTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  // Horizontal gradient: u=0 (leading blade edge, bright opaque) -> u=1 (trailing tail, smooth transparent fade)
  const grad = g.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 64);

  // Crisp bright speed-lines inside the ribbon!
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(0, 6, 175, 5);
  g.fillRect(0, 28, 130, 4);
  g.fillRect(0, 50, 155, 5);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createMatFactory(): MatFactory {
  const grad = makeCelGradient();
  const texBank = createTexBank();
  const swooshTex = makeSwooshTexture();
  const cache = new Map<string, THREE.MeshToonMaterial>();
  const outlineCache = new Map<string, THREE.ShaderMaterial>();
  const shadowMat = new THREE.MeshBasicMaterial({
    color: '#160d2b',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const look: ToonLook = {
    rimColor: { value: new THREE.Color('#ffb5e8').multiplyScalar(0.5) },
    rimDir: { value: new THREE.Vector3(-0.6, 0.45, -0.6).normalize() },
    keyDir: { value: new THREE.Vector3(0.4, 0.8, 0.45).normalize() },
    upDir: { value: new THREE.Vector3(0, 1, 0) },
  };

  return {
    texBank,
    swooshTex,
    shadowMat,
    look,
    toon(color, opts = {}) {
      const gloss = opts.gloss ?? 0;
      const key = `${color}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? 0}|${opts.transparent ? 1 : 0}|${opts.opacity ?? 1}|${opts.tex ?? ''}|${opts.side ?? 0}|${gloss}`;
      let m = cache.get(key);
      if (!m) {
        m = patchToon(
          new THREE.MeshToonMaterial({
            color,
            gradientMap: grad,
            map: opts.tex ? texBank.get(opts.tex) : null,
            emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
            emissiveIntensity: opts.emissiveIntensity ?? 0,
            transparent: Boolean(opts.transparent),
            opacity: opts.opacity ?? 1,
            side: opts.side ?? THREE.FrontSide,
          }),
          look,
          gloss,
        );
        cache.set(key, m);
      }
      return m;
    },
    ownToon(params, gloss = 0) {
      return patchToon(new THREE.MeshToonMaterial({ ...params, gradientMap: grad }), look, gloss);
    },
    outline(thickness = 0.042, color = '#1c0f30') {
      const key = `${thickness.toFixed(3)}|${color}`;
      let m = outlineCache.get(key);
      if (!m) {
        // Inverted-hull ink line. It takes the scene fog so far scenery softens into the haze instead of
        // keeping hard black edges against the sky.
        m = new THREE.ShaderMaterial({
          uniforms: THREE.UniformsUtils.merge([
            THREE.UniformsLib.fog,
            { uThickness: { value: thickness }, uColor: { value: new THREE.Color(color) } },
          ]),
          vertexShader: `
            #include <fog_pars_vertex>
            uniform float uThickness;
            void main() {
              vec3 inflated = position + normalize(normal) * uThickness;
              vec4 mvPosition = modelViewMatrix * vec4(inflated, 1.0);
              gl_Position = projectionMatrix * mvPosition;
              #include <fog_vertex>
            }
          `,
          fragmentShader: `
            #include <common>
            #include <fog_pars_fragment>
            uniform vec3 uColor;
            void main() {
              gl_FragColor = vec4(uColor, 1.0);
              #include <fog_fragment>
            }
          `,
          side: THREE.BackSide,
          fog: true,
        });
        outlineCache.set(key, m);
      }
      return m;
    },
    disposeAll() {
      for (const m of cache.values()) m.dispose();
      cache.clear();
      for (const m of outlineCache.values()) m.dispose();
      outlineCache.clear();
      texBank.disposeAll();
      swooshTex?.dispose();
      shadowMat.dispose();
      grad.dispose();
    },
  };
}

export function disposeObject(obj: THREE.Object3D, disposeMaterials = false): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.name === '__outline') return; // outline shares parent geometry & cached material
    if (mesh.geometry) mesh.geometry.dispose();
    if (disposeMaterials && mesh.material) {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
      else mesh.material.dispose();
    }
  });
}

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.name !== 'shadow' && m.name !== '__outline') {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
}

/** Add crisp inverted-hull Japanese arcade cel outlines to opaque hero/weapon/enemy/locale meshes! */
export function addToonOutlines(obj: THREE.Object3D, mats: MatFactory, thickness = 0.042, color = '#1c0f30'): void {
  const mat = mats.outline(thickness, color);
  const targets: THREE.Mesh[] = [];
  obj.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || m.name === 'shadow' || m.name === '__outline' || m.name === 'trail' || m.name === 'noInk') return;
    const baseMat = Array.isArray(m.material) ? m.material[0] : m.material;
    if (!baseMat || (baseMat as THREE.MeshToonMaterial).transparent) return;
    if ((baseMat as THREE.MeshToonMaterial).side === THREE.DoubleSide) return;
    m.geometry.computeBoundingSphere();
    const r = m.geometry.boundingSphere?.radius ?? 0;
    if (r < 0.14) return; // Skip tiny eye pupils, catchlights, rivets
    targets.push(m);
  });
  for (const m of targets) {
    const hull = new THREE.Mesh(m.geometry, mat);
    hull.name = '__outline';
    hull.castShadow = false;
    hull.receiveShadow = false;
    m.add(hull);
  }
}

function addEyes(
  parent: THREE.Group,
  mats: MatFactory,
  y: number,
  z: number,
  spacing = 0.16,
  radius = 0.08,
  angry = false,
): void {
  const white = mats.toon('#ffffff');
  const black = mats.toon('#12121b');
  for (const sx of [-1, 1]) {
    // Eye, pupil and catchlight share a pivot so the renderer can blink them (scale.y) as one.
    const lid = new THREE.Group();
    lid.name = 'blink';
    lid.position.set(sx * spacing, y, z);
    parent.add(lid);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), white);
    lid.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.56, 8, 6), black);
    pupil.position.set(0, 0, radius * 0.66);
    lid.add(pupil);
    // Tiny cartoon specular catchlight!
    const glint = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.22, 6, 6), white);
    glint.position.set(radius * 0.2, radius * 0.24, radius * 0.92);
    glint.name = 'noInk';
    lid.add(glint);
    if (angry) {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.6, radius * 0.52, radius * 0.48), black);
      brow.position.set(sx * spacing, y + radius * 1.15, z + radius * 0.55);
      brow.rotation.z = sx * -0.45;
      parent.add(brow);
    }
  }
}

/** Build a genuine corrugated accordion-pleated Chinese folding fan geometry with proper UVs! */
function createPleatedFanGeometry(folds = 14, rInner = 0.36, rOuter = 1.24, spanRad = Math.PI * 0.78, depth = 0.11): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const startA = -spanRad / 2;

  for (let i = 0; i <= folds; i++) {
    const u = i / folds;
    const a = startA + u * spanRad;
    const zRidge = i % 2 === 0 ? depth : -depth;
    // Inner arc vertex (v = 0, bottom of fan art)
    positions.push(Math.sin(a) * rInner, Math.cos(a) * rInner, zRidge * 0.45);
    uvs.push(u, 0);
    // Outer arc vertex (v = 1, top decorative trim of fan art)
    positions.push(Math.sin(a) * rOuter, Math.cos(a) * rOuter, zRidge);
    uvs.push(u, 1);
  }

  for (let i = 0; i < folds; i++) {
    const b = i * 2;
    indices.push(b, b + 1, b + 2);
    indices.push(b + 2, b + 1, b + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a real anatomical sculpted salmon body via beveled ExtrudeGeometry with normalized planar fish-skin UVs! */
function createSalmonBodyGeometry(): THREE.BufferGeometry {
  // Side profile in X-Y plane: tail peduncle at x = -0.82 -> plump body -> pointed snout at x = +0.98
  const shape = new THREE.Shape();
  shape.moveTo(-0.82, 0.08);
  // Sweeping dorsal arch up and forward toward the nose
  shape.bezierCurveTo(-0.45, 0.46, 0.22, 0.56, 0.68, 0.36);
  shape.quadraticCurveTo(0.95, 0.24, 1.02, 0.02);
  // Hooked salmon lower jaw + curved silvery belly back to tail wrist
  shape.quadraticCurveTo(0.88, -0.18, 0.56, -0.34);
  shape.bezierCurveTo(0.15, -0.46, -0.42, -0.34, -0.82, -0.09);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.14,
    bevelThickness: 0.14,
  });
  geo.center();

  // Normalize side-profile UVs so frozenSalmon CanvasTexture maps dorsal->belly vertically and tail->head horizontally!
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const w = Math.max(0.01, bb.max.x - bb.min.x);
  const h = Math.max(0.01, bb.max.y - bb.min.y);
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - bb.min.x) / w;
    const v = 1 - (pos.getY(i) - bb.min.y) / h;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

/** Build a real forked crescent fish tail fin! */
function createForkedTailGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.12, 0.12);
  shape.quadraticCurveTo(-0.22, 0.38, -0.58, 0.62);
  shape.quadraticCurveTo(-0.34, 0.18, -0.26, 0);
  shape.quadraticCurveTo(-0.34, -0.18, -0.58, -0.62);
  shape.quadraticCurveTo(-0.22, -0.38, 0.12, -0.12);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.02,
    bevelThickness: 0.02,
  });
  geo.translate(0, 0, -0.025);
  return geo;
}

/** Build a curved dorsal or pectoral fish fin! */
function createFinGeometry(w = 0.5, h = 0.35): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(w * 0.45, 0);
  shape.quadraticCurveTo(0, h * 0.95, -w * 0.55, h);
  shape.quadraticCurveTo(-w * 0.32, h * 0.35, -w * 0.4, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSegments: 1,
    bevelSize: 0.015,
    bevelThickness: 0.015,
  });
  geo.translate(0, 0, -0.02);
  return geo;
}

/** Build a real sculpted curved Japanese Chef / Santoku knife blade! */
function createChefBladeGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.06); // spine heel
  shape.lineTo(1.08, -0.04); // flat spine
  shape.quadraticCurveTo(1.36, -0.02, 1.48, 0.22); // graceful sheepsfoot/chef tip curving into +Z edge
  shape.quadraticCurveTo(0.85, 0.44, 0.06, 0.38); // wide curved slicing belly facing +Z!
  shape.lineTo(0, 0.18);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.018,
    bevelThickness: 0.018,
  });
  // Rotate so the flat of the blade lies near horizontal and the sharp belly slices straight into +Z!
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.02, 0);
  return geo;
}

/** Build an authentic folded 3D origami paper dart airplane! */
function createOrigamiPlaneGeometry(): THREE.BufferGeometry {
  const verts = new Float32Array([
    // Left wing (nose, left tip, inner crease)
    0, 0.06, 0.72,   -0.62, 0.14, -0.52,   -0.06, 0.06, -0.45,
    // Right wing
    0, 0.06, 0.72,    0.06, 0.06, -0.45,    0.62, 0.14, -0.52,
    // Left keel fold
    0, 0.06, 0.72,   -0.06, 0.06, -0.45,    0, -0.22, -0.48,
    // Right keel fold
    0, 0.06, 0.72,    0, -0.22, -0.48,      0.06, 0.06, -0.45,
  ]);
  const uvs = new Float32Array([
    0.5, 1,  0, 0,  0.45, 0,
    0.5, 1,  0.55, 0,  1, 0,
    0.5, 1,  0.45, 0,  0.5, 0,
    0.5, 1,  0.5, 0,  0.55, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export type RiderExpression = 'grin' | 'effort' | 'dizzy' | 'cheer';

export interface RiderLeg {
  thigh: THREE.Group;
  shin: THREE.Group;
  foot: THREE.Group;
  /** +1 right, -1 left. */
  side: number;
}

/** Cyclist proportions in bike (body) space: hip under the saddle, crank at the bottom bracket. */
export const HIP_X = 0.19;
export const HIP_Y = 0.88;
export const HIP_Z = -0.2;
export const THIGH_LEN = 0.44;
export const SHIN_LEN = 0.42;
export const PEDAL_R = 0.19;
const CRANK_Y = 0.26;
const CRANK_Z = -0.02;
/** Ankle sits this far above the pedal spindle (the shoe sole is on the pedal). */
const ANKLE_LIFT = 0.075;

const legSolve = newLimbSolve();

/**
 * Pose the cyclist for this frame: legs solved by two-bone IK so the knees bend and the shoes stay on the
 * pedals, pedals counter-rotated to stay level, a breathing chest and a nodding head. Allocation-free.
 */
export function poseRiderRig(rig: RiderRig, crankAngle: number, t: number, effort: number): void {
  for (const leg of rig.legs) {
    const a = leg.side > 0 ? crankAngle : crankAngle + Math.PI;
    const pz = CRANK_Z + PEDAL_R * Math.sin(a);
    const py = CRANK_Y + PEDAL_R * Math.cos(a);
    const ay = py + ANKLE_LIFT;
    solveTwoBone(HIP_Y, HIP_Z, ay, pz, THIGH_LEN, SHIN_LEN, 1, legSolve);
    leg.thigh.rotation.x = legSolve.upperAngle;
    leg.shin.position.y = legSolve.kneeY;
    leg.shin.position.z = legSolve.kneeZ;
    leg.shin.rotation.x = legSolve.lowerAngle;
    // Ankling: toes drop through the back of the stroke and lift over the top.
    leg.foot.position.y = ay;
    leg.foot.position.z = pz;
    leg.foot.rotation.x = 0.12 + Math.sin(a - 0.6) * 0.22;
  }
  for (const pedal of rig.pedals) pedal.rotation.x = -crankAngle;
  const breathRate = 2.2 + effort * 4.5;
  const breath = 1 + Math.sin(t * breathRate) * (0.018 + effort * 0.022);
  rig.chest.scale.set(1 + (breath - 1) * 0.6, breath, 1 + (breath - 1) * 0.8);
  rig.head.rotation.x = Math.sin(crankAngle * 2) * (0.025 + effort * 0.03);
  rig.head.rotation.z = 0;
}

/** Show one mouth; the renderer picks the expression from the rider state. */
export function setRiderExpression(rig: RiderRig, expression: RiderExpression): void {
  if (rig.expression === expression) return;
  rig.mouths[rig.expression].visible = false;
  rig.mouths[expression].visible = true;
  rig.expression = expression;
}

/** A capsule or cylinder spanning two body-space points (static limbs and frame tubes). */
function limbBetween(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  radius: number, mat: THREE.Material, kind: 'cap' | 'cyl',
): THREE.Mesh {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.max(1e-3, Math.hypot(dx, dy, dz));
  const geo =
    kind === 'cap'
      ? new THREE.CapsuleGeometry(radius, Math.max(0.01, len - radius), 4, 10)
      : new THREE.CylinderGeometry(radius, radius, len, 10);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
  return mesh;
}

/** A flat spur gear in the XZ plane (rotate to face): hub disc plus square teeth, merged into one geometry. */
function makeGearGeometry(radius: number, thickness: number, teeth: number, toothSize: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(radius, radius, thickness, Math.max(12, teeth * 2))];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const tooth = new THREE.BoxGeometry(toothSize, thickness, toothSize * 1.2);
    tooth.rotateY(-a);
    tooth.translate(Math.cos(a) * (radius + toothSize * 0.4), 0, Math.sin(a) * (radius + toothSize * 0.4));
    parts.push(tooth.toNonIndexed());
  }
  parts[0] = parts[0]!.toNonIndexed();
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? new THREE.CylinderGeometry(radius, radius, thickness, 16);
}

/** Center rider perched on a detailed geared bicycle turntable chassis. */
export interface RiderRig {
  root: THREE.Group;
  wheelHub: THREE.Group;
  crankSet: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  /** Right then left leg; posed every frame by `poseRiderRig`. */
  legs: [RiderLeg, RiderLeg];
  /** Right then left pedal, children of the crank set. */
  pedals: THREE.Group[];
  /** Upper body pivot at the hips (breathing). */
  chest: THREE.Group;
  /** Head pivot at the neck (nod, dizzy wobble). */
  head: THREE.Group;
  mouths: Record<RiderExpression, THREE.Object3D>;
  expression: RiderExpression;
  scarfA: THREE.Mesh;
  scarfB: THREE.Mesh;
  auraRing: THREE.Mesh;
  surgeRing: THREE.Mesh;
  body: THREE.Group;
  stars: THREE.Group;
  shockRing: THREE.Mesh;
  faceSplatter: Record<Exclude<FaceSplatterKind, 'none'>, THREE.Group>;
  waiterProps: THREE.Group;
}

export function buildRiderRig(profileColor: string, mats: MatFactory): RiderRig {
  const root = new THREE.Group();

  // Diegetic exertion glow ring around the geared base (shifts between cool blue / mint sweet-spot / blazing gold Fever!)
  const auraRing = new THREE.Mesh(
    new THREE.RingGeometry(1.32, 1.72, 32),
    new THREE.MeshBasicMaterial({
      color: '#4de6ff',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  auraRing.name = 'trail';
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.04;
  root.add(auraRing);

  // Diegetic golden outer surge ring — lights up ONLY when an orbiting Golden Surge Runner circles beyond cruise reach!
  const surgeRing = new THREE.Mesh(
    new THREE.RingGeometry(0.962, 1.038, 64),
    new THREE.MeshBasicMaterial({
      color: '#ffd836',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  surgeRing.name = 'trail';
  surgeRing.rotation.x = -Math.PI / 2;
  surgeRing.position.y = 0.05;
  surgeRing.visible = false;
  root.add(surgeRing);

  const wheelHub = new THREE.Group();
  wheelHub.position.y = 0.34;

  // Machined steel-and-gold bicycle gear ring driven 1:1 by the cranks!
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(1.14, 1.28, 0.28, 28), mats.toon('#23293a'));
  wheelHub.add(basePlate);
  const innerDish = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.96, 0.3, 24), mats.toon('#353f59'));
  wheelHub.add(innerDish);
  const goldRim = new THREE.Mesh(
    new THREE.TorusGeometry(1.16, 0.13, 10, 32),
    mats.toon('#ffd836', { emissive: '#ff9500', emissiveIntensity: 0.14 }),
  );
  goldRim.rotation.x = Math.PI / 2;
  goldRim.position.y = 0.06;
  wheelHub.add(goldRim);

  const toothMat = mats.toon('#ff9f1c');
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI * 2) / 16;
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.18), toothMat);
    tooth.position.set(Math.cos(a) * 1.3, 0.02, Math.sin(a) * 1.3);
    tooth.rotation.y = -a;
    wheelHub.add(tooth);
  }
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 8), mats.toon('#dce7f5'));
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = (i * Math.PI) / 3;
    spoke.position.y = 0.14;
    wheelHub.add(spoke);
  }
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.34, 16), mats.toon('#ff3b6b'));
  hubCap.position.y = 0.08;
  wheelHub.add(hubCap);
  root.add(wheelHub);

  // Stylized cartoon bicycle + Katamari hero cyclist!
  const body = new THREE.Group();
  body.position.y = 0.56;
  root.add(body);

  const frameMat = mats.toon('#ff3355', { gloss: 0.55 });
  const darkMat = mats.toon('#202636');
  const chromeMat = mats.toon('#e8f2ff', { gloss: 0.8 });
  const goldMat = mats.toon('#ffd836', { gloss: 0.7 });
  const skinMat = mats.toon('#ffcca8');
  const jerseyMat = mats.toon(profileColor || '#2c82ff');
  const inkMat = mats.toon('#2a1530');

  // Chunky cartoon front & rear bicycle wheels: tyre, lacquered gold rim, eight thin spokes and a hub.
  const spokeGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.44, 4);
  const makeBikeWheel = (zPos: number) => {
    const wg = new THREE.Group();
    wg.position.set(0, 0.24, zPos);
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.075, 10, 24), darkMat);
    tire.rotation.y = Math.PI / 2;
    wg.add(tire);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 24), goldMat);
    rim.rotation.y = Math.PI / 2;
    wg.add(rim);
    for (let i = 0; i < 8; i++) {
      const sp = new THREE.Mesh(spokeGeo, chromeMat);
      sp.name = 'noInk';
      sp.rotation.x = (i * Math.PI) / 8;
      sp.position.x = i % 2 === 0 ? 0.025 : -0.025;
      wg.add(sp);
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 10), chromeMat);
    axle.rotation.z = Math.PI / 2;
    wg.add(axle);
    body.add(wg);
    return wg;
  };
  const frontWheel = makeBikeWheel(0.56);
  const rearWheel = makeBikeWheel(-0.48);

  // Diamond frame built from real joint positions so every tube meets its neighbours.
  const BB = new THREE.Vector3(0, 0.26, -0.02);
  const SEAT = new THREE.Vector3(0, 0.74, -0.2);
  const HEAD_TOP = new THREE.Vector3(0, 0.8, 0.42);
  const HEAD_LOW = new THREE.Vector3(0, 0.56, 0.47);
  const REAR = new THREE.Vector3(0, 0.24, -0.48);
  const FRONT = new THREE.Vector3(0, 0.24, 0.56);
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, dx = 0) =>
    body.add(limbBetween(a.x + dx, a.y, a.z, b.x + dx, b.y, b.z, r, mat, 'cyl'));
  tube(BB, SEAT, 0.062, frameMat);
  tube(SEAT, HEAD_TOP, 0.056, frameMat);
  tube(BB, HEAD_LOW, 0.066, frameMat);
  tube(HEAD_LOW, HEAD_TOP, 0.072, frameMat);
  for (const dx of [-0.075, 0.075]) {
    tube(BB, REAR, 0.034, frameMat, dx);
    tube(SEAT, REAR, 0.03, frameMat, dx);
    tube(HEAD_LOW, FRONT, 0.034, chromeMat, dx * 0.9);
  }
  // Seatpost, saddle, stem and drop bars with neon tape.
  tube(SEAT, new THREE.Vector3(0, 0.8, -0.23), 0.04, chromeMat);
  const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.26, 4, 10), darkMat);
  saddle.rotation.x = Math.PI / 2;
  saddle.scale.set(1.25, 1, 0.5);
  saddle.position.set(0, 0.82, -0.22);
  body.add(saddle);
  tube(HEAD_TOP, new THREE.Vector3(0, 0.88, 0.52), 0.042, chromeMat);
  const bars = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.86, 10), chromeMat);
  bars.rotation.z = Math.PI / 2;
  bars.position.set(0, 0.88, 0.52);
  body.add(bars);
  for (const sx of [-0.4, 0.4]) {
    const drop = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.048, 8, 12, Math.PI), mats.toon('#00e5ff'));
    drop.rotation.y = Math.PI / 2;
    drop.position.set(sx, 0.78, 0.56);
    body.add(drop);
  }
  // Water bottle in a cage on the down tube, in the rider's colour.
  const bottle = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.18, 4, 10), mats.toon(profileColor || '#2c82ff', { gloss: 0.6 }));
  bottle.position.set(0, 0.52, 0.16);
  bottle.rotation.x = 1.02;
  body.add(bottle);
  const bottleCap = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.06, 8), mats.toon('#ffffff'));
  bottleCap.position.set(0, 0.614, 0.313);
  bottleCap.rotation.x = 1.02;
  bottleCap.name = 'noInk';
  body.add(bottleCap);

  // Spinning golden crankset: a toothed chainring, two arms and pedals that stay level (poseRiderRig).
  const crankSet = new THREE.Group();
  crankSet.position.copy(BB);
  const chainring = new THREE.Mesh(makeGearGeometry(0.16, 0.05, 14, 0.035), goldMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.13;
  crankSet.add(chainring);
  const pedals: THREE.Group[] = [];
  for (const sx of [1, -1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.045, PEDAL_R + 0.05, 0.065), chromeMat);
    arm.position.set(sx * 0.17, (sx * PEDAL_R) / 2, 0);
    crankSet.add(arm);
    const pedal = new THREE.Group();
    pedal.position.set(sx * 0.23, sx * PEDAL_R, 0);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.035, 0.16), darkMat);
    plate.name = 'noInk';
    pedal.add(plate);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.02, 0.04), mats.toon('#ff9f1c', { emissive: '#ff6a00', emissiveIntensity: 0.3 }));
    reflector.position.z = -0.07;
    reflector.name = 'noInk';
    pedal.add(reflector);
    crankSet.add(pedal);
    pedals.push(pedal);
  }
  body.add(crankSet);
  // Chain runs from the chainring to a small rear cog.
  const cog = new THREE.Mesh(makeGearGeometry(0.075, 0.04, 9, 0.025), chromeMat);
  cog.rotation.z = Math.PI / 2;
  cog.position.set(0.13, 0, 0);
  cog.name = 'noInk';
  rearWheel.add(cog);
  const chainMat = mats.toon('#3a3f52');
  for (const [y0, y1] of [[0.42, 0.315], [0.1, 0.165]] as const) {
    const run = limbBetween(0.13, y0, BB.z, 0.13, y1, REAR.z, 0.014, chainMat, 'cyl');
    run.name = 'noInk';
    body.add(run);
  }

  // Hero cyclist: torso with a white racing stripe and collar, breathing via `chest`.
  const chest = new THREE.Group();
  chest.position.set(0, 0.86, -0.18);
  body.add(chest);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.4, 8, 16), jerseyMat);
  torso.position.set(0, 1.08 - 0.86, 0.02 + 0.18);
  torso.rotation.x = 0.34;
  chest.add(torso);
  const chestStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.16, 16), mats.toon('#ffffff'));
  chestStripe.position.set(0, 1.1 - 0.86, 0.03 + 0.18);
  chestStripe.rotation.x = 0.34;
  chest.add(chestStripe);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 8, 16), mats.toon('#ffffff'));
  collar.position.set(0, 1.47 - 0.86, 0.17 + 0.18);
  collar.rotation.x = Math.PI / 2 + 0.34;
  chest.add(collar);
  // Number bib on the back: white card with a bold rider number.
  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.02), mats.toon('#ffffff'));
  bib.position.set(0, 1.16 - 0.86, -0.27 + 0.18);
  bib.rotation.x = 0.34;
  bib.name = 'noInk';
  chest.add(bib);
  for (const [bx, bw] of [[-0.06, 0.04], [0.05, 0.08]] as const) {
    const digit = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.15, 0.01), inkMat);
    digit.position.set(bx, 1.16 - 0.86, -0.285 + 0.18);
    digit.rotation.x = 0.34;
    digit.name = 'noInk';
    chest.add(digit);
  }
  // Shorts block over the hips so the thighs grow out of a seated pelvis.
  const shorts = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10), darkMat);
  shorts.scale.set(1.22, 0.62, 1.05);
  shorts.position.set(0, 0.88, -0.17);
  body.add(shorts);

  // 2-segment animated flapping hero scarf!
  const scarfMat = mats.toon('#ffd836', { emissive: '#ff9900', emissiveIntensity: 0.15 });
  const scarfA = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.09, 0.56), scarfMat);
  scarfA.position.set(0, 1.34, -0.34);
  scarfA.rotation.x = -0.22;
  body.add(scarfA);
  const scarfB = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.52), mats.toon('#ff3b6b'));
  scarfB.position.set(0, 1.38, -0.78);
  scarfB.rotation.x = -0.1;
  body.add(scarfB);

  // Arms: jersey sleeve, bare forearm, red racing mitt on the hoods; elbows bent out and down by IK.
  const armSolve = newLimbSolve();
  for (const sx of [-1, 1]) {
    const sh = { x: sx * 0.33, y: 1.36, z: 0.1 };
    const hand = { x: sx * 0.38, y: 0.9, z: 0.53 };
    solveTwoBone(sh.y, sh.z, hand.y, hand.z, 0.33, 0.33, -1, armSolve);
    const el = { x: sx * 0.42, y: armSolve.kneeY, z: armSolve.kneeZ };
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), jerseyMat);
    shoulder.position.set(sh.x, sh.y, sh.z);
    body.add(shoulder);
    body.add(limbBetween(sh.x, sh.y, sh.z, el.x, el.y, el.z, 0.1, jerseyMat, 'cap'));
    body.add(limbBetween(el.x, el.y, el.z, hand.x, hand.y, hand.z, 0.085, skinMat, 'cap'));
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.toon('#ff3355'));
    glove.scale.set(1, 0.85, 1.15);
    glove.position.set(hand.x, hand.y - 0.01, hand.z + 0.02);
    body.add(glove);
  }

  // Head on a neck pivot so it can nod and wobble; children use body coordinates via `headInner`.
  const NECK = new THREE.Vector3(0, 1.42, 0.14);
  const head = new THREE.Group();
  head.position.copy(NECK);
  body.add(head);
  const headInner = new THREE.Group();
  headInner.position.set(-NECK.x, -NECK.y, -NECK.z);
  head.add(headInner);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.33, 18, 14), skinMat);
  skull.position.set(0, 1.62, 0.16);
  headInner.add(skull);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), skinMat);
    ear.scale.set(0.6, 1, 0.8);
    ear.position.set(sx * 0.31, 1.5, 0.15);
    ear.name = 'noInk';
    headInner.add(ear);
    const blush = new THREE.Mesh(new THREE.CircleGeometry(0.06, 12), mats.toon('#ff8fa8', { emissive: '#ff5c86', emissiveIntensity: 0.2 }));
    blush.position.set(sx * 0.2, 1.42, 0.335);
    blush.rotation.set(0.5, sx * 0.75, 0);
    blush.name = 'noInk';
    headInner.add(blush);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mats.toon('#ffb390'));
  nose.position.set(0, 1.47, 0.44);
  nose.name = 'noInk';
  headInner.add(nose);
  // Swappable mouths, built as big flat cartoon shapes so they read at gameplay distance: a white toothy
  // grin, a gritted tooth bar, a wobbly dizzy line and a huge open "O" cheer. Each sits on a plate just in
  // front of the lower face, tipped up toward the usual high camera.
  const mouthMat = mats.toon('#2a0a1c');
  const mouthToothMat = mats.toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.35 });
  const tongueMat = mats.toon('#ff5c86');
  const mouthPlate = (): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(0, 1.36, 0.42);
    g.rotation.x = -0.3;
    return g;
  };
  const flat = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.name = 'noInk';
    m.castShadow = false;
    m.userData.noShadow = true;
    return m;
  };
  // Grin: a wide "D" (flat top) of white teeth in a dark lip line, corners tucked up.
  const grin = mouthPlate();
  const grinLip = flat(new THREE.CircleGeometry(0.12, 18, Math.PI, Math.PI), mouthMat, 0, 0.035, 0);
  grinLip.scale.set(1, 0.8, 1);
  grin.add(grinLip);
  const grinTeeth = flat(new THREE.CircleGeometry(0.098, 18, Math.PI, Math.PI), mouthToothMat, 0, 0.027, 0.004);
  grinTeeth.scale.set(1, 0.62, 1);
  grin.add(grinTeeth);
  // Effort: clenched teeth, a white bar boxed in dark lips with two tooth gaps.
  const effort = mouthPlate();
  effort.add(flat(new THREE.PlaneGeometry(0.22, 0.085), mouthMat, 0, 0, 0));
  effort.add(flat(new THREE.PlaneGeometry(0.19, 0.055), mouthToothMat, 0, 0, 0.004));
  for (const gx of [-0.035, 0.035]) effort.add(flat(new THREE.PlaneGeometry(0.012, 0.055), mouthMat, gx, 0, 0.008));
  // Dizzy: a thick wavy squiggle.
  const dizzy = mouthPlate();
  const wave: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    wave.push(new THREE.Vector3((u - 0.5) * 0.22, Math.sin(u * Math.PI * 3) * 0.022, 0));
  }
  dizzy.add(flat(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wave), 24, 0.016, 5, false), mouthMat, 0, 0, 0));
  // Cheer: a huge open "O" with a pink tongue.
  const cheer = mouthPlate();
  const cheerOpen = flat(new THREE.CircleGeometry(0.085, 20), mouthMat, 0, -0.012, 0);
  cheerOpen.scale.set(1.05, 1.1, 1);
  cheer.add(cheerOpen);
  const tongue = flat(new THREE.CircleGeometry(0.055, 14, Math.PI, Math.PI), tongueMat, 0, -0.05, 0.004);
  tongue.scale.set(1.1, 0.8, 1);
  cheer.add(tongue);
  cheer.add(flat(new THREE.PlaneGeometry(0.1, 0.024), mouthToothMat, 0, 0.055, 0.004));
  const mouths: Record<RiderExpression, THREE.Object3D> = { grin, effort, dizzy, cheer };
  for (const m of Object.values(mouths)) {
    m.visible = m === grin;
    headInner.add(m);
  }
  // Hair tufts poking out under the back of the helmet.
  const hairMat = mats.toon('#3a2418');
  for (const [hx, hy, hz, rx] of [[-0.14, 1.49, -0.12, -0.9], [0.0, 1.46, -0.15, -1.1], [0.14, 1.49, -0.12, -0.9]] as const) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 6), hairMat);
    tuft.position.set(hx, hy, hz);
    tuft.rotation.x = rx;
    tuft.name = 'noInk';
    headInner.add(tuft);
  }
  // Sleek aero helmet with vents and a lacquer gloss, plus the glowing cyan wrap-around racing shades.
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.37, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    mats.toon('#ffffff', { gloss: 0.75 }),
  );
  helmet.position.set(0, 1.65, 0.14);
  helmet.scale.set(1, 0.96, 1.15);
  headInner.add(helmet);
  // Wrap-around shades: a band of a slightly larger sphere hugging the face just under the helmet rim.
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.352, 22, 4, Math.PI / 2 - 1.25, 2.5, 1.63, 0.4),
    mats.toon('#141c30', { emissive: '#00e5ff', emissiveIntensity: 0.45, gloss: 0.9 }),
  );
  visor.position.set(0, 1.62, 0.16);
  headInner.add(visor);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.72), jerseyMat);
  stripe.position.set(0, 1.86, 0.12);
  headInner.add(stripe);
  for (const vx of [-0.2, 0.2]) {
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.4), inkMat);
    vent.position.set(vx, 1.88, 0.1);
    vent.rotation.z = vx * -1.2;
    vent.name = 'noInk';
    headInner.add(vent);
  }

  // Comedy 3D visor splatter clutter when under-paced on linear rides (paper, sawdust, cheese, water, kelp)!
  const makeVisorGroup = (): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(0, 1.54, 0.52);
    g.visible = false;
    headInner.add(g);
    return g;
  };
  const splatPaper = makeVisorGroup();
  const memoSheetMat = mats.toon('#ffffff', { tex: 'officeMemo', side: THREE.DoubleSide });
  const slapSheet = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.56), memoSheetMat);
  slapSheet.position.set(0.02, 0.02, 0.04);
  slapSheet.rotation.z = -0.14;
  slapSheet.rotation.x = -0.08;
  splatPaper.add(slapSheet);
  const browSheet = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.4), memoSheetMat);
  browSheet.position.set(-0.18, 0.24, -0.16);
  browSheet.rotation.set(-0.55, -0.35, 0.28);
  splatPaper.add(browSheet);

  const splatSawdust = makeVisorGroup();
  const barkMat = mats.toon('#7a451c');
  const dustMat = mats.toon('#f5cc7a');
  for (const [x, y, z, s, isBark] of [
    [-0.18, 0.05, 0.04, 1.0, true],
    [0.16, -0.02, 0.05, 0.9, true],
    [0.02, 0.16, -0.02, 1.15, false],
    [-0.08, -0.08, 0.06, 0.85, false],
    [0.24, 0.12, -0.06, 0.95, true],
  ] as const) {
    const chip = new THREE.Mesh(
      isBark ? new THREE.BoxGeometry(0.22 * s, 0.12 * s, 0.06) : new THREE.DodecahedronGeometry(0.11 * s, 0),
      isBark ? barkMat : dustMat,
    );
    chip.position.set(x, y, z);
    chip.rotation.set(x * 3, y * 4, z * 5);
    splatSawdust.add(chip);
  }

  const splatCheese = makeVisorGroup();
  const cheddarMat = mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.18 });
  const cheddarBlob = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), cheddarMat);
  cheddarBlob.scale.set(1.35, 0.72, 0.35);
  cheddarBlob.position.set(0.04, 0.02, 0.04);
  splatCheese.add(cheddarBlob);
  for (const [x, y, z, rz] of [
    [-0.2, -0.1, 0.05, 0.3],
    [0.18, -0.12, 0.05, -0.25],
    [0.0, 0.18, -0.04, 0.15],
  ] as const) {
    const drip = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.18, 4, 6), cheddarMat);
    drip.position.set(x, y, z);
    drip.rotation.z = rz;
    splatCheese.add(drip);
  }

  const splatWater = makeVisorGroup();
  const dropMat = mats.toon('#66f0ff', { emissive: '#00d4ff', emissiveIntensity: 0.55, transparent: true, opacity: 0.88 });
  for (const [x, y, z, r] of [
    [-0.22, 0.08, 0.04, 0.12],
    [0.18, 0.06, 0.05, 0.14],
    [0.0, -0.06, 0.06, 0.13],
    [-0.1, 0.18, -0.02, 0.1],
    [0.24, -0.08, 0.02, 0.1],
  ] as const) {
    const drop = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 8), dropMat);
    drop.scale.set(1.0, 1.35, 0.45);
    drop.position.set(x, y, z);
    splatWater.add(drop);
  }

  const splatKelp = makeVisorGroup();
  const kelpMat = mats.toon('#2d8a4e');
  const kelpHi = mats.toon('#46b566');
  for (const [x, y, z, rz, len] of [
    [-0.18, -0.06, 0.04, 0.18, 0.62],
    [0.06, -0.02, 0.06, -0.14, 0.58],
    [0.24, -0.08, 0.02, -0.26, 0.52],
  ] as const) {
    const strand = new THREE.Mesh(new THREE.BoxGeometry(0.14, len, 0.04), x > 0 ? kelpHi : kelpMat);
    strand.position.set(x, y, z);
    strand.rotation.z = rz;
    splatKelp.add(strand);
  }
  const splatMud = makeVisorGroup();
  const mudSplatMat = mats.toon('#5c3a21');
  const mudSplatHi = mats.toon('#7a5030');
  for (const [x, y, z, r] of [
    [-0.2, 0.06, 0.05, 0.16],
    [0.16, 0.1, 0.05, 0.13],
    [0.02, -0.08, 0.06, 0.15],
    [0.26, -0.06, 0.03, 0.1],
    [-0.08, 0.2, 0.02, 0.1],
  ] as const) {
    const blob = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), x > 0 ? mudSplatHi : mudSplatMat);
    blob.scale.set(1.25, 1.0, 0.45);
    blob.position.set(x, y, z);
    splatMud.add(blob);
  }
  const faceSplatter: RiderRig['faceSplatter'] = {
    mud: splatMud,
    paper: splatPaper,
    sawdust: splatSawdust,
    cheese: splatCheese,
    water: splatWater,
    kelp: splatKelp,
  };

  // Two-bone legs: thigh from the hip, shin from the knee, shoe clipped to the pedal (poseRiderRig solves them).
  const thighGeo = new THREE.CapsuleGeometry(0.105, THIGH_LEN - 0.1, 6, 10);
  thighGeo.translate(0, -THIGH_LEN / 2, 0);
  const shinGeo = new THREE.CapsuleGeometry(0.085, SHIN_LEN - 0.08, 6, 10);
  shinGeo.translate(0, -SHIN_LEN / 2, 0);
  const sockGeo = new THREE.CylinderGeometry(0.082, 0.078, 0.12, 10);
  sockGeo.translate(0, -SHIN_LEN + 0.07, 0);
  const makeLeg = (sx: number): RiderLeg => {
    const thigh = new THREE.Group();
    thigh.position.set(sx * HIP_X, HIP_Y, HIP_Z);
    thigh.add(new THREE.Mesh(thighGeo, darkMat));
    const shin = new THREE.Group();
    shin.position.x = sx * HIP_X;
    shin.add(new THREE.Mesh(shinGeo, skinMat));
    const sock = new THREE.Mesh(sockGeo, mats.toon('#ffffff'));
    sock.name = 'noInk';
    shin.add(sock);
    const foot = new THREE.Group();
    foot.position.x = sx * HIP_X;
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.2, 4, 10), mats.toon('#ffd836', { gloss: 0.5 }));
    shoe.rotation.x = Math.PI / 2;
    shoe.scale.set(1.05, 1, 0.75);
    shoe.position.set(0, -0.035, 0.07);
    foot.add(shoe);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.36), inkMat);
    sole.position.set(0, -0.09, 0.07);
    sole.name = 'noInk';
    foot.add(sole);
    const swoosh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.16), mats.toon('#ff3355'));
    swoosh.position.set(0, -0.02, 0.1);
    swoosh.rotation.x = -0.35;
    swoosh.name = 'noInk';
    foot.add(swoosh);
    body.add(thigh, shin, foot);
    return { thigh, shin, foot, side: sx };
  };
  const legs: [RiderLeg, RiderLeg] = [makeLeg(1), makeLeg(-1)];

  const stars = new THREE.Group();
  stars.position.set(0, 2.24, 0.14);
  stars.visible = false;
  for (let i = 0; i < 4; i++) {
    const st = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      mats.toon('#ffe033', { emissive: '#ffaa00', emissiveIntensity: 0.6 }),
    );
    const a = (i * Math.PI) / 2;
    st.position.set(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55);
    stars.add(st);
  }
  body.add(stars);

  const shockRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.0, 0.16, 8, 28),
    mats.toon('#4de6ff', { emissive: '#00d4ff', emissiveIntensity: 0.9, transparent: true, opacity: 0.85 }),
  );
  shockRing.name = 'trail';
  shockRing.rotation.x = Math.PI / 2;
  shockRing.position.y = 0.55;
  shockRing.visible = false;
  root.add(shockRing);

  // Dapper Waiter costume accessories (crimson bowtie, curled mustache & mini waiter bowler cap) toggled in Tightrope Balance!
  const waiterProps = new THREE.Group();
  waiterProps.visible = false;
  // Crisp crimson satin bowtie under chin
  const bowMat = mats.toon('#ff1e42', { emissive: '#b80024', emissiveIntensity: 0.15 });
  const bowKnot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), bowMat);
  bowKnot.position.set(0, 1.38, 0.36);
  waiterProps.add(bowKnot);
  for (const sx of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 6), bowMat);
    wing.rotation.z = sx * (Math.PI / 2);
    wing.position.set(sx * 0.13, 1.38, 0.36);
    waiterProps.add(wing);
  }
  // Dapper handlebar mustache below the racing shades!
  const stacheMat = mats.toon('#1c1824');
  for (const sx of [-1, 1]) {
    const st = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.18, 6, 8), stacheMat);
    st.rotation.z = Math.PI / 2 + sx * 0.28;
    st.position.set(sx * 0.13, 1.49, 0.48);
    waiterProps.add(st);
  }
  // Jaunty mini black waiter bowler cap perched on top of the helmet!
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.05, 16), stacheMat);
  hatBrim.position.set(0, 2.02, 0.14);
  waiterProps.add(hatBrim);
  const hatCrown = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), stacheMat);
  hatCrown.position.set(0, 2.03, 0.14);
  waiterProps.add(hatCrown);
  const hatBand = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.032, 6, 16), mats.toon('#ffd836'));
  hatBand.rotation.x = Math.PI / 2;
  hatBand.position.set(0, 2.06, 0.14);
  waiterProps.add(hatBand);
  headInner.add(waiterProps);

  enableShadows(root);
  addToonOutlines(body, mats, 0.036);
  addToonOutlines(wheelHub, mats, 0.032);
  const rig: RiderRig = {
    root, wheelHub, crankSet, frontWheel, rearWheel, legs, pedals, chest, head, mouths,
    expression: 'grin', scarfA, scarfB, auraRing, surgeRing, body, stars, shockRing, faceSplatter, waiterProps,
  };
  poseRiderRig(rig, 0, 0, 0);
  return rig;
}

/**
 * Build a high-craft sculpted weapon head mounted at (+reach, 0, 0).
 * Striking face/edge always points into +Z!
 */
function buildWeaponHead(id: WeaponId, mats: MatFactory): THREE.Group {
  const g = new THREE.Group();

  switch (id) {
    case 'fans': {
      // REAL corrugated 14-pleat Chinese Folding Fan rotated ~90° into a natural air-scooping fanning sweep!
      // The broad illustrated cherry-blossom & sun silk face pitches ~22° upward so it visibly fans enemies
      // and showcases the painted pleats cleanly to the camera!
      const fanGroup = new THREE.Group();
      fanGroup.position.set(0.05, 0.1, 0);
      fanGroup.rotation.order = 'YXZ';
      fanGroup.rotation.x = Math.PI * 0.42; // ~76° from upright -> nearly horizontal fanning paddle!
      fanGroup.rotation.z = -Math.PI * 0.5; // pivot clamped onto the bamboo arm (-X), fan blades opening outward (+X)!

      const pleatedGeo = createPleatedFanGeometry(14, 0.36, 1.32, Math.PI * 0.8, 0.095);
      const pleatedMesh = new THREE.Mesh(
        pleatedGeo,
        mats.toon('#ffffff', { tex: 'chineseFan', side: THREE.DoubleSide }),
      );
      fanGroup.add(pleatedMesh);

      const bambooMat = mats.toon('#5e2d14');
      const guardMat = mats.toon('#3d1a0a');
      const span = Math.PI * 0.8;
      for (let i = 0; i <= 14; i++) {
        const a = -span / 2 + (i / 14) * span;
        const isGuard = i === 0 || i === 14;
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(isGuard ? 0.08 : 0.03, isGuard ? 1.34 : 1.08, isGuard ? 0.08 : 0.03),
          isGuard ? guardMat : bambooMat,
        );
        const rMid = isGuard ? 0.67 : 0.55;
        rib.position.set(Math.sin(a) * rMid, Math.cos(a) * rMid, isGuard ? 0.02 : -0.05);
        rib.rotation.z = -a;
        fanGroup.add(rib);
      }

      const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.22, 12), mats.toon('#ffd836'));
      rivet.rotation.x = Math.PI / 2;
      fanGroup.add(rivet);
      const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.52, 8), mats.toon('#e62040'));
      tassel.rotation.x = Math.PI;
      tassel.position.set(0, -0.32, 0);
      fanGroup.add(tassel);
      g.add(fanGroup);
      break;
    }

    case 'salmon': {
      // REAL anatomical sculpted Frozen Salmon (beveled fish silhouette, forked tail, dorsal/pectoral/pelvic fins,
      // salmon scale & pink-stripe CanvasTexture, icy frost crystal chunks, held by tail in a steel clamp!).
      const fishGroup = new THREE.Group();
      fishGroup.position.set(0.32, 0.12, 0);

      // Steel tail clamp gripping the salmon's caudal wrist!
      const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.26, 12), mats.toon('#343e52'));
      clamp.rotation.z = Math.PI / 2;
      clamp.position.set(-0.98, 0, 0);
      fishGroup.add(clamp);

      // Sculpted salmon body with real fish-skin CanvasTexture
      const bodyGeo = createSalmonBodyGeometry();
      const bodyMesh = new THREE.Mesh(bodyGeo, mats.toon('#ffffff', { tex: 'frozenSalmon', gloss: 0.45 }));
      fishGroup.add(bodyMesh);

      // Forked crescent tail fin!
      const finMat = mats.toon('#2d7fb8');
      const tailFin = new THREE.Mesh(createForkedTailGeometry(), finMat);
      tailFin.position.set(-0.94, 0, 0);
      fishGroup.add(tailFin);

      // Swept dorsal fin + adipose fin + ventral fin!
      const dorsal = new THREE.Mesh(createFinGeometry(0.56, 0.36), finMat);
      dorsal.position.set(-0.08, 0.44, 0);
      fishGroup.add(dorsal);

      const pelvic = new THREE.Mesh(createFinGeometry(0.38, 0.26), mats.toon('#9fd3eb'));
      pelvic.rotation.x = Math.PI;
      pelvic.position.set(-0.18, -0.36, 0);
      fishGroup.add(pelvic);

      // Paired pectoral side fins
      for (const sz of [-1, 1]) {
        const pec = new THREE.Mesh(createFinGeometry(0.42, 0.24), mats.toon('#7ec4e6'));
        pec.position.set(0.36, -0.18, sz * 0.24);
        pec.rotation.x = sz * 0.85;
        pec.rotation.y = sz * -0.35;
        fishGroup.add(pec);
      }

      // Expressive salmon eyes on BOTH faces (+Z and -Z) + curved dark gill line!
      for (const sz of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mats.toon('#ffffff'));
        eye.position.set(0.68, 0.14, sz * 0.2);
        fishGroup.add(eye);
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), mats.toon('#11131c'));
        pupil.position.set(0.71, 0.14, sz * 0.27);
        fishGroup.add(pupil);
        const gill = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 12, Math.PI * 0.85), mats.toon('#1d4b6e'));
        gill.position.set(0.5, -0.02, sz * 0.24);
        gill.rotation.z = Math.PI * 0.6;
        fishGroup.add(gill);
      }

      // Translucent faceted frost crystal chunks frozen on the salmon's back!
      const iceMat = mats.toon('#d9f8ff', { emissive: '#6ee2ff', emissiveIntensity: 0.45, transparent: true, opacity: 0.84 });
      for (const [ix, iy, iz, sc, rz] of [
        [-0.35, 0.42, 0.1, 0.9, 0.28],
        [0.26, 0.44, -0.08, 1.1, -0.22],
        [0.02, 0.5, 0.12, 0.75, 0.1],
      ] as const) {
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.16 * sc, 0), iceMat);
        crystal.scale.set(0.7, 1.8, 0.7);
        crystal.position.set(ix, iy, iz);
        crystal.rotation.z = rz;
        fishGroup.add(crystal);
      }
      g.add(fishGroup);
      break;
    }

    case 'knives': {
      // Sculpted Japanese Santoku / Chef's Knife slicing curved-belly-first into +Z!
      const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.52, 6, 10), mats.toon('#3b2316'));
      grip.rotation.z = Math.PI / 2;
      grip.position.set(-0.36, 0.04, 0);
      g.add(grip);
      // 3 gleaming brass handle rivets
      for (const rx of [-0.52, -0.36, -0.2]) {
        const riv = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.23, 8), mats.toon('#ffd836'));
        riv.position.set(rx, 0.04, 0);
        g.add(riv);
      }
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 0.24), mats.toon('#cfdbe8'));
      bolster.position.set(-0.04, 0.04, 0.02);
      g.add(bolster);
      // Beveled curved chef blade
      const blade = new THREE.Mesh(
        createChefBladeGeometry(),
        mats.toon('#eef6ff', { emissive: '#8cc8ff', emissiveIntensity: 0.18 }),
      );
      blade.position.set(0.02, 0.02, 0);
      g.add(blade);
      break;
    }

    case 'tacks': {
      // Smooth LatheGeometry ergonomic Giant Pushpin pointing razor-sharp chrome needle straight into +Z!
      const pts = [
        new THREE.Vector2(0.0, -0.64),
        new THREE.Vector2(0.46, -0.64),
        new THREE.Vector2(0.48, -0.46),
        new THREE.Vector2(0.24, -0.32),
        new THREE.Vector2(0.26, -0.08),
        new THREE.Vector2(0.56, 0.0),
        new THREE.Vector2(0.56, 0.1),
        new THREE.Vector2(0.16, 0.12),
      ];
      const capGeo = new THREE.LatheGeometry(pts, 20);
      capGeo.rotateX(Math.PI / 2);
      const cap = new THREE.Mesh(capGeo, mats.toon('#ff245b', { emissive: '#ff0044', emissiveIntensity: 0.15 }));
      g.add(cap);

      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.055, 8, 22), mats.toon('#ffef3d'));
      collar.position.z = 0.05;
      g.add(collar);

      // Gleaming tapered chrome needle lance aimed into +Z!
      const needle = new THREE.Mesh(
        new THREE.ConeGeometry(0.13, 1.22, 16),
        mats.toon('#f0f7ff', { emissive: '#96d0ff', emissiveIntensity: 0.28 }),
      );
      needle.rotation.x = Math.PI / 2;
      needle.position.z = 0.72;
      g.add(needle);
      break;
    }

    case 'gloves': {
      // Sculpted ergonomic yellow dishwashing rubber glove with flared gauntlet cuff & slapping palm facing +Z!
      const gloveMat = mats.toon('#ffe01b', { emissive: '#ff9d00', emissiveIntensity: 0.1 });
      const cuffPts = [
        new THREE.Vector2(0.44, -0.65),
        new THREE.Vector2(0.36, -0.46),
        new THREE.Vector2(0.32, -0.26),
      ];
      const cuffGeo = new THREE.LatheGeometry(cuffPts, 16);
      cuffGeo.rotateZ(-Math.PI / 2);
      const cuff = new THREE.Mesh(cuffGeo, mats.toon('#ff3b8d'));
      cuff.position.y = 0.06;
      g.add(cuff);

      const roll = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.065, 8, 18), mats.toon('#ffffff'));
      roll.rotation.y = Math.PI / 2;
      roll.position.set(-0.65, 0.06, 0);
      g.add(roll);

      // Contoured upright vertical palm facing +Z!
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.74, 0.26), gloveMat);
      palm.position.set(0.06, 0.14, 0.05);
      g.add(palm);
      // 4 sculpted articulated fingers
      const fingerLens = [0.36, 0.48, 0.46, 0.34];
      for (let i = 0; i < 4; i++) {
        const fl = fingerLens[i]!;
        const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, fl, 6, 10), gloveMat);
        finger.rotation.z = Math.PI / 2;
        finger.position.set(0.44 + fl * 0.5, -0.15 + i * 0.195, 0.07);
        g.add(finger);
      }
      // Sculpted upright thumb
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.34, 6, 10), gloveMat);
      thumb.rotation.z = -0.36;
      thumb.position.set(0.2, 0.66, 0.07);
      g.add(thumb);
      break;
    }

    case 'pans': {
      // Smooth LatheGeometry deep-sided cast-iron frying skillet aimed squarely into +Z!
      const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.56, 6, 8), mats.toon('#232836'));
      grip.rotation.z = Math.PI / 2;
      grip.position.set(-0.54, 0.06, 0);
      g.add(grip);

      const panPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.62, 0),
        new THREE.Vector2(0.76, 0.26),
        new THREE.Vector2(0.71, 0.28),
        new THREE.Vector2(0.58, 0.06),
        new THREE.Vector2(0, 0.06),
      ];
      const skillet = new THREE.Mesh(new THREE.LatheGeometry(panPts, 24), mats.toon('#282e3d'));
      skillet.position.set(0.24, 0.12, -0.05);
      skillet.rotation.x = Math.PI * 0.45;
      g.add(skillet);
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.74, 0.045, 8, 24),
        mats.toon('#ff9436', { emissive: '#ff5500', emissiveIntensity: 0.2 }),
      );
      rim.position.set(0.24, 0.16, 0.18);
      rim.rotation.x = -0.16;
      g.add(rim);
      break;
    }

    case 'bowling': {
      // Cosmic swirled marble bowling ball with recessed finger holes & heavy iron swivel shackle!
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.84, 22, 18),
        mats.toon('#ffffff', { tex: 'bowlingBall', gloss: 0.85 }),
      );
      g.add(ball);
      for (const [hx, hy, hz] of [[0.18, 0.72, 0.18], [-0.18, 0.72, 0.18], [0, 0.77, -0.14]] as const) {
        const hole = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), mats.toon('#120c1c'));
        hole.position.set(hx, hy, hz);
        g.add(hole);
      }
      const eyeBolt = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.06, 8, 14), mats.toon('#566178'));
      eyeBolt.position.set(-0.84, 0, 0);
      g.add(eyeBolt);
      break;
    }

    case 'mallet': {
      // Colossal 100-Ton crimson & gold barrel hammer with painted "100t" faces!
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 1.48, 20), mats.toon('#e82038'));
      barrel.rotation.x = Math.PI / 2;
      g.add(barrel);
      const centerBand = new THREE.Mesh(new THREE.CylinderGeometry(0.67, 0.67, 0.24, 20), mats.toon('#ffd836'));
      centerBand.rotation.x = Math.PI / 2;
      g.add(centerBand);
      const capMat = mats.toon('#ffffff', { tex: 'malletCap', gloss: 0.5 });
      for (const sz of [-0.75, 0.75]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.075, 8, 20), mats.toon('#ffd836'));
        rim.position.z = sz;
        g.add(rim);
        const face = new THREE.Mesh(new THREE.CircleGeometry(0.64, 20), capMat);
        face.position.z = sz + (sz > 0 ? 0.02 : -0.02);
        if (sz < 0) face.rotation.y = Math.PI;
        g.add(face);
      }
      break;
    }

    case 'noodles': {
      // Unmistakable long hollow neon-cyan foam pool noodle built from 6 hierarchical bendable joints!
      const foamMat = mats.toon('#00e5ff');
      const gripMat = mats.toon('#ff3b9a');
      const holeMat = mats.toon('#0a2233');
      // Mounting foam collar sleeve at the hub bracket
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.42, 16), gripMat);
      collar.rotation.z = Math.PI / 2;
      collar.position.set(0.18, 0, 0);
      g.add(collar);

      // 6 nested joints curving smoothly outward (~2.75 units long!) so updateWeaponRig whips & flops the noodle!
      const segLen = 0.46;
      let parent: THREE.Object3D = g;
      for (let i = 0; i < 6; i++) {
        const joint = new THREE.Group();
        joint.name = `noodleJoint${i}`;
        joint.position.set(i === 0 ? 0.36 : segLen, 0, 0);
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.22, segLen + 0.08, 16, 1, true),
          foamMat,
        );
        seg.rotation.z = Math.PI / 2;
        seg.position.set(segLen * 0.5, 0, 0);
        joint.add(seg);
        // Subtle foam-ring seam highlights & end hollow bore hole on the final tip!
        if (i === 5) {
          const tipRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.055, 8, 16), foamMat);
          tipRing.rotation.y = Math.PI / 2;
          tipRing.position.set(segLen, 0, 0);
          joint.add(tipRing);
          const bore = new THREE.Mesh(new THREE.CircleGeometry(0.115, 14), holeMat);
          bore.rotation.y = Math.PI / 2;
          bore.position.set(segLen + 0.035, 0, 0);
          joint.add(bore);
        }
        parent.add(joint);
        parent = joint;
      }
      break;
    }

    case 'dusters': {
      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.36, 12), mats.toon('#ffd836'));
      ferrule.rotation.z = Math.PI / 2;
      ferrule.position.x = -0.32;
      g.add(ferrule);
      const puffColors = ['#ff7be5', '#fff066', '#69f0ff', '#ffffff', '#ff9ae8'];
      for (let i = 0; i < 11; i++) {
        const a = (i * Math.PI * 2) / 11;
        const puff = new THREE.Mesh(new THREE.SphereGeometry(0.28 + (i % 3) * 0.06, 10, 8), mats.toon(puffColors[i % puffColors.length]!));
        puff.position.set(0.18 + (i % 2) * 0.18, Math.cos(a) * 0.34 + 0.08, Math.sin(a) * 0.34);
        g.add(puff);
      }
      break;
    }

    case 'toothbrushes': {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.24, 0.16), mats.toon('#4de6ff'));
      handle.position.set(-0.08, 0.08, -0.05);
      g.add(handle);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.19), mats.toon('#ff5ea8'));
      grip.position.set(-0.46, 0.08, -0.05);
      g.add(grip);
      for (let r = 0; r < 4; r++) {
        const bristle = new THREE.Mesh(
          new THREE.BoxGeometry(0.13, 0.34, 0.36),
          mats.toon(r % 2 === 1 ? '#6effb8' : '#ffffff'),
        );
        bristle.position.set(0.18 + r * 0.15, 0.08, 0.16);
        g.add(bristle);
      }
      break;
    }

    case 'pinata_bat': {
      const colors = ['#ff3b6b', '#ffd836', '#2de2a6', '#4bc6ff', '#c75bff'];
      for (let i = 0; i < 5; i++) {
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22 + i * 0.06, 0.18 + i * 0.05, 0.34, 14),
          mats.toon(colors[i]!, { emissive: '#ff6600', emissiveIntensity: 0.28 }),
        );
        seg.rotation.z = Math.PI / 2;
        seg.position.x = -0.52 + i * 0.3;
        g.add(seg);
      }
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.52, 0.98, 10),
        mats.toon('#ff9500', { emissive: '#ff4500', emissiveIntensity: 0.85 }),
      );
      flame.rotation.z = -Math.PI / 2;
      flame.position.x = 1.05;
      g.add(flame);
      break;
    }

    case 'wrecking_ball': {
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.92, 20, 16),
        mats.toon('#ffd000', { emissive: '#ff6600', emissiveIntensity: 0.32 }),
      );
      g.add(core);
      const spikeMat = mats.toon('#ff1f5a', { emissive: '#ff0044', emissiveIntensity: 0.38 });
      for (let i = 0; i < 8; i++) {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.48, 8), spikeMat);
        const a = (i * Math.PI) / 4;
        sp.position.set(Math.cos(a) * 0.98, i % 2 === 0 ? 0.25 : -0.25, Math.sin(a) * 0.98);
        sp.lookAt(Math.cos(a) * 2, 0, Math.sin(a) * 2);
        sp.rotateX(Math.PI / 2);
        g.add(sp);
      }
      break;
    }
  }

  enableShadows(g);
  addToonOutlines(g, mats, 0.04);
  return g;
}

/** Build a smooth tapered 3D crescent swoosh ribbon behind the weapon head (+X -> trailing -Z arc)! */
function createSwooshRibbonGeometry(): THREE.BufferGeometry {
  const segs = 28;
  const arcSpan = Math.PI * 0.62;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs; // 0 = leading edge at weapon head (+X), 1 = fine trailing point
    const ang = -u * arcSpan; // trails behind +Z motion (since arm rotates around Y by -angle, +Z is forward!)
    const taper = Math.pow(1 - u, 0.65);
    const rOuter = 1.03;
    const rInner = 1.03 - 0.34 * taper;
    const yLift = 0.04 + Math.sin(u * Math.PI) * 0.06;

    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    positions.push(ca * rInner, yLift, sa * rInner);
    uvs.push(u, 0);
    positions.push(ca * rOuter, yLift, sa * rOuter);
    uvs.push(u, 1);

    if (i < segs) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a rich thematic attachment arm bolted cleanly onto the rider's geared hub rim! */
function buildWeaponMount(id: WeaponId, mats: MatFactory): { mount: THREE.Group; links: THREE.Mesh[]; isChain: boolean } {
  const mount = new THREE.Group();
  const links: THREE.Mesh[] = [];
  const isChain = id === 'bowling' || id === 'wrecking_ball';
  const isFast = id === 'tacks' || id === 'knives';
  const isBreezy = id === 'fans' || id === 'noodles' || id === 'dusters';

  const bracket = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.34, 0.4),
    mats.toon(isBreezy ? '#9e5c2c' : '#2a3145'),
  );
  bracket.position.set(1.08, 0, 0);
  mount.add(bracket);
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.4, 10), mats.toon('#ffd836'));
  bolt.position.set(1.08, 0.02, 0);
  mount.add(bolt);

  if (id === 'noodles' || id === 'salmon') {
    // Pool noodle / giant salmon (held by its tail clamp) attach straight to the collar bracket — no rigid shaft!
  } else if (isChain) {
    const chainMat = mats.toon(id === 'wrecking_ball' ? '#ffd000' : '#4a546b');
    for (let i = 0; i < 9; i++) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.058, 8, 14), chainMat);
      link.rotation.x = i % 2 === 0 ? Math.PI / 2 : 0;
      mount.add(link);
      links.push(link);
    }
  } else if (isFast) {
    const forkMat = mats.toon('#e8f2ff', { gloss: 0.8 });
    for (const sz of [-0.12, 0.12]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(1, 0.075, 0.065), forkMat);
      strut.position.set(0, 0, sz);
      mount.add(strut);
      links.push(strut);
    }
  } else if (isBreezy) {
    const bamboo = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 1, 10), mats.toon('#c4883f'));
    bamboo.rotation.z = Math.PI / 2;
    mount.add(bamboo);
    links.push(bamboo);
  } else {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1, 0.15, 0.15), mats.toon('#3d465e'));
    mount.add(beam);
    links.push(beam);
    const springMat = mats.toon('#ffd836');
    for (let i = 0; i < 4; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.048, 8, 14), springMat);
      coil.rotation.y = Math.PI / 2;
      mount.add(coil);
      links.push(coil);
    }
  }

  enableShadows(mount);
  return { mount, links, isChain };
}

export interface WeaponRig {
  root: THREE.Group;
  arms: Array<{
    arm: THREE.Group;
    mount: THREE.Group;
    links: THREE.Mesh[];
    isChain: boolean;
    head: THREE.Group;
    flexJoints: THREE.Object3D[];
    trail: THREE.Mesh;
  }>;
  weaponId: WeaponId;
}

export function buildWeaponRig(id: WeaponId, headCount: number, accent: string, mats: MatFactory): WeaponRig {
  const root = new THREE.Group();
  const arms: WeaponRig['arms'] = [];

  for (let i = 0; i < headCount; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = -(i * Math.PI * 2) / headCount;

    const { mount, links, isChain } = buildWeaponMount(id, mats);
    arm.add(mount);

    const head = buildWeaponHead(id, mats);
    arm.add(head);

    const flexJoints: THREE.Object3D[] = [];
    for (let j = 0; j < 6; j++) {
      const node = head.getObjectByName(`noodleJoint${j}`);
      if (node) flexJoints.push(node);
    }

    const trail = new THREE.Mesh(
      createSwooshRibbonGeometry(),
      new THREE.MeshBasicMaterial({
        color: accent,
        map: mats.swooshTex,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    trail.name = 'trail';
    arm.add(trail);

    root.add(arm);
    arms.push({ arm, mount, links, isChain, head, flexJoints, trail });
  }

  return { root, arms, weaponId: id };
}

/** Salmon head-space geometry: tail clamp at -0.66 (fishGroup x 0.32 + clamp -0.98), nose ≈ +1.22. */
const SALMON_CLAMP_OFFSET = 0.66;
const SALMON_LEN = 1.88;
const SALMON_TAIL_X = 1.12;

export function updateWeaponRig(
  rig: WeaponRig,
  reach: number,
  spinRpm: number,
  fever: boolean,
  t: number,
  accent: string,
  recoil = 0,
  weightClass: WeightClass = 'cruise',
): void {
  const startX = 1.15;
  const span = Math.max(0.6, reach - startX - 0.2);
  const isHeavy = weightClass === 'heavy' || weightClass === 'boss';
  const isNoodle = rig.weaponId === 'noodles';
  const isSalmon = rig.weaponId === 'salmon';
  const isFlex = rig.weaponId === 'dusters' || rig.weaponId === 'gloves' || rig.weaponId === 'fans';
  const dragLag = Math.min(isHeavy ? 0.72 : 0.45, (spinRpm / 110) * (isHeavy ? 0.42 : 0.24));
  const rpmSmear = Math.max(0, Math.min(0.26, ((spinRpm - 55) / 70) * (isHeavy ? 0.14 : 0.2) + (fever ? 0.06 : 0)));
  // Elastic impact squash & damped wobble when heavy weapons connect!
  const recoilGain = isHeavy ? 0.72 : 0.45;
  const hitWobble = recoil > 0.01 ? Math.sin(recoil * 26) * recoil * recoilGain - recoil * (isHeavy ? 0.52 : 0.36) : 0;

  for (const a of rig.arms) {
    if (isNoodle) {
      // Mount pool noodle root right at hub bracket & scale smoothly to match current centrifugal reach!
      a.head.position.set(1.12, 0, 0);
      const lengthScale = Math.max(0.95, (reach + 0.55 - 1.12) / 3.12);
      const feverPulse = fever ? 1.05 + Math.sin(t * 14) * 0.04 : 1;
      a.head.scale.set(lengthScale, feverPulse, feverPulse);
      // Real-time multi-joint floppy foam physics: trailing rotational whip + gravity droop when slow + impact snap!
      const speedNorm = Math.min(1.25, spinRpm / 90);
      const droopFactor = Math.max(0, 1 - speedNorm * 0.9);
      for (let j = 0; j < a.flexJoints.length; j++) {
        const jNode = a.flexJoints[j]!;
        const w = (j + 1) / a.flexJoints.length;
        const flutter = Math.sin(t * (9 + speedNorm * 7) - j * 0.85) * (0.075 + 0.085 * w);
        const recoilWhip = recoil > 0.01 ? Math.sin(recoil * 22 - j * 0.6) * recoil * 0.55 : 0;
        // Positive rotation.y curves the +X noodle smoothly backward into trailing -Z!
        jNode.rotation.y = (0.14 + speedNorm * 0.16) * w + flutter * 0.65 - recoilWhip;
        // Gentle droop down when slow, bouncy vertical flop wave while spinning!
        jNode.rotation.z = -droopFactor * 0.15 * w + Math.cos(t * 11 - j * 0.95) * (0.06 + 0.07 * w);
      }
    } else if (isSalmon) {
      // One huge frozen fish swung by the tail: clamp sits on the hub bracket, nose reaches past the hit radius.
      // Its girth grows with its length so the visual heft matches the heavy resistance.
      const sx = Math.max(1, (reach + 0.55 - SALMON_TAIL_X) / SALMON_LEN);
      const girth = Math.min(2.3, Math.max(1.45, sx * 0.8)) * (fever ? 1.05 + Math.sin(t * 14) * 0.04 : 1);
      const squash = 1 + hitWobble * 0.5;
      a.head.scale.set(sx * squash, girth / Math.sqrt(squash), girth / Math.sqrt(squash));
      // Lags behind the sweep and sags when slow; pivots about the tail clamp, not its middle.
      const lag = Math.min(0.32, (spinRpm / 110) * 0.22) + Math.sin(t * 9) * 0.03 - recoil * 0.4;
      const sag = Math.max(0, 1 - spinRpm / 70) * 0.12;
      a.head.rotation.set(0, lag, -sag);
      const d = SALMON_CLAMP_OFFSET * sx;
      a.head.position.set(SALMON_TAIL_X + d * Math.cos(lag) * Math.cos(sag), -d * Math.sin(sag), -d * Math.sin(lag));
    } else {
      a.head.position.set(reach, 0, a.isChain ? -dragLag : isHeavy ? -dragLag * 0.28 : 0);
      const feverScale = fever ? 1.07 + Math.sin(t * 16) * 0.05 : 1;
      // Cartoon volume-preserving smear along sweep tangent (+Z) + impact squish rebound!
      const sz = Math.max(0.62, 1 + rpmSmear + hitWobble);
      const inv = 1 / Math.sqrt(sz);
      a.head.scale.set(feverScale * inv, feverScale * inv, feverScale * sz);
      // Subtle flexible wrist/bristle whip-lag on breezy & slapping weapons!
      a.head.rotation.y = isFlex
        ? Math.min(0.42, (spinRpm / 110) * 0.28) + Math.sin(t * 14) * 0.05 - recoil * 0.55
        : 0;
    }

    if (a.links.length === 0) {
      // Noodle attaches straight to the hub collar bracket
    } else if (a.isChain) {
      const n = a.links.length;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const link = a.links[i]!;
        link.position.set(startX + span * u, Math.sin(u * Math.PI) * -0.14, -dragLag * u * u);
      }
    } else if (a.links.length === 1) {
      const l = a.links[0]!;
      l.scale.set(1, span, 1);
      l.position.set(startX + span * 0.5, 0, 0);
    } else if (a.links.length === 2) {
      for (const l of a.links) {
        l.scale.set(span, 1, 1);
        l.position.x = startX + span * 0.5;
      }
    } else {
      const beam = a.links[0]!;
      beam.scale.set(span, 1, 1);
      beam.position.set(startX + span * 0.5, 0, 0);
      for (let i = 1; i < a.links.length; i++) {
        const u = 0.25 + ((i - 1) / Math.max(1, a.links.length - 2)) * 0.5;
        a.links[i]!.position.set(startX + span * u, 0, 0);
      }
    }

    a.trail.scale.setScalar(reach);
    const trailMat = a.trail.material as THREE.MeshBasicMaterial;
    const speedGlow = Math.max(0, Math.min(1, (spinRpm - 32) / 70));
    trailMat.opacity = speedGlow * (fever ? 0.78 : 0.52);
    trailMat.color.set(fever ? '#ffe033' : accent);
  }
}

/** Build a high-craft Katamari 3D enemy mesh (with optional Golden Surge Halo & cel outlines)! */
export function buildEnemyMesh(
  kind: EnemyId,
  variant: number,
  mats: MatFactory,
  isGolden = false,
  side: 'player' | 'rival' = 'player',
): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'body';
  g.add(body);

  switch (kind) {
    case 'airplanes': {
      // Real folded 3D origami dart textured with lined school notebook paper!
      const tints = ['#ffffff', '#e6f7ff', '#fff0f5', '#fffce0'];
      const mesh = new THREE.Mesh(
        createOrigamiPlaneGeometry(),
        mats.toon(tints[variant % tints.length]!, { tex: 'notebookPaper', side: THREE.DoubleSide }),
      );
      body.add(mesh);
      break;
    }

    case 'ducks': {
      // Tug-of-war rival ducks are crimson with a black bandana and angry brows.
      const bodyColors = ['#ffe02e', '#ff85d5', '#52e5ff'];
      const isRivalDuck = side === 'rival';
      const duckMat = mats.toon(isRivalDuck ? '#e8384f' : bodyColors[variant % bodyColors.length]!);
      const torso = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 12), duckMat);
      torso.scale.set(0.95, 0.84, 1.24);
      torso.position.y = 0.44;
      body.add(torso);
      // Cute upturned duck tail + side wings!
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.38, 8), duckMat);
      tail.rotation.x = -0.8;
      tail.position.set(0, 0.62, -0.52);
      body.add(tail);
      for (const sx of [-0.42, 0.42]) {
        const wing = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), duckMat);
        wing.scale.set(0.45, 0.72, 1.35);
        wing.position.set(sx, 0.48, -0.02);
        body.add(wing);
      }
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), duckMat);
      head.position.set(0, 0.88, 0.22);
      body.add(head);
      const bill = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.18, 6, 8), mats.toon('#ff6b1a'));
      bill.rotation.x = Math.PI / 2;
      bill.scale.set(1.25, 1, 0.58);
      bill.position.set(0, 0.82, 0.56);
      body.add(bill);
      addEyes(body, mats, 0.94, 0.47, 0.13, 0.065, isRivalDuck);
      if (isRivalDuck) {
        const bandana = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.06, 6, 14), mats.toon('#1c1b29'));
        bandana.rotation.x = Math.PI / 2;
        bandana.position.set(0, 1.0, 0.2);
        body.add(bandana);
      }
      break;
    }

    case 'dust_bunnies': {
      // Genuinely dusty, fluffy, cobwebby lint clouds: warm ash/taupe dustFuzz core + airy translucent outer lint puffs,
      // delicate pale cobweb wisps, tiny trapped lint specks & floating mini dust-mote halo!
      const coreTints = ['#b8b0a6', '#a8a29c', '#c2bab0'];
      const wispTints = ['#dbd4ca', '#cfc9c0', '#e3ddd4'];
      const coreMat = mats.toon(coreTints[variant % coreTints.length]!, { tex: 'dustFuzz' });
      const wispMat = mats.toon(wispTints[variant % wispTints.length]!, {
        tex: 'dustFuzz',
        transparent: true,
        opacity: 0.64,
      });
      const moteMat = mats.toon('#e6e0d6', { transparent: true, opacity: 0.52 });
      const webMat = mats.toon('#d8d2c8', { transparent: true, opacity: 0.65 });

      const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 1), coreMat);
      core.scale.set(1.08, 0.86, 1.04);
      core.position.y = 0.46;
      body.add(core);

      // Billowy translucent outer lint puffs enveloping the core (skipping hard cel outlines for a truly fuzzy, dusty silhouette!)
      const lobes: Array<[number, number, number, number, boolean]> = [
        [0.36, 0.44, 0.16, 0.28, true],
        [-0.36, 0.46, 0.14, 0.29, true],
        [0.2, 0.68, -0.22, 0.26, true],
        [-0.22, 0.64, -0.22, 0.27, true],
        [0.04, 0.36, -0.38, 0.27, true],
        [0.32, 0.3, -0.22, 0.24, true],
        [-0.32, 0.32, -0.2, 0.25, true],
        [0.0, 0.78, 0.08, 0.26, true],
        [0.24, 0.62, 0.26, 0.23, true],
        [-0.24, 0.6, 0.26, 0.23, true],
        [0.0, 0.3, 0.32, 0.22, true],
      ];
      for (const [lx, ly, lz, lr, isWisp] of lobes) {
        const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(lr, 1), isWisp ? wispMat : coreMat);
        tuft.position.set(lx, ly, lz);
        tuft.rotation.set(lx * 4, ly * 3, lz * 5);
        body.add(tuft);
      }

      // Soft, floppy fuzzy bunny ears made of stacked translucent dust puffs!
      for (const sx of [-1, 1]) {
        for (let seg = 0; seg < 3; seg++) {
          const earPuff = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.16 - seg * 0.02, 1),
            seg > 0 ? wispMat : coreMat,
          );
          earPuff.scale.set(0.95, 1.25, 0.85);
          earPuff.position.set(sx * (0.2 + seg * 0.07), 0.86 + seg * 0.18, -0.05);
          earPuff.rotation.z = sx * -0.32;
          body.add(earPuff);
        }
      }

      // Delicate pale cobweb curl wisps around the outer lint (soft & wispy, never spiky!)
      for (let w = 0; w < 6; w++) {
        const a = (w * Math.PI * 2) / 6 + variant * 0.4;
        const curl = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.014, 5, 10, Math.PI * 1.1), webMat);
        curl.position.set(Math.cos(a) * 0.56, 0.48 + (w % 3) * 0.14, Math.sin(a) * 0.56);
        curl.rotation.set(w * 0.7, a, w * 0.5);
        body.add(curl);
      }

      // Tiny trapped lint specks (stray pink thread curl + tan crumb!)
      const thread = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 5, 10, Math.PI * 1.4), mats.toon('#e878a8'));
      thread.position.set(-0.28, 0.72, 0.34);
      thread.rotation.set(0.4, 0.6, 0.8);
      body.add(thread);
      const crumb = new THREE.Mesh(new THREE.TetrahedronGeometry(0.065, 0), mats.toon('#d9a86c'));
      crumb.position.set(0.32, 0.38, 0.36);
      body.add(crumb);

      // Floating wispy halo of mini dust motes hovering around the dust bunny!
      for (let m = 0; m < 6; m++) {
        const a = (m * Math.PI * 2) / 6 + 0.3;
        const mote = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11 + (m % 2) * 0.04, 1), moteMat);
        mote.position.set(Math.cos(a) * 0.74, 0.34 + (m % 3) * 0.24, Math.sin(a) * 0.74);
        body.add(mote);
      }

      addEyes(body, mats, 0.54, 0.47, 0.16, 0.09, true);
      break;
    }

    case 'balloon_animals': {
      // Glossy twisted-latex balloon dog with pinched knot joints & bright specular shine spots!
      const party = ['#ff3b6b', '#00d9ff', '#b4ff39', '#ff9900', '#c75bff'];
      const col = party[variant % party.length]!;
      const mat = mats.toon(col, { emissive: col, emissiveIntensity: 0.08 });
      const shineMat = mats.toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.4 });

      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.48, 8, 12), mat);
      torso.rotation.x = Math.PI / 2;
      torso.position.set(0, 0.52, 0);
      body.add(torso);
      const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.2, 6, 10), mat);
      neck.position.set(0, 0.72, 0.22);
      body.add(neck);
      const snout = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.28, 8, 12), mat);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 0.92, 0.3);
      body.add(snout);
      // Balloon nose tip knot!
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 8), mat);
      nose.rotation.x = -Math.PI / 2;
      nose.position.set(0, 0.92, 0.58);
      body.add(nose);
      // White glossy cartoon highlight on back & snout
      const gloss = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.28, 4, 6), shineMat);
      gloss.rotation.x = Math.PI / 2;
      gloss.position.set(0.08, 0.69, 0);
      body.add(gloss);

      for (const sx of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 6, 10), mat);
        ear.position.set(sx * 0.16, 1.26, 0.18);
        ear.rotation.z = sx * -0.18;
        body.add(ear);
      }
      for (const sx of [-0.16, 0.16]) {
        for (const sz of [-0.24, 0.24]) {
          const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.24, 6, 10), mat);
          leg.position.set(sx, 0.24, sz);
          body.add(leg);
        }
      }
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.16, 6, 8), mat);
      tail.rotation.x = -0.6;
      tail.position.set(0, 0.68, -0.46);
      body.add(tail);
      addEyes(body, mats, 0.96, 0.48, 0.095, 0.05, false);
      break;
    }

    case 'veggies': {
      // Vibrant, ultra-juicy sliceable fruits: Watermelon, Spiky Pineapple, Navel Orange, & Ripe Strawberry!
      const v = variant % 4;
      if (v === 0) {
        // Plump Striped Watermelon with curly green vine stem!
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.56, 18, 14), mats.toon('#ffffff', { tex: 'watermelon' }));
        b.scale.set(1.12, 0.96, 1.06);
        b.position.y = 0.56;
        body.add(b);
        const stem = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.04, 6, 10, Math.PI * 1.3), mats.toon('#28a745'));
        stem.position.set(0, 1.12, 0);
        body.add(stem);
        addEyes(body, mats, 0.62, 0.55, 0.18, 0.072, true);
      } else if (v === 1) {
        // Golden Diamond-Hatched Pineapple with lush spiky 7-frond green crown!
        const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.39, 0.38, 10, 16), mats.toon('#ffffff', { tex: 'pineappleSkin' }));
        b.position.y = 0.58;
        body.add(b);
        const leafMat = mats.toon('#24c958');
        for (let f = 0; f < 7; f++) {
          const a = (f * Math.PI * 2) / 7;
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.56, 5), leafMat);
          frond.position.set(Math.cos(a) * 0.14, 1.24, Math.sin(a) * 0.14);
          frond.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
          body.add(frond);
        }
        const centerFrond = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.64, 5), mats.toon('#3ae672'));
        centerFrond.position.y = 1.34;
        body.add(centerFrond);
        addEyes(body, mats, 0.68, 0.4, 0.15, 0.068, true);
      } else if (v === 2) {
        // Glossy Bright Navel Orange with twin green citrus leaves!
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.49, 16, 14), mats.toon('#ff841a'));
        b.position.y = 0.52;
        body.add(b);
        const calyx = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.14, 6), mats.toon('#1f8f4c'));
        calyx.position.y = 1.02;
        body.add(calyx);
        for (const sign of [-1, 1]) {
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), mats.toon('#2ee062'));
          leaf.scale.set(1.3, 0.35, 0.72);
          leaf.position.set(sign * 0.22, 1.06, 0);
          leaf.rotation.z = sign * 0.38;
          body.add(leaf);
        }
        addEyes(body, mats, 0.58, 0.47, 0.16, 0.068, true);
      } else {
        // Ripe Glossy Strawberry with golden seeds & 6-point green leafy calyx!
        const pts = [
          new THREE.Vector2(0.01, 0.04),
          new THREE.Vector2(0.24, 0.18),
          new THREE.Vector2(0.44, 0.52),
          new THREE.Vector2(0.48, 0.84),
          new THREE.Vector2(0.32, 1.04),
          new THREE.Vector2(0.0, 1.08),
        ];
        const b = new THREE.Mesh(new THREE.LatheGeometry(pts, 16), mats.toon('#ffffff', { tex: 'strawberrySkin' }));
        body.add(b);
        for (let f = 0; f < 6; f++) {
          const a = (f * Math.PI * 2) / 6;
          const sepal = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 5), mats.toon('#24cc55'));
          sepal.position.set(Math.cos(a) * 0.2, 1.06, Math.sin(a) * 0.2);
          sepal.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
          body.add(sepal);
        }
        addEyes(body, mats, 0.72, 0.44, 0.15, 0.065, true);
      }
      break;
    }

    case 'butts': {
      // Full cartoon jogger walking BACKWARDS (butt-first at -Z!) with exaggerated spankable rear & nervous over-shoulder glance!
      const skinTones = ['#ffd0b0', '#f5bc98', '#e6a57e'];
      const shirtCols = ['#2b9eff', '#2de2a6', '#ffd836'];
      const hairCols = ['#2c1d18', '#c94c24', '#ffd036'];
      const shortCols = ['#ff3b7d', '#5844ff', '#ff7b1a'];
      const skinMat = mats.toon(skinTones[variant % skinTones.length]!);
      const shirtMat = mats.toon(shirtCols[variant % shirtCols.length]!);
      const hairMat = mats.toon(hairCols[variant % hairCols.length]!);
      const shortsMat = mats.toon(shortCols[variant % shortCols.length]!);
      const shoeMat = mats.toon(variant % 2 === 0 ? '#ff3b5c' : '#1f2940');

      // Animated walking legs + sneakers
      for (const sx of [-0.2, 0.2]) {
        const legGrp = new THREE.Group();
        legGrp.name = sx < 0 ? 'legL' : 'legR';
        legGrp.position.set(sx, 0.62, 0.04);
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.36, 6, 10), skinMat);
        leg.position.y = -0.24;
        legGrp.add(leg);
        const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 10), mats.toon('#ffffff'));
        sock.position.y = -0.44;
        legGrp.add(sock);
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.32), shoeMat);
        shoe.position.set(0, -0.54, 0.06);
        legGrp.add(shoe);
        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mats.toon('#ffffff'));
        toe.scale.set(1, 0.7, 1);
        toe.position.set(0, -0.55, 0.22);
        legGrp.add(toe);
        body.add(legGrp);
      }

      // Exaggerated prominent cartoon rear sticking proudly out toward -Z (facing straight into the spanking hand!)
      const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.32, 14), shortsMat);
      pelvis.position.set(0, 0.74, 0.02);
      body.add(pelvis);
      for (const sx of [-0.23, 0.23]) {
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 14), shortsMat);
        cheek.name = sx < 0 ? 'cheekL' : 'cheekR';
        cheek.scale.set(0.95, 1.05, 1.18);
        cheek.position.set(sx, 0.72, -0.32);
        body.add(cheek);
      }

      // Bent-forward athletic torso (+Z lean accentuates the spankable silhouette!)
      const torso = new THREE.Group();
      torso.position.set(0, 0.9, 0.08);
      torso.rotation.x = 0.24;
      const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.34, 8, 12), shirtMat);
      chest.position.y = 0.28;
      torso.add(chest);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.285, 0.1, 14), mats.toon('#ffffff'));
      stripe.position.y = 0.32;
      torso.add(stripe);

      // Swinging jogger arms
      for (const sx of [-0.36, 0.36]) {
        const armGrp = new THREE.Group();
        armGrp.name = sx < 0 ? 'armL' : 'armR';
        armGrp.position.set(sx, 0.44, 0);
        const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.3, 6, 8), skinMat);
        upperArm.position.set(0, -0.16, 0.06);
        upperArm.rotation.x = -0.5;
        armGrp.add(upperArm);
        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 8), skinMat);
        hand.position.set(0, -0.3, 0.2);
        armGrp.add(hand);
        torso.add(armGrp);
      }

      // Expressive head turned nervously peeking over shoulder toward the rider!
      const head = new THREE.Group();
      head.position.set(0, 0.74, 0.04);
      head.rotation.y = Math.PI * 0.72; // peeking back at the incoming hand!
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), skinMat);
      head.add(skull);
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.295, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
        hairMat,
      );
      hair.position.y = 0.05;
      head.add(hair);
      const headband = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.042, 6, 16), mats.toon('#ff3b7d'));
      headband.rotation.x = Math.PI / 2;
      headband.position.y = 0.09;
      head.add(headband);
      addEyes(head, mats, 0.02, 0.26, 0.11, 0.055, false);
      torso.add(head);

      body.add(torso);
      break;
    }

    case 'clocks': {
      // Vintage alarm clock with painted analog clock-face CanvasTexture + gleaming chrome bells & hammer bar!
      const bodyColors = ['#ff2e44', '#ff9500', '#2b9eff'];
      const mat = mats.toon(bodyColors[variant % bodyColors.length]!);
      const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.36, 22), mat);
      caseMesh.rotation.x = Math.PI / 2;
      caseMesh.position.y = 0.62;
      body.add(caseMesh);
      const dial = new THREE.Mesh(new THREE.CircleGeometry(0.46, 22), mats.toon('#ffffff', { tex: 'clockFace' }));
      dial.position.set(0, 0.62, 0.19);
      body.add(dial);

      const brass = mats.toon('#ffd836');
      for (const sx of [-0.36, 0.36]) {
        const bell = new THREE.Mesh(
          new THREE.SphereGeometry(0.21, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
          brass,
        );
        bell.position.set(sx, 1.12, 0);
        bell.rotation.z = sx * -0.5;
        body.add(bell);
        const foot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), brass);
        foot.position.set(sx * 0.85, 0.12, 0);
        body.add(foot);
      }
      // Top hammer striker bar between bells
      const striker = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.32, 8), mats.toon('#dfe8f5'));
      striker.position.set(0, 1.24, 0);
      body.add(striker);
      const strikerHead = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), brass);
      strikerHead.position.set(0, 1.4, 0);
      body.add(strikerHead);
      addEyes(body, mats, 0.72, 0.22, 0.16, 0.065, true);
      break;
    }

    case 'boots': {
      // Detailed lace-up work boot: leather shaft, padded yellow collar, stitched sole, heel cleats, brass eyelets & mud clumps!
      const bootMat = mats.toon(variant % 2 === 0 ? '#7a4d2b' : '#5e3b22');
      const soleMat = mats.toon('#262228');
      const yellowMat = mats.toon('#ffd836');
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.31, 0.84, 14), bootMat);
      shaft.position.set(0, 0.62, -0.08);
      shaft.name = 'bootBody';
      body.add(shaft);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.068, 8, 16), yellowMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(0, 1.02, -0.08);
      body.add(cuff);
      // Rounded reinforced work-boot toe cap + chunky stitched yellow welt + lugged outsole & heel cleat!
      const toe = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.36, 8, 12), bootMat);
      toe.rotation.x = Math.PI / 2;
      toe.position.set(0, 0.3, 0.18);
      toe.name = 'bootToe';
      body.add(toe);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.14, 0.96), soleMat);
      sole.position.set(0, 0.09, 0.1);
      body.add(sole);
      const stitchWelt = new THREE.Mesh(new THREE.BoxGeometry(0.63, 0.05, 0.98), yellowMat);
      stitchWelt.position.set(0, 0.17, 0.1);
      body.add(stitchWelt);
      const heelCleat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.32), soleMat);
      heelCleat.position.set(0, 0.04, -0.2);
      body.add(heelCleat);
      // 3 rows of brass eyelets & crisscross yellow laces up the vamp!
      for (let i = 0; i < 3; i++) {
        const ly = 0.44 + i * 0.16;
        for (const sx of [-0.14, 0.14]) {
          const eyelet = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 6), yellowMat);
          eyelet.position.set(sx, ly, 0.22);
          body.add(eyelet);
        }
        const lace = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.045), yellowMat);
        lace.position.set(0, ly, 0.24);
        lace.rotation.z = i % 2 === 0 ? 0.18 : -0.18;
        body.add(lace);
      }
      // Sculpted mud splatters & chunky mud ring around sole (scales down cleanly when scrubbed!)
      const mudGroup = new THREE.Group();
      mudGroup.name = 'mudRing';
      const mudMat = mats.toon('#3d2514');
      const mudRingMesh = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.1, 6, 14), mudMat);
      mudRingMesh.rotation.x = Math.PI / 2;
      mudRingMesh.position.set(0, 0.14, 0.08);
      mudGroup.add(mudRingMesh);
      for (const [mx, my, mz, mr] of [
        [-0.28, 0.28, 0.22, 0.11],
        [0.26, 0.24, 0.32, 0.1],
        [0.05, 0.36, 0.42, 0.09],
        [-0.24, 0.46, 0.05, 0.08],
      ] as const) {
        const clump = new THREE.Mesh(new THREE.DodecahedronGeometry(mr, 0), mudMat);
        clump.position.set(mx, my, mz);
        mudGroup.add(clump);
      }
      body.add(mudGroup);
      addEyes(body, mats, 0.78, 0.26, 0.13, 0.065, true);
      break;
    }

    case 'pins': {
      // Smooth LatheGeometry authentic regulation bowling pin curve!
      const pts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.22, 0.0),
        new THREE.Vector2(0.36, 0.36),
        new THREE.Vector2(0.38, 0.56),
        new THREE.Vector2(0.24, 0.82),
        new THREE.Vector2(0.15, 1.0),
        new THREE.Vector2(0.22, 1.18),
        new THREE.Vector2(0.23, 1.3),
        new THREE.Vector2(0.14, 1.44),
        new THREE.Vector2(0.0, 1.48),
      ];
      const pinMesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 18), mats.toon('#f7f9ff'));
      body.add(pinMesh);
      const red = mats.toon('#ff2442');
      for (const y of [0.93, 1.04]) {
        const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.032, 8, 16), red);
        stripe.rotation.x = Math.PI / 2;
        stripe.position.y = y;
        body.add(stripe);
      }
      addEyes(body, mats, 1.27, 0.22, 0.085, 0.048, true);
      break;
    }

    case 'piggy_banks': {
      // Porcelain pink piggy bank with pointed ears, twin-nostril snout, curly tail & riveted steel pot-helm!
      const pink = mats.toon(variant % 2 === 0 ? '#ff82b8' : '#ffa2c9');
      const torso = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 14), pink);
      torso.scale.set(0.96, 0.88, 1.28);
      torso.position.y = 0.58;
      body.add(torso);
      const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.24, 14), mats.toon('#ff5999'));
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 0.56, 0.76);
      body.add(snout);
      for (const sx of [-0.07, 0.07]) {
        const nos = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 6), mats.toon('#6e193d'));
        nos.position.set(sx, 0.57, 0.88);
        body.add(nos);
        // Pointed pig ears!
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 4), pink);
        ear.position.set(sx * 4.5, 0.98, 0.34);
        ear.rotation.z = sx * -3.5;
        body.add(ear);
      }
      // Curly tail!
      const tail = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.038, 6, 12, Math.PI * 1.6), mats.toon('#ff5999'));
      tail.position.set(0, 0.66, -0.76);
      body.add(tail);
      // Gleaming gold coin slot
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.34), mats.toon('#221826'));
      slot.position.set(0, 1.1, -0.06);
      body.add(slot);
      // Riveted medieval steel pot-helm!
      const helm = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        mats.toon('#b9c9de'),
      );
      helm.position.set(0, 0.88, 0.24);
      body.add(helm);
      const helmRim = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 8, 16), mats.toon('#ffd836'));
      helmRim.rotation.x = Math.PI / 2;
      helmRim.position.set(0, 0.88, 0.24);
      body.add(helmRim);
      for (const sx of [-0.27, 0.27]) {
        for (const sz of [-0.28, 0.28]) {
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.28, 10), pink);
          foot.position.set(sx, 0.14, sz);
          body.add(foot);
        }
      }
      addEyes(body, mats, 0.74, 0.58, 0.19, 0.08, true);
      break;
    }

    case 'vending': {
      // Detailed retro soda vending machine with illustrated soda-can window CanvasTexture!
      const bodyColors = ['#e8243c', '#2684ff', '#00b884'];
      const sideMat = mats.toon(bodyColors[variant % bodyColors.length]!);
      const frontMat = mats.toon('#ffffff', { tex: 'vendingFront' });
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.04, 1.5, 0.8), [
        sideMat, sideMat, sideMat, sideMat, frontMat, sideMat,
      ]);
      box.position.y = 0.88;
      body.add(box);
      for (const sx of [-0.28, 0.28]) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.42), mats.toon('#232634'));
        foot.position.set(sx, 0.1, 0.08);
        body.add(foot);
      }
      addEyes(body, mats, 1.48, 0.42, 0.22, 0.085, true);
      break;
    }

    case 'duckzilla': {
      const duckMat = mats.toon('#ffe02e', { emissive: '#ffaa00', emissiveIntensity: 0.1 });
      const torso = new THREE.Mesh(new THREE.SphereGeometry(1.18, 18, 16), duckMat);
      torso.scale.set(1.0, 0.88, 1.25);
      torso.position.y = 1.08;
      body.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.78, 18, 16), duckMat);
      head.position.set(0, 2.2, 0.56);
      body.add(head);
      const bill = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.44, 8, 10), mats.toon('#ff5900'));
      bill.rotation.x = Math.PI / 2;
      bill.scale.set(1.25, 1, 0.56);
      bill.position.set(0, 2.08, 1.42);
      body.add(bill);
      addEyes(body, mats, 2.3, 1.18, 0.32, 0.13, true);

      const shades = new THREE.Group();
      shades.name = 'armor3';
      const lensMat = mats.toon('#11131c', { emissive: '#ff2bd6', emissiveIntensity: 0.28 });
      for (const sx of [-0.34, 0.34]) {
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.28, 0.14), lensMat);
        lens.position.set(sx, 2.3, 1.32);
        shades.add(lens);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.12), lensMat);
      bridge.position.set(0, 2.32, 1.32);
      shades.add(bridge);
      body.add(shades);

      const floatie = new THREE.Mesh(
        new THREE.TorusGeometry(1.28, 0.34, 12, 24),
        mats.toon('#ff3b8d', { emissive: '#ff1a6b', emissiveIntensity: 0.18 }),
      );
      floatie.name = 'armor2';
      floatie.rotation.x = Math.PI / 2;
      floatie.position.y = 0.98;
      body.add(floatie);

      const crown = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.38, 0.44, 7),
        mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.4 }),
      );
      crown.position.set(0, 3.04, 0.52);
      body.add(crown);
      break;
    }

    case 'clutter_king': {
      // Towering Junk-Mech Emperor! Chunky steel legs, vending-machine chest, piggy-bank pauldrons,
      // articulated broom & vacuum arms, glowing red LED visor helmet, and glowing Traffic-Cone Emperor Crown!
      const steelMat = mats.toon('#3d465e');
      const chromeMat = mats.toon('#dce8f7', { gloss: 0.8 });
      const vendSide = mats.toon('#e8243c');
      const vendFront = mats.toon('#ffffff', { tex: 'vendingFront' });
      // Twin stomping robot boots
      for (const sx of [-0.52, 0.52]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.75, 10), steelMat);
        leg.position.set(sx, 0.42, 0);
        body.add(leg);
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.24, 0.85), mats.toon('#ffd836'));
        foot.position.set(sx, 0.12, 0.12);
        body.add(foot);
      }
      // Retro Pop-Soda Vending Machine Chest Core (front textured with keepCustomMat!)
      const chest = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.75, 1.24), [
        vendSide, vendSide, vendSide, vendSide, vendFront, vendSide,
      ]);
      chest.position.y = 1.6;
      chest.userData.keepCustomMat = true;
      body.add(chest);

      // Armor Stage 2: Giant Porcelain Piggy-Bank Belly Bumper + Twin Piggy-Bank Shoulder Pauldrons!
      const armor2 = new THREE.Group();
      armor2.name = 'armor2';
      const pinkMat = mats.toon('#ff82b8');
      const snoutMat = mats.toon('#ff4f95');
      for (const sx of [-1.25, 1.25]) {
        const pauldron = new THREE.Group();
        pauldron.position.set(sx, 2.35, 0.06);
        const pDome = new THREE.Mesh(new THREE.SphereGeometry(0.52, 12, 10), pinkMat);
        pauldron.add(pDome);
        const pSnout = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.2, 10), snoutMat);
        pSnout.rotation.x = Math.PI / 2;
        pSnout.position.set(0, 0, 0.48);
        pauldron.add(pSnout);
        for (const ex of [-0.22, 0.22]) {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.24, 4), pinkMat);
          ear.position.set(ex, 0.42, 0.12);
          pauldron.add(ear);
        }
        armor2.add(pauldron);
      }
      const bellyBumper = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.22, 8, 20), mats.toon('#ffd836'));
      bellyBumper.rotation.x = Math.PI / 2;
      bellyBumper.position.y = 0.96;
      armor2.add(bellyBumper);
      body.add(armor2);

      // Left Weapon Arm: Giant Sweeping Push-Broom Arm!
      const armL = new THREE.Group();
      armL.position.set(-1.35, 1.85, 0.18);
      armL.rotation.z = 0.35;
      const broomStick = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.75, 8), mats.toon('#d49348'));
      broomStick.position.set(-0.25, -0.55, 0.35);
      broomStick.rotation.x = 0.55;
      armL.add(broomStick);
      const broomHead = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 0.36), mats.toon('#ffd836'));
      broomHead.position.set(-0.25, -1.25, 0.85);
      armL.add(broomHead);
      body.add(armL);

      // Right Weapon Arm: Industrial Vacuum Hose & Suction Nozzle!
      const armR = new THREE.Group();
      armR.position.set(1.35, 1.85, 0.18);
      armR.rotation.z = -0.35;
      const vacPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.45, 10), chromeMat);
      vacPipe.position.set(0.25, -0.45, 0.32);
      vacPipe.rotation.x = 0.65;
      armR.add(vacPipe);
      const vacNozzle = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.56, 10), mats.toon('#2684ff'));
      vacNozzle.rotation.x = Math.PI * 0.65;
      vacNozzle.position.set(0.25, -1.05, 0.88);
      armR.add(vacNozzle);
      body.add(armR);

      // Mecha Alarm-Clock Head + Glowing Red LED Cyclops Visor!
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.88, 18), mats.toon('#2684ff'));
      head.position.y = 2.95;
      body.add(head);
      const visorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.36, 0.42), mats.toon('#161824'));
      visorFrame.position.set(0, 2.98, 0.62);
      body.add(visorFrame);
      const ledVisor = new THREE.Mesh(
        new THREE.BoxGeometry(1.06, 0.2, 0.14),
        mats.toon('#ff2442', { emissive: '#ff0026', emissiveIntensity: 0.9 }),
      );
      ledVisor.position.set(0, 2.98, 0.8);
      body.add(ledVisor);

      // Armor Stage 3: Glowing Reflective Traffic-Cone Emperor Crown!
      const coneCrown = new THREE.Group();
      coneCrown.name = 'armor3';
      coneCrown.position.y = 3.45;
      const coneBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 1.18), mats.toon('#ff7b1a'));
      coneCrown.add(coneBase);
      const coneTip = new THREE.Mesh(
        new THREE.ConeGeometry(0.56, 1.12, 14),
        mats.toon('#ff7b1a', { emissive: '#ff5500', emissiveIntensity: 0.28 }),
      );
      coneTip.position.y = 0.62;
      coneCrown.add(coneTip);
      const stripe1 = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 6, 14), mats.toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.4 }));
      stripe1.rotation.x = Math.PI / 2;
      stripe1.position.y = 0.56;
      coneCrown.add(stripe1);
      body.add(coneCrown);
      break;
    }
    case 'logs': {
      // Chunky Katamari timber log with rough bark, wood-ring ends, and cute green pine branch tuft!
      const barkMat = mats.toon('#ffffff', { tex: 'logBark' });
      const ringMat = mats.toon('#ffffff', { tex: 'woodRing' });
      const log = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.62, 2.08, 16),
        [barkMat, ringMat, ringMat],
      );
      log.rotation.x = Math.PI / 2; // length runs across the conveyor belt (along Z), ready to be sawed!
      log.position.y = 0.58;
      body.add(log);
      // Natural stubby cut branch + lush sculpted 3-puff cartoon pine bough!
      const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.52, 7), mats.toon('#6e3f1d'));
      twig.position.set(0.08, 1.18, 0.34);
      twig.rotation.z = -0.38;
      twig.rotation.x = 0.22;
      body.add(twig);
      const knot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.24, 7), [barkMat, ringMat, barkMat]);
      knot.position.set(-0.22, 0.96, -0.45);
      knot.rotation.z = 0.72;
      body.add(knot);
      const boughMat = mats.toon('#28b84c');
      const boughHi = mats.toon('#44d966');
      for (const [bx, by, bz, br] of [[0.18, 1.48, 0.38, 0.32], [0.42, 1.42, 0.26, 0.24], [0.02, 1.56, 0.56, 0.23]] as const) {
        const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 1), br > 0.25 ? boughMat : boughHi);
        puff.scale.set(1.2, 0.85, 1.1);
        puff.position.set(bx, by, bz);
        body.add(puff);
      }
      break;
    }

    case 'paperwork': {
      // Towering teetering stack of stamped corporate memos wrapped in red tape with colorful sticky-note tabs & binder clip!
      const paperCols = ['#ffffff', '#fff9db', '#edf5ff'];
      const memoMat = mats.toon('#ffffff', { tex: 'officeMemo' });
      for (let i = 0; i < 4; i++) {
        const sideMat = mats.toon(paperCols[(variant + i) % paperCols.length]!, { tex: 'notebookPaper' });
        const ream = new THREE.Mesh(
          new THREE.BoxGeometry(1.18, 0.32, 1.48),
          i === 3 ? [sideMat, sideMat, memoMat, sideMat, sideMat, sideMat] : sideMat,
        );
        ream.position.set((i % 2 === 0 ? -0.04 : 0.04), 0.17 + i * 0.33, 0);
        ream.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.11;
        body.add(ream);
      }
      // Red tape ribbon + gleaming brass binder clip on top!
      const tape = new THREE.Mesh(new THREE.BoxGeometry(1.26, 1.38, 0.22), mats.toon('#ff2442'));
      tape.position.set(0, 0.7, 0);
      body.add(tape);
      const clip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.42), mats.toon('#252d42'));
      clip.position.set(0.45, 1.42, 0.35);
      body.add(clip);
      // Colorful neon sticky-note flags poking out the sides of the paperwork!
      const tabCols = ['#ffef3d', '#ff4da6', '#38e8ff', '#7dff4d'];
      for (let t = 0; t < 4; t++) {
        const tab = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.28), mats.toon(tabCols[(variant + t) % 4]!));
        tab.position.set(t % 2 === 0 ? -0.66 : 0.66, 0.34 + t * 0.3, -0.35 + t * 0.24);
        body.add(tab);
      }
      // Loose top memo sheet lifting & fluttering off the stack as it rides the belt!
      const topSheet = new THREE.Mesh(
        new THREE.PlaneGeometry(1.12, 1.36),
        mats.toon('#ffffff', { tex: 'officeMemo', side: THREE.DoubleSide }),
      );
      topSheet.name = 'topSheet';
      topSheet.rotation.x = -Math.PI / 2;
      topSheet.position.set(0.06, 1.44, 0);
      body.add(topSheet);
      break;
    }

    case 'cheese': {
      // Sculpted triangular cartoon Swiss Cheese wedge with recessed golden cheese holes!
      const wedge = new THREE.Shape();
      wedge.moveTo(-0.78, -0.72);
      wedge.lineTo(0.88, 0);
      wedge.lineTo(-0.78, 0.72);
      wedge.closePath();
      const geo = new THREE.ExtrudeGeometry(wedge, {
        depth: 0.96,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.06,
        bevelThickness: 0.06,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0.06, 0);
      const cheeseMesh = new THREE.Mesh(geo, mats.toon('#ffd836'));
      body.add(cheeseMesh);
      const holeMat = mats.toon('#cc8b00');
      for (const [hx, hy, hz, r] of [
        [-0.3, 1.06, -0.2, 0.16],
        [0.12, 1.06, 0.08, 0.13],
        [-0.42, 0.56, 0.42, 0.15],
        [-0.1, 0.44, -0.42, 0.14],
      ] as const) {
        const hole = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 8), holeMat);
        hole.position.set(hx, hy, hz);
        body.add(hole);
      }
      break;
    }

    case 'piranhas': {
      // High-craft fierce tropical Cartoon Piranha swimming & leaping face-first into +Z (rotY=PI/2 -> +X)!
      const bodyColors = ['#ff2e55', '#10c2b5', '#9c3dff'];
      const finColors = ['#ff9e1b', '#ffef3d', '#ff5cc8'];
      const bellyColors = ['#ffe566', '#fff5b8', '#ffaad9'];
      const pMat = mats.toon(bodyColors[variant % bodyColors.length]!);
      const fMat = mats.toon(finColors[variant % finColors.length]!);
      const bMat = mats.toon(bellyColors[variant % bellyColors.length]!);

      // Sculpted sleek fish torso + golden belly keel
      const torso = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 14), pMat);
      torso.scale.set(0.62, 0.95, 1.32);
      torso.position.y = 0.58;
      body.add(torso);
      const belly = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 10), bMat);
      belly.scale.set(0.58, 0.48, 1.12);
      belly.position.set(0, 0.28, 0.12);
      body.add(belly);

      // 3-spike jagged mohawk dorsal fin!
      for (let d = 0; d < 3; d++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.14 - d * 0.02, 0.48 - d * 0.08, 5), fMat);
        spike.position.set(0, 1.08 - d * 0.08, 0.12 - d * 0.26);
        spike.rotation.x = -0.42 - d * 0.12;
        body.add(spike);
      }
      // Sculpted forked V-tail fin (upper & lower lobes!)
      for (const sy of [-1, 1]) {
        const lobe = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.58, 5), fMat);
        lobe.scale.set(0.28, 1, 1);
        lobe.position.set(0, 0.58 + sy * 0.22, -0.92);
        lobe.rotation.x = sy > 0 ? -Math.PI * 0.34 : -Math.PI * 0.66;
        body.add(lobe);
      }
      // Flapping side pectoral fins!
      for (const sx of [-1, 1]) {
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 5), fMat);
        fin.scale.set(0.35, 1, 0.85);
        fin.position.set(sx * 0.38, 0.44, 0.04);
        fin.rotation.z = sx * -0.95;
        fin.rotation.x = -0.35;
        body.add(fin);
      }

      // Sculpted curved chompy underbite jaw + dark mouth cavity + sharp staggered fangs!
      const mouthGap = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), mats.toon('#470b1e'));
      mouthGap.scale.set(0.9, 0.65, 0.85);
      mouthGap.position.set(0, 0.48, 0.56);
      body.add(mouthGap);
      const jaw = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.28, 6, 10), bMat);
      jaw.rotation.z = Math.PI / 2;
      jaw.position.set(0, 0.34, 0.66);
      body.add(jaw);
      const toothMat = mats.toon('#ffffff');
      for (const [tx, ty, tz] of [
        [-0.2, 0.5, 0.72],
        [-0.08, 0.52, 0.78],
        [0.08, 0.52, 0.78],
        [0.2, 0.5, 0.72],
      ] as const) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 5), toothMat);
        tooth.position.set(tx, ty, tz);
        body.add(tooth);
      }

      // Furious bulging cartoon eyes with glossy white specular catchlights & thick V-brows!
      for (const sx of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.toon('#fff9d6'));
        eye.position.set(sx * 0.25, 0.75, 0.36);
        body.add(eye);
        const pup = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), mats.toon('#12121b'));
        pup.position.set(sx * 0.33, 0.75, 0.43);
        body.add(pup);
        const glint = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), mats.toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.7 }));
        glint.position.set(sx * 0.37, 0.8, 0.48);
        body.add(glint);
        const brow = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.32), mats.toon('#12121b'));
        brow.position.set(sx * 0.3, 0.91, 0.39);
        brow.rotation.x = 0.42;
        body.add(brow);
      }
      break;
    }

    case 'sea_catch': {
      // 16 rich, detailed Harbor Winch catches: 6 ocean classics, 8 Spin-Fu crossovers/treasures, & 2 rare legendaries!
      const v = variant % 16;
      switch (v) {
        case 0: {
          // 0: Colossal Rubber Fishing Boot with lugged sole, yellow cuff, laces & clinging orange starfish!
          const bootMat = mats.toon('#258246');
          const darkRubber = mats.toon('#1b2230');
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.5, 1.5, 16), bootMat);
          shaft.position.set(0, 0.96, -0.18);
          body.add(shaft);
          const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.13, 10, 18), mats.toon('#ffd836'));
          cuff.rotation.x = Math.PI / 2;
          cuff.position.set(0, 1.72, -0.18);
          body.add(cuff);
          const ankle = new THREE.Mesh(new THREE.SphereGeometry(0.52, 14, 12), bootMat);
          ankle.position.set(0, 0.52, -0.12);
          body.add(ankle);
          const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.46, 0.72, 8, 14), bootMat);
          foot.rotation.x = Math.PI / 2;
          foot.position.set(0, 0.44, 0.38);
          body.add(foot);
          const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 10), mats.toon('#ffd836'));
          toeCap.scale.set(1.02, 0.72, 0.85);
          toeCap.position.set(0, 0.38, 0.72);
          body.add(toeCap);
          const sole = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.22, 1.76), darkRubber);
          sole.position.set(0, 0.11, 0.22);
          body.add(sole);
          const star = new THREE.Group();
          star.position.set(0.54, 1.05, 0.08);
          star.rotation.y = Math.PI / 2;
          const starMat = mats.toon('#ff6b2b');
          for (let arm = 0; arm < 5; arm++) {
            const a = (arm * Math.PI * 2) / 5;
            const leg = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 5), starMat);
            leg.position.set(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0);
            leg.rotation.z = a - Math.PI / 2;
            star.add(leg);
          }
          body.add(star);
          break;
        }
        case 1: {
          // 1: Trophy Metallic Bluefin Tuna with silver belly, golden dorsal finlets & crescent tail!
          const backMat = mats.toon('#18489c');
          const bellyMat = mats.toon('#d9eeff');
          const finMat = mats.toon('#ffd836');
          const torso = new THREE.Mesh(new THREE.SphereGeometry(0.68, 18, 14), backMat);
          torso.scale.set(0.75, 0.92, 1.65);
          torso.position.set(0, 0.88, 0.05);
          body.add(torso);
          const belly = new THREE.Mesh(new THREE.SphereGeometry(0.6, 14, 12), bellyMat);
          belly.scale.set(0.72, 0.56, 1.48);
          belly.position.set(0, 0.62, 0.08);
          body.add(belly);
          // Tall swept dorsal fin + 4 golden tuna finlets along tail!
          const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.75, 5), backMat);
          dorsal.scale.set(0.32, 1, 1.1);
          dorsal.position.set(0, 1.66, 0.08);
          dorsal.rotation.x = -0.45;
          body.add(dorsal);
          for (let f = 0; f < 4; f++) {
            const finlet = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 4), finMat);
            finlet.position.set(0, 1.32 - f * 0.08, -0.48 - f * 0.2);
            body.add(finlet);
          }
          for (const sy of [-1, 1]) {
            const lobe = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.84, 5), backMat);
            lobe.scale.set(0.25, 1, 1);
            lobe.position.set(0, 0.88 + sy * 0.34, -1.28);
            lobe.rotation.x = sy > 0 ? -0.95 : -2.18;
            body.add(lobe);
          }
          for (const sx of [-1, 1]) {
            const pec = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.65, 5), finMat);
            pec.scale.set(0.28, 1, 0.8);
            pec.position.set(sx * 0.52, 0.72, 0.28);
            pec.rotation.z = sx * -1.05;
            body.add(pec);
          }
          addEyes(body, mats, 0.98, 0.74, 0.36, 0.14, false);
          break;
        }
        case 2: {
          // 2: Grumpy Giant Crimson King Crab with oversized raised snapping claws & jointed legs!
          const crabMat = mats.toon('#ff2f3d');
          const clawTip = mats.toon('#ffe066');
          const shell = new THREE.Mesh(new THREE.SphereGeometry(0.86, 16, 12), crabMat);
          shell.scale.set(1.25, 0.64, 0.95);
          shell.position.set(0, 0.72, 0);
          body.add(shell);
          // 6 jointed sideways crab legs
          for (const sx of [-1, 1]) {
            for (let l = -1; l <= 1; l++) {
              const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.68, 5, 8), crabMat);
              leg.position.set(sx * 1.05, 0.38, l * 0.34);
              leg.rotation.z = sx * 0.82;
              body.add(leg);
            }
            // Giant raised snapping pincer claws!
            const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.55, 6, 8), crabMat);
            arm.position.set(sx * 0.78, 1.08, 0.45);
            arm.rotation.set(0.45, 0, sx * -0.45);
            body.add(arm);
            const pincer = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), crabMat);
            pincer.scale.set(0.82, 1.15, 0.75);
            pincer.position.set(sx * 0.86, 1.54, 0.62);
            body.add(pincer);
            const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 6), clawTip);
            jaw.position.set(sx * 0.66, 1.66, 0.72);
            jaw.rotation.z = sx * 0.55;
            body.add(jaw);
            // Eye stalks!
            const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.38, 8), crabMat);
            stalk.position.set(sx * 0.28, 1.32, 0.52);
            body.add(stalk);
          }
          addEyes(body, mats, 1.52, 0.56, 0.28, 0.13, true);
          break;
        }
        case 3: {
          // 3: Heavy Forged-Iron Ship Anchor with wooden cross-stock, swept flukes & brass chain ring!
          const ironMat = mats.toon('#3c485e');
          const woodStock = mats.toon('#8c4f24');
          const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.75, 10), ironMat);
          shank.position.y = 1.05;
          body.add(shank);
          const stock = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.24, 0.26), woodStock);
          stock.position.y = 1.62;
          body.add(stock);
          const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.085, 8, 16), mats.toon('#ffd026'));
          shackle.position.y = 2.08;
          body.add(shackle);
          const crown = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.16, 8, 18, Math.PI), ironMat);
          crown.rotation.z = Math.PI;
          crown.position.y = 0.92;
          body.add(crown);
          for (const sx of [-1, 1]) {
            const fluke = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.56, 4), ironMat);
            fluke.position.set(sx * 0.86, 1.02, 0);
            fluke.rotation.z = sx * 0.35;
            body.add(fluke);
          }
          break;
        }
        case 4: {
          // 4: Sunken Chrome Shopping Cart with red push-bar, wire grid basket, 4 wheels & draped kelp!
          const chrome = mats.toon('#dce8f7', { gloss: 0.8 });
          const redGrip = mats.toon('#ff2442');
          const basket = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.78, 1.02), mats.toon('#9cb4cf', { transparent: true, opacity: 0.55 }));
          basket.position.set(0, 1.06, 0);
          body.add(basket);
          // Crisp wireframe rails along top & bottom of basket
          for (const sy of [0.68, 1.06, 1.44]) {
            const railF = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.07, 0.07), chrome);
            railF.position.set(0, sy, 0.52);
            body.add(railF);
            const railB = railF.clone();
            railB.position.z = -0.52;
            body.add(railB);
          }
          const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.12, 8), redGrip);
          handle.rotation.x = Math.PI / 2;
          handle.position.set(-0.84, 1.62, 0);
          body.add(handle);
          for (const sz of [-0.46, 0.46]) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.38, 8), chrome);
            post.position.set(-0.74, 0.94, sz);
            post.rotation.z = 0.14;
            body.add(post);
            const frontLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.65, 8), chrome);
            frontLeg.position.set(0.58, 0.46, sz);
            body.add(frontLeg);
          }
          for (const [wx, wz] of [[-0.64, -0.46], [-0.64, 0.46], [0.58, -0.46], [0.58, 0.46]] as const) {
            const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 10), mats.toon('#1f2636'));
            wh.rotation.x = Math.PI / 2;
            wh.position.set(wx, 0.16, wz);
            body.add(wh);
          }
          const kelp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.36), mats.toon('#2eb85c'));
          kelp.position.set(0.2, 1.5, 0.15);
          kelp.rotation.z = -0.25;
          body.add(kelp);
          break;
        }
        case 5: {
          // 5: Chunky Treaded Barnacle Tire encrusted with bright coral starfish & cream barnacles!
          const rubber = mats.toon('#232938');
          const tire = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.32, 12, 22), rubber);
          tire.position.y = 0.98;
          body.add(tire);
          for (let tIdx = 0; tIdx < 10; tIdx++) {
            const a = (tIdx * Math.PI * 2) / 10;
            const lug = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.48), mats.toon('#141821'));
            lug.position.set(Math.cos(a) * 1.06, 0.98 + Math.sin(a) * 1.06, 0);
            lug.rotation.z = a;
            body.add(lug);
          }
          for (const [bx, by, bz] of [[-0.55, 1.42, 0.3], [0.65, 0.72, 0.28], [0.22, 1.66, 0.24]] as const) {
            const barnacle = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 6), mats.toon('#f0e8d5'));
            barnacle.position.set(bx, by, bz);
            barnacle.rotation.x = Math.PI / 2;
            body.add(barnacle);
          }
          const pinkStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), mats.toon('#ff4da6'));
          pinkStar.scale.set(1.2, 1.2, 0.4);
          pinkStar.position.set(-0.56, 0.72, 0.32);
          body.add(pinkStar);
          break;
        }
        case 6: {
          // 6: UNMISTAKABLE FRONT-FACING PIRATE TREASURE CHEST!
          // Front face (+Z) displays brass padlock, riveted bands, glowing gold coin mound, gems & spilling pearls!
          const woodMat = mats.toon('#8c4619');
          const darkWood = mats.toon('#5e2d0e');
          const goldMat = mats.toon('#ffd836', { emissive: '#ff9900', emissiveIntensity: 0.3 });
          const ironMat = mats.toon('#2d3548');
          // Base box (wider in X, facing +Z!)
          const chest = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.95, 1.38), woodMat);
          chest.position.y = 0.52;
          body.add(chest);
          // Heavy riveted brass/iron vertical bands wrapping front, bottom, & sides
          for (const sx of [-0.74, 0.74]) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.02, 1.46), goldMat);
            band.position.set(sx, 0.52, 0);
            body.add(band);
          }
          const baseRim = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.14, 1.46), ironMat);
          baseRim.position.y = 0.1;
          body.add(baseRim);
          // Oversized gleaming golden keyhole lockplate facing straight at the camera (+Z)!
          const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.16), goldMat);
          lockPlate.position.set(0, 0.72, 0.72);
          body.add(lockPlate);
          const keyhole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 10), ironMat);
          keyhole.rotation.x = Math.PI / 2;
          keyhole.position.set(0, 0.74, 0.75);
          body.add(keyhole);
          // Radiant overflowing mountain of gold coins + giant ruby, emerald, & sapphire jewels!
          const coinHeap = new THREE.Mesh(
            new THREE.SphereGeometry(0.86, 14, 12),
            mats.toon('#ffe033', { emissive: '#ffaa00', emissiveIntensity: 0.55 }),
          );
          coinHeap.scale.set(1.12, 0.58, 0.76);
          coinHeap.position.set(0, 1.04, 0.06);
          body.add(coinHeap);
          for (const [gx, gy, gz, gc] of [
            [-0.42, 1.36, 0.22, '#ff1f4b'],
            [0.38, 1.42, 0.18, '#29f07a'],
            [0.02, 1.46, 0.28, '#38e8ff'],
            [-0.18, 1.24, 0.52, '#ff1f4b'],
          ] as const) {
            const gem = new THREE.Mesh(
              new THREE.OctahedronGeometry(0.22, 0),
              mats.toon(gc, { emissive: gc, emissiveIntensity: 0.6 }),
            );
            gem.position.set(gx, gy, gz);
            body.add(gem);
          }
          // Spilling white pearl necklace draped over the front lip!
          for (let p = 0; p < 5; p++) {
            const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 8), mats.toon('#fff9f0'));
            pearl.position.set(0.32 + p * 0.11, 1.02 - p * 0.12, 0.74);
            body.add(pearl);
          }
          // Classic arched domed pirate chest lid hinged at BACK (-Z) tilted wide open toward camera!
          const lidPivot = new THREE.Group();
          lidPivot.position.set(0, 0.98, -0.68);
          lidPivot.rotation.x = -0.68;
          const lidMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.68, 0.68, 2.05, 14, 1, false, 0, Math.PI),
            darkWood,
          );
          lidMesh.rotation.z = Math.PI / 2;
          lidMesh.position.set(0, 0, 0.68);
          lidPivot.add(lidMesh);
          for (const sx of [-0.74, 0.74]) {
            const lBand = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.09, 6, 14, Math.PI), goldMat);
            lBand.rotation.y = Math.PI / 2;
            lBand.position.set(sx, 0, 0.68);
            lidPivot.add(lBand);
          }
          body.add(lidPivot);
          break;
        }
        case 7: {
          // 7: Glossy S-Curved Grand Piano with golden harp, propped lid, crimson felt & crisp keyboard!
          const pianoMat = mats.toon('#1d2233');
          const harpMat = mats.toon('#ffd026', { emissive: '#ff9900', emissiveIntensity: 0.25 });
          const pShape = new THREE.Shape();
          pShape.moveTo(-0.85, -1.0);
          pShape.lineTo(0.85, -1.0);
          pShape.lineTo(0.85, 0.1);
          pShape.bezierCurveTo(0.85, 0.65, 0.25, 0.55, 0.2, 1.0);
          pShape.bezierCurveTo(0.15, 1.38, -0.85, 1.35, -0.85, 0.85);
          pShape.closePath();
          const bodyGeo = new THREE.ExtrudeGeometry(pShape, {
            depth: 0.58,
            bevelEnabled: true,
            bevelSegments: 2,
            bevelSize: 0.04,
            bevelThickness: 0.04,
          });
          bodyGeo.rotateX(-Math.PI / 2);
          const pianoCase = new THREE.Mesh(bodyGeo, pianoMat);
          pianoCase.position.set(0, 0.62, 0);
          body.add(pianoCase);
          const harp = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 1.45), harpMat);
          harp.position.set(-0.08, 1.24, -0.05);
          body.add(harp);
          const lidGeo = new THREE.ExtrudeGeometry(pShape, { depth: 0.09, bevelEnabled: false });
          lidGeo.rotateX(-Math.PI / 2);
          const lidPivot = new THREE.Group();
          lidPivot.position.set(-0.82, 1.26, 0);
          lidPivot.rotation.z = 0.54;
          const lidMesh = new THREE.Mesh(lidGeo, pianoMat);
          lidMesh.position.set(0.82, 0, 0);
          lidPivot.add(lidMesh);
          body.add(lidPivot);
          const propStick = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.88, 6), harpMat);
          propStick.position.set(0.42, 1.62, 0.15);
          propStick.rotation.z = -0.18;
          body.add(propStick);
          const felt = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.08, 0.12), mats.toon('#e6223d'));
          felt.position.set(0, 0.98, 1.02);
          body.add(felt);
          const keys = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.18, 0.44), mats.toon('#ffffff'));
          keys.position.set(0, 0.86, 1.18);
          body.add(keys);
          for (let k = -3; k <= 3; k++) {
            if (k === 0) continue;
            const bk = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.26), mats.toon('#12131c'));
            bk.position.set(k * 0.2, 0.98, 1.12);
            body.add(bk);
          }
          for (const [lx, lz] of [[-0.65, 0.82], [0.65, 0.82], [-0.45, -0.92]] as const) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.075, 0.65, 8), pianoMat);
            leg.position.set(lx, 0.34, lz);
            body.add(leg);
            const caster = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), harpMat);
            caster.position.set(lx, 0.06, lz);
            body.add(caster);
          }
          break;
        }
        case 8: {
          // 8: CROSSOVER — Sunken Glowing Vending Machine (from mallet_vending) draped with kelp!
          const cab = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.98, 1.02), mats.toon('#ff2442'));
          cab.position.y = 1.02;
          body.add(cab);
          const glass = new THREE.Mesh(
            new THREE.BoxGeometry(0.84, 1.12, 0.08),
            mats.toon('#aef7ff', { emissive: '#38e8ff', emissiveIntensity: 0.45 }),
          );
          glass.position.set(-0.14, 1.24, 0.52);
          body.add(glass);
          const canCols = ['#ffd836', '#2de2a6', '#ff4da6', '#4bc6ff'];
          for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
              const can = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.2, 8), mats.toon(canCols[(r + c) % canCols.length]!));
              can.position.set(-0.38 + c * 0.24, 0.88 + r * 0.34, 0.54);
              body.add(can);
            }
          }
          const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, 0.08), mats.toon('#22283a'));
          keypad.position.set(0.46, 1.18, 0.52);
          body.add(keypad);
          const chute = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.3, 0.1), mats.toon('#191f2e'));
          chute.position.set(-0.14, 0.36, 0.51);
          body.add(chute);
          const kelp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 0.5), mats.toon('#2d9e52'));
          kelp.position.set(0.15, 2.04, 0.1);
          kelp.rotation.z = -0.18;
          body.add(kelp);
          break;
        }
        case 9: {
          // 9: CROSSOVER — Giant Scuba Rubber Duck (from noodles_ducks) with cyan diving goggles & orange snorkel!
          const duckMat = mats.toon('#ffe026');
          const dBody = new THREE.Mesh(new THREE.SphereGeometry(0.82, 16, 12), duckMat);
          dBody.scale.set(1.0, 0.82, 1.24);
          dBody.position.set(0, 0.7, 0);
          body.add(dBody);
          const dHead = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 12), duckMat);
          dHead.position.set(0, 1.48, 0.38);
          body.add(dHead);
          const beak = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mats.toon('#ff6a1a'));
          beak.scale.set(1.12, 0.48, 1.2);
          beak.position.set(0, 1.38, 0.94);
          body.add(beak);
          // Neon-cyan scuba mask + bright orange snorkel tube!
          const maskFrame = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 0.22), mats.toon('#00d4ff'));
          maskFrame.position.set(0, 1.62, 0.82);
          body.add(maskFrame);
          const maskLens = new THREE.Mesh(
            new THREE.BoxGeometry(0.72, 0.22, 0.25),
            mats.toon('#c7ffff', { emissive: '#38f2ff', emissiveIntensity: 0.4 }),
          );
          maskLens.position.set(0, 1.62, 0.84);
          body.add(maskLens);
          const snorkel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.98, 8), mats.toon('#ff551a'));
          snorkel.position.set(0.54, 1.88, 0.56);
          body.add(snorkel);
          break;
        }
        case 10: {
          // 10: CROSSOVER — Giant Ice-Encrusted Frozen Salmon (from salmon_piggy)!
          const salmonMat = mats.toon('#56b6e8');
          const sBody = new THREE.Mesh(new THREE.SphereGeometry(0.64, 16, 12), salmonMat);
          sBody.scale.set(0.65, 0.88, 1.85);
          sBody.position.set(0, 0.9, 0);
          body.add(sBody);
          for (const sy of [-1, 1]) {
            const tail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 5), mats.toon('#2d7fb8'));
            tail.scale.set(0.28, 1, 1);
            tail.position.set(0, 0.9 + sy * 0.32, -1.36);
            tail.rotation.x = sy > 0 ? -0.95 : -2.2;
            body.add(tail);
          }
          const iceMat = mats.toon('#d9f8ff', { emissive: '#6ee2ff', emissiveIntensity: 0.55, transparent: true, opacity: 0.85 });
          for (const [ix, iy, iz, sc] of [[0, 1.56, 0.2, 1.2], [0.22, 1.48, -0.35, 1.0], [-0.18, 1.42, 0.65, 0.85]] as const) {
            const cry = new THREE.Mesh(new THREE.OctahedronGeometry(0.28 * sc, 0), iceMat);
            cry.scale.set(0.7, 1.75, 0.7);
            cry.position.set(ix, iy, iz);
            body.add(cry);
          }
          addEyes(body, mats, 1.0, 0.82, 0.32, 0.14, false);
          break;
        }
        case 11: {
          // 11: CROSSOVER — Wooden Piranha Barrel (from gator_piranhas) overflowing with snapping piranhas!
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.68, 1.45, 14), mats.toon('#9c5628'));
          barrel.position.y = 0.74;
          body.add(barrel);
          for (const sy of [0.34, 0.76, 1.18]) {
            const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.065, 6, 16), mats.toon('#2d364a'));
            hoop.rotation.x = Math.PI / 2;
            hoop.position.y = sy;
            body.add(hoop);
          }
          const fishCols = ['#ff2b4a', '#26d9b8', '#b83bff'];
          for (let p = 0; p < 3; p++) {
            const a = (p * Math.PI * 2) / 3 + 0.3;
            const fish = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mats.toon(fishCols[p]!));
            fish.scale.set(0.82, 1.22, 0.9);
            fish.position.set(Math.cos(a) * 0.32, 1.56 + (p % 2) * 0.14, Math.sin(a) * 0.32);
            body.add(fish);
            const fang = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 4), mats.toon('#ffffff'));
            fang.position.set(Math.cos(a) * 0.32, 1.88 + (p % 2) * 0.14, Math.sin(a) * 0.32 + 0.12);
            body.add(fang);
          }
          break;
        }
        case 12: {
          // 12: CROSSOVER — Giant Sunken Red Alarm Clock (from pans_clocks) with brass twin bells!
          const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.56, 22), mats.toon('#ff2e44'));
          caseMesh.rotation.x = Math.PI / 2;
          caseMesh.position.y = 0.96;
          body.add(caseMesh);
          const dial = new THREE.Mesh(new THREE.CircleGeometry(0.72, 22), mats.toon('#ffffff', { tex: 'clockFace' }));
          dial.position.set(0, 0.96, 0.3);
          body.add(dial);
          const brass = mats.toon('#ffd836');
          for (const sx of [-0.56, 0.56]) {
            const bell = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65), brass);
            bell.position.set(sx, 1.74, 0);
            bell.rotation.z = sx * -0.55;
            body.add(bell);
            const foot = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), brass);
            foot.position.set(sx * 0.85, 0.2, 0);
            body.add(foot);
          }
          const hammer = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), brass);
          hammer.position.set(0, 2.02, 0);
          body.add(hammer);
          break;
        }
        case 13: {
          // 13: CROSSOVER — Soggy Tax Filing Cabinet (from shredder_paper) overflowing with wet memos!
          const cabMat = mats.toon('#5d708c');
          const drawerMat = mats.toon('#798fad');
          const cab = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.92, 1.1), cabMat);
          cab.position.y = 0.98;
          body.add(cab);
          for (let d = 0; d < 3; d++) {
            const pullOut = d === 2 ? 0.34 : 0.04;
            const dr = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.5, 0.24), drawerMat);
            dr.position.set(0, 0.4 + d * 0.58, 0.48 + pullOut);
            body.add(dr);
            const handle = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.12), mats.toon('#ffd836'));
            handle.position.set(0, 0.42 + d * 0.58, 0.64 + pullOut);
            body.add(handle);
          }
          // Overflowing soggy office memo sheets sticking out of the open top drawer!
          const memoMat = mats.toon('#ffffff', { tex: 'officeMemo', side: THREE.DoubleSide });
          for (let m = 0; m < 4; m++) {
            const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.68), memoMat);
            sheet.position.set(-0.22 + m * 0.15, 1.98 + (m % 2) * 0.12, 0.56 + m * 0.06);
            sheet.rotation.set(-0.2 + m * 0.1, (m - 1.5) * 0.25, (m - 1.5) * 0.18);
            body.add(sheet);
          }
          break;
        }
        case 14: {
          // 14: RARE LEGENDARY — Chrome & Neon-Lime Katamari Flying Saucer ("MYSTERY UFO") with alien pilot!
          const saucerMat = mats.toon('#d8e6f5', { emissive: '#6ca8ff', emissiveIntensity: 0.22 });
          const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.32, 0.42, 20), saucerMat);
          hull.position.y = 0.72;
          body.add(hull);
          const belly = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 0.68, 0.28, 20), mats.toon('#5d7294'));
          belly.position.y = 0.38;
          body.add(belly);
          const tractor = new THREE.Mesh(
            new THREE.TorusGeometry(0.62, 0.11, 8, 18),
            mats.toon('#7dff42', { emissive: '#44ff00', emissiveIntensity: 0.9 }),
          );
          tractor.rotation.x = Math.PI / 2;
          tractor.position.y = 0.24;
          body.add(tractor);
          const lightCols = ['#ff2bd6', '#38f2ff', '#ffe033', '#7dff42'];
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI * 2) / 8;
            const lc = lightCols[i % lightCols.length]!;
            const bulb = new THREE.Mesh(
              new THREE.SphereGeometry(0.14, 8, 8),
              mats.toon(lc, { emissive: lc, emissiveIntensity: 0.85 }),
            );
            bulb.position.set(Math.cos(a) * 1.18, 0.66, Math.sin(a) * 1.18);
            body.add(bulb);
          }
          const alienHead = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), mats.toon('#5ce63c'));
          alienHead.scale.set(1.05, 1.18, 0.95);
          alienHead.position.set(0, 1.24, 0.04);
          body.add(alienHead);
          for (const sx of [-0.14, 0.14]) {
            const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.26, 6), mats.toon('#5ce63c'));
            ant.position.set(sx, 1.62, 0.02);
            ant.rotation.z = sx * -1.4;
            body.add(ant);
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), mats.toon('#12121b'));
            eye.scale.set(0.85, 1.25, 0.6);
            eye.position.set(sx, 1.26, 0.31);
            body.add(eye);
          }
          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(0.76, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
            mats.toon('#99ffef', { emissive: '#38f2ff', emissiveIntensity: 0.35, transparent: true, opacity: 0.52 }),
          );
          dome.position.y = 0.9;
          body.add(dome);
          break;
        }
        default: {
          // 15: RARE LEGENDARY — Classic Yellow Submarine with red trim, conning tower, periscope & brass propeller!
          const subYellow = mats.toon('#ffd826', { emissive: '#ffaa00', emissiveIntensity: 0.15 });
          const subRed = mats.toon('#ff2b4a');
          const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.62, 1.18, 10, 16), subYellow);
          hull.rotation.x = Math.PI / 2;
          hull.position.set(0, 0.86, 0);
          body.add(hull);
          const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.2, 16), subRed);
          stripe.rotation.x = Math.PI / 2;
          stripe.position.set(0, 0.86, 0.35);
          body.add(stripe);
          const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.66, 14), subYellow);
          tower.position.set(0, 1.56, 0.15);
          body.add(tower);
          const towerCap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.14, 14), subRed);
          towerCap.position.set(0, 1.88, 0.15);
          body.add(towerCap);
          const periStem = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.55, 8), mats.toon('#dce8f7'));
          periStem.position.set(0, 2.16, 0.18);
          body.add(periStem);
          const periEye = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.24), mats.toon('#00f0ff', { emissive: '#00c8ff', emissiveIntensity: 0.6 }));
          periEye.position.set(0, 2.38, 0.26);
          body.add(periEye);
          // 3 glowing porthole windows on each side
          for (const sx of [-1, 1]) {
            for (const pz of [-0.36, 0.04, 0.44]) {
              const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 6, 12), subRed);
              ring.rotation.y = Math.PI / 2;
              ring.position.set(sx * 0.61, 0.92, pz);
              body.add(ring);
              const glass = new THREE.Mesh(
                new THREE.CircleGeometry(0.14, 10),
                mats.toon('#99f6ff', { emissive: '#38e8ff', emissiveIntensity: 0.55 }),
              );
              glass.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
              glass.position.set(sx * 0.63, 0.92, pz);
              body.add(glass);
            }
          }
          // Rear brass propeller
          for (let b = 0; b < 3; b++) {
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.58, 0.08), mats.toon('#ffaa1a'));
            blade.position.set(0, 0.86, -1.26);
            blade.rotation.z = (b * Math.PI) / 3;
            body.add(blade);
          }
          break;
        }
      }
      break;
    }
  }

  enableShadows(body);
  if (isGolden) {
    // Gleaming solid-gold bonus makeover + spinning star halo (preserve custom materials on detailed sea_catch items!)
    const keepCustomMat = kind === 'sea_catch' || kind === 'vending';
    if (!keepCustomMat) {
      const goldMat = mats.toon('#ffd836', { emissive: '#ff9900', emissiveIntensity: 0.45 });
      body.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh && m.name !== 'shadow' && m.name !== '__outline') {
          m.material = goldMat;
        }
      });
    }
    const halo = new THREE.Group();
    halo.name = 'goldHalo';
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.085, 8, 22),
      mats.toon('#fff580', { emissive: '#ffcc00', emissiveIntensity: 0.85 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.55;
    halo.add(ring);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.18, 0),
        mats.toon('#ffffff', { emissive: '#ffe033', emissiveIntensity: 0.9 }),
      );
      star.position.set(Math.cos(a) * 0.95, 0.55, Math.sin(a) * 0.95);
      halo.add(star);
    }
    g.add(halo);
    addToonOutlines(body, mats, 0.05, '#8a4800');
  } else {
    addToonOutlines(body, mats, 0.036);
  }
  return g;
}

/** Build a real 24-tooth circular saw blade geometry! */
function createBuzzsawGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const teeth = 24;
  const rInner = 1.42;
  const rOuter = 1.82;
  for (let i = 0; i < teeth; i++) {
    const a0 = (i * Math.PI * 2) / teeth;
    const aTip = a0 + (Math.PI * 2) / (teeth * 2.8);
    const aNext = ((i + 1) * Math.PI * 2) / teeth;
    const x0 = Math.cos(a0) * rInner;
    const y0 = Math.sin(a0) * rInner;
    if (i === 0) shape.moveTo(x0, y0);
    else shape.lineTo(x0, y0);
    shape.lineTo(Math.cos(aTip) * rOuter, Math.sin(aTip) * rOuter);
    shape.lineTo(Math.cos(aNext) * rInner, Math.sin(aNext) * rInner);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelSegments: 1,
    bevelSize: 0.02,
    bevelThickness: 0.02,
  });
  geo.translate(0, 0, -0.07);
  return geo;
}

export interface ConveyorRig {
  root: THREE.Group;
  beltMat: THREE.MeshToonMaterial;
  cutterHub: THREE.Group;
  setWeapon(id: WeaponId, mode: WaveMode): void;
  update(opts: {
    active: boolean;
    visible?: boolean;
    mode: WaveMode;
    beltOffset: number;
    angle: number;
    dropY: number;
    landSquash?: number;
    fever: boolean;
    jamPct?: number;
    jawOpen?: number;
    jawChatter?: boolean;
    frenzy?: boolean;
    winchTension?: number;
    catchPos?: { x: number; y: number } | null;
    loadingPct?: number;
    loadingStalled?: boolean;
    rivalAngle?: number;
    rivalBonkedS?: number;
    rivalGuard?: number;
    laneWar?: boolean;
    factoryCharge?: number;
    balanceTilt?: number;
    balanceStack?: number;
    launchCharge?: number;
    launchFlight?: number;
    launchShotIndex?: number;
    laundryPhase?: 'wash' | 'rinse' | 'spin_dry';
    t?: number;
  }): void;
  dispose(): void;
}

/**
 * Build the Front-Wheel Battle-Bike Linear Contraption!
 * The cyclist rides DIRECTLY ON THE CONVEYOR / DOCK PATH at local x = +2.65 facing LEFT (-X),
 * and their bike's front fork extends directly into:
 *  - conveyor: Giant Front-Wheel Circular Saw Blade / Office Shredder Drum / Cheese Grater Drum!
 *  - chomp: Giant Articulated Animatronic Alligator Head snapping 1:1 with every pedal stroke over River Rapids!
 *  - winch: Giant Brass Ship-Winch Drum & taut 3D braided rope hauling absurd catches out of the Harbor!
 */
const LAUNDRY_DRUM_R = 1.3;
const LAUNDRY_DRUM_Y = 1.98;
const LAUNDRY_WATER_SEGS = 28;
/** Drum turns slower than the crank while washing so the clothes tumble instead of pinning to the wall. */
const LAUNDRY_TUMBLE_FACTOR = 0.36;
const LAUNDRY_SPIN_FACTOR = 1.45;
const LAUNDRY_G = 14;
const LAUNDRY_WATER_LEVEL = { wash: -0.12, rinse: -0.42, spin_dry: -1.45 } as const;

interface LaundryItem {
  obj: THREE.Object3D;
  size: number;
  grip: number;
  floats: boolean;
  riding: boolean;
  theta: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  rotV: number;
}

function buildLaundryItems(mats: MatFactory): LaundryItem[] {
  const items: LaundryItem[] = [];
  const add = (obj: THREE.Object3D, size: number, grip: number, theta: number, z: number, floats = false): void => {
    obj.position.z = z;
    items.push({ obj, size, grip, floats, riding: true, theta, x: 0, y: 0, vx: 0, vy: 0, rot: theta, rotV: 0 });
  };
  const sockCols = ['#ff3b7d', '#39ff7a', '#c75bff'];
  sockCols.forEach((c, i) => {
    const sock = new THREE.Group();
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.3, 4, 8), mats.toon(c));
    sock.add(leg);
    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.14, 4, 8), mats.toon(c));
    foot.rotation.z = Math.PI / 2;
    foot.position.set(0.1, -0.2, 0);
    sock.add(foot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.105, 8, 6), mats.toon('#ffffff'));
    toe.position.set(0.22, -0.2, 0);
    sock.add(toe);
    add(sock, 0.22, 0.05 + i * 0.12, -1.9 + i * 0.55, 0.1 + i * 0.08);
  });
  // T-shirt
  const shirt = new THREE.Group();
  const shirtMat = mats.toon('#ff8822');
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.08), shirtMat);
  shirt.add(torso);
  for (const sx of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.08), shirtMat);
    sleeve.position.set(sx * 0.3, 0.16, 0);
    sleeve.rotation.z = sx * -0.5;
    shirt.add(sleeve);
  }
  const star = new THREE.Mesh(new THREE.CircleGeometry(0.1, 5), mats.toon('#ffd836'));
  star.position.z = 0.045;
  shirt.add(star);
  add(shirt, 0.3, 0.22, -1.2, 0.04);
  // Jeans
  const jeans = new THREE.Group();
  const denim = mats.toon('#2e6fd8');
  const waist = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.1), denim);
  waist.position.y = 0.24;
  jeans.add(waist);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.5, 0.09), denim);
    leg.position.set(sx * 0.11, -0.06, 0);
    leg.rotation.z = sx * 0.12;
    jeans.add(leg);
  }
  add(jeans, 0.32, 0.3, -2.4, 0.02);
  // Striped towel
  const towel = new THREE.Group();
  const towelBody = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.3, 0.07), mats.toon('#ffe01b'));
  towel.add(towelBody);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.08, 0.075), mats.toon('#ff3b7d'));
  towel.add(stripe);
  add(towel, 0.3, 0.14, -0.9, 0.14);
  // Tennis ball (to fluff the duvet)
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.toon('#d4ff3a'));
  add(ball, 0.16, 0.0, -2.1, 0.24);
  // Rubber duck: floats on the wash water, rides the wall on spin dry.
  const duck = new THREE.Group();
  const duckMat = mats.toon('#ffd836');
  const dBody = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), duckMat);
  dBody.scale.set(1.2, 0.85, 0.9);
  duck.add(dBody);
  const dHead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), duckMat);
  dHead.position.set(0.12, 0.2, 0);
  duck.add(dHead);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 6), mats.toon('#ff8822'));
  beak.rotation.z = -Math.PI / 2;
  beak.position.set(0.27, 0.18, 0);
  duck.add(beak);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), mats.toon('#11131c'));
  eye.position.set(0.18, 0.25, 0.1);
  duck.add(eye);
  add(duck, 0.22, 0.1, -1.5, 0.3, true);
  return items;
}

function setWaterSegment(geo: THREE.BufferGeometry, level: number): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const r = LAUNDRY_DRUM_R - 0.06;
  const h = Math.max(-r, Math.min(r * 0.9, level));
  const a = Math.asin(h / r);
  const a0 = Math.PI - a;
  const a1 = 2 * Math.PI + a;
  pos.setXYZ(0, 0, (h - r) * 0.5, 0);
  for (let i = 0; i <= LAUNDRY_WATER_SEGS; i++) {
    const th = a0 + ((a1 - a0) * i) / LAUNDRY_WATER_SEGS;
    pos.setXYZ(i + 1, Math.cos(th) * r, Math.sin(th) * r, 0);
  }
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
}

/**
 * Tumble the wash: the drum turns from the crank (slowly while washing, fast on spin dry). Each garment rides the
 * wall until gravity beats its grip + centrifugal pull, then flies free and lands back on the wall. On spin dry the
 * pull wins everywhere, so everything pins to the drum and the water drains.
 */
function updateLaundryTumble(
  st: { lastT: number; lastAngle: number; drumAngle: number; factor: number; level: number; swirl: number },
  items: LaundryItem[],
  suds: THREE.Mesh[],
  waterGeo: THREE.BufferGeometry,
  water: THREE.Mesh,
  drum: THREE.Group,
  angle: number,
  t: number,
  phase: 'wash' | 'rinse' | 'spin_dry',
): void {
  const fresh = st.lastT < 0 || t < st.lastT || t - st.lastT > 1;
  const dt = fresh ? 0 : Math.min(0.05, t - st.lastT);
  const dAngle = fresh ? 0 : angle - st.lastAngle;
  st.lastT = t;
  st.lastAngle = angle;
  const targetFactor = phase === 'spin_dry' ? LAUNDRY_SPIN_FACTOR : LAUNDRY_TUMBLE_FACTOR;
  st.factor += (targetFactor - st.factor) * Math.min(1, dt * 1.5);
  const dDrum = -dAngle * st.factor;
  st.drumAngle += dDrum;
  drum.rotation.z = st.drumAngle;
  const omega = dt > 0 ? dDrum / dt : 0;
  const targetLevel = LAUNDRY_WATER_LEVEL[phase];
  st.level += (targetLevel - st.level) * Math.min(1, dt * 0.8);
  st.swirl += (Math.max(-0.35, Math.min(0.35, omega * 0.07)) - st.swirl) * Math.min(1, dt * 3);
  setWaterSegment(waterGeo, st.level);
  water.rotation.z = st.swirl + Math.sin(t * 3.1) * 0.03;
  water.visible = st.level > -LAUNDRY_DRUM_R + 0.05;
  const g = LAUNDRY_G;
  for (const it of items) {
    const r = LAUNDRY_DRUM_R - 0.1 - it.size;
    // Waterline at this item's x, in the (tilted) water's frame.
    const wl = st.level + it.x * Math.tan(st.swirl);
    const inWater = water.visible && it.y < wl;
    if (it.riding) {
      it.theta += omega * dt;
      const sinT = Math.sin(it.theta);
      const pinned = omega * omega * r;
      if (it.floats && inWater && phase !== 'spin_dry') {
        it.riding = false;
        it.vx = -Math.sin(it.theta) * omega * r;
        it.vy = Math.cos(it.theta) * omega * r;
      } else if (g * sinT > pinned + it.grip * g) {
        // Gravity wins: leave the wall with the drum's tangential velocity.
        it.riding = false;
        it.vx = -Math.sin(it.theta) * omega * r;
        it.vy = Math.cos(it.theta) * omega * r;
        it.rotV = (omega < 0 ? 1 : -1) * (3 + it.grip * 6);
      } else if (Math.abs(omega) < 0.6 && sinT > -0.98) {
        // Slow drum: slide back down to the bottom.
        it.theta += (Math.cos(it.theta) > 0 ? -1 : 1) * dt * 1.4;
      }
      it.x = Math.cos(it.theta) * r;
      it.y = Math.sin(it.theta) * r;
      it.rot += ((it.theta + Math.PI / 2) - it.rot) * Math.min(1, dt * 6);
    } else {
      it.vy -= g * dt;
      if (inWater) {
        if (it.floats) it.vy += g * 2.2 * dt * Math.min(1, (wl - it.y) / 0.15 + 0.3);
        const drag = Math.max(0, 1 - dt * 3.5);
        it.vx *= drag;
        it.vy *= drag;
        it.vx += omega * 0.25 * dt * -(it.y < 0 ? 1 : -1);
      }
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.rot += it.rotV * dt;
      const d = Math.hypot(it.x, it.y);
      if (d >= r) {
        it.theta = Math.atan2(it.y, it.x);
        it.x = Math.cos(it.theta) * r;
        it.y = Math.sin(it.theta) * r;
        if (!(it.floats && phase !== 'spin_dry' && water.visible && it.y < st.level + 0.1)) {
          it.riding = true;
        } else {
          const vr = (it.vx * it.x + it.vy * it.y) / r;
          it.vx -= (vr * it.x) / r;
          it.vy -= (vr * it.y) / r;
        }
      }
    }
    it.obj.position.x = it.x;
    it.obj.position.y = it.y + (it.floats && !it.riding && inWater ? Math.sin(t * 4) * 0.03 : 0);
    it.obj.rotation.z = it.floats && !it.riding ? Math.sin(t * 2.2) * 0.2 : it.rot;
  }
  // Suds float on the waterline (full in wash, thin in rinse, gone on spin dry).
  const sudsAmt = phase === 'wash' ? 1 : phase === 'rinse' ? 0.45 : 0;
  const halfChord = Math.sqrt(Math.max(0, (LAUNDRY_DRUM_R - 0.1) ** 2 - st.level * st.level));
  for (let i = 0; i < suds.length; i++) {
    const b = suds[i]!;
    const u = ((i / suds.length) * 2 - 1 + Math.sin(t * 0.7 + i * 1.9) * 0.08) * 0.92;
    const x = u * halfChord;
    const show = water.visible && i / suds.length < sudsAmt;
    b.visible = show;
    if (!show) continue;
    b.position.set(x, st.level + x * Math.tan(st.swirl) + Math.sin(t * 3 + i * 2.3) * 0.04 + 0.04, 0.32 + (i % 3) * 0.04);
    b.scale.setScalar(0.85 + Math.sin(t * 2 + i) * 0.15);
  }
}

export function buildConveyorRig(mats: MatFactory): ConveyorRig {
  const root = new THREE.Group();
  root.position.set(0, 0, 1.45);
  root.visible = false;

  const beltTex = mats.texBank.get('conveyorBelt');
  const riverTex = mats.texBank.get('riverRapids');
  const beltMat = mats.ownToon({ color: '#ffffff', map: beltTex });
  const belt = new THREE.Mesh(new THREE.BoxGeometry(22.6, 0.34, 2.85), beltMat);
  belt.position.set(0, 0.34, 0);
  belt.receiveShadow = true;
  root.add(belt);

  // Classic Conveyor Side Rails + Steel End Rollers + Left Striped Feed Chute + Right Catch Bin (shown in 'conveyor' mode)
  const conveyorProps = new THREE.Group();
  const hazardMat = mats.toon('#ffffff', { tex: 'hazardStripe' });
  const steelMat = mats.toon('#333c52');
  const chromeSteel = mats.toon('#d8e6f5', { gloss: 0.8 });
  for (const sz of [-1.54, 1.54]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(22.8, 0.44, 0.28), hazardMat);
    rail.position.set(0, 0.38, sz);
    rail.castShadow = true;
    rail.receiveShadow = true;
    conveyorProps.add(rail);
  }
  for (let x = -9; x <= 9; x += 4.5) {
    for (const sz of [-1.45, 1.45]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.34), steelMat);
      leg.position.set(x, 0.16, sz);
      conveyorProps.add(leg);
    }
    // Visible chrome belt rollers embedded along the side rails!
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 3.25, 10), chromeSteel);
    roller.rotation.x = Math.PI / 2;
    roller.position.set(x, 0.34, 0);
    conveyorProps.add(roller);
  }
  const chute = new THREE.Group();
  chute.position.set(-10.4, 0, 0);
  const chuteBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 3.4), mats.toon('#d93848'));
  chuteBody.position.set(0, 1.4, 0);
  chute.add(chuteBody);
  const chuteRoof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.35, 3.7), hazardMat);
  chuteRoof.position.set(0, 2.88, 0);
  chute.add(chuteRoof);
  const chuteMouth = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.1, 2.65), mats.toon('#161826'));
  chuteMouth.position.set(1.24, 1.25, 0);
  chute.add(chuteMouth);
  const beaconMat = mats.toon('#ffaa00', { emissive: '#ff8800', emissiveIntensity: 0.7 });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.45, 10), beaconMat);
  beacon.position.set(0.4, 3.25, 0);
  chute.add(beacon);
  enableShadows(chute);
  addToonOutlines(chute, mats, 0.045);
  conveyorProps.add(chute);

  const bin = new THREE.Group();
  bin.position.set(10.6, 0, 0);
  const binBack = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.7, 3.4), mats.toon('#3d4863'));
  binBack.position.set(0, 0.85, 0);
  bin.add(binBack);
  const binRim = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.25, 3.65), mats.toon('#ffd836'));
  binRim.position.set(0, 1.72, 0);
  bin.add(binRim);
  enableShadows(bin);
  addToonOutlines(bin, mats, 0.045);
  conveyorProps.add(bin);
  root.add(conveyorProps);

  // Weathered Nautical Pier Platform, Draping Braided Ropes, Brass Ship Bell & 3D Rolling Whitewater Foam!
  const dockProps = new THREE.Group();
  dockProps.visible = false;
  const dockMat = mats.toon('#ffffff', { tex: 'pierWood' });
  const darkWood = mats.toon('#5e3718');
  const ropeTan = mats.toon('#e8c77b');
  // Textured weathered wooden pier deck sitting under the cyclist at x = +1.7..+10.5!
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.44, 3.35), dockMat);
  pierDeck.position.set(6.0, 0.42, 0);
  dockProps.add(pierDeck);
  const pierFrontBeam = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 3.48), darkWood);
  pierFrontBeam.position.set(1.66, 0.4, 0);
  dockProps.add(pierFrontBeam);
  for (let px = 2.0; px <= 9.5; px += 2.5) {
    for (const sz of [-1.52, 1.52]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.24, 1.32, 10), darkWood);
      post.position.set(px, 0.62, sz);
      dockProps.add(post);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.22, 0.12, 10), mats.toon('#ffd026'));
      cap.position.set(px, 1.28, sz);
      dockProps.add(cap);
      // Draping braided dock rope linking adjacent pier pilings cleanly above the deck!
      if (px < 9.5) {
        const railRope = new THREE.Mesh(new THREE.TorusGeometry(1.28, 0.06, 6, 14, Math.PI * 0.45), ropeTan);
        railRope.position.set(px + 1.25, 2.12, sz);
        railRope.rotation.z = Math.PI * 1.275;
        dockProps.add(railRope);
      }
    }
  }
  // Coiled nautical rope + shiny Brass Ship Bell mounted on the pier behind the cyclist!
  for (let r = 0; r < 3; r++) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.38 - r * 0.06, 0.085, 6, 14), ropeTan);
    coil.rotation.x = Math.PI / 2;
    coil.position.set(5.2, 0.68 + r * 0.11, -0.78);
    dockProps.add(coil);
  }
  const bellPost = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.55, 8), darkWood);
  bellPost.position.set(6.4, 1.35, -1.15);
  dockProps.add(bellPost);
  const bellArm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.1, 0.1), darkWood);
  bellArm.position.set(6.15, 2.05, -1.15);
  dockProps.add(bellArm);
  const bell = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.42, 12), mats.toon('#ffd026'));
  bell.position.set(5.95, 1.82, -1.15);
  dockProps.add(bell);

  // Sculpted 3D rolling whitewater foam waves right where the river rapids crash against the pier!
  const foamGroup = new THREE.Group();
  const foamMat = mats.toon('#f0fdff', { emissive: '#b8f6ff', emissiveIntensity: 0.25 });
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.24 + (i % 2) * 0.08, 8, 8), foamMat);
    puff.scale.set(0.95, 0.55, 1.25);
    puff.position.set(1.38 - (i % 2) * 0.14, 0.54, -1.15 + i * 0.46);
    foamGroup.add(puff);
  }
  dockProps.add(foamGroup);

  for (const sz of [-1.56, 1.56]) {
    const bankRail = new THREE.Mesh(new THREE.BoxGeometry(22.6, 0.38, 0.28), darkWood);
    bankRail.position.set(0, 0.44, sz);
    dockProps.add(bankRail);
  }
  enableShadows(dockProps);
  addToonOutlines(dockProps, mats, 0.036);
  root.add(dockProps);

  // Extended Twin Chrome Front Bike Fork + 3D Drive-Chain + Curved Red Fender Guard!
  const frontFork = new THREE.Group();
  const forkMat = mats.toon('#ff3355');
  const chromeMat = mats.toon('#e8f2ff', { gloss: 0.8 });
  for (const sz of [-0.34, 0.34]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.14, 0.12), forkMat);
    blade.position.set(1.42, 1.5, sz);
    blade.rotation.z = 0.12;
    frontFork.add(blade);
    const strut = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.1, 0.1), chromeMat);
    strut.position.set(1.42, 1.12, sz);
    strut.rotation.z = -0.18;
    frontFork.add(strut);
  }
  // Sculpted 3D drive-chain connecting the cyclist's crankset straight forward to the front-wheel sprocket!
  const driveChain = new THREE.Group();
  const chainMat = mats.toon('#252d42');
  const chainTop = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.06, 0.075), chainMat);
  chainTop.position.set(1.62, 1.24, 0.32);
  chainTop.rotation.z = -0.18;
  driveChain.add(chainTop);
  const chainBot = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.06, 0.075), chainMat);
  chainBot.position.set(1.62, 1.0, 0.32);
  chainBot.rotation.z = -0.18;
  driveChain.add(chainBot);
  const frontSprocket = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.09, 12), mats.toon('#ffd836'));
  frontSprocket.rotation.x = Math.PI / 2;
  frontSprocket.position.set(0.55, 1.38, 0.38);
  driveChain.add(frontSprocket);
  frontFork.add(driveChain);

  const forkAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.08, 10), mats.toon('#ffd836'));
  forkAxle.rotation.x = Math.PI / 2;
  forkAxle.position.set(0.55, 1.38, 0);
  frontFork.add(forkAxle);

  // Sleek curved red safety fender / spark-shield arcing behind the buzzsaw & shredder (hidden on gator/winch)!
  const sparkFender = new THREE.Mesh(
    new THREE.TorusGeometry(1.22, 0.14, 8, 16, Math.PI * 0.55),
    mats.toon('#ff2442'),
  );
  sparkFender.position.set(0.55, 1.38, 0);
  sparkFender.rotation.z = -Math.PI * 0.15;
  frontFork.add(sparkFender);

  enableShadows(frontFork);
  addToonOutlines(frontFork, mats, 0.032);
  root.add(frontFork);

  // Front-Wheel Contraption Hub at x = +0.55 (replaces the bike's front wheel!)
  const cutterHub = new THREE.Group();
  cutterHub.position.set(0.55, 1.38, 0);
  root.add(cutterHub);

  // Flexing Deep-Sea Fiberglass Fishing Rod mounted to the front fork (only visible in 'winch' mode!)
  const fishingRodGroup = new THREE.Group();
  fishingRodGroup.position.set(0.68, 1.68, 0);
  fishingRodGroup.visible = false;
  const corkMat = mats.toon('#d9a466');
  const rodMat = mats.toon('#1982ff');
  const rodTipMat = mats.toon('#ff5c26', { emissive: '#ff3300', emissiveIntensity: 0.35 });
  const guideMat = mats.toon('#eef6ff');
  // Cork split-grip handle & metallic gold reel seat
  const rodGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.95, 10), corkMat);
  rodGrip.rotation.z = 0.72;
  rodGrip.position.set(0.32, -0.22, 0);
  fishingRodGroup.add(rodGrip);
  const reelSeat = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.32, 10), mats.toon('#ffd026'));
  reelSeat.rotation.z = 0.72;
  reelSeat.position.set(0.05, 0.04, 0);
  fishingRodGroup.add(reelSeat);

  // 6 hierarchical flexing fiberglass rod segments + chrome line-guide rings!
  const rodJoints: THREE.Group[] = [];
  let rodParent: THREE.Object3D = fishingRodGroup;
  const rodSegLen = 0.72;
  for (let i = 0; i < 6; i++) {
    const j = new THREE.Group();
    j.position.set(i === 0 ? -0.08 : -rodSegLen, i === 0 ? 0.14 : 0, 0);
    const r0 = 0.092 - i * 0.011;
    const r1 = 0.081 - i * 0.011;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(r1, r0, rodSegLen + 0.04, 10),
      i === 5 ? rodTipMat : rodMat,
    );
    seg.rotation.z = Math.PI / 2;
    seg.position.set(-rodSegLen * 0.5, 0, 0);
    j.add(seg);
    // Chrome line-guide ring slung cleanly underneath each segment
    if (i >= 1) {
      const guide = new THREE.Mesh(new THREE.TorusGeometry(0.11 - i * 0.01, 0.022, 6, 12), guideMat);
      guide.rotation.y = Math.PI / 2;
      guide.position.set(-rodSegLen * 0.85, -0.14 + i * 0.012, 0);
      j.add(guide);
    }
    rodParent.add(j);
    rodJoints.push(j);
    rodParent = j;
  }
  const rodTipMarker = new THREE.Object3D();
  rodTipMarker.position.set(-rodSegLen, 0, 0);
  rodParent.add(rodTipMarker);
  enableShadows(fishingRodGroup);
  addToonOutlines(fishingRodGroup, mats, 0.026);
  root.add(fishingRodGroup);

  // Taut 3D Braided Fishing Line + Classic Red-and-White Bobber + Steel Hook (only visible in 'winch' mode!)
  const ropeMat = mats.toon('#f5f7ff', { emissive: '#66e0ff', emissiveIntensity: 0 });
  const winchRope = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1, 8), ropeMat);
  winchRope.visible = false;
  root.add(winchRope);
  const winchHook = new THREE.Group();
  const hookMetal = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.065, 8, 12, Math.PI * 1.4), mats.toon('#ffd026'));
  winchHook.add(hookMetal);
  const bobberTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
    mats.toon('#ff2442'),
  );
  bobberTop.position.y = 0.36;
  winchHook.add(bobberTop);
  const bobberBot = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 12, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    mats.toon('#ffffff'),
  );
  bobberBot.position.y = 0.36;
  winchHook.add(bobberBot);
  winchHook.visible = false;
  root.add(winchHook);

  // Chill Recovery Break 3D Props (toggled per weapon: Retro Loading Bar, Front-Load Washer, or Hi-Fi Vinyl Deck!)
  const loadingProps = new THREE.Group();
  loadingProps.visible = false;

  // 1) Retro Arcade "LOADING MORE GAME..." 3D Progress Bar & 12-dot Throbber Ring
  const arcadeSub = new THREE.Group();
  const barFrameMat = mats.toon('#1b254a');
  const barBorderMat = mats.toon('#00f0ff', { emissive: '#00b8ff', emissiveIntensity: 0.5 });
  const barFillMat = mats.ownToon({ color: '#00f0ff', emissive: '#00d9ff', emissiveIntensity: 0.72 });
  const barBack = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.05, 0.42), barFrameMat);
  barBack.position.set(-3.55, 1.95, 0);
  arcadeSub.add(barBack);
  for (const sy of [-0.56, 0.56]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.14, 0.52), barBorderMat);
    rail.position.set(-3.55, 1.95 + sy, 0);
    arcadeSub.add(rail);
  }
  const barFillPivot = new THREE.Group();
  barFillPivot.position.set(-6.3, 1.95, 0.22);
  const barFillMesh = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.74, 0.18), barFillMat);
  barFillMesh.position.x = 2.75;
  barFillPivot.add(barFillMesh);
  arcadeSub.add(barFillPivot);

  const throbberGroup = new THREE.Group();
  throbberGroup.position.set(-3.55, 4.15, 0);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    const pip = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.52, 0.22),
      mats.toon(i % 3 === 0 ? '#ffd836' : '#00f0ff', {
        emissive: i % 3 === 0 ? '#ffaa00' : '#00d9ff',
        emissiveIntensity: 0.2 + (i / 12) * 0.7,
      }),
    );
    pip.position.set(Math.cos(a) * 1.15, Math.sin(a) * 1.15, 0);
    pip.rotation.z = a + Math.PI / 2;
    throbberGroup.add(pip);
  }
  arcadeSub.add(throbberGroup);
  loadingProps.add(arcadeSub);

  // 2) Bike-Powered Front-Load Washing Machine with Tumbling Socks, Suds & Rubber Duck!
  const laundrySub = new THREE.Group();
  laundrySub.visible = false;
  const washerCab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.85, 2.35), mats.toon('#f7fbff'));
  washerCab.position.set(-3.35, 2.25, -0.1);
  laundrySub.add(washerCab);
  const washerTopPanel = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.72, 2.42), mats.toon('#7ce8ff'));
  washerTopPanel.position.set(-3.35, 3.85, -0.1);
  laundrySub.add(washerTopPanel);
  const soapDrawer = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 0.14), mats.toon('#ffffff'));
  soapDrawer.position.set(-4.35, 3.85, 1.14);
  laundrySub.add(soapDrawer);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 12), mats.toon('#ffd836'));
  dial.rotation.x = Math.PI / 2;
  dial.position.set(-3.2, 3.85, 1.16);
  laundrySub.add(dial);
  const portRim = new THREE.Mesh(new THREE.TorusGeometry(LAUNDRY_DRUM_R + 0.08, 0.19, 10, 28), mats.toon('#d8e6f5'));
  portRim.position.set(-3.35, LAUNDRY_DRUM_Y, 1.3);
  laundrySub.add(portRim);
  const drumBack = new THREE.Mesh(new THREE.CircleGeometry(LAUNDRY_DRUM_R + 0.02, 28), mats.toon('#2b6694'));
  drumBack.position.set(-3.35, LAUNDRY_DRUM_Y, 1.085);
  laundrySub.add(drumBack);
  // Spinning steel drum: inner ring, perforation dots and three lifter paddles that carry the clothes up the wall.
  const laundryDrumSpin = new THREE.Group();
  laundryDrumSpin.position.set(-3.35, LAUNDRY_DRUM_Y, 1.095);
  const drumRing = new THREE.Mesh(new THREE.RingGeometry(LAUNDRY_DRUM_R - 0.08, LAUNDRY_DRUM_R + 0.02, 32), mats.toon('#b9cce0'));
  laundryDrumSpin.add(drumRing);
  const holeMat = mats.toon('#163f66');
  for (let ring = 0; ring < 2; ring++) {
    const rr = ring === 0 ? LAUNDRY_DRUM_R * 0.55 : LAUNDRY_DRUM_R * 0.82;
    const n = ring === 0 ? 8 : 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.2;
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.045, 6), holeMat);
      hole.position.set(Math.cos(a) * rr, Math.sin(a) * rr, 0.005);
      laundryDrumSpin.add(hole);
    }
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const lifter = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.3), mats.toon('#dfe9f5'));
    lifter.position.set(Math.cos(a) * (LAUNDRY_DRUM_R - 0.14), Math.sin(a) * (LAUNDRY_DRUM_R - 0.14), 0.16);
    lifter.rotation.z = a;
    laundryDrumSpin.add(lifter);
  }
  laundrySub.add(laundryDrumSpin);
  // Wash water: a circular segment whose chord sits at the phase's water line; it tilts with the drum's swirl.
  const waterGeo = new THREE.BufferGeometry();
  const waterPos = new Float32Array((LAUNDRY_WATER_SEGS + 2) * 3);
  waterGeo.setAttribute('position', new THREE.BufferAttribute(waterPos, 3));
  const waterIdx: number[] = [];
  for (let i = 0; i <= LAUNDRY_WATER_SEGS - 1; i++) waterIdx.push(0, i + 1, i + 2);
  waterGeo.setIndex(waterIdx);
  const water = new THREE.Mesh(waterGeo, mats.toon('#5fe0ff', { transparent: true, opacity: 0.62, emissive: '#1aa8e0', emissiveIntensity: 0.35 }));
  water.position.set(-3.35, LAUNDRY_DRUM_Y, 1.47);
  water.renderOrder = 2;
  laundrySub.add(water);
  // Free-tumbling laundry (not parented to the drum: each piece rides a lifter up the wall, then drops).
  const tumble = new THREE.Group();
  tumble.position.set(-3.35, LAUNDRY_DRUM_Y, 1.14);
  laundrySub.add(tumble);
  const laundryItems = buildLaundryItems(mats);
  for (const it of laundryItems) tumble.add(it.obj);
  const suds: THREE.Mesh[] = [];
  const sudsMat = mats.toon('#ffffff', { transparent: true, opacity: 0.85 });
  for (let b = 0; b < 9; b++) {
    const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.1 + (b % 3) * 0.05, 8, 6), sudsMat);
    tumble.add(bubble);
    suds.push(bubble);
  }
  const tumbleState = { lastT: -1, lastAngle: 0, drumAngle: 0, factor: LAUNDRY_TUMBLE_FACTOR, level: -0.35, swirl: 0 };
  const portGlass = new THREE.Mesh(
    new THREE.CircleGeometry(LAUNDRY_DRUM_R + 0.04, 28),
    mats.toon('#aef7ff', { transparent: true, opacity: 0.22 }),
  );
  portGlass.position.set(-3.35, LAUNDRY_DRUM_Y, 1.56);
  portGlass.renderOrder = 3;
  laundrySub.add(portGlass);
  loadingProps.add(laundrySub);

  // 3) Bike-Powered Giant Hi-Fi Vinyl Turntable Deck with Spinning LP & Chrome Tonearm!
  const vinylSub = new THREE.Group();
  vinylSub.visible = false;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.88, 3.65), mats.toon('#8c4f24'));
  plinth.position.set(-3.45, 0.96, -0.05);
  vinylSub.add(plinth);
  const deckTop = new THREE.Mesh(new THREE.BoxGeometry(5.32, 0.14, 3.38), mats.toon('#25283a'));
  deckTop.position.set(-3.45, 1.44, -0.05);
  vinylSub.add(deckTop);
  const vinylSpin = new THREE.Group();
  vinylSpin.position.set(-3.85, 1.62, -0.05);
  const platterRim = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.56, 0.16, 28), mats.toon('#d8e6f5'));
  vinylSpin.add(platterRim);
  const lpRecord = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.42, 0.08, 28), mats.toon('#161622'));
  lpRecord.position.y = 0.09;
  vinylSpin.add(lpRecord);
  for (const gr of [0.78, 1.05, 1.28]) {
    const groove = new THREE.Mesh(new THREE.TorusGeometry(gr, 0.018, 6, 24), mats.toon('#333852'));
    groove.rotation.x = Math.PI / 2;
    groove.position.y = 0.135;
    vinylSpin.add(groove);
  }
  const lpLabel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.52, 0.52, 0.1, 20),
    mats.toon('#ff3b8d', { emissive: '#ff1f6b', emissiveIntensity: 0.4 }),
  );
  lpLabel.position.y = 0.1;
  vinylSpin.add(lpLabel);
  const labelStripe = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.12, 0.14), mats.toon('#ffd836'));
  labelStripe.position.y = 0.11;
  vinylSpin.add(labelStripe);
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.28, 10), mats.toon('#ffd836'));
  spindle.position.y = 0.2;
  vinylSpin.add(spindle);
  vinylSub.add(vinylSpin);
  // Chrome S-shaped Tonearm pivoting onto the spinning LP!
  const tonePivot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.36, 12), mats.toon('#d8e6f5'));
  tonePivot.position.set(-1.35, 1.68, -0.95);
  vinylSub.add(tonePivot);
  const toneArm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.95, 8), mats.toon('#eef6ff'));
  toneArm.rotation.z = Math.PI / 2;
  toneArm.rotation.y = -0.36;
  toneArm.position.set(-2.22, 1.82, -0.62);
  vinylSub.add(toneArm);
  const headshell = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.16, 0.22),
    mats.toon('#00f0ff', { emissive: '#00b8ff', emissiveIntensity: 0.45 }),
  );
  headshell.position.set(-3.08, 1.78, -0.28);
  vinylSub.add(headshell);
  loadingProps.add(vinylSub);

  // Neon power conduit cable from bike dynamo into the chill machine!
  const conduit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 2.2, 8),
    mats.toon('#00f0ff', { emissive: '#00aaff', emissiveIntensity: 0.45 }),
  );
  conduit.rotation.z = Math.PI / 2;
  conduit.position.set(-0.2, 1.35, 0);
  loadingProps.add(conduit);
  enableShadows(loadingProps);
  addToonOutlines(loadingProps, mats, 0.03);
  root.add(loadingProps);

  // 4) INVERTED FACTORY SIEGE RIG: Left Bike-Powered Stamping Press -> Belt -> Right Rival Cyclist Defensive Arena!
  const factoryProps = new THREE.Group();
  factoryProps.visible = false;
  // Long belt from the press (FACTORY_PRESS_X) to the front of the rival's glove sweep.
  const beltX0 = FACTORY_PRESS_X + 0.3;
  const beltX1 = FACTORY_RIVAL_X - FACTORY_GLOVE_R - 0.2;
  const factoryBelt = new THREE.Mesh(new THREE.BoxGeometry(beltX1 - beltX0, 0.34, 2.85), beltMat);
  factoryBelt.position.set((beltX0 + beltX1) / 2, 0.34, 0);
  factoryBelt.receiveShadow = true;
  factoryProps.add(factoryBelt);
  // Yellow-and-black industrial belt rails
  for (const sz of [-1.54, 1.54]) {
    const fRail = new THREE.Mesh(new THREE.BoxGeometry(beltX1 - beltX0 + 0.2, 0.42, 0.26), hazardMat);
    fRail.position.set((beltX0 + beltX1) / 2, 0.38, sz);
    factoryProps.add(fRail);
  }
  // Bike-powered drive conduit from player bike on the LEFT (x = -4.35) into the Stamping Press (x = -2.1)
  const factoryDriveShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 2.2, 10),
    mats.toon('#ffd836', { emissive: '#ff9900', emissiveIntensity: 0.35 }),
  );
  factoryDriveShaft.rotation.z = Math.PI / 2;
  factoryDriveShaft.position.set(FACTORY_PRESS_X - 1.1, 0.95, 0);
  factoryProps.add(factoryDriveShaft);

  // Heavy Cartoon Industrial Stamping Press Arch at x = -2.05!
  const pressArch = new THREE.Group();
  pressArch.position.set(FACTORY_PRESS_X, 0, 0);
  for (const sz of [-1.45, 1.45]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 3.65, 0.56), mats.toon('#2d364d'));
    pillar.position.set(0, 1.82, sz);
    pressArch.add(pillar);
  }
  const pressHeader = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.88, 3.55), hazardMat);
  pressHeader.position.set(0, 3.72, 0);
  pressArch.add(pressHeader);
  const pressGear = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.24, 14), mats.toon('#ffd836'));
  pressGear.rotation.x = Math.PI / 2;
  pressGear.position.set(0, 3.72, 1.86);
  pressArch.add(pressGear);
  const factoryRam = new THREE.Group();
  factoryRam.position.set(0, 2.65, 0);
  const ramShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.4, 10), chromeSteel);
  ramShaft.position.y = 0.55;
  factoryRam.add(ramShaft);
  const ramPlate = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.42, 2.25), mats.toon('#ff3355'));
  factoryRam.add(ramPlate);
  pressArch.add(factoryRam);
  factoryProps.add(pressArch);

  // Rival Cyclist Mini-Turntable Arena on the RIGHT at x = +4.65!
  const rivalArena = new THREE.Group();
  rivalArena.position.set(FACTORY_RIVAL_X, 0, 0);
  const rivalPad = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.48, 0.42, 24), mats.toon('#2b1540'));
  rivalPad.position.y = 0.24;
  rivalArena.add(rivalPad);
  const rivalRim = new THREE.Mesh(
    new THREE.TorusGeometry(2.38, 0.14, 8, 28),
    mats.toon('#ff2442', { emissive: '#ff1f4b', emissiveIntensity: 0.45 }),
  );
  rivalRim.rotation.x = Math.PI / 2;
  rivalRim.position.y = 0.46;
  rivalArena.add(rivalRim);

  // Stylized Rival Cyclist sitting on a crimson/purple battle-bike facing LEFT (-X) toward incoming player units!
  const rivalRider = new THREE.Group();
  rivalRider.position.set(0, 0.55, 0);
  rivalRider.rotation.y = -Math.PI / 2;
  const rFrame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.75, 1.45), mats.toon('#8f1d45'));
  rFrame.position.set(0, 0.52, 0);
  rivalRider.add(rFrame);
  const rivalWheels: THREE.Group[] = [];
  for (const wz of [-0.62, 0.62]) {
    const wg = new THREE.Group();
    wg.position.set(0, 0.42, wz);
    const rw = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.09, 8, 14), mats.toon('#1c1b29'));
    rw.rotation.y = Math.PI / 2;
    wg.add(rw);
    for (let s = 0; s < 3; s++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), mats.toon('#ffd836'));
      sp.rotation.x = (s * Math.PI) / 3;
      wg.add(sp);
    }
    rivalRider.add(wg);
    rivalWheels.push(wg);
  }
  const rivalLegs: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const lg = new THREE.Group();
    lg.position.set(sx * 0.24, 0.78, -0.02);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.32, 6, 8), mats.toon('#1c1b29'));
    thigh.position.set(0, -0.18, 0.06);
    lg.add(thigh);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.34), mats.toon('#ffd836'));
    shoe.position.set(0, -0.4, 0.14);
    lg.add(shoe);
    rivalRider.add(lg);
    rivalLegs.push(lg);
  }
  const rTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.45, 6, 10), mats.toon('#ff2455'));
  rTorso.position.set(0, 1.25, -0.1);
  rTorso.rotation.x = 0.24;
  rivalRider.add(rTorso);
  const rHead = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), mats.toon('#2d1647'));
  rHead.position.set(0, 1.85, 0.05);
  rivalRider.add(rHead);
  const rVisor = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.18, 0.24),
    mats.toon('#ffd836', { emissive: '#ff9900', emissiveIntensity: 0.65 }),
  );
  rVisor.position.set(0, 1.84, 0.32);
  rivalRider.add(rVisor);
  const rCrest = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.48, 6), mats.toon('#ff2442'));
  rCrest.position.set(0, 2.34, -0.02);
  rivalRider.add(rCrest);
  // Dizzy spinning gold stars when the player breaches & bonks the Rival Cyclist!
  const rivalStars = new THREE.Group();
  rivalStars.position.set(0, 2.55, 0);
  rivalStars.visible = false;
  for (let s = 0; s < 3; s++) {
    const a = (s * Math.PI * 2) / 3;
    const st = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.65 }),
    );
    st.position.set(Math.cos(a) * 0.58, 0, Math.sin(a) * 0.58);
    rivalStars.add(st);
  }
  rivalRider.add(rivalStars);
  rivalArena.add(rivalRider);

  // Rival's Spinning Defensive Weapon Arm (Giant 3D Cartoon Swatter Glove sweeping at radius ~2.0!)
  const rivalWeaponPivot = new THREE.Group();
  rivalWeaponPivot.position.set(0, 1.15, 0);
  const rivalArmBar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.95, 8), mats.toon('#dce8f7'));
  rivalArmBar.rotation.z = Math.PI / 2;
  rivalArmBar.position.set(0.95, 0, 0);
  rivalWeaponPivot.add(rivalArmBar);
  const rivalGlove = new THREE.Group();
  rivalGlove.position.set(2.02, 0, 0);
  const gloveMat = mats.toon('#ff2e55', { emissive: '#ff1f4b', emissiveIntensity: 0.28 });
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.28, 12), mats.toon('#ffd836'));
  cuff.rotation.z = Math.PI / 2;
  cuff.position.set(-0.28, 0, 0);
  rivalGlove.add(cuff);
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.66, 0.26), gloveMat);
  palm.position.set(0.06, 0, 0);
  rivalGlove.add(palm);
  for (let fi = 0; fi < 4; fi++) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 6, 8), gloveMat);
    finger.rotation.z = Math.PI / 2;
    finger.position.set(0.46, -0.24 + fi * 0.16, 0);
    rivalGlove.add(finger);
  }
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.24, 6, 8), gloveMat);
  thumb.position.set(0.18, 0.44, 0.04);
  thumb.rotation.z = -0.55;
  rivalGlove.add(thumb);
  rivalWeaponPivot.add(rivalGlove);
  rivalArena.add(rivalWeaponPivot);

  // Tug-of-war: the rival's own little duck gate, just outside its glove sweep.
  const rivalGate = new THREE.Group();
  rivalGate.position.set(FACTORY_RIVAL_GATE_X + 0.35, 0, 0);
  // Back post + cantilevered beam only, so the gate never hides the clash at the front line.
  const gatePost = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.6, 0.45), mats.toon('#8f1d45'));
  gatePost.position.set(0, 1.3, -1.6);
  rivalGate.add(gatePost);
  const gateBeam = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 2.6), mats.toon('#ff2442'));
  gateBeam.position.set(0, 2.75, -0.6);
  rivalGate.add(gateBeam);
  rivalGate.visible = false;
  factoryProps.add(rivalGate);

  factoryProps.add(rivalArena);
  enableShadows(factoryProps);
  addToonOutlines(factoryProps, mats, 0.036);

  // Rival guard dome (diegetic guard meter): fades and flickers as breaches wear it down, gone while stunned.
  const guardMat = new THREE.MeshBasicMaterial({ color: '#ff4d7a', transparent: true, opacity: 0.22, depthWrite: false });
  const guardDome = new THREE.Mesh(new THREE.SphereGeometry(1.0, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), guardMat);
  guardDome.scale.set(FACTORY_GLOVE_R + 0.5, 2.6, FACTORY_GLOVE_R + 0.5);
  guardDome.position.y = 0.45;
  rivalArena.add(guardDome);
  root.add(factoryProps);

  // 5) WAITER ON A BIKE TIGHTROPE RIG: Dynamic Sagging High-Wire Cable + Circus End Towers + Towering Wobbling Silver Platter!
  const balanceProps = new THREE.Group();
  balanceProps.visible = false;
  // Twin taut steel high-wire halves meeting dynamically beneath the cyclist's wheels for authentic wire sag!
  const ropeSteelMat = mats.toon('#eef6ff', { emissive: '#a8d8ff', emissiveIntensity: 0.35 });
  const tightropeL = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1, 8), ropeSteelMat);
  const tightropeR = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1, 8), ropeSteelMat);
  balanceProps.add(tightropeL, tightropeR);
  // Crimson-and-gold Circus Tightrope End Towers flanking left & right
  for (const tx of [-9.4, 9.4]) {
    const tower = new THREE.Group();
    tower.position.set(tx, 0, 0);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 4.2, 12), mats.toon('#e82038'));
    pole.position.y = 2.1;
    tower.add(pole);
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.0, 0.36, 16), mats.toon('#ffd836'));
    plat.position.y = 1.38;
    tower.add(plat);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), mats.toon('#ffd836'));
    finial.position.y = 4.35;
    tower.add(finial);
    balanceProps.add(tower);
  }
  // Safety net stretched underneath the high-wire!
  const safetyNet = new THREE.Mesh(
    new THREE.BoxGeometry(17.5, 0.12, 3.2),
    mats.toon('#fff5e0', { transparent: true, opacity: 0.55 }),
  );
  safetyNet.position.set(0, 0.32, 0);
  balanceProps.add(safetyNet);
  // Towering Waiter's Silver Platter Pivot held proudly forward above the cyclist's hand!
  const platterPivot = new THREE.Group();
  platterPivot.position.set(0.75, 3.45, 0);
  // Raised waiter forearm holding the tray!
  const waiterArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.65, 6, 8), mats.toon('#ffffff'));
  waiterArm.position.set(0, -0.4, 0);
  platterPivot.add(waiterArm);
  const silverTray = new THREE.Mesh(
    new THREE.CylinderGeometry(1.06, 0.92, 0.12, 24),
    mats.toon('#eef6ff', { emissive: '#94cfff', emissiveIntensity: 0.2 }),
  );
  platterPivot.add(silverTray);
  const trayRim = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.055, 8, 24), mats.toon('#ffd836'));
  trayRim.rotation.x = Math.PI / 2;
  trayRim.position.y = 0.05;
  platterPivot.add(trayRim);
  // 6 Stackable Fancy Courses (porcelain plates, clinking glasses & crowning silver cloche dome!)
  const platterCourses: THREE.Group[] = [];
  for (let i = 0; i < BALANCE_MAX_STACK; i++) {
    const c = new THREE.Group();
    c.position.y = 0.1 + i * 0.31;
    // Encore courses (7+) are smaller and alternate dessert colours so the tower reads as getting sillier.
    const shrink = Math.min(i, 7) * 0.05;
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.74 - shrink, 0.62 - shrink * 0.8, 0.1, 18),
      mats.toon(i >= 6 ? (i % 2 === 0 ? '#ffd1ec' : '#d9f4ff') : '#ffffff'),
    );
    c.add(plate);
    const goldBand = new THREE.Mesh(new THREE.TorusGeometry(0.7 - shrink, 0.028, 6, 18), mats.toon('#ffd836'));
    goldBand.rotation.x = Math.PI / 2;
    goldBand.position.y = 0.04;
    c.add(goldBand);
    if (i % 2 === 0) {
      // Shiny silver cloche dome with gold handle knob!
      const cloche = new THREE.Mesh(
        new THREE.SphereGeometry(0.46 - Math.min(i, 7) * 0.03, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        mats.toon('#d8e6f5'),
      );
      cloche.position.y = 0.05;
      c.add(cloche);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), mats.toon('#ffd836'));
      knob.position.y = 0.52 - Math.min(i, 7) * 0.03;
      c.add(knob);
    } else {
      // Twin golden champagne flutes balancing on the plate!
      for (const gx of [-0.24, 0.24]) {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.05, 0.2, 8), mats.toon('#eef6ff'));
        stem.position.set(gx, 0.15, 0);
        c.add(stem);
        const cup = new THREE.Mesh(
          new THREE.ConeGeometry(0.12, 0.22, 10),
          mats.toon('#fff599', { emissive: '#ffd836', emissiveIntensity: 0.35 }),
        );
        cup.rotation.x = Math.PI;
        cup.position.set(gx, 0.3, 0);
        c.add(cup);
      }
    }
    platterPivot.add(c);
    platterCourses.push(c);
  }
  balanceProps.add(platterPivot);
  enableShadows(balanceProps);
  addToonOutlines(balanceProps, mats, 0.032);
  root.add(balanceProps);

  // 6) BIKE-POWERED CARNIVAL SLINGSHOT RIG: Giant Y-Frame + Stretchy Neon Bands + Bike Winch Strap + 5 Cycling Projectiles!
  const launcherProps = new THREE.Group();
  launcherProps.visible = false;
  // Wooden Carnival Range Lane + Target Bullseye Pad on the right (x = +4.65)!
  const lanePlank = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.28, 4.4), mats.toon('#c48440'));
  lanePlank.position.set(0.6, 0.18, 0);
  lanePlank.receiveShadow = true;
  launcherProps.add(lanePlank);
  for (const [br, bc] of [[2.1, '#ff2442'], [1.4, '#ffffff'], [0.7, '#ff2442']] as const) {
    const bull = new THREE.Mesh(new THREE.CylinderGeometry(br, br, 0.08, 24), mats.toon(bc));
    bull.position.set(4.65, 0.35 + (2.2 - br) * 0.02, 0);
    launcherProps.add(bull);
  }
  // Giant Crimson & Gold Y-Frame Slingshot anchored at x = -1.65!
  const slingPost = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 1.35, 10), mats.toon('#ff2442'));
  slingPost.position.set(-1.65, 0.85, 0);
  launcherProps.add(slingPost);
  for (const sz of [-1, 1]) {
    const forkArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 1.3, 6, 10), mats.toon('#ff2442'));
    forkArm.rotation.x = sz * -0.52;
    forkArm.position.set(-1.65, 2.02, sz * 0.52);
    launcherProps.add(forkArm);
    const tipCap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mats.toon('#ffd836'));
    tipCap.position.set(-1.65, 2.62, sz * 0.94);
    launcherProps.add(tipCap);
  }
  // Stretchy Neon-Yellow Elastic Slingshot Bands + Visible Bike-to-Pouch Winch Strap + Leather Pouch!
  const bandMat = mats.ownToon({ color: '#ffd836', emissive: '#ffaa00', emissiveIntensity: 0.35 });
  const bandL = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1, 8), bandMat);
  const bandR = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1, 8), bandMat);
  const winchStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 8), mats.toon('#eef6ff'));
  launcherProps.add(bandL, bandR, winchStrap);
  const slingPouch = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.65), mats.toon('#6b3f20'));
  slingPouch.position.set(-1.85, 2.1, 0);
  launcherProps.add(slingPouch);

  // 5 Distinct Comic Slingshot Projectiles cycling every shot: Duck -> Bowling Ball -> Piggy Bank -> Alarm Clock -> Swiss Cheese!
  const launchProj = new THREE.Group();
  const launchVariants: THREE.Group[] = [];
  // 0: Giant Rubber Duck Cannonball
  {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 14), mats.toon('#ffe01b', { emissive: '#ffaa00', emissiveIntensity: 0.25 }));
    g.add(ball);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.48, 8), mats.toon('#ff6b1a'));
    beak.rotation.z = -Math.PI / 2;
    beak.position.set(0.62, 0.04, 0);
    g.add(beak);
    for (const sz of [-0.22, 0.22]) {
      const pEye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mats.toon('#12121b'));
      pEye.position.set(0.42, 0.24, sz);
      g.add(pEye);
    }
    launchProj.add(g);
    launchVariants.push(g);
  }
  // 1: Cosmic Marble Bowling Ball!
  {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 14), mats.toon('#ffffff', { tex: 'bowlingBall', gloss: 0.85 }));
    ball.userData.keepCustomMat = true;
    g.add(ball);
    for (const [hx, hy, hz] of [[0.52, 0.24, 0.12], [0.52, 0.24, -0.12], [0.56, 0.04, 0]] as const) {
      const hole = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), mats.toon('#100a1f'));
      hole.position.set(hx, hy, hz);
      g.add(hole);
    }
    launchProj.add(g);
    launchVariants.push(g);
  }
  // 2: Flying Porcelain Piggy Bank!
  {
    const g = new THREE.Group();
    const bodyP = new THREE.Mesh(new THREE.SphereGeometry(0.56, 14, 12), mats.toon('#ff82b8'));
    bodyP.scale.set(1.18, 0.9, 0.92);
    g.add(bodyP);
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.2, 12), mats.toon('#ff4f95'));
    snout.rotation.z = Math.PI / 2;
    snout.position.set(0.66, 0, 0);
    g.add(snout);
    for (const sz of [-0.25, 0.25]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.26, 4), mats.toon('#ff82b8'));
      ear.position.set(0.24, 0.48, sz);
      g.add(ear);
    }
    launchProj.add(g);
    launchVariants.push(g);
  }
  // 3: Ringing Twin-Bell Alarm Clock!
  {
    const g = new THREE.Group();
    const bodyC = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.36, 18), mats.toon('#ff3b5c'));
    bodyC.rotation.x = Math.PI / 2;
    g.add(bodyC);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.46, 16), mats.toon('#ffffff', { tex: 'clockFace' }));
    face.position.z = 0.2;
    face.userData.keepCustomMat = true;
    g.add(face);
    for (const sx of [-0.36, 0.36]) {
      const bell = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mats.toon('#ffd836'));
      bell.position.set(sx, 0.52, 0);
      g.add(bell);
    }
    launchProj.add(g);
    launchVariants.push(g);
  }
  // 4: Giant Golden Swiss Cheese Wheel!
  {
    const g = new THREE.Group();
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.42, 18), mats.toon('#ffd836'));
    wheel.rotation.x = Math.PI / 2;
    g.add(wheel);
    for (const [cx, cy] of [[-0.22, 0.18], [0.24, -0.14], [0.05, 0.28], [-0.18, -0.24]] as const) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.45, 10), mats.toon('#d99316'));
      hole.rotation.x = Math.PI / 2;
      hole.position.set(cx, cy, 0);
      g.add(hole);
    }
    launchProj.add(g);
    launchVariants.push(g);
  }
  launcherProps.add(launchProj);
  enableShadows(launcherProps);
  addToonOutlines(launcherProps, mats, 0.034);
  root.add(launcherProps);

  let activeWeapon: WeaponId | null = null;
  let activeMode: WaveMode = 'conveyor';
  let cutterMesh: THREE.Group | null = null;
  let gatorUpperJaw: THREE.Group | null = null;
  let gatorLowerJaw: THREE.Group | null = null;
  let gatorPistons: THREE.Mesh[] = [];
  const gatorEyeMat = mats.ownToon({ color: '#fffbe0', emissive: '#000000', emissiveIntensity: 0 });
  const loadingTex = mats.texBank.get('loadingGrid');

  function setWeapon(id: WeaponId, mode: WaveMode): void {
    if (id === activeWeapon && mode === activeMode) return;
    activeWeapon = id;
    activeMode = mode;
    gatorUpperJaw = null;
    gatorLowerJaw = null;
    gatorPistons = [];

    if (cutterMesh) {
      cutterHub.remove(cutterMesh);
      disposeObject(cutterMesh, false);
      cutterMesh = null;
    }

    // Swap track surface & props cleanly for every linear battle-bike mode!
    const isWater = mode === 'chomp' || mode === 'winch';
    const isLoading = mode === 'loading';
    const isFactory = mode === 'factory';
    const isBalance = mode === 'balance';
    const isLauncher = mode === 'launcher';
    beltMat.map = isLoading ? loadingTex : isWater ? riverTex : beltTex;
    beltMat.needsUpdate = true;
    belt.visible =
      !isFactory &&
      !isBalance &&
      !isLauncher &&
      mode !== 'climb' &&
      !(isLoading && id !== 'loading_crank');
    conveyorProps.visible = mode === 'conveyor';
    dockProps.visible = isWater;
    loadingProps.visible = isLoading;
    arcadeSub.visible = isLoading && id === 'loading_crank';
    laundrySub.visible = isLoading && id === 'laundry_drum';
    vinylSub.visible = isLoading && id === 'vinyl_deck';
    factoryProps.visible = isFactory;
    balanceProps.visible = isBalance;
    launcherProps.visible = isLauncher;
    fishingRodGroup.visible = mode === 'winch';
    sparkFender.visible = mode === 'conveyor';
    driveChain.visible = mode !== 'chomp' && !isFactory && !isBalance && !isLauncher;
    winchRope.visible = mode === 'winch';
    winchHook.visible = mode === 'winch';
    cutterHub.rotation.set(0, 0, 0);

    const cg = new THREE.Group();
    if (id === 'buzzsaw') {
      // Giant 24-tooth Chrome Circular Saw Blade REPLACING the bike's front wheel!
      const blade = new THREE.Mesh(
        createBuzzsawGeometry(),
        mats.toon('#eef6ff', { emissive: '#94cfff', emissiveIntensity: 0.2 }),
      );
      cg.add(blade);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.28, 18), mats.toon('#ff2442'));
      hub.rotation.x = Math.PI / 2;
      cg.add(hub);
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.36, 6), mats.toon('#ffd836'));
      bolt.rotation.x = Math.PI / 2;
      cg.add(bolt);
    } else if (id === 'shredder') {
      // Front-Wheel Industrial Office Shredder Drum with VISIBLE SERRATED TEETH so spinning pops!
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 2.35, 16), mats.toon('#2d364d'));
      shaft.rotation.x = Math.PI / 2;
      cg.add(shaft);
      for (let i = -3; i <= 3; i++) {
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(1.02, 1.02, 0.14, 14),
          mats.toon(i % 2 === 0 ? '#eef6ff' : '#3bd8f5'),
        );
        disc.rotation.x = Math.PI / 2;
        disc.position.z = i * 0.3;
        cg.add(disc);
      }
      // Chunky dark-steel & yellow shredder claw teeth around the drum so high-RPM rotation is unmistakable!
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI * 2) / 8;
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.22, 0.18, 2.15),
          mats.toon(k % 2 === 0 ? '#1f283b' : '#ffd836'),
        );
        bar.position.set(Math.cos(a) * 1.04, Math.sin(a) * 1.04, 0);
        bar.rotation.z = a;
        cg.add(bar);
      }
    } else if (id === 'grater') {
      // Front-Wheel Rotary Stainless Cheese Grater Drum!
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 2.3, 20), mats.toon('#e2ecf7'));
      drum.rotation.x = Math.PI / 2;
      cg.add(drum);
      const toothMat = mats.toon('#ffd836');
      for (let r = 0; r < 10; r++) {
        const a = (r * Math.PI * 2) / 10;
        for (const sz of [-0.72, 0, 0.72]) {
          const t = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.26, 4), toothMat);
          t.position.set(Math.cos(a) * 1.08, Math.sin(a) * 1.08, sz);
          t.rotation.z = a - Math.PI / 2;
          cg.add(t);
        }
      }
    } else if (id === 'gator_jaw') {
      // HIGH-CRAFT SCULPTED ANIMATRONIC ALLIGATOR HEAD with tapered beveled snout, gatorScales, nostrils, scale ridge,
      // glossy catchlight eyes, riveted brass jaw hinges, red throat + dangling uvula, & animated steel hydraulic pistons!
      const scaleMat = mats.toon('#ffffff', { tex: 'gatorScales' });
      const gatorDark = mats.toon('#188a36');
      const bellyYellow = mats.toon('#edf582');
      const brassMat = mats.toon('#ffd026');
      const toothMat = mats.toon('#fffef5');

      // Sculpted scaly neck collar + riveted brass mechanical hinge discs!
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.74, 0.85, 14), scaleMat);
      neck.rotation.z = Math.PI / 2;
      neck.position.set(0.66, 0, 0);
      cg.add(neck);
      for (const sz of [-0.66, 0.66]) {
        const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 12), brassMat);
        hinge.rotation.x = Math.PI / 2;
        hinge.position.set(0.55, 0, sz);
        cg.add(hinge);
        const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.18, 6), mats.toon('#2d364d'));
        rivet.rotation.x = Math.PI / 2;
        rivet.position.set(0.55, 0, sz);
        cg.add(rivet);
      }

      // Bright red cartoon throat + comical dangling pink uvula inside the maw!
      const throat = new THREE.Mesh(new THREE.SphereGeometry(0.56, 12, 10), mats.toon('#b81840'));
      throat.position.set(0.28, -0.02, 0);
      cg.add(throat);
      const uvula = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), mats.toon('#ff6699'));
      uvula.scale.set(0.85, 1.35, 0.85);
      uvula.position.set(-0.08, 0.12, 0);
      cg.add(uvula);

      // Twin animated steel hydraulic pistons connecting the jaws on both sides!
      for (const sz of [-0.64, 0.64]) {
        const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.82, 8), chromeMat);
        piston.position.set(0.12, 0.04, sz);
        cg.add(piston);
        gatorPistons.push(piston);
      }

      // Sculpted Tapered Crocodilian Snout Shape (wide cheeks -> tapered bridge -> flared bulbous nose!)
      const snoutShape = new THREE.Shape();
      snoutShape.moveTo(0.12, -0.68);
      snoutShape.lineTo(0.12, 0.68);
      snoutShape.bezierCurveTo(-0.45, 0.72, -1.15, 0.56, -1.62, 0.58);
      snoutShape.bezierCurveTo(-2.02, 0.56, -2.06, 0.18, -2.06, 0);
      snoutShape.bezierCurveTo(-2.06, -0.18, -2.02, -0.56, -1.62, -0.58);
      snoutShape.bezierCurveTo(-1.15, -0.56, -0.45, -0.72, 0.12, -0.68);
      snoutShape.closePath();

      // Articulated UPPER JAW (pivots at x = +0.55, extends forward to x = -1.51!)
      const upper = new THREE.Group();
      upper.position.set(0.55, 0.12, 0);
      const upperGeo = new THREE.ExtrudeGeometry(snoutShape, {
        depth: 0.34,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.07,
        bevelThickness: 0.07,
      });
      upperGeo.rotateX(Math.PI / 2);
      const snoutMesh = new THREE.Mesh(upperGeo, scaleMat);
      snoutMesh.position.set(0, 0.36, 0);
      upper.add(snoutMesh);

      // Flared sculpted nostril bosses with dark recessed nostrils + bumpy dorsal osteoderm scale ridge!
      for (const sz of [-0.26, 0.26]) {
        const boss = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), scaleMat);
        boss.scale.set(1.1, 0.85, 0.95);
        boss.position.set(-1.78, 0.44, sz);
        upper.add(boss);
        const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), mats.toon('#142419'));
        nostril.position.set(-1.92, 0.48, sz * 1.08);
        upper.add(nostril);
      }
      for (let r = 0; r < 3; r++) {
        const scute = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 5), gatorDark);
        scute.position.set(-0.78 - r * 0.34, 0.46, 0);
        upper.add(scute);
      }

      // Expressive hooded cartoon eyes with glossy white specular catchlights!
      for (const sz of [-0.44, 0.44]) {
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), gatorDark);
        hood.position.set(-0.26, 0.66, sz);
        hood.rotation.z = 0.25;
        upper.add(hood);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), gatorEyeMat);
        eye.position.set(-0.4, 0.66, sz * 1.04);
        upper.add(eye);
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), mats.toon('#12121b'));
        pupil.position.set(-0.62, 0.68, sz * 1.12);
        upper.add(pupil);
        const glint = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 6, 6),
          mats.toon('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.85 }),
        );
        glint.position.set(-0.69, 0.76, sz * 1.16);
        upper.add(glint);
      }

      // Slightly outward-splayed interlocking upper fangs!
      for (let i = 0; i < 4; i++) {
        const fx = -0.48 - i * 0.4;
        const fz = 0.54 - (i === 1 ? 0.04 : i === 2 ? 0.05 : 0);
        for (const sign of [-1, 1]) {
          const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.115, i === 3 ? 0.38 : 0.32, 6), toothMat);
          tooth.rotation.x = Math.PI + sign * 0.14;
          tooth.position.set(fx, -0.1, sign * fz);
          upper.add(tooth);
        }
      }
      cg.add(upper);
      gatorUpperJaw = upper;

      // Articulated LOWER JAW (matching tapered beveled silhouette + ridged belly chin + sculpted pink tongue!)
      const lower = new THREE.Group();
      lower.position.set(0.55, -0.12, 0);
      const lowerGeo = new THREE.ExtrudeGeometry(snoutShape, {
        depth: 0.24,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.05,
        bevelThickness: 0.05,
      });
      lowerGeo.rotateX(Math.PI / 2);
      const chinMesh = new THREE.Mesh(lowerGeo, bellyYellow);
      chinMesh.scale.set(0.95, 1, 0.92);
      chinMesh.position.set(0, -0.02, 0);
      lower.add(chinMesh);
      const tongue = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.86, 8, 10), mats.toon('#ff4f8b'));
      tongue.rotation.z = Math.PI / 2;
      tongue.scale.set(1, 0.52, 1.15);
      tongue.position.set(-0.88, 0.08, 0);
      lower.add(tongue);
      for (let i = 0; i < 4; i++) {
        const fx = -0.34 - i * 0.4;
        for (const sign of [-1, 1]) {
          const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.3, 6), toothMat);
          tooth.rotation.x = sign * -0.12;
          tooth.position.set(fx, 0.12, sign * 0.46);
          lower.add(tooth);
        }
      }
      cg.add(lower);
      gatorLowerJaw = lower;
    } else if (id === 'loading_crank' || id === 'laundry_drum' || id === 'vinyl_deck') {
      // Glowing Pedal-Powered Flywheel tailored per chill break (Neon Arcade / Sudsy Washer / Gold Vinyl Strobe)!
      const rimCol = id === 'laundry_drum' ? '#66e0ff' : id === 'vinyl_deck' ? '#ff3b8d' : '#00f0ff';
      const spokeCol = id === 'laundry_drum' ? '#ffffff' : id === 'vinyl_deck' ? '#ffd836' : '#39ff7a';
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.92, 0.14, 10, 24),
        mats.toon(rimCol, { emissive: rimCol, emissiveIntensity: 0.55 }),
      );
      cg.add(rim);
      const hub = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.44, 14),
        mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.45 }),
      );
      hub.rotation.x = Math.PI / 2;
      cg.add(hub);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const spoke = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 1.72, 0.1),
          mats.toon(i % 2 === 0 ? '#ffd836' : spokeCol, { emissive: spokeCol, emissiveIntensity: 0.28 }),
        );
        spoke.rotation.z = a;
        cg.add(spoke);
      }
    } else if (id === 'factory_belt' || id === 'factory_press' || id === 'waiter_tray' || id === 'slingshot') {
      // Intact-bike modes keep the player's own front wheel — no front-fork replacement needed!
    } else if (id === 'piano_pulley') {
      // Dedicated Heavy Industrial Cast-Iron Rope Pulley Flywheel (distinct from fishing reel!)
      const ironMat = mats.toon('#2d3345');
      const brassMat = mats.toon('#ffd026', { emissive: '#ff9500', emissiveIntensity: 0.22 });
      const ropeDrumMat = mats.toon('#e8dec8');
      // Deep central grooved rope-winding drum
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.68, 22), ropeDrumMat);
      drum.rotation.x = Math.PI / 2;
      cg.add(drum);
      for (const sz of [-0.22, 0, 0.22]) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.045, 6, 20), mats.toon('#c4b08b'));
        coil.position.z = sz;
        cg.add(coil);
      }
      // Twin flanged cast-iron outer pulley rims + 6 riveted steel spokes!
      for (const sz of [-0.42, 0.42]) {
        const flange = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.14, 10, 24), ironMat);
        flange.position.z = sz;
        cg.add(flange);
        const brassRim = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.045, 6, 20), brassMat);
        brassRim.position.z = sz + (sz > 0 ? 0.08 : -0.08);
        cg.add(brassRim);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.76, 0.18), ironMat);
        sp.rotation.z = a;
        cg.add(sp);
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), brassMat);
        rivet.position.set(Math.cos(a) * 0.94, Math.sin(a) * 0.94, 0.46);
        cg.add(rivet);
      }
      // Heavy toothed brass ratchet hub on the front face!
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.96, 12), brassMat);
      hub.rotation.x = Math.PI / 2;
      cg.add(hub);
    } else {
      // Detailed Deep-Sea Anodized Spinning/Trolling Reel (Harbor Winch!)
      const navyMat = mats.toon('#16386e');
      const goldMat = mats.toon('#ffd026', { emissive: '#ff9900', emissiveIntensity: 0.2 });
      const lineSpoolMat = mats.toon('#eef6ff');
      // Wound white braided-line spool core with subtle ridge bands
      const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.02, 20), lineSpoolMat);
      spool.rotation.x = Math.PI / 2;
      cg.add(spool);
      for (const sz of [-0.3, 0, 0.3]) {
        const lineBand = new THREE.Mesh(new THREE.TorusGeometry(0.565, 0.032, 6, 18), mats.toon('#cde8ff'));
        lineBand.position.z = sz;
        cg.add(lineBand);
      }
      // Perforated metallic navy/brass & gold side-plates
      for (const sz of [-0.56, 0.56]) {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.14, 20), navyMat);
        plate.rotation.x = Math.PI / 2;
        plate.position.z = sz;
        cg.add(plate);
        const trimRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.065, 8, 22), goldMat);
        trimRing.position.z = sz + (sz > 0 ? 0.05 : -0.05);
        cg.add(trimRing);
      }
      // Chrome frame crossbar pillars connecting both reel plates
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.18, 8), chromeMat);
        bar.rotation.x = Math.PI / 2;
        bar.position.set(Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0);
        cg.add(bar);
      }
      // 5-point brass star drag wheel + heavy offset reel crank arm + ergonomic cork power knob!
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5;
        const starLeg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.58, 0.08), goldMat);
        starLeg.rotation.z = a;
        starLeg.position.z = 0.68;
        cg.add(starLeg);
      }
      const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.12, 0.09), chromeMat);
      crankArm.position.set(0, 0.42, 0.78);
      cg.add(crankArm);
      const knobShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.28, 8), chromeMat);
      knobShaft.rotation.x = Math.PI / 2;
      knobShaft.position.set(0, 0.92, 0.9);
      cg.add(knobShaft);
      const corkKnob = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.22, 6, 10), corkMat);
      corkKnob.rotation.x = Math.PI / 2;
      corkKnob.position.set(0, 0.92, 1.08);
      cg.add(corkKnob);
    }

    enableShadows(cg);
    addToonOutlines(cg, mats, 0.04);
    cutterMesh = cg;
    cutterHub.add(cg);
  }

  let prevJawOpen = 0.25;
  let gatorSnapSquash = 0;
  const ropeP0 = new THREE.Vector3();
  const ropeP1 = new THREE.Vector3();
  const ropeDir = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  return {
    root,
    beltMat,
    cutterHub,
    setWeapon,
    update({
      active,
      visible = true,
      mode,
      beltOffset,
      angle,
      dropY,
      landSquash = 1,
      jamPct = 0,
      jawOpen = 0,
      jawChatter = false,
      frenzy = false,
      winchTension = 0,
      catchPos = null,
      loadingPct = 0,
      loadingStalled = false,
      rivalAngle = 0,
      rivalBonkedS = 0,
      rivalGuard = 1,
      laneWar = false,
      factoryCharge = 0,
      balanceTilt = 0,
      balanceStack = 1,
      launchCharge = 0,
      launchFlight = 0,
      launchShotIndex = 0,
      laundryPhase = 'wash',
      t = 0,
    }) {
      root.visible = active;
      if (!active) return;
      if (beltMat.map) {
        beltMat.map.offset.x = -beltOffset * 2;
      }

      // Gently animate whitewater foam puffs bobbing at the dock bow!
      if (dockProps.visible) {
        foamGroup.position.y = Math.sin(t * (frenzy ? 16 : 9)) * (frenzy ? 0.1 : 0.06);
      }
      // Spin the bike's front drive sprocket 1:1 with the pedals!
      frontSprocket.rotation.y = angle;

      // Hide & drop front-wheel bike contraption together with the rider as curtains open — zero floating tools!
      const isFactory = mode === 'factory';
      const isIntactBike = isFactory || mode === 'balance' || mode === 'launcher';
      const showTool = visible && dropY < 12.5 && !isIntactBike;
      frontFork.visible = showTool;
      cutterHub.visible = showTool;
      fishingRodGroup.visible = mode === 'winch' && showTool;
      frontFork.position.y = dropY;

      // Volume-preserving elastic squash & stretch on drops, landings, & alligator bite snaps!
      const syDrop = Math.max(0.55, Math.min(1.4, landSquash));
      const xzDrop = 1 / Math.sqrt(syDrop);
      frontFork.scale.set(xzDrop, syDrop, xzDrop);

      // Shudder front wheel on paper jam, heavy winch strain, OR over-speed alligator jaw chatter!
      const jamJitter = jamPct > 0.15 ? Math.sin(t * 48) * jamPct * 0.12 : 0;
      const winchJitter = (mode === 'winch' || mode === 'climb') && winchTension > 0.65 ? Math.sin(t * 52) * 0.055 : 0;
      const chatterJitter = mode === 'chomp' && jawChatter ? Math.sin(t * 68) * 0.09 : 0;
      cutterHub.position.set(0.55 + jamJitter + winchJitter + chatterJitter, 1.38 + dropY, 0);

      if (mode === 'chomp') {
        // Trigger juicy cartoon bite-snap squash right as the alligator jaws slam shut!
        if (!jawChatter && prevJawOpen > 0.22 && jawOpen <= 0.22) {
          gatorSnapSquash = 1.0;
        }
        prevJawOpen = jawOpen;
        gatorSnapSquash = Math.max(0, gatorSnapSquash - 0.09);
        const snapWave = gatorSnapSquash > 0.01 ? -Math.sin(gatorSnapSquash * Math.PI * 1.6) * gatorSnapSquash * 0.22 : 0;
        const frenzyPulse = frenzy ? 1 + Math.sin(t * 18) * 0.045 : 1;
        const gatorSy = Math.max(0.72, (syDrop + snapWave) * frenzyPulse);
        const gatorXZ = 1 / Math.sqrt(gatorSy);
        cutterHub.scale.set(gatorXZ, gatorSy, gatorXZ);

        // Diegetic alligator eye state: warm cream (steady) -> glowing gold (Frenzy/Telegraph) -> fiery red-orange (TOO FAST!)
        if (jawChatter) {
          gatorEyeMat.color.set('#ff5522');
          gatorEyeMat.emissive.set('#ff1e00');
          gatorEyeMat.emissiveIntensity = 0.65 + Math.abs(Math.sin(t * 32)) * 0.35;
        } else if (frenzy) {
          gatorEyeMat.color.set('#fff04d');
          gatorEyeMat.emissive.set('#ffaa00');
          gatorEyeMat.emissiveIntensity = 0.55 + Math.sin(t * 16) * 0.2;
        } else {
          gatorEyeMat.color.set('#fffbe0');
          gatorEyeMat.emissive.set('#000000');
          gatorEyeMat.emissiveIntensity = 0;
        }

        // Wide, snappy 1:1 Articulated Animatronic Alligator Jaw + subtle lively head rock + extending hydraulic pistons!
        cutterHub.rotation.z = jawChatter ? Math.sin(t * 55) * 0.08 : -jawOpen * 0.08;
        if (gatorUpperJaw) gatorUpperJaw.rotation.z = -jawOpen * 0.98;
        if (gatorLowerJaw) gatorLowerJaw.rotation.z = jawOpen * 0.62;
        for (const p of gatorPistons) {
          p.scale.y = 0.58 + jawOpen * 0.95;
          p.position.y = 0.04 + jawOpen * 0.08;
        }
      } else {
        // Front-wheel Saw / Shredder / Grater / Deep-Sea Reel / Chill Flywheels / Piano Pulley spin 1:1 with the pedals!
        cutterHub.scale.set(xzDrop, syDrop, xzDrop);
        cutterHub.rotation.z = angle;
      }

      // Parabolic fighting flex on the deep-sea fishing rod + taut braided line from flexing rod tip to bobber/hook!
      if (mode === 'winch' && showTool) {
        fishingRodGroup.position.set(0.68 + winchJitter * 0.5, 1.68 + dropY, 0);
        const basePitch = -0.68; // angles rod proudly upward & forward (-X)
        const flexLoad = 0.06 + winchTension * 0.22;
        const tipVibe = Math.sin(t * (18 + winchTension * 24)) * (0.015 + winchTension * 0.045);
        for (let i = 0; i < rodJoints.length; i++) {
          const j = rodJoints[i]!;
          const w = (i + 1) / rodJoints.length;
          // Positive rotation.z bends the -X rod DOWNWARD into a fighting arc toward the water catch!
          j.rotation.z = (i === 0 ? basePitch : 0) + flexLoad * w * 1.45 + tipVibe * w;
        }
        if (catchPos) {
          winchRope.visible = true;
          winchHook.visible = true;
          fishingRodGroup.updateMatrixWorld(true);
          rodTipMarker.getWorldPosition(ropeP0);
          root.worldToLocal(ropeP0);
          ropeP1.set(catchPos.x + 0.65, catchPos.y + 0.75, 0);
          ropeDir.subVectors(ropeP1, ropeP0);
          const len = Math.max(0.15, ropeDir.length());
          winchRope.position.copy(ropeP0).addScaledVector(ropeDir, 0.5);
          winchRope.scale.set(1 + winchTension * 0.35, len, 1 + winchTension * 0.35);
          winchRope.quaternion.setFromUnitVectors(upVec, ropeDir.normalize());
          ropeMat.emissiveIntensity = 0.15 + winchTension * 0.75;
          winchHook.position.copy(ropeP1);
          winchHook.rotation.z = Math.sin(t * 10) * 0.14;
        } else {
          winchRope.visible = false;
          winchHook.visible = false;
        }
      } else {
        winchRope.visible = false;
        winchHook.visible = false;
      }

      // Chill Recovery Break 3D Props: Loading Progress Bar / Laundromat Drum / Hi-Fi Vinyl LP!
      if (mode === 'loading') {
        const frac = Math.max(0.015, Math.min(1, loadingPct / 100));
        barFillPivot.scale.x = frac;
        if (loadingStalled) {
          const blink = 0.45 + Math.abs(Math.sin(t * 14)) * 0.55;
          barFillMat.color.set('#ff9500');
          barFillMat.emissive.set('#ff5500');
          barFillMat.emissiveIntensity = blink;
        } else {
          barFillMat.color.set(frac > 0.92 ? '#39ff7a' : '#00f0ff');
          barFillMat.emissive.set(frac > 0.92 ? '#00e65c' : '#00c8ff');
          barFillMat.emissiveIntensity = 0.55 + Math.sin(t * 10) * 0.2;
        }
        throbberGroup.rotation.z = -angle * 1.15;
        const throbPulse = loadingStalled ? 0.94 + Math.sin(t * 18) * 0.06 : 1 + Math.sin(t * 8) * 0.05;
        throbberGroup.scale.setScalar(throbPulse);
        // Tumbling front-load washing machine drum + gentle spin-cycle cabinet vibration!
        updateLaundryTumble(tumbleState, laundryItems, suds, waterGeo, water, laundryDrumSpin, angle, t, laundryPhase);
        laundrySub.position.x = loadingStalled ? 0 : Math.sin(t * 28) * 0.03;
        // Smooth 33/78 RPM Hi-Fi Vinyl LP platter spin!
        vinylSpin.rotation.y = -angle * 0.9;
      }

      // Inverted Factory Siege Animation: Stamping Press Ram + Gear + Animated Rival Cyclist & Spinning Swatter Glove!
      if (isFactory) {
        const ch = Math.max(0, Math.min(1, factoryCharge));
        const plunge = ch > 0.85 ? ((ch - 0.85) / 0.15) * 1.35 : (1 - ch) * 0.22;
        factoryRam.position.y = 2.65 - plunge;
        pressGear.rotation.z = -angle * 1.25;
        rivalWeaponPivot.rotation.y = -rivalAngle;
        for (const rw of rivalWheels) rw.rotation.x = rivalAngle * 2.2;
        if (rivalLegs[0]) rivalLegs[0].rotation.x = Math.sin(rivalAngle * 2.2) * 0.65;
        if (rivalLegs[1]) rivalLegs[1].rotation.x = Math.sin(rivalAngle * 2.2 + Math.PI) * 0.65;
        rivalGate.visible = laneWar;
        const g = Math.max(0, Math.min(1, rivalGuard));
        guardDome.visible = rivalBonkedS <= 0.02 && g > 0.01;
        guardMat.opacity = (0.08 + g * 0.2) * (g < 0.35 ? 0.6 + Math.abs(Math.sin(t * 18)) * 0.4 : 1);
        guardMat.color.set(g < 0.35 ? '#ff7a3d' : '#ff4d7a');
        rivalStars.visible = rivalBonkedS > 0.02;
        if (rivalStars.visible) {
          rivalStars.rotation.y = t * 7.5;
          rivalRider.rotation.z = Math.sin(t * 28) * 0.18;
        } else {
          rivalRider.rotation.z = Math.sin(t * 9) * 0.04;
        }
      }

      // Waiter on a Bike Tightrope Animation: Dynamic High-Wire Sag + Wobbling Silver Platter & Stacking Courses!
      if (mode === 'balance') {
        const sagY = 1.34 - Math.abs(Math.sin(angle * 2)) * 0.06;
        const placeWire = (mesh: THREE.Mesh, endX: number) => {
          ropeP0.set(endX, 1.46, 0);
          ropeP1.set(0, sagY, 0);
          ropeDir.subVectors(ropeP1, ropeP0);
          const len = Math.max(0.2, ropeDir.length());
          mesh.position.copy(ropeP0).addScaledVector(ropeDir, 0.5);
          mesh.scale.set(1, len, 1);
          mesh.quaternion.setFromUnitVectors(upVec, ropeDir.normalize());
        };
        placeWire(tightropeL, -9.4);
        placeWire(tightropeR, 9.4);

        const showPlatter = visible && dropY < 12.5;
        platterPivot.visible = showPlatter;
        platterPivot.position.set(0.78, 3.45 + dropY, 0);
        // Dramatic comedy platter lean responding directly to balanceTilt!
        const wobbleJiggle = Math.abs(balanceTilt) > 0.55 ? Math.sin(t * 24) * 0.08 : Math.sin(t * 5) * 0.025;
        platterPivot.rotation.z = -balanceTilt * 0.56 + wobbleJiggle;
        for (let i = 0; i < platterCourses.length; i++) {
          const c = platterCourses[i]!;
          c.visible = i < balanceStack;
          // Higher stacked plates sway with playful cascading lag!
          c.position.x = Math.sin(t * 7 + i * 0.7) * (0.02 + Math.abs(balanceTilt) * 0.06) * (i + 1);
        }
      }

      // Bike-Powered Carnival Slingshot Animation: Stretchy Bands + Bike Winch Strap + 5 Cycling Projectiles!
      if (mode === 'launcher') {
        const ch = Math.max(0, Math.min(1, launchCharge));
        const fl = Math.max(0, Math.min(1, launchFlight));
        const drawBack = fl > 0 ? Math.max(0, 1 - fl * 6) : ch;
        const pouchX = -1.75 - drawBack * 1.55;
        const pouchY = 2.45 - drawBack * 0.35;
        slingPouch.position.set(pouchX, pouchY, 0);
        // Stretch both elastic bands cleanly from the Y-fork tips to the sliding pouch!
        const placeBand = (band: THREE.Mesh, tipZ: number) => {
          ropeP0.set(-1.65, 2.62, tipZ);
          ropeP1.set(pouchX, pouchY, tipZ * 0.25);
          ropeDir.subVectors(ropeP1, ropeP0);
          const len = Math.max(0.1, ropeDir.length());
          band.position.copy(ropeP0).addScaledVector(ropeDir, 0.5);
          band.scale.set(1 - drawBack * 0.25, len, 1 - drawBack * 0.25);
          band.quaternion.setFromUnitVectors(upVec, ropeDir.normalize());
        };
        placeBand(bandL, -0.94);
        placeBand(bandR, 0.94);
        bandMat.emissiveIntensity = 0.25 + drawBack * 0.75;

        // Visible taut winch strap connecting bike frame (-3.8, 0.95) to the slingshot pouch while drawing!
        winchStrap.visible = fl <= 0.01;
        if (winchStrap.visible) {
          ropeP0.set(-3.8, 0.95, 0);
          ropeP1.set(pouchX - 0.14, pouchY, 0);
          ropeDir.subVectors(ropeP1, ropeP0);
          const sLen = Math.max(0.1, ropeDir.length());
          winchStrap.position.copy(ropeP0).addScaledVector(ropeDir, 0.5);
          winchStrap.scale.set(1, sLen, 1);
          winchStrap.quaternion.setFromUnitVectors(upVec, ropeDir.normalize());
        }

        // Toggle active comic projectile variant (cycles Duck -> Bowling -> Piggy -> Clock -> Cheese!)
        const activeProjIdx = ((launchShotIndex % launchVariants.length) + launchVariants.length) % launchVariants.length;
        for (let i = 0; i < launchVariants.length; i++) {
          launchVariants[i]!.visible = i === activeProjIdx;
        }
        if (fl > 0) {
          launchProj.visible = true;
          const px = -1.6 + fl * 6.3;
          const py = 2.3 + Math.sin(fl * Math.PI) * 3.1 - fl * 0.95;
          launchProj.position.set(px, py, 0);
          launchProj.rotation.z = -fl * Math.PI * 5;
        } else {
          launchProj.visible = true;
          launchProj.position.set(pouchX + 0.38, pouchY + 0.1, 0);
          launchProj.rotation.z = Math.sin(t * 24) * drawBack * 0.12;
        }
      }

      beaconMat.emissiveIntensity = 0.35 + Math.max(0, Math.sin(t * 9)) * 0.75;
    },
    dispose() {
      if (cutterMesh) {
        cutterHub.remove(cutterMesh);
        disposeObject(cutterMesh, false);
        cutterMesh = null;
      }
      disposeObject(root, false);
      beltMat.dispose();
      gatorEyeMat.dispose();
      barFillMat.dispose();
      bandMat.dispose();
      guardMat.dispose();
    },
  };
}

/** Remap a geometry's UVs (optionally only one draw group) into a cell of the 3x2 `fruitCuts` atlas. */
function atlasCell(geo: THREE.BufferGeometry, col: number, row: number, group?: number): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const verts = new Set<number>();
  const idx = geo.index;
  if (group !== undefined && idx) {
    const gr = geo.groups[group]!;
    for (let i = gr.start; i < gr.start + gr.count; i++) verts.add(idx.getX(i));
  } else {
    for (let i = 0; i < uv.count; i++) verts.add(i);
  }
  for (const i of verts) uv.setXY(i, (col + uv.getX(i)) / 3, (1 - row + uv.getY(i)) / 2);
  return geo;
}

/** Fruit-specific slice debris: a melon half keeps its green rind; a pineapple splits lengthwise or into rings. */
function fruitCutGeo(kind: 'melon_half' | 'pineapple_half' | 'pineapple_ring'): THREE.BufferGeometry {
  if (kind === 'melon_half') {
    const dome = atlasCell(new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 1, 0);
    dome.scale(1.08, 0.92, 1);
    const face = atlasCell(new THREE.CircleGeometry(0.5, 20), 0, 0);
    face.rotateX(Math.PI / 2);
    face.scale(1.08, 1, 1);
    return mergeGeometries([dome, face])!;
  }
  if (kind === 'pineapple_half') {
    const shell = atlasCell(new THREE.CylinderGeometry(0.36, 0.36, 0.9, 14, 1, true, 0, Math.PI), 2, 0);
    const face = atlasCell(new THREE.PlaneGeometry(0.72, 0.9), 1, 1);
    face.rotateY(-Math.PI / 2);
    return mergeGeometries([shell, face])!;
  }
  const ring = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 20);
  atlasCell(ring, 2, 0, 0);
  atlasCell(ring, 0, 1, 1);
  atlasCell(ring, 0, 1, 2);
  ring.clearGroups();
  return ring;
}

/** Shared, allocation-free geometry bank for pooled debris, floor mess, and 3D impact shock-rings! */
export interface FxGeoBank {
  debris(kind: DebrisKind): THREE.BufferGeometry;
  mess(kind: MessKind): THREE.BufferGeometry;
  impactRing: THREE.BufferGeometry;
  dispose(): void;
}

export function createFxGeoBank(): FxGeoBank {
  const debrisGeos = new Map<DebrisKind, THREE.BufferGeometry>();
  const messGeos = new Map<MessKind, THREE.BufferGeometry>();
  const impactRing = new THREE.RingGeometry(0.68, 1.0, 20);

  const buildDebrisGeo = (kind: DebrisKind): THREE.BufferGeometry => {
    switch (kind) {
      case 'paper_sheet':
        return new THREE.PlaneGeometry(0.95, 1.18);
      case 'coin':
        return new THREE.CylinderGeometry(0.28, 0.28, 0.07, 12);
      case 'can':
        return new THREE.CylinderGeometry(0.15, 0.15, 0.38, 8);
      case 'slice':
        // Plump sliced fruit half/wedge showing the juicy seeded cut face!
        return new THREE.CylinderGeometry(0.46, 0.42, 0.24, 14);
      case 'melon_half':
      case 'pineapple_half':
      case 'pineapple_ring':
        return fruitCutGeo(kind);
      case 'juice_drop':
        return new THREE.SphereGeometry(0.19, 8, 8);
      case 'data_bit':
        return new THREE.BoxGeometry(0.28, 0.28, 0.28);
      case 'log_half':
        return new THREE.CylinderGeometry(0.42, 0.44, 0.78, 12);
      case 'sawdust':
        return new THREE.BoxGeometry(0.22, 0.12, 0.16);
      case 'bark_chip':
        return new THREE.BoxGeometry(0.46, 0.1, 0.28);
      case 'paper_strip':
        return new THREE.BoxGeometry(0.55, 0.04, 0.12);
      case 'cheese_shred':
        return new THREE.TorusGeometry(0.18, 0.055, 5, 8, Math.PI);
      case 'fish_bone':
        return new THREE.BoxGeometry(0.56, 0.12, 0.24);
      case 'water_drop':
        return new THREE.SphereGeometry(0.24, 8, 8);
      case 'kelp':
        return new THREE.BoxGeometry(0.68, 0.05, 0.18);
      case 'dust_puff':
        return new THREE.DodecahedronGeometry(0.36, 1);
      case 'rubber':
        return new THREE.TorusGeometry(0.22, 0.06, 5, 10, Math.PI * 1.25);
      case 'bell':
        return new THREE.SphereGeometry(0.22, 8, 8);
      case 'mud':
        return new THREE.DodecahedronGeometry(0.22, 0);
      case 'shard':
        return new THREE.TetrahedronGeometry(0.26, 0);
      case 'bubble':
        return new THREE.SphereGeometry(0.26, 8, 8);
      case 'star':
        return new THREE.OctahedronGeometry(0.28, 0);
      case 'floatie':
        return new THREE.TorusGeometry(0.7, 0.2, 8, 16);
      case 'shades':
        return new THREE.BoxGeometry(0.85, 0.26, 0.16);
      default:
        return new THREE.BoxGeometry(0.3, 0.06, 0.3);
    }
  };

  const buildMessGeo = (kind: MessKind): THREE.BufferGeometry => {
    switch (kind) {
      case 'sawdust':
      case 'cheese':
        return new THREE.ConeGeometry(0.65, 0.28, 7);
      case 'paper':
        return new THREE.BoxGeometry(0.85, 0.03, 0.22);
      case 'confetti':
        return new THREE.BoxGeometry(0.42, 0.03, 0.42);
      case 'juice': {
        // Organic glossy juice splatter puddle with lobed rim!
        const shape = new THREE.Shape();
        const lobes = 7;
        for (let i = 0; i <= lobes * 4; i++) {
          const a = (i / (lobes * 4)) * Math.PI * 2;
          const r = 0.56 + Math.sin(a * lobes) * 0.18 + Math.cos(a * 3) * 0.09;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) shape.moveTo(x, y);
          else shape.lineTo(x, y);
        }
        const g = new THREE.ShapeGeometry(shape);
        g.rotateX(-Math.PI / 2);
        return g;
      }
      case 'dust': {
        const g = new THREE.CircleGeometry(0.68, 9);
        g.rotateX(-Math.PI / 2);
        return g;
      }
      default: {
        const g = new THREE.CircleGeometry(0.62, 10);
        g.rotateX(-Math.PI / 2);
        return g;
      }
    }
  };

  return {
    debris(kind: DebrisKind) {
      let g = debrisGeos.get(kind);
      if (!g) {
        g = buildDebrisGeo(kind);
        debrisGeos.set(kind, g);
      }
      return g;
    },
    mess(kind: MessKind) {
      let g = messGeos.get(kind);
      if (!g) {
        g = buildMessGeo(kind);
        messGeos.set(kind, g);
      }
      return g;
    },
    impactRing,
    dispose() {
      for (const g of debrisGeos.values()) g.dispose();
      for (const g of messGeos.values()) g.dispose();
      debrisGeos.clear();
      messGeos.clear();
      impactRing.dispose();
    },
  };
}

export function getMessMaterial(kind: MessKind, color: string, mats: MatFactory): THREE.MeshToonMaterial {
  return mats.toon(color, {
    transparent: kind === 'chalk' || kind === 'juice' || kind === 'dust',
    opacity: kind === 'chalk' ? 0.48 : kind === 'dust' ? 0.52 : 0.88,
    tex: kind === 'dust' ? 'dustFuzz' : undefined,
  });
}

export function getDebrisMaterial(kind: DebrisKind, color: string, mats: MatFactory): THREE.MeshToonMaterial {
  if (kind === 'paper_sheet') {
    return mats.toon(color, { tex: 'officeMemo', side: THREE.DoubleSide });
  }
  if (kind === 'slice') {
    return mats.toon(color, { tex: 'fruitSlice' });
  }
  if (kind === 'melon_half' || kind === 'pineapple_half' || kind === 'pineapple_ring') {
    return mats.toon('#ffffff', { tex: 'fruitCuts', side: THREE.DoubleSide });
  }
  return mats.toon(color, {
    emissive: kind === 'star' || kind === 'coin' || kind === 'sparkle' || kind === 'data_bit' || kind === 'juice_drop' ? color : undefined,
    emissiveIntensity: kind === 'data_bit' ? 0.72 : kind === 'juice_drop' ? 0.22 : kind === 'star' || kind === 'coin' || kind === 'sparkle' ? 0.35 : 0,
    transparent: kind === 'bubble' || kind === 'water_drop' || kind === 'dust_puff' || kind === 'juice_drop',
    opacity: kind === 'bubble' ? 0.72 : kind === 'water_drop' ? 0.82 : kind === 'juice_drop' ? 0.9 : kind === 'dust_puff' ? 0.62 : 1,
    tex: kind === 'dust_puff' ? 'dustFuzz' : undefined,
  });
}
