// The valley mesh, drawn at 2× the sim grid (Catmull-Rom heights, linear colours) with per-pixel procedural detail
// (mottling, speckle, strata on steep ground, a little normal noise) so it reads as land rather than a low-poly grid.
// Plus the diorama skirt that follows the edge.
import * as THREE from 'three';
import type { WatershedSnapshot } from '../sim/sim';
import { SEA, fbm, sample } from '../sim/terrain';
import { CLOUD_SHADOW_GLSL, NOISE_GLSL } from './glsl';
import { fine, upsample2 } from './upsample';
import { encodeH, heightTexture } from './sea';

const BASE = -10;   // diorama floor
/** Cells along the valley's edge that blend into the outer land's colouring. */
const RIM = 6;

const C = {
  grass: new THREE.Color(0x467f33), meadow: new THREE.Color(0x93b552), lush: new THREE.Color(0x35702d), dry: new THREE.Color(0xa9a35a),
  rock: new THREE.Color(0x857c70), snow: new THREE.Color(0xf4f7fa), sand: new THREE.Color(0xe2cf98),
  strata: new THREE.Color(0x9c8a76), earth: new THREE.Color(0x7a5236), canyon: new THREE.Color(0xb0643e),
  silt: new THREE.Color(0xccb688), seabed: new THREE.Color(0xd8c48e), wet: new THREE.Color(0x34482c),
  lavaHot: new THREE.Color(0xff6a1a), basalt: new THREE.Color(0x2e2a28), scorch: new THREE.Color(0x3a2e26), debris: new THREE.Color(0x8a7350),
};

const LAND = { ...C, seabed: new THREE.Color(0xd2bf8e), rock: new THREE.Color(0x7d756b), scree: new THREE.Color(0x9a9286), snow: new THREE.Color(0xf2f6fa) };

/** Land colour by height, slope (0 flat … 1 vertical) and a macro noise value in about [−1, 1]. */
export function landColor(z: number, out: THREE.Color, slope = 0, mac = 0): THREE.Color {
  if (z < SEA) return out.copy(LAND.seabed).multiplyScalar(Math.max(0.45, 1 + z * 0.06));
  if (z < 1.2) return out.copy(LAND.sand).lerp(LAND.meadow, Math.max(0, (z - 0.7) / 0.5));
  out.copy(LAND.meadow).lerp(LAND.grass, Math.min(1, z / 10));
  if (mac < 0) out.lerp(LAND.lush, Math.min(1, -mac * 2)); else out.lerp(LAND.dry, Math.min(0.6, mac * 1.5));
  out.lerp(LAND.scree, Math.min(0.7, Math.max(0, (z - 36) / 14)));
  out.lerp(LAND.rock, Math.min(1, Math.max(0, (slope - 0.5) * 2.2, (z - 46) / 10)));
  const snowLine = 52 + mac * 6 + slope * 14;
  if (z > snowLine) out.lerp(LAND.snow, Math.min(1, (z - snowLine) / 4));
  return out;
}

/** Outer-land macro noise at world (X, Z): shared so the valley's rim matches the land around it. */
export const landMacro = (X: number, Z: number) => fbm(X * 0.02, Z * 0.02, 4242, 3);

/**
 * The terrain material. With `maps`, colour and the surface normal come per pixel from fine-grid textures (bilinear),
 * not from the vertices, so the mesh's triangles don't show in the shading: only the silhouette is polygonal.
 * Without maps (other meshes reuse it) it falls back to vertex colours and normals.
 * Per pixel on top: macro/micro mottling, rock on steep faces (strata, lichen), drifting cloud shadows, and under the
 * river (normal-map alpha = water depth) a darker wet bed with dancing caustics.
 * Noise is the shader's main cost, so each part works out its own only where its weight is above zero.
 */
export function terrainMaterial(maps?: { color: THREE.Texture; normal: THREE.Texture; rock: THREE.Texture }, time: { value: number } = { value: 0 }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: !maps, roughness: 0.93, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    if (maps) { sh.uniforms.uTCol = { value: maps.color }; sh.uniforms.uTNor = { value: maps.normal }; sh.uniforms.uTRock = { value: maps.rock }; }
    const M = !!maps;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vWN;${M ? '\nattribute vec2 tuv; varying vec2 vTUv;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);${M ? ' vTUv = tuv;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos; varying vec3 vWN; uniform float uTime;\n${M ? 'varying vec2 vTUv; uniform sampler2D uTCol; uniform sampler2D uTNor; uniform sampler2D uTRock;' : ''}\n${NOISE_GLSL}\n${CLOUD_SHADOW_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      ${M ? `vec4 tc = texture2D(uTCol, vTUv); diffuseColor.rgb = tc.rgb;
      vec4 tnr = texture2D(uTNor, vTUv);
      vec3 tn = normalize(tnr.xyz * 2.0 - 1.0);
      float fresh = tc.a, wdep = tnr.a * 4.0, rockM = texture2D(uTRock, vTUv).r;` : 'vec3 tn = normalize(vWN); float fresh = 0.0, wdep = 0.0, rockM = 0.0;'}
      float wsShade = 0.0, wsCliff = 0.0, wsNear = 0.0;
      {
        float n1 = wsFbm(vWPos.xz * 0.32);
        float n2 = wsNoise(vWPos.xz * 3.1);
        float slope = 1.0 - clamp(tn.y, 0.0, 1.0);
        vec3 c = diffuseColor.rgb;
        float lum = dot(c, vec3(0.3, 0.55, 0.15));
        float green = clamp((c.g - max(c.r, c.b)) * 6.0, 0.0, 1.0);
        // big soft patches: warmer/drier and cooler/lusher grass, so meadows don't read as one flat green
        if (green > 0.0) {
          float n3 = wsFbm(vWPos.xz * 0.05 + 3.0);
          c = mix(c, c * vec3(1.16, 1.04, 0.78), green * smoothstep(0.45, 0.8, n3) * 0.7);
          c = mix(c, c * vec3(0.82, 0.95, 0.9), green * smoothstep(0.45, 0.2, n3) * 0.6);
        }
        c *= 0.82 + 0.32 * n1;
        c *= 0.91 + 0.18 * n2;
        // close up (chase and landmark cams) the ground gets grain and pebbles; faded out with distance so the
        // overview never shimmers
        float nearK = 1.0 - smoothstep(22.0, 60.0, length(cameraPosition - vWPos));
        if (nearK > 0.0) {
          float g1 = wsNoise(vWPos.xz * 9.0), g2 = wsNoise(vWPos.xz * 23.0 + 7.0);
          c *= 1.0 + nearK * ((g1 - 0.5) * 0.24 + (g2 - 0.5) * 0.16);
          c = mix(c, c * 1.35 + 0.04, nearK * smoothstep(0.8, 0.9, g2) * 0.6);
          // grass tufts: clumps with darker roots between them
          float tuft = wsNoise(vWPos.xz * 5.2 + 3.7);
          c *= 1.0 + nearK * green * (smoothstep(0.35, 0.75, tuft) * 0.22 - 0.12);
        }
        wsNear = nearK;
        // steep faces turn to rock: warm grey with strata bands and a little lichen, whatever the coarse colour said
        // crisp outcrops: a narrow threshold broken up by noise, not a soft fade from grass to grey
        float cliff = smoothstep(0.47, 0.55, slope + (n1 - 0.5) * 0.38 + (n2 - 0.5) * 0.12);
        // bedrock (hard ridges, high ground: the rock map) breaks through the turf as slabs with crisp edges
        cliff = max(cliff, smoothstep(0.42, 0.5, rockM * 0.85 + (n1 - 0.5) * 0.55 + (n2 - 0.5) * 0.18 + slope * 0.25));
        cliff *= 1.0 - smoothstep(0.0, 0.3, wdep);
        wsCliff = cliff;
        // a grassy lip where rock meets meadow
        c = mix(c, c * 0.78, smoothstep(0.38, 0.47, slope + (n1 - 0.5) * 0.38) * (1.0 - cliff) * green);
        if (cliff > 0.0) {
          float strata = 0.5 + 0.5 * sin(vWPos.y * 2.6 + n1 * 4.0);
          vec3 rock = mix(vec3(0.30, 0.26, 0.22), vec3(0.47, 0.41, 0.34), strata) * (0.85 + 0.3 * n2);
          rock = mix(rock, vec3(0.36, 0.42, 0.26), smoothstep(0.62, 0.8, n1) * 0.35);
          // ledges: thin dark lines under each rock step, light lips on top
          float ledge = fract(vWPos.y * 0.9 + n1 * 1.6 + wsNoise(vWPos.xz * 0.6) * 0.5);
          rock *= 1.0 - 0.38 * smoothstep(0.82, 0.97, ledge) + 0.14 * (1.0 - smoothstep(0.0, 0.08, ledge));
          c = mix(c, mix(rock, c, 0.25 * smoothstep(0.85, 0.4, lum)), cliff * ${M ? '0.85' : '0.7'});
        }
        // freshly cut ground (alpha of the colour map): dark, wet, glistening earth with crumbs that trickle downhill
        ${M ? `if (fresh > 0.0) {
          float crumb = wsNoise(vWPos.xz * 4.0 + vec2(0.0, uTime * 0.9)) * wsNoise(vWPos.xz * 7.3 - vec2(uTime * 0.6, 0.0));
          c = mix(c, vec3(0.20, 0.12, 0.07) + 0.18 * vec3(crumb), fresh * 0.75);
        }
        // the river bed: darker and cooler with depth, with caustics dancing in the shallows
        float under = smoothstep(0.02, 0.25, wdep);
        if (under > 0.0) {
          c *= mix(1.0, 0.55, under * smoothstep(0.0, 2.5, wdep));
          c = mix(c, c * vec3(0.78, 0.95, 1.0), under);
          vec2 cp = vWPos.xz * 1.15;
          float k1 = wsNoise(cp + vec2(uTime * 0.35, uTime * 0.22)), k2 = wsNoise(cp * 1.37 - vec2(uTime * 0.27, -uTime * 0.31));
          float caus = pow(1.0 - abs(k1 - k2), 9.0);
          c += vec3(0.75, 0.95, 0.9) * caus * 0.55 * under * (1.0 - smoothstep(0.6, 2.2, wdep));
        }` : ''}
        diffuseColor.rgb = c;
        wsShade = wsCloudShadow(vWPos, uTime);
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.4, fresh * 0.8);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      ${M ? 'normal = normalize((viewMatrix * vec4(tn, 0.0)).xyz);' : ''}
      {
        vec2 p = vWPos.xz * 1.4; float e = 0.06;
        vec2 g = vec2(wsNoise(p + vec2(e, 0.0)) - wsNoise(p - vec2(e, 0.0)), wsNoise(p + vec2(0.0, e)) - wsNoise(p - vec2(0.0, e))) / (2.0 * e);
        vec3 dn = vec3(-g.x, 0.0, -g.y) * (0.08 + 0.3 * wsCliff);
        // rock faces: chunky facets; meadows close up: small tussock bumps
        float facet = 0.22 * wsCliff + 0.07 * wsNear * (1.0 - wsCliff);
        if (facet > 0.0) {
          vec2 q = vWPos.xz * 2.4; float qe = 0.05;
          vec2 gq = vec2(wsNoise(q + vec2(qe, 0.0)) - wsNoise(q - vec2(qe, 0.0)), wsNoise(q + vec2(0.0, qe)) - wsNoise(q - vec2(0.0, qe))) / (2.0 * qe);
          dn += vec3(-gq.x, 0.0, -gq.y) * facet;
        }
        normal = normalize(normal + (viewMatrix * vec4(dn, 0.0)).xyz);
      }`)
      // cloud shadows dim the direct sun only (the sky fill stays), so shade reads as weather, not dirt
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse *= 1.0 - 0.55 * wsShade;
      reflectedLight.directSpecular *= 1.0 - 0.7 * wsShade;`);
  };
  return m;
}

export class TerrainView {
  readonly mesh: THREE.Mesh; readonly skirt: THREE.Mesh;
  readonly FX: number; readonly FY: number;
  /** Fine heights (FX × FY), the surface actually drawn. */
  readonly fh: Float32Array;
  private ccol: Float32Array; private fcol: Float32Array; private tmp1: Float32Array; private tmp3: Float32Array;
  private ring: Array<[number, number]> = [];
  /** Per-pixel colour (sRGB, alpha = freshly cut ground) and normal maps at the fine resolution. */
  private colTex: THREE.DataTexture; private norTex: THREE.DataTexture;
  /** Bedrock showing through (0..1), coarse and fine; drawn as rock slabs by the shader. */
  private rockTex: THREE.DataTexture; private crock: Float32Array; private frock: Float32Array;
  /** Drawn heights as a byte texture (sea.ts encoding), so the sea can shade by depth over the live coast. */
  readonly hTex: THREE.DataTexture;
  /** Coarse heights at the last update, and how freshly each cell has been cut (0..1, decays over a few seconds). */
  private hPrev: Float32Array | null = null; readonly fresh: Float32Array;
  /** The other maps the last update drew from, the age of the lava in it, and whether a fresh cut still showed. */
  private drawnFrom: Float32Array[]; private lavaAge = 0; private cutsShow = false;
  /** How often the land has been redrawn, so the water knows when the ground under it moved. */
  draws = 0;
  /** Fixed macro noise per cell (lush / dry patches) and the fine water depth (normal-map alpha). */
  private macro: Float32Array; private fwet: Float32Array; private occ: Float32Array;
  /** Blend toward the outer land's colouring near the edge (1 at the edge → 0 `RIM` cells in), and its macro noise. */
  private rimW: Float32Array; private rimMac: Float32Array; private rimCol = new THREE.Color();
  private tmpCol = new THREE.Color();
  /** Shader clock for the trickling crumbs on fresh cuts. */
  readonly time: { value: number };

  constructor(nx: number, ny: number, wx: (j: number) => number, wz: (i: number) => number, time: { value: number } = { value: 0 }) {
    this.time = time;
    const FX = this.FX = fine(nx), FY = this.FY = fine(ny);
    this.fh = new Float32Array(FX * FY); this.fcol = new Float32Array(FX * FY * 4);
    this.ccol = new Float32Array(nx * ny * 4); this.tmp1 = new Float32Array(FX * ny); this.tmp3 = new Float32Array(FX * ny * 4);
    this.drawnFrom = Array.from({ length: 4 }, () => new Float32Array(nx * ny));
    this.fresh = new Float32Array(nx * ny); this.occ = new Float32Array(nx * ny); this.fwet = new Float32Array(FX * FY);
    this.macro = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) this.macro[j * nx + i] = fbm(i * 0.09, j * 0.09, 4242, 3);
    // the last few cells before the edge take on the outer land's colouring, so the rim has no seam
    this.rimW = new Float32Array(nx * ny); this.rimMac = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const e = Math.min(i, nx - 1 - i, j, ny - 1 - j), k = j * nx + i;
      const u = Math.max(0, 1 - e / RIM); this.rimW[k] = u * u * (3 - 2 * u);
      this.rimMac[k] = landMacro(wx(j), wz(i));
    }
    const tex = (srgb: boolean) => {
      const t = new THREE.DataTexture(new Uint8Array(FX * FY * 4), FX, FY, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    };
    this.colTex = tex(true); this.norTex = tex(false); this.hTex = heightTexture(FX, FY); this.rockTex = heightTexture(FX, FY);
    this.crock = new Float32Array(nx * ny); this.frock = new Float32Array(FX * FY);
    const g = fineGrid(FX, FY, wx, wz);
    const tuv = new Float32Array(FX * FY * 2);
    for (let J = 0; J < FY; J++) for (let I = 0; I < FX; I++) { const k = (J * FX + I) * 2; tuv[k] = (I + 0.5) / FX; tuv[k + 1] = (J + 0.5) / FY; }
    g.setAttribute('tuv', new THREE.BufferAttribute(tuv, 2));
    this.mesh = new THREE.Mesh(g, terrainMaterial({ color: this.colTex, normal: this.norTex, rock: this.rockTex }, this.time));
    this.mesh.receiveShadow = true; this.mesh.castShadow = true;

    // skirt around the fine edge, from the terrain down to BASE (lighter at the top, dark at the base)
    const ring = this.ring;
    for (let I = 0; I < FX; I++) ring.push([I, 0]);
    for (let J = 1; J < FY; J++) ring.push([FX - 1, J]);
    for (let I = FX - 2; I >= 0; I--) ring.push([I, FY - 1]);
    for (let J = FY - 2; J > 0; J--) ring.push([0, J]);
    ring.push(ring[0]);
    const sp = new Float32Array(ring.length * 6), scol = new Float32Array(ring.length * 6);
    const top = new THREE.Color(0x8a6244), bot = new THREE.Color(0x2e1e12);
    ring.forEach(([I, J], n) => {
      sp.set([wx(J / 2), 0, wz(I / 2), wx(J / 2), BASE, wz(I / 2)], n * 6);
      scol.set([top.r, top.g, top.b, bot.r, bot.g, bot.b], n * 6);
    });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(scol, 3));
    const sidx: number[] = [];
    for (let n = 0; n < ring.length - 1; n++) { const a = n * 2, b = a + 1, c = a + 2, d = a + 3; sidx.push(a, b, c, b, d, c); }
    sg.setIndex(sidx); sg.computeVertexNormals();
    this.skirt = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
    // a cut bank where the valley's edge drops below the outer land (the spring end once the river bites in)
    this.mesh.add(this.skirt);
  }

  dispose(): void { this.colTex.dispose(); this.norTex.dispose(); this.hTex.dispose(); this.rockTex.dispose(); }

  /** Height of the drawn surface at sim-grid coords (x across, y downstream). */
  heightAt(x: number, y: number): number { return sample(this.fh, this.FX, this.FY, x * 2, y * 2); }

  /** Redraw the land, unless it would come out as it is (the warm-up: no water yet and nothing moving). */
  update(s: WatershedSnapshot, wet: Float32Array): void {
    const { nx, ny, h, h0, hard } = s, cc = this.ccol, c = this.tmpCol;
    // fresh cuts: wherever the ground dropped since the last update (rivers biting into banks, slumps), decaying
    const fr = this.fresh;
    let still = !!this.hPrev && !this.cutsShow;
    if (!this.hPrev) this.hPrev = h.slice();
    this.cutsShow = false;
    for (let k = 0; k < nx * ny; k++) {
      const cut = this.hPrev[k] - h[k];
      fr[k] = Math.max(fr[k] * 0.965, Math.min(1, cut > 0.002 ? cut * 30 : 0));
      if (cut !== 0) still = false;
      this.hPrev[k] = h[k];
      if (fr[k] * 255 >= 1) this.cutsShow = true;   // below that it is 0 in the colour map
    }
    const lavaAge = s.events?.find((e) => e.kind === 'volcano' && e.state !== 'pending' && e.state !== 'warning')?.age ?? 0;
    const from = [h0, hard, wet, s.mat];
    if (still && this.same(from, lavaAge)) return;
    from.forEach((a, n) => this.drawnFrom[n].set(a)); this.lavaAge = lavaAge; this.draws++;
    const at = (i: number, j: number) => h[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
    relief(h, nx, ny, this.occ);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, z = h[k], mac = this.macro[k];
      const slope = Math.hypot((at(i, j + 1) - at(i, j - 1)) / 2, (at(i + 1, j) - at(i - 1, j)) / 2);
      if (z < SEA) c.copy(C.seabed).multiplyScalar(Math.max(0.45, 1 + z * 0.07));
      else if (z < 0.7) c.copy(C.sand).lerp(C.meadow, Math.max(0, (z - 0.35) / 0.35));
      else {
        // lowland meadow → grass → lush hollows / dry sunny shoulders, then rock high up or on steep ground, snow on top
        c.copy(C.meadow).lerp(C.grass, Math.min(1, z / 9));
        if (mac < 0) c.lerp(C.lush, Math.min(1, -mac * 2.2)); else c.lerp(C.dry, Math.min(0.75, mac * 1.8 * Math.min(1, slope * 1.5 + 0.2)));
        c.lerp(C.rock, Math.min(1, Math.max(0, (z - 27 + mac * 6) / 12, (slope - 0.95) * 1.4)));
        c.lerp(C.strata, Math.min(1, Math.max(0, 0.75 - hard[k]) * 1.2) * (0.75 + 0.25 * Math.min(1, slope)));
        const snowLine = 38 + mac * 6 + Math.max(0, slope - 0.8) * 8;
        if (z > snowLine) c.lerp(C.snow, Math.min(1, (z - snowLine) / 4));
      }
      const rw = this.rimW[k];
      if (rw > 0) c.lerp(landColor(z, this.rimCol, 1 - 1 / Math.hypot(1, slope), this.rimMac[k]), rw);
      const d = z - h0[k];
      if (d < -0.15) c.lerp(-d > 3 ? C.canyon : C.earth, Math.min(1, -d / 2.5));
      else if (d > 0.1) {
        c.lerp(C.silt, Math.min(0.8, d / 1.5) * (0.85 + 0.15 * Math.abs(mac)));
        // dry banks of old silt grow a sparse green fuzz in patches, so a big delta reads as land, not desert
        if (wet[k] < 0.02 && z > 0.9) c.lerp(C.grass, 0.55 * Math.min(1, Math.max(0, (mac - 0.02) * 5)));
      }
      if (wet[k] > 0.05 && z >= SEA) c.lerp(C.wet, 0.3);
      const mat = s.mat?.[k] ?? 0;
      if (mat === 1) c.copy(C.lavaHot).lerp(C.basalt, Math.min(1, lavaAge / 45));
      else if (mat === 2) c.lerp(C.scorch, 0.8);
      else if (mat === 3) c.lerp(C.debris, 0.7);
      // baked relief: hollows and gullies darken, crests catch a little light (cheap ambient occlusion)
      const o = this.occ[k] * (1 - rw), lit = mat === 1 && lavaAge < 30 ? 1 : o > 0 ? 1 - Math.min(0.36, o) : 1 + Math.min(0.12, -o * 0.5);
      this.crock[k] = (1 - rw) * (z < 0.7 || d < -0.15 || d > 0.1 || mat ? 0 : Math.min(1, Math.max(0, (0.8 - hard[k]) * 2.4, (z - 30) / 10)));
      cc[k * 4] = c.r * lit; cc[k * 4 + 1] = c.g * lit; cc[k * 4 + 2] = c.b * lit; cc[k * 4 + 3] = z >= SEA ? fr[k] : 0;
    }
    const { FX, FY, fh, fcol } = this;
    upsample2(h, nx, ny, fh, this.tmp1, true);
    upsample2(cc, nx, ny, fcol, this.tmp3, false, 4);
    upsample2(wet, nx, ny, this.fwet, this.tmp1, false);
    upsample2(this.crock, nx, ny, this.frock, this.tmp1, false);
    const RT = this.rockTex.image.data as Uint8Array, fk = this.frock;
    const fw = this.fwet;
    const g = this.mesh.geometry;
    const P = (g.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const N = (g.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array;
    const CT = this.colTex.image.data as Uint8Array, NT = this.norTex.image.data as Uint8Array, HT = this.hTex.image.data as Uint8Array;
    for (let J = 0; J < FY; J++) {
      const jm = J > 0 ? J - 1 : J, jp = J < FY - 1 ? J + 1 : J;
      for (let I = 0; I < FX; I++) {
        const k = J * FX + I, o = k * 3;
        const im = I > 0 ? I - 1 : I, ip = I < FX - 1 ? I + 1 : I;
        const dx = (fh[jp * FX + I] - fh[jm * FX + I]) / ((jp - jm) * 0.5), dz = (fh[J * FX + ip] - fh[J * FX + im]) / ((ip - im) * 0.5);
        const inv = 1 / Math.hypot(dx, 1, dz);
        P[o + 1] = fh[k]; HT[k] = encodeH(fh[k]); RT[k] = Math.min(255, Math.max(0, fk[k] * 255));
        const nx_ = -dx * inv, ny_ = inv, nz_ = -dz * inv;
        N[o] = nx_; N[o + 1] = ny_; N[o + 2] = nz_;
        const q = k * 4;
        NT[q] = (nx_ * 0.5 + 0.5) * 255; NT[q + 1] = (ny_ * 0.5 + 0.5) * 255; NT[q + 2] = (nz_ * 0.5 + 0.5) * 255; NT[q + 3] = Math.min(255, Math.max(0, fw[k] * 64));
        CT[q] = SRGB[Math.min(1023, Math.max(0, (fcol[q] * 1023) | 0))]; CT[q + 1] = SRGB[Math.min(1023, Math.max(0, (fcol[q + 1] * 1023) | 0))];
        CT[q + 2] = SRGB[Math.min(1023, Math.max(0, (fcol[q + 2] * 1023) | 0))]; CT[q + 3] = Math.min(255, Math.max(0, fcol[q + 3] * 255));
      }
    }
    for (const n of ['position', 'normal']) (g.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
    this.colTex.needsUpdate = true; this.norTex.needsUpdate = true; this.hTex.needsUpdate = true; this.rockTex.needsUpdate = true;
    g.computeBoundingSphere();
    const sp = this.skirt.geometry.getAttribute('position') as THREE.BufferAttribute, SP = sp.array as Float32Array;
    // the skirt spans the edge and the outer land's rim (laid at the starting surface): a cut bank where the river bit
    // below the rim, never a wall down into the sea
    this.ring.forEach(([I, J], n) => {
      const edge = fh[J * FX + I], rim = sample(h0, nx, ny, I / 2, J / 2);
      SP[n * 6 + 1] = Math.max(edge, rim); SP[n * 6 + 4] = Math.max(BASE, Math.min(edge, rim) - 1.5);
    });
    sp.needsUpdate = true;
  }

  /**
   * Whether everything else an update draws from is as the last one saw it, cell by cell. Compared rather than told, so
   * whatever moves land or water (rain, slumps, quakes, dams, another level or ride) can't be forgotten here.
   */
  protected same(from: Array<ArrayLike<number>>, lavaAge: number): boolean {
    return lavaAge === this.lavaAge && from.every((a, n) => equal(a, this.drawnFrom[n]));
  }
}

function equal(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  for (let k = 0; k < b.length; k++) if (a[k] !== b[k]) return false;
  return true;
}

/**
 * Cheap ambient occlusion from the heightfield: how far each cell sits below (+) or above (−) the mean of rings of
 * neighbours at 1.5 and 4 cells, in metres, scaled. Gullies and the foot of slopes darken; ridgelines lift.
 */
export function relief(h: Float32Array, nx: number, ny: number, out: Float32Array): void {
  const at = (i: number, j: number) => h[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  const di: number[] = [], dj: number[] = [], step: number[] = [];
  for (const r of [1.5, 4]) for (let a = 0; a < 8; a++) {
    const x = Math.round(Math.cos(a * Math.PI / 4) * r), y = Math.round(Math.sin(a * Math.PI / 4) * r);
    di.push(x); dj.push(y); step.push(y * nx + x);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    // away from the edge a neighbour is always the same step off; only near it do lookups need clamping
    const k = j * nx + i, inside = i >= 4 && i < nx - 4 && j >= 4 && j < ny - 4;
    let m = 0;
    for (let q = 0; q < 16; q++) m += Math.max(SEA, inside ? h[k + step[q]] : at(i + di[q], j + dj[q])) / 16;
    out[k] = (m - Math.max(SEA, h[k])) * 0.11;
  }
}

/** Linear [0,1] (1024 steps) → sRGB byte. */
const SRGB = Uint8Array.from({ length: 1024 }, (_, i) => {
  const v = i / 1023;
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
});

/** A flat FX × FY mesh (half-cell spacing, wx/wz give the world position) with writable positions and normals. */
export function fineGrid(FX: number, FY: number, wx: (j: number) => number, wz: (i: number) => number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(FX * FY * 3), idx = new Uint32Array((FX - 1) * (FY - 1) * 6);
  for (let J = 0; J < FY; J++) for (let I = 0; I < FX; I++) { const k = (J * FX + I) * 3; pos[k] = wx(J / 2); pos[k + 2] = wz(I / 2); }
  let n = 0;
  for (let J = 0; J < FY - 1; J++) for (let I = 0; I < FX - 1; I++) {
    const a = J * FX + I, b = a + 1, c = a + FX, d = c + 1;
    idx[n++] = a; idx[n++] = b; idx[n++] = c; idx[n++] = b; idx[n++] = d; idx[n++] = c;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(FX * FY * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
