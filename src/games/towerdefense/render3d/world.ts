// The battlefield in 3D for the game (the 2D renderer keeps the HUD, menus and world-space UI on a canvas over it).
// Everything here follows the sim's snapshot: the level's terrain (terrain.ts), towers on their pads at their levels,
// the rider's turret wearing the mounted weapon, the aliens (crowd.ts) walking where the sim says, and the effects of
// what the sim fired (tracers, lightning, prism beams, railgun slugs, lobbed fireballs and mortar shells, burning
// road, flamethrower bursts). The camera matches the 2D layout's field (same orientation, same box), so taps, the
// D-pad's pad steps and the HUD's clearances keep working; the overlay maps world to screen through project().
import workerUrl from './ground.worker?worker&url';
import { openWorker } from '../render/worker';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { BikeState } from '../../../contracts';
import { LEVEL_RANGE, TOWERS } from '../sim/defs';
import { levelGeometry, type TdGeometry, type TdLevel } from '../sim/level';
import { FIELD_H, FIELD_W } from '../sim/road';
import type { EnemyView, Fx, TdSnapshot } from '../sim/types';
import type { FieldView } from '../render/fieldView';
import { cableRoutes } from '../render/cables';
import { powerState } from '../render/cableArt';
import { BRIDGES, EXTENT, K, MZ, PADS, MAP, groundOn, setInset, toWorld, useLevel } from './env';
/** the road is carved this far into the ground (world units; owner 2026-12-02: carved structure, not a painted strip) */
const ROAD_CUT = 0.16;
import { HAZE, buildTerrain, groundAt, type GroundPixels, type Terrain } from './terrain';
import { zoneOf, type ZoneLighting } from './zones';
import { BiomeAtmosphere } from './atmosphere';
import { buildCables, type Cables } from './cables';
import { hookShadowOnly, SHADOW_ONLY } from './shadow';
import { mergeStatic, mergeStaticKind } from './merge';
import { Crowd, START, Track, speciesOf, type Member } from './crowd';
import { Outpost, type Head } from './outpost';
import { Bolt, TeslaTower } from './tesla';
import { Flamethrower, Mortar, PrismLens } from './towers';
import { Lobber } from './lob';
import { RailTrace } from './rail';
import { Scorches } from './scorch';
import { SCORCHED } from './scorchMath';
import { isPosed } from './pool';
import type { Weapon } from './kit';
import { V, deferPaints, endImportPaints, paintsDone, rng } from './util';
import { Director, ZOOM, applyPose, setLook, type Pose, type Rect, type Stage } from './camera';
import { shakeOffset } from './shake';
import { Telegraphs } from './telegraph';
import { FALL_S } from '../render/structureFx';
import { warmScene } from '../../kit/warmScene';
import { sliced } from '../../kit/sliced';

type AnyTower = TeslaTower | Flamethrower | PrismLens | Mortar;
interface TowerEntry { kind: string; level: number; t: AnyTower; arcT: number; firing: number; aim: THREE.Vector3; base: THREE.Vector3; dropAt: number; built: boolean }
/** a corpse stays this long (sim seconds) before its alien goes back to the pool */
const CORPSE_S = 6;
/** world units from a Flame Tower's pad centre to its nozzle */
/**
 * How much larger than the test page's models the game draws the towers and the turret (owner, 2026-12-02: the far
 * towers read small under the tilted camera): a tower's plinth then about fills its pad, and the turret its deck.
 * Towers may cover a little road; they are 3D.
 */
export const TOWER_S = 1.6, TURRET_S = 1.45;
const FLAME_MUZZLE = 0.25 * TOWER_S;
const TAU = Math.PI * 2;
const MIN_TOWER_COST = Math.min(...Object.values(TOWERS).map((t) => t.cost));
const _padMat = new THREE.Matrix4();
const _padPos = new THREE.Vector3();
const _padQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, Math.PI / 6));
const _padScl = new THREE.Vector3();
const _padCol = new THREE.Color();

/** game field point (and height above the ground) → world */
export function worldAt(x: number, y: number, h = 0, out = new THREE.Vector3()) {
  const q = toWorld({ x, y }); return out.set(q.x, groundAt(q.x, q.z) + h, q.z);
}

export class World3D {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.5, 200);
  /** picks what the camera frames (camera.ts) */
  readonly director = new Director();
  private environment: THREE.WebGLRenderTarget;
  private composer: EffectComposer; private bloom: UnrealBloomPass;
  private hemi = new THREE.HemisphereLight(0x7286b4, 0x2e231a, 0.64);
  private sun = new THREE.DirectionalLight(0xffbc82, 2.35);
  private lighting: ZoneLighting = zoneOf(undefined).lighting;
  /** the level built (null: none yet), its geometry and the tracks its aliens walk */
  level: TdLevel | null = null;
  private geo: TdGeometry | null = null;
  private lanes: Track[] = []; private flights: Track[] = [];
  /** Set by the 2D renderer from isReducedMotion(profile) so ambient motes and pad pulses respect motion comfort. */
  reducedMotion = false;
  private terrain: Terrain | null = null;
  private atmosphere: BiomeAtmosphere | null = null;
  private padRings: { mesh: THREE.InstancedMesh; mat: THREE.MeshBasicMaterial; geo: THREE.RingGeometry } | null = null;
  private cables: Cables | null = null; private cablesKey = '';
  private stopGroundJob?: () => void;
  private warmedSpecies = 0;
  private crowd: Crowd | null = null;
  private slots = new Map<number, Member>();
  private corpses: Member[] = [];
  private towers = new Map<number, TowerEntry>();
  private spareTowers = new Map<string, TowerEntry>();
  private outpost: Outpost | null = null;
  private lob: Lobber; private trace = new RailTrace(); private scorches: Scorches;
  private bolts: Array<{ b: Bolt; until: number; pts: THREE.Vector3[]; reT: number }> = [];
  private R = rng(77);
  private lastFx = -1; private lastT = -1; private physAcc = 0;
  private shells = new Set<string>();
  private burns = new Map<string, { alive: boolean }>();
  /** recent shots by where they landed: which weapon an alien's hit or death came from */
  private recent: Array<{ t: number; kind: Weapon; x: number; y: number; r: number; from: THREE.Vector3; level: number; line?: { x0: number; y0: number; x1: number; y1: number } }> = [];
  private W = 800; private H = 600; private dpr = 1;
  private field: FieldView | null = null; private box: Rect | undefined;
  /** the level as the director sees it */
  private stage: Stage | null = null;
  private realT = 0;
  private shadowKey = ''; private shadowTick = 0;
  private head: Head = 'gatling';
  private railHold: { until: number; target: THREE.Vector3 } | null = null;
  private _v = new THREE.Vector3(); private _cam = new THREE.PerspectiveCamera();
  /** screen-shake trauma (the renderer's shake, comfort-scaled; world.ts moves the camera by it, so the overlay follows) */
  shake = 0;
  /** an impact frame is due: the next frame is drawn hot (exposure and bloom up) before a hit-stop holds it */
  impact = 0;
  /** slow work done mid-ride (a tower or alien pool built): name and milliseconds, for the frame report */
  onHitch: ((what: string, ms: number) => void) | null = null;
  /** the rider's cadence (rpm) eased over a fraction of a stroke: what the flywheel turns at */
  private crank = 0;
  /** this frame is the first of a level (its towers are already standing: no drops) */
  private fresh = true;
  private telegraphs: Telegraphs;

  constructor() {
    { const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search); setLook(Number(q.get('lens')) || undefined, Number(q.get('pitch')) || undefined); if (q.get('intros') === '0') this.director.intros = false; }
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;background:#0c0e14';
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false; hookShadowOnly(r);
    r.transmissionResolutionScale = 0.5; r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMappingExposure = 0.9;
    r.setClearColor(HAZE); // the land past the play area fades into it
    const scene = this.scene;
    scene.matrixWorldAutoUpdate = false;
    const pm = new THREE.PMREMGenerator(r), room = new RoomEnvironment();
    this.environment = pm.fromScene(room, 0.04); scene.environment = this.environment.texture;
    room.dispose(); pm.dispose();
    scene.environmentIntensity = 0.18;
    // dusk, as the test page shows it
    const sun = this.sun; sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    sun.position.set(-10, 8.5, -4); // ~37° up: the bigger turret and the carved road walls keep their shadows short sun.target.position.set(0, 0, 0);
    scene.add(this.hemi, sun, sun.target, this.trace.group);
    this.lob = new Lobber(scene, (x, z) => groundAt(x, z));
    this.telegraphs = new Telegraphs(scene);
    this.scorches = new Scorches(scene);
    this.lob.munitionScale = 2.4; // seen from the game's camera, the test page's shells and bombs read as specks
    // bloom: only HDR-bright pixels spill light; the glow is added in the output pass (see dev/td-3d.ts for why)
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(800, 600, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, this.camera));
    const bloom = this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.35, 1.25);
    {
      const hp = (bloom as unknown as { materialHighPassFilter: THREE.ShaderMaterial }).materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.0);');
      const ss = bloom.setSize.bind(bloom); bloom.setSize = (w: number, h: number) => ss(w / 2, h / 2);
    }
    const output = new OutputPass();
    {
      const bp = bloom as unknown as { renderTargetsHorizontal: THREE.WebGLRenderTarget[]; blendMaterial: THREE.ShaderMaterial; _fsQuad: { material: THREE.Material; render(r: THREE.WebGLRenderer): void } };
      const quad = bp._fsQuad, draw = quad.render.bind(quad);
      quad.render = (rr) => { if (quad.material !== bp.blendMaterial) draw(rr); };
      output.uniforms.tBloom = { value: bp.renderTargetsHorizontal[0].texture };
      output.material.fragmentShader = output.material.fragmentShader
        .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\nuniform sampler2D tBloom;')
        .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = texture2D( tDiffuse, vUv );\n\t\t\tgl_FragColor.rgb += texture2D( tBloom, vUv ).rgb;');
    }
    this.composer.addPass(bloom); this.composer.addPass(output);
    // the frame waits for the GPU to finish the shadow map before it sends the view (iPhone: 16 -> 8.6 ms shadow frames)
    const sm = r.shadowMap, base = sm.render.bind(sm), gl = r.getContext();
    sm.render = (lights, sc, cam) => { const on = sm.enabled && (sm.autoUpdate || sm.needsUpdate); base(lights, sc, cam); if (on) syncGpu(gl as WebGL2RenderingContext); };
  }

  private prepareGround(level: TdLevel): Promise<GroundPixels | undefined> {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return Promise.resolve(undefined);
    return new Promise(resolve => {
      let worker: Worker | undefined;
      const finish = (pixels?: GroundPixels) => {
        worker?.terminate(); this.stopGroundJob = undefined; resolve(pixels);
      };
      try {
        worker = openWorker(workerUrl);
        this.stopGroundJob = () => finish();
        worker.onmessage = ({ data }: MessageEvent<GroundPixels | { error: string }>) => finish('error' in data ? undefined : data);
        worker.onerror = () => finish();
        worker.postMessage({ level, inset: ROAD_CUT });
      } catch { finish(); }
    });
  }

  /**
   * Build a level's world: terrain, the turret, and (the first time) the alien pool. Runs in steps that yield, so the
   * loading card keeps drawing; `onStep` reports progress 0..1. Returns false if cancelled.
   */
  async load(level: TdLevel, cancelled: () => boolean, onStep: (k: number) => void = () => {}): Promise<boolean> {
    const release = deferPaints(); // textures painted while loading fill in between frames
    try { return await this.loadLevel(level, cancelled, onStep); } finally { release(); endImportPaints(); }
  }
  private async loadLevel(level: TdLevel, cancelled: () => boolean, onStep: (k: number) => void): Promise<boolean> {
    const pause = () => new Promise((r) => setTimeout(r, 0));
    this.clearLevel();
    this.level = level; this.geo = levelGeometry(level); this.stage = null; this.director.reset();
    setInset(ROAD_CUT); useLevel(level);
    onStep(0.05); await pause(); if (cancelled()) return false;
    await paintsDone(); if (cancelled()) return false; // the models' textures, painted a slice at a time since import
    const groundJob = this.prepareGround(level);
    {
      const crowd = this.crowd ??= new Crowd(this.scene, (x, z) => this.terrain ? groundAt(x, z) : 0);
      for (let i = this.warmedSpecies; i < START.length; i++) {
        if (!(await sliced(crowd.growWork(START[i][0], START[i][1]), { cancelled }))) return false;
        this.warmedSpecies = i + 1;
        onStep(0.05 + 0.3 * (i + 1) / START.length); await pause(); if (cancelled()) return false;
      }
    }
    const prepared = await groundJob;
    if (cancelled()) return false;
    const T = this.terrain = buildTerrain({ prepared });
    this.applyLighting(T.zone.lighting);
    this.scene.add(T.ground, T.outer, T.props); disposeTree(T.skirt); // the land carries on past the play area (no cut edge)
    for (const o of [T.ground, T.outer, T.props]) o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.matrixAutoUpdate = true; });
    mergeStatic(T.props);
    this.atmosphere = new BiomeAtmosphere(T.zone.id, EXTENT, (x, z) => groundAt(x, z), (level.seed ?? 1) + 701);
    this.scene.add(this.atmosphere.mesh);
    if (PADS.length > 0) {
      const geo = new THREE.RingGeometry(0.165, 0.23, 6);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const rings = new THREE.InstancedMesh(geo, mat, PADS.length);
      rings.frustumCulled = false; rings.castShadow = false; rings.receiveShadow = false; rings.renderOrder = 2;
      for (let i = 0; i < PADS.length; i++) {
        _padScl.setScalar(0); _padMat.compose(_padPos.set(0, -99, 0), _padQuat, _padScl); rings.setMatrixAt(i, _padMat);
        rings.setColorAt(i, _padCol.setRGB(0.45, 0.28, 0.08));
      }
      rings.instanceMatrix.needsUpdate = true;
      if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
      this.scene.add(rings);
      this.padRings = { mesh: rings, mat, geo };
    }
    onStep(0.45); await pause(); if (cancelled()) return false;
    // the tracks: each lane and Glider flight, sampled by the sim's own distance
    const geo = this.geo;
    this.lanes = geo.lanes.map((l) => new Track(l.length, (d) => toWorld(l.at(d)), K));
    this.flights = Array.from({ length: geo.routes }, (_, r) => new Track(geo.flightLength(r), (d) => toWorld(geo.flightAt(r, d)), K));
    // the turret, exercised through every head and damage stage so its still parts merge
    const base = worldAt(level.turret.x, level.turret.y, 0.02), o = this.outpost = new Outpost(this.scene, base);
    o.root.scale.setScalar(TURRET_S); o.root.updateMatrixWorld(true);
    {
      const aims = [V(1.2, 0.1, 0), V(-0.5, 0.1, 1.4), V(0.3, 0.6, -1.6)].map((q) => q.add(base));
      mergeStaticKind('outpost', o.root, (check) => { for (const h of ['gatling', 'fireball', 'rail'] as Head[]) for (let dmg = 0; dmg <= 2; dmg++) { o.setHead(h); o.setDamage(dmg); check(); for (let i = 0; i < 270; i++) { o.update(i / 120, 1 / 120, aims[(i / 90) | 0]); if (i % 120 === 5) o.fire(); if (i % 8 === 0) check(); } } }, undefined, true);
      o.setHead('gatling'); o.setDamage(0); this.head = 'gatling';
    }
    onStep(0.6); await pause(); if (cancelled()) return false;
    // Keep the first model of each kind ready for placement during the ride.
    for (const kind of Object.keys(TOWERS)) {
      if (this.spareTowers.has(kind)) continue;
      const tower = this.makeTower(kind, 0);
      tower.t.root.visible = false;
      this.spareTowers.set(kind, tower);
      await pause(); if (cancelled()) return false;
    }
    // a Tesla's first chain should not build (and compile) its bolts mid-ride
    while (this.bolts.length < 8) { const bo = new Bolt(0.011, 0.2); bo.group.visible = false; this.scene.add(bo.group); this.bolts.push({ b: bo, until: 0, pts: [], reT: 0 }); }
    this.scene.updateMatrixWorld(true);
    cableRoutes(level);
    this.stage = null; this.director.reset(); this.aim(0);
    await paintsDone(); if (cancelled()) return false;
    // every shader (shadow, bloom and render-target variants included) a few per frame, so the page keeps moving
    await warmScene(this.scene, () => { this.renderer.shadowMap.needsUpdate = true; this.composer.render(); }, { cancelled });
    if (cancelled()) return false;
    this.overview();
    onStep(1);
    return true;
  }
  /** take down the level's own objects (the alien pool stays for the next level) */
  private clearLevel() {
    this.stopGroundJob?.();
    this.resetRun();
    if (this.outpost) { this.scene.remove(this.outpost.root); disposeTree(this.outpost.root); this.outpost = null; }
    if (this.atmosphere) { this.scene.remove(this.atmosphere.mesh); this.atmosphere.dispose(); this.atmosphere = null; }
    if (this.padRings) { this.scene.remove(this.padRings.mesh); this.padRings.geo.dispose(); this.padRings.mat.dispose(); this.padRings = null; }
    if (this.terrain) { const T = this.terrain; this.scene.remove(T.ground, T.outer, T.props); for (const o of [T.ground, T.outer, T.props]) disposeTree(o); T.disposeMaterials(); this.terrain = null; }
    this.level = null;
  }
  private dropTower(tw: TowerEntry) {
    if (tw.t instanceof PrismLens) tw.t.disposeExtras();
    this.scene.remove(tw.t.root); disposeTree(tw.t.root);
  }

  private applyLighting(L: ZoneLighting) {
    this.lighting = L;
    this.renderer.setClearColor(L.haze);
    this.canvas.style.background = `#${L.haze.toString(16).padStart(6, '0')}`;
    this.hemi.color.setHex(L.hemiSky); this.hemi.groundColor.setHex(L.hemiGround); this.hemi.intensity = L.hemiInt;
    this.sun.color.setHex(L.sunColor); this.sun.intensity = L.sunInt; this.sun.position.set(...L.sunPos);
    this.scene.environmentIntensity = L.envInt;
    this.renderer.toneMappingExposure = L.exposure;
    this.bloom.strength = L.bloomStrength; this.bloom.threshold = L.bloomThreshold;
    this.shadowKey = '';
  }

  private overviewDrawn = false;
  overview() {
    if (this.overviewDrawn || !this.terrain || !this.outpost) return;
    this.aim(0); this.atmosphere?.update(0, this.camera, true); this.scene.updateMatrixWorld(true);
    this.crowd?.sync(); this.fitShadow(); this.renderer.shadowMap.needsUpdate = true;
    this.composer.render();
    this.overviewDrawn = true;
  }

  /** Clear the previous combat even when a retry will reuse this level's scenery. */
  resetRun() {
    for (const m of this.slots.values()) this.crowd?.release(m);
    for (const m of this.corpses) this.crowd?.release(m);
    this.slots.clear(); this.corpses.length = 0;
    for (const tw of this.towers.values()) this.dropTower(tw);
    this.towers.clear();
    if (this.cables) { this.scene.remove(this.cables.root); disposeTree(this.cables.root); this.cables = null; this.cablesKey = ''; }
    for (const b of this.bolts) { b.b.group.visible = false; b.until = -1; }
    this.telegraphs.clear();
    this.lob.clear(); this.shells.clear(); this.burns.clear(); this.recent.length = 0; this.lastFx = -1; this.lastT = -1; this.scorches.clear();
    this.physAcc = 0; this.trace.step(1); this.director.reset(); this.overviewDrawn = false;
    this.head = 'gatling'; this.railHold = null; this.outpost?.setHead(this.head); this.outpost?.setDamage(0);
  }

  /** the canvas size (css px), pixel ratio and the 2D layout's field box: the camera frames the field in that box */
  setView(W: number, H: number, dpr: number, field: FieldView, box?: Rect) {
    const same = W === this.W && H === this.H && dpr === this.dpr;
    this.W = W; this.H = H; this.dpr = dpr; this.field = field; this.box = box;
    if (!same) { this.renderer.setPixelRatio(dpr); this.renderer.setSize(W, H, false); this.composer.setPixelRatio(dpr); this.composer.setSize(W, H); }
    this.stage = null; this.overviewDrawn = false; if (this.terrain) this.aim(0);
  }
  /** the director's view of the level (rebuilt when the level or the view changes) */
  private stageNow(): Stage | null {
    if (this.stage) return this.stage;
    if (!this.field || !this.level || !this.geo) return null;
    const tur = this.level.turret;
    return this.stage = { field: this.field, W: this.W, H: this.H, at: (x, y, h = 0) => worldAt(x, y, h), ground: groundAt, turret: tur, pads: this.geo.pads, road: this.geo.road, box: this.box };
  }
  /** move the camera: dt seconds of easing toward what the director frames (0: snap to the view when new) */
  private aim(dt: number, s?: TdSnapshot) {
    const st = this.stageNow(); if (!st || !this.field) return;
    const pose = s ? this.director.update(s, st, dt) : (this.director.pose ?? this.director.view(st));
    applyPose(this.camera, pose, this.W, this.H, this.director.rect(st));
  }
  /** the ground point under a screen point for a pose (flat at the aim point's height) */
  private under(px: number, py: number, pose: Pose, st: Stage): THREE.Vector3 {
    applyPose(this._cam, pose, this.W, this.H, this.director.rect(st));
    const nx = px / this.W * 2 - 1, ny = 1 - py / this.H * 2, a = V(nx, ny, -1).unproject(this._cam), b = V(nx, ny, 1).unproject(this._cam), d = b.sub(a);
    return a.addScaledVector(d, Math.abs(d.y) < 1e-6 ? 0 : (pose.y - a.y) / d.y);
  }
  /**
   * A touch gesture moved from `a` to `b` (css px, one or two fingers): one finger pans the ground under it; two pinch
   * (zoom about their midpoint), twist (turn) and, dragged up or down together, tilt. The view becomes the rider's own.
   */
  gesture(a: Array<{ x: number; y: number }>, b: Array<{ x: number; y: number }>) {
    const st = this.stageNow(), cur = this.director.manual?.pose ?? this.director.pose;
    if (!st || !cur || !a.length || a.length !== b.length) return;
    const ov = this.director.view(st), lim = Math.max(Math.abs(FIELD_H / 2 * K), Math.abs(FIELD_W / 2 * K)) * 1.05;
    let pose: Pose = { ...cur };
    const keep = (g: THREE.Vector3, at: { x: number; y: number }, p: Pose) => { for (let i = 0; i < 2; i++) { const h = this.under(at.x, at.y, p, st); p.x += g.x - h.x; p.z += g.z - h.z; } };
    if (a.length === 1) keep(this.under(a[0].x, a[0].y, pose, st), b[0], pose);
    else {
      const mid = (q: typeof a) => ({ x: (q[0].x + q[1].x) / 2, y: (q[0].y + q[1].y) / 2 }), span = (q: typeof a) => Math.max(10, Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y));
      const ang = (q: typeof a) => Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x);
      const m0 = mid(a), m1 = mid(b), dA = { x: b[0].x - a[0].x, y: b[0].y - a[0].y }, dB = { x: b[1].x - a[1].x, y: b[1].y - a[1].y };
      const tilt = dA.y * dB.y > 0 && Math.abs(m1.y - m0.y) > 2 * Math.abs(m1.x - m0.x) && Math.abs(span(b) / span(a) - 1) < 0.04;
      if (tilt) pose.pitch = Math.max(25 * Math.PI / 180, Math.min(70 * Math.PI / 180, pose.pitch + (m1.y - m0.y) * 0.004));
      else {
        const g = this.under(m0.x, m0.y, pose, st), gA = this.under(a[0].x, a[0].y, pose, st), turn = ang(b) - ang(a);
        pose.dist = Math.max(ov.dist / ZOOM * 0.8, Math.min(ov.dist * 1.3, pose.dist * span(a) / span(b)));
        // turn whichever way keeps the first finger's ground point under it
        let best: Pose = pose, err = Infinity;
        for (const sign of [1, -1]) {
          const c: Pose = { ...pose, yaw: pose.yaw + sign * turn }; keep(g, m1, c);
          applyPose(this._cam, c, this.W, this.H, this.director.rect(st));
          const q = gA.clone().project(this._cam), e = Math.hypot((q.x + 1) / 2 * this.W - b[0].x, (1 - q.y) / 2 * this.H - b[0].y);
          if (e < err) { err = e; best = c; }
        }
        pose = best;
      }
    }
    pose.x = Math.max(-lim, Math.min(lim, pose.x)); pose.z = Math.max(-lim, Math.min(lim, pose.z)); pose.y = groundAt(pose.x, pose.z);
    this.director.setManual(pose);
    applyPose(this.camera, pose, this.W, this.H, this.director.rect(st));
  }
  /** whether this level is drawn mirrored (its hive kept on the far side, env.ts MZ) */
  get mirrored() { return MZ < 0; }
  /** css px per game unit at the camera's aim point */
  get k() { return this.director.scale(this.H) * K; }
  /** a game point (h world units above the ground) on screen, css px */
  project(x: number, y: number, h = 0): { x: number; y: number } {
    const p = worldAt(x, y, h, this._v).project(this.camera);
    return { x: (p.x + 1) / 2 * this.W, y: (1 - p.y) / 2 * this.H };
  }
  /** the game point under a screen point (on the ground) */
  pick(px: number, py: number): { x: number; y: number } {
    const nx = px / this.W * 2 - 1, ny = 1 - py / this.H * 2, a = V(nx, ny, -1).unproject(this.camera), b = V(nx, ny, 1).unproject(this.camera), d = b.sub(a);
    let y = 0, p = a.clone();
    for (let i = 0; i < 4; i++) { p = a.clone().addScaledVector(d, (y - a.y) / d.y); y = groundAt(p.x, p.z); }
    return { x: p.z * MZ / K + FIELD_W / 2, y: FIELD_H / 2 - p.x / K };
  }

  // ---------- the frame ----------
  render(s: TdSnapshot, bike: Readonly<BikeState>) {
    if (!this.level || !this.outpost || !this.crowd) return;
    const t = s.t, dt = this.lastT < 0 ? 0 : Math.max(0, Math.min(0.1, t - this.lastT)); this.fresh = this.lastT < 0; this.lastT = t;
    const run = s.phase === 'run';
    // the camera eases on sim time, or real time while the sim stands still (menus, loading)
    const now = performance.now() / 1000, real = this.realT ? Math.min(0.1, now - this.realT) : 0; this.realT = now;
    this.aim(dt > 0 ? dt : real, s);
    if (this.shake > 0.01) { // the shake moves the camera itself, so project() (the overlay, taps) follows it
      const o = shakeOffset(this.shake, now, this.k), u = 1 / Math.max(1e-3, this.director.scale(this.H));
      this.camera.translateX(o.x * u); this.camera.translateY(o.y * u); this.camera.rotateZ(o.roll); this.camera.updateMatrixWorld(true);
    }
    this.overviewDrawn = false;
    // keep the mounted weapon head in sync before consuming FX so shots read the active muzzle
    const want: Head = s.weapon === 'flame' ? 'fireball' : s.weapon === 'rail' ? 'rail' : 'gatling';
    if (want !== this.head && (s.swapLeft <= 0 || s.swapLeft < s.swapS * 0.5)) { this.head = want; this.outpost.setHead(want); }
    this.syncTowers(s);
    this.consumeFx(s);
    if (run) this.syncEnemies(s);
    else for (const m of this.slots.values()) this.crowd.release(m), this.slots.clear();
    this.syncShells(s); this.syncBurns(s);
    // the turret: it turns to the target (or holds the railgun shot line briefly) and shows its damage
    const hp = s.baseHp / Math.max(1, s.baseMaxHp); this.outpost.setDamage(s.over || hp < 0.4 ? 2 : hp < 0.75 ? 1 : 0);
    const tgt = s.enemies.find((e) => e.id === s.targetId), base = this.level.turret;
    const hold = this.railHold && t < this.railHold.until ? this.railHold.target : null;
    const aimAt = hold ?? (tgt ? this.centreOf(tgt) : worldAt(base.x + Math.sin(s.aimAngle) * 30, base.y - Math.cos(s.aimAngle) * 30, 0.2));
    // the flywheel follows the legs within a stroke (the 3 s cadence lags a surge by seconds)
    const rpm = bike.raw?.cadence ?? bike.cadence3s ?? 0; this.crank += (rpm - this.crank) * Math.min(1, (dt > 0 ? dt : real) / 0.35);
    this.outpost.setRailCharge(s.railCharges + s.railProgress);
    this.outpost.update(t, dt, run ? aimAt : null, Math.max(0.2, this.crank / 60));
    this.updatePadRings(s, now);
    this.atmosphere?.update(now, this.camera, this.reducedMotion);
    this.updateTowers(s, t, dt);
    this.telegraphs.update(s, now, (e) => this.trackOf(e), (e) => this.centreOf(e));
    // fixed-step effects
    this.physAcc += dt;
    while (this.physAcc >= 1 / 120) { this.lob.step(1 / 120); this.trace.step(1 / 120); this.stepFlames(s, 1 / 120); this.physAcc -= 1 / 120; }
    this.stepBolts(t);
    if (this.cables) this.cables.update(t, powerState(s.grid, s.stalled, s.overdrive).kind);
    this.crowd.update(t, dt);
    this.lob.update(this.camera, this.H * this.dpr);
    this.scene.updateMatrixWorld();
    this.scorches.update(t, (o) => isPosed(o as Member));
    this.crowd.sync();
    this.fitShadow(); this.shadowTick++;
    // walkers move well under a shadow texel a frame: the shadow map redraws every other frame
    this.renderer.shadowMap.needsUpdate = (this.shadowTick & 1) === 0 || dt === 0;
    this.bloom.threshold = this.lighting.bloomThreshold;
    // impact frame: one frame drawn hot (a hit-stop then holds it)
    const hot = this.impact > 0; this.impact = 0;
    this.renderer.toneMappingExposure = hot ? this.lighting.exposure * 1.48 : this.lighting.exposure;
    this.bloom.strength = hot ? Math.min(1.15, this.lighting.bloomStrength * 1.95) : this.lighting.bloomStrength;
    this.composer.render();
  }

  private syncTowers(s: TdSnapshot) {
    const live = new Set<number>();
    for (const tv of s.towers) {
      live.add(tv.pad);
      let e = this.towers.get(tv.pad);
      if (e && e.kind !== tv.kind) { this.dropTower(e); this.towers.delete(tv.pad); e = undefined; }
      if (!e) {
        const t0 = performance.now();
        e = this.spareTowers.get(tv.kind);
        if (e) {
          this.spareTowers.delete(tv.kind);
          e.base.copy(PADS[tv.pad]); e.base.y = groundAt(e.base.x, e.base.z) + 0.02;
          e.t.root.position.copy(e.base); e.t.root.visible = true;
          e.t.root.updateMatrixWorld(true);
        } else e = this.makeTower(tv.kind, tv.pad);
        this.towers.set(tv.pad, e);
        if (!this.fresh) { e.dropAt = s.t; this.onHitch?.(`tower: ${tv.kind}`, performance.now() - t0); } // built mid-ride: it drops in
      }
      if (e.level !== tv.level) { if (!this.fresh && tv.level > e.level && e.dropAt < s.t - 1) { e.dropAt = s.t; e.built = false; } e.level = tv.level; e.t.setLevel(Math.max(1, Math.min(5, tv.level))); }
    }
    for (const [pad, e] of this.towers) if (!live.has(pad)) { this.dropTower(e); this.towers.delete(pad); }
    // the cables run to the built pads
    const key = [...live].sort((a, b) => a - b).join(',');
    if (key !== this.cablesKey && this.level) {
      this.cablesKey = key;
      if (this.cables) { this.scene.remove(this.cables.root); disposeTree(this.cables.root); this.cables = null; }
      if (live.size) { this.cables = buildCables(this.level, live, (x, z) => groundAt(x, z)); this.cables.root.traverse((o) => { o.matrixAutoUpdate = true; }); this.scene.add(this.cables.root); }
    }
  }
  /** Soft glowing power-ready socket rings inside empty build pads (warm amber pulse when scrap can buy a tower, quiet standby otherwise). */
  private updatePadRings(s: TdSnapshot, now: number) {
    const pr = this.padRings;
    if (!pr) return;
    const canBuild = s.phase === 'run' && !s.over && s.scrap >= MIN_TOWER_COST && !s.stalled && s.grid > 0.1;
    const selPad = s.workshop?.pad ?? -1;
    for (let i = 0; i < PADS.length; i++) {
      if (this.towers.has(i)) {
        _padScl.setScalar(0);
        _padMat.compose(_padPos.set(0, -99, 0), _padQuat, _padScl);
        pr.mesh.setMatrixAt(i, _padMat);
        continue;
      }
      const p = PADS[i], y = groundAt(p.x, p.z) + 0.072;
      const sel = i === selPad;
      const pulse = this.reducedMotion ? 0.85 : 0.7 + 0.3 * Math.sin(now * 3.2 + i * 0.85);
      const scale = sel ? 1.18 : canBuild ? 0.96 + 0.08 * pulse : 0.88;
      _padScl.setScalar(scale);
      _padMat.compose(_padPos.set(p.x, y, p.z), _padQuat, _padScl);
      pr.mesh.setMatrixAt(i, _padMat);
      if (sel) _padCol.setRGB(1.8, 1.35, 0.45);
      else if (canBuild) _padCol.setRGB(1.35 * pulse, 0.86 * pulse, 0.24 * pulse);
      else _padCol.setRGB(0.38, 0.24, 0.08);
      pr.mesh.setColorAt(i, _padCol);
    }
    pr.mesh.instanceMatrix.needsUpdate = true;
    if (pr.mesh.instanceColor) pr.mesh.instanceColor.needsUpdate = true;
  }
  private makeTower(kind: string, pad: number): TowerEntry {
    const at = PADS[pad].clone(); at.y = groundAt(at.x, at.z) + 0.02;
    const scene = this.scene, t: AnyTower = kind === 'tesla' ? new TeslaTower(scene, at) : kind === 'flamer' ? new Flamethrower(scene, at) : kind === 'lens' ? new PrismLens(scene, at) : new Mortar(scene, at);
    t.root.scale.setScalar(TOWER_S); t.root.updateMatrixWorld(true);
    if (t instanceof PrismLens) { t.staticReflections(); t.solidGlass(); }
    // merge its still parts: run it through every level and its firing cycle so anything that moves stays apart
    const R = rng(5), aims = [V(1.2, 0.1, 0), V(-0.5, 0.1, 1.4), V(0.3, 0.6, -1.6), V(-1.6, 0.1, -0.4)].map((p) => p.add(at)), cam = this.camera;
    // (the first of each kind exercises; later ones replay what it showed: building mid-ride must not stall the ride)
    mergeStaticKind(`tower:${kind}`, t.root, (check) => {
      for (let l = 1; l <= 5; l++) {
        t.setLevel(l); check();
        for (let i = 0; i < 240; i++) {
          const tt = i / 120, aim = aims[(i / 60) | 0];
          if (t instanceof TeslaTower) { if (i % 8 === 0) t.update(tt, R, i % 120 < 60); }
          else if (t instanceof Flamethrower) t.update(tt, 1 / 120, aim, i % 120 < 70, 1.2);
          else if (t instanceof PrismLens) { if (i === 0) t.fire(() => aim, () => {}); t.update(tt, 1 / 120, cam); }
          else { t.update(tt, 1 / 120, aim); if (i % 120 === 10) t.fire(); }
          if (i % 8 === 0) check();
        }
      }
    }, undefined, true);
    t.root.traverse((o) => { if ((o as THREE.PointLight).isPointLight) o.visible = false; }); // a field of tower lights would cost every lit pixel
    t.root.matrixAutoUpdate = true;
    t.setLevel(1);
    return { kind, level: 1, t, arcT: 0, firing: -1, aim: at.clone().add(V(0, 0, -1)), base: t.root.position.clone(), dropAt: -99, built: true };
  }
  private updateTowers(s: TdSnapshot, t: number, dt: number) {
    for (const [pad, e] of this.towers) {
      const tv = s.towers.find((x) => x.pad === pad); if (!tv) continue;
      this.dropIn(e, s.t);
      const p = this.geo!.pads[pad], range = TOWERS[tv.kind as keyof typeof TOWERS]?.range ?? 20;
      worldAt(p.x + Math.sin(tv.angle) * range * 0.6, p.y - Math.cos(tv.angle) * range * 0.6, 0.15, e.aim);
      const tw = e.t;
      if (tw instanceof TeslaTower) { if ((e.arcT -= dt) <= 0) { tw.update(t, this.R, e.firing > t); e.arcT = 0.07; } }
      // the Flame Tower's jet reaches as far as its cone burns (its range at its level, from the pad's centre)
      else if (tw instanceof Flamethrower) tw.update(t, dt, e.aim, this.flaming(tv, s), Math.max(0.4, range * LEVEL_RANGE[tv.level - 1] * K - FLAME_MUZZLE) / TOWER_S); // the jet is drawn in the tower's (scaled) units
      else if (tw instanceof PrismLens) tw.update(t, dt, this.camera);
      else tw.update(t, dt, e.aim);
    }
  }
  /** a new tower falls onto its pad and squashes as it lands (an upgrade just bounces); matches the 2D drop's timing */
  private dropIn(e: TowerEntry, t: number) {
    const age = t - e.dropAt, settle = 0.22;
    if (age < 0 || age > FALL_S + settle + 0.05) {
      if (e.dropAt > -99) { e.t.root.position.copy(e.base); e.t.root.scale.setScalar(TOWER_S); e.t.root.updateMatrixWorld(true); e.dropAt = -99; }
      return;
    }
    const r = e.t.root, f = Math.min(1, age / FALL_S), land = Math.max(0, age - FALL_S) / settle;
    const lift = e.built ? (1 - f * f) * 4.5 : 0;
    // squash on landing: flatten and widen, then spring back with a little overshoot
    const sq = land > 0 && land < 1 ? Math.sin(land * Math.PI) * (1 - land) * (e.built ? 0.28 : 0.16) : 0;
    r.position.set(e.base.x, e.base.y + lift, e.base.z);
    r.scale.set(TOWER_S * (1 + sq * 0.5), TOWER_S * (1 - sq), TOWER_S * (1 + sq * 0.5));
    r.updateMatrixWorld(true);
  }
  private flaming(tv: TdSnapshot['towers'][number], s: TdSnapshot) { return tv.burstAt !== undefined && tv.burstS !== undefined && s.t >= tv.burstAt && s.t < tv.burstAt + tv.burstS; }
  private stepFlames(s: TdSnapshot, dt: number) {
    for (const [pad, e] of this.towers) {
      if (!(e.t instanceof Flamethrower)) continue;
      const tv = s.towers.find((x) => x.pad === pad); if (!tv || !this.flaming(tv, s)) continue;
      const m = e.t.muzzle(), reach = Math.max(0.4, TOWERS.flamer.range * LEVEL_RANGE[tv.level - 1] * K - FLAME_MUZZLE) * 0.92;
      void dt; this.lob.jet(m.p, m.d.clone().setY(0), reach, (TOWERS.flamer.cone ?? 0.55) * e.t.spread);
    }
  }

  /** the track an enemy walks or flies */
  private trackOf(e: EnemyView): Track | null {
    return (e.flying ? this.flights[e.route] ?? this.flights[0] : this.lanes[e.lane ?? 0] ?? this.lanes[0]) ?? null;
  }
  /** where an enemy's body is in the world now (its alien's centre, else its sim position) */
  private centreOf(e: EnemyView): THREE.Vector3 {
    const m = this.slots.get(e.id); if (m) return m.a.centre.clone().multiplyScalar(m.S);
    return worldAt(e.x, e.y, e.flying ? 0.6 : 0.15);
  }
  private syncEnemies(s: TdSnapshot) {
    const crowd = this.crowd!, live = new Set<number>();
    for (const e of s.enemies) {
      live.add(e.id);
      let m = this.slots.get(e.id);
      const flying = e.flying, track = flying ? this.flights[e.route] ?? this.flights[0] : this.lanes[e.lane ?? 0] ?? this.lanes[0];
      if (!track) continue;
      if (!m) {
        const lane0 = !flying && (e.lane ?? 0) === 0 && BRIDGES.length > 0;
        const ms0 = crowd.buildMs, sp = speciesOf(e.kind, e.element);
        m = crowd.take(sp, e.id, track, 0, lane0 ? (x, z, q) => groundOn(x, z, q, groundAt) : (x, z) => groundAt(x, z));
        if (crowd.buildMs > ms0) this.onHitch?.(`aliens: ${sp}`, crowd.buildMs - ms0);
        m.hitT = e.hitT;
        this.slots.set(e.id, m);
      }
      // where along its track, and how far across the road (the sim spreads walkers over the road's width)
      const q = e.progress * track.length * K, p = track.at(q), w = toWorld(e);
      const off = flying ? 0 : (w.x - p.x) * -p.tz + (w.z - p.z) * p.tx;
      m.route.off += (off - m.route.off) * 0.2;
      m.a.drive = q / m.S + 2; // the rig works in its group's units (crowd.ts SPECIES_SCALE)
      if (e.hitT > m.hitT) { // a hit: the alien reacts to what struck it
        m.hitT = e.hitT;
        const src = this.source(e, s.t);
        m.a.hit(src.from.clone().divideScalar(m.S), e.hitCls === 'strong' ? 1 : 0.6, src.kind);
      }
    }
    // gone without dying (reached the turret): back to the pool
    for (const [id, m] of this.slots) if (!live.has(id)) { this.crowd!.release(m); this.slots.delete(id); }
    // old corpses go back too
    this.corpses = this.corpses.filter((m) => { if (m.diedAt >= 0 && s.t - m.diedAt > CORPSE_S && m.id < 0) { crowd.release(m); return false; } return m.diedAt >= 0; });
  }
  /** what most likely hit an alien at (x, y) just now */
  private source(e: { x: number; y: number }, t: number): { kind: Weapon; from: THREE.Vector3; level: number } {
    let best: (typeof this.recent)[number] | null = null, bd = Infinity;
    for (const r of this.recent) {
      if (t - r.t > 0.6) continue;
      const d = r.line ? segDist(e.x, e.y, r.line) : Math.hypot(e.x - r.x, e.y - r.y);
      if (d < r.r + 4 && d < bd) { bd = d; best = r; }
    }
    if (best) return best;
    return { kind: 'kinetic', from: this.outpost ? this.outpost.root.position.clone().add(V(0, 0.4, 0)) : V(0, 0, 0), level: 1 };
  }
  private note(kind: Weapon, x: number, y: number, r: number, from: THREE.Vector3, t: number, level = 1, line?: { x0: number; y0: number; x1: number; y1: number }) {
    this.recent.push({ t, kind, x, y, r, from, level, line });
    if (this.recent.length > 64) this.recent.splice(0, this.recent.length - 64);
  }
  private consumeFx(s: TdSnapshot) {
    const first = this.lastFx < 0;
    for (const f of s.fx) {
      if (f.id <= this.lastFx) continue;
      this.lastFx = Math.max(this.lastFx, f.id);
      if (first && f.kind !== 'death') continue; // don't replay history on the first frame
      this.fx(f, s);
    }
    if (first && !s.fx.length) this.lastFx = 0;
  }
  private fx(f: Fx, s: TdSnapshot) {
    const t = s.t, o = this.outpost!;
    switch (f.kind) {
      case 'tracer': {
        if (this.head === 'gatling') o.fire();
        this.note('kinetic', f.x1, f.y1, 2, o.muzzle().p, t);
        break;
      }
      case 'beam': { // the railgun's slug: snap the barrel onto the shot line so the trace leaves the muzzle dead-straight
        const base = this.level!.turret, reach = 165;
        const x1 = base.x + Math.sin(f.angle) * reach, y1 = base.y - Math.cos(f.angle) * reach;
        const far = toWorld({ x: x1, y: y1 });
        const end = V(far.x, Math.max(o.root.position.y + 0.65, groundAt(far.x, far.z) + 0.3), far.z);
        o.snapAim(end);
        o.fire();
        const m = o.muzzle();
        const origin = m.p.clone().addScaledVector(m.d, -0.06);
        this.trace.fire(origin, end);
        this.railHold = { until: t + 0.34, target: end };
        const line = { x0: base.x, y0: base.y, x1, y1 };
        this.note('rail', 0, 0, (f.width ?? 3) / 2, m.p, t, 1, line);
        // a boss on the slug's line wears where it went in and came out (render3d/scorch.ts)
        for (const e of s.enemies) {
          const b = this.slots.get(e.id);
          if (!b || !SCORCHED.has(b.species) || segDist(e.x, e.y, line) > e.radius + (f.width ?? 3) / 2) continue;
          this.scorches.strike(b, b.tops, m.p, b.a.centre.clone().multiplyScalar(b.S), t);
        }
        break;
      }
      case 'zap': { // a Tesla's chain: from the tower's orb to each alien in turn
        const tw = f.pad !== undefined ? this.towers.get(f.pad) : undefined;
        const start = tw && tw.t instanceof TeslaTower ? tw.t.orbAt : f.pts.length ? worldAt(f.pts[0].x, f.pts[0].y, 0.4) : null;
        if (!start) break;
        if (tw) tw.firing = t + f.life;
        // pts[0] is the 2D art's muzzle (just off the pad): the 3D arc starts at the orb instead
        const pts = [start, ...f.pts.slice(1).map((p) => { const e = s.enemies.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.5); return e ? this.centreOf(e) : worldAt(p.x, p.y, 0.15); })];
        for (let i = 0; i + 1 < pts.length; i++) this.bolt(pts[i], pts[i + 1], t + Math.max(0.15, f.life));
        for (const p of f.pts.slice(1)) this.note('lightning', p.x, p.y, 1.5, start, t, tw ? Math.round(1 + (tw.level - 1) / 2) : 1);
        break;
      }
      case 'lens': {
        const tw = f.pad !== undefined ? this.towers.get(f.pad) : undefined, end = worldAt(f.x1, f.y1, 0.15);
        const e = s.enemies.find((q) => Math.hypot(q.x - f.x1, q.y - f.y1) < 3), target = () => { const m = e && this.slots.get(e.id); return m ? m.a.centre.clone().multiplyScalar(m.S) : end; };
        if (tw && tw.t instanceof PrismLens) tw.t.fireNow(target);
        this.note('laser', f.x1, f.y1, 2, tw && tw.t instanceof PrismLens ? tw.t.beamAt : end, t);
        break;
      }
      case 'boom': this.note(f.mortar ? 'blast' : 'fireball', f.x, f.y, f.r, worldAt(f.x, f.y, 0.4), t); break;
      case 'burst': this.note('fireball', f.x, f.y, f.r, worldAt(f.x, f.y, 0.3), t); break;
      case 'death': {
        const m = this.slots.get(f.eid); if (!m) break;
        this.slots.delete(f.eid);
        const src = f.fire ? { kind: 'fire' as Weapon, from: worldAt(f.x, f.y, 0.3), level: 1 } : this.source(f, t);
        m.a.gib(src.from.clone().divideScalar(m.S), src.kind, src.level);
        if (src.kind === 'fire' || src.kind === 'fireball') { const a = m.a; this.lob.ignite(() => (a.isGibbed && m.diedAt >= 0 ? a.centre.clone().multiplyScalar(m.S) : null), 0.08 * m.S, 3); }
        m.diedAt = t; m.id = -1; this.corpses.push(m);
        break;
      }
      default: break;
    }
  }
  private bolt(a: THREE.Vector3, b: THREE.Vector3, until: number) {
    let slot = this.bolts.find((x) => x.until <= this.lastT);
    if (!slot) { if (this.bolts.length >= 24) return; const bo = new Bolt(0.011, 0.2); this.scene.add(bo.group); slot = { b: bo, until: 0, pts: [], reT: 0 }; this.bolts.push(slot); }
    slot.until = until; slot.pts = [a, b]; slot.reT = 0; slot.b.group.visible = true;
  }
  private stepBolts(t: number) {
    for (const s of this.bolts) {
      if (s.until <= t) { s.b.group.visible = false; continue; }
      if (t >= s.reT) { s.b.set(s.pts[0], s.pts[1], this.R, 16, 0.13, 4, 0.16); s.reT = t + 0.05; }
    }
  }
  /** lobbed shots: a new shell in the snapshot is launched from its turret or Mortar to land where the sim aims it */
  private syncShells(s: TdSnapshot) {
    const live = new Set<string>();
    for (const sh of s.shells) {
      const key = `${sh.tower ? 'm' + sh.pad : 'f'}:${sh.x1.toFixed(2)},${sh.y1.toFixed(2)}`;
      live.add(key);
      if (this.shells.has(key) || sh.k > 0.5) continue;
      this.shells.add(key);
      const to = worldAt(sh.x1, sh.y1), T = Math.max(0.1, (1 - sh.k) * (sh.tower ? 1.1 : 0.8));
      if (sh.tower) {
        const tw = sh.pad !== undefined ? this.towers.get(sh.pad) : undefined;
        if (tw && tw.t instanceof Mortar) { tw.t.update(s.t, 1, to); const from = tw.t.muzzle(); tw.t.fire(); this.lob.launch('mortar', from, to, T, () => {}); }
        else this.lob.launch('mortar', worldAt(sh.x0, sh.y0, 0.4), to, T, () => {});
      } else {
        const o = this.outpost!; if (this.head === 'fireball') o.fire();
        this.lob.launch('fire', this.head === 'fireball' ? o.muzzle().p : worldAt(sh.x0, sh.y0, 0.4), to, T, () => {});
      }
    }
    for (const k of this.shells) if (!live.has(k)) this.shells.delete(k);
  }
  /** burning road: lava fire flickering over each patch while the sim keeps it burning */
  private syncBurns(s: TdSnapshot) {
    for (const b of this.burns.values()) b.alive = false;
    for (const b of s.burns) {
      const key = `${b.x.toFixed(1)},${b.y.toFixed(1)}`;
      const e = this.burns.get(key);
      if (e) { e.alive = true; continue; }
      const st = { alive: true }; this.burns.set(key, st);
      const n = Math.max(2, Math.min(6, Math.round(b.r / 1.5))), R = this.R;
      for (let i = 0; i < n; i++) {
        const a = R() * TAU, d = Math.sqrt(R()) * b.r * 0.7, p = worldAt(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, 0.02);
        this.lob.ignite(() => (st.alive ? p : null), 0.05 + R() * 0.03, 60, true);
      }
    }
    for (const [k, b] of this.burns) if (!b.alive) this.burns.delete(k);
  }

  /** the sun's shadow map covers what the view sees, snapped to its texels so it doesn't shimmer */
  private fitShadow() {
    const camera = this.camera, sun = this.sun;
    const key = camera.projectionMatrix.elements.join() + camera.matrixWorld.elements.join();
    if (key === this.shadowKey) return; this.shadowKey = key;
    const lm = new THREE.Matrix4().lookAt(sun.position, sun.target.position, V(0, 1, 0)).setPosition(sun.position).invert();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const dir = sun.position.clone().sub(sun.target.position).normalize(), CASTER_H = 2.2, lp = new THREE.Vector3();
    for (const nx of [-1, 1]) for (const ny of [-1, 1]) {
      const a = V(nx, ny, -1).unproject(camera), b = V(nx, ny, 1).unproject(camera), d = b.clone().sub(a);
      for (const y of [0, CASTER_H]) {
        const k = Math.abs(d.y) < 1e-6 ? 0 : (y - a.y) / d.y, p = a.clone().addScaledVector(d, k);
        for (const q of [p, p.clone().addScaledVector(dir, y > 0 ? CASTER_H / Math.max(0.2, dir.y) : 0)]) {
          lp.copy(q).applyMatrix4(lm); x0 = Math.min(x0, lp.x); x1 = Math.max(x1, lp.x); y0 = Math.min(y0, lp.y); y1 = Math.max(y1, lp.y);
        }
      }
    }
    const DENS = 2048 / 22, ext = Math.max(x1 - x0, y1 - y0) + 0.5, size = Math.min(2048, 2 ** Math.ceil(Math.log2(Math.max(256, ext * DENS))));
    const density = Math.min(DENS, size / ext), half = size / density / 2, texel = 1 / density;
    const sx = Math.round((x0 + x1) / 2 / texel) * texel, sy = Math.round((y0 + y1) / 2 / texel) * texel, cam = sun.shadow.camera;
    Object.assign(cam, { left: sx - half, right: sx + half, bottom: sy - half, top: sy + half, near: 1, far: 60 }); cam.updateProjectionMatrix();
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  }

  /** the rider shifted a tier: the turret clunks at once (the trainer eases into the new level over a second or two) */
  shiftTier(dir: number) { this.outpost?.shift(dir); }
  /** the railgun scorches on screen (css px) and their heat: for the dev page's captures */
  scorchesOnScreen() {
    return this.scorches.points(this.lastT).map(({ p, heat }) => { const q = p.clone().project(this.camera); return { x: (q.x + 1) / 2 * this.W, y: (1 - q.y) / 2 * this.H, heat }; });
  }
  /** stats for the dev overlay */
  info() { const r = this.renderer.info.render; return { calls: r.calls, tris: r.triangles, aliens: this.crowd?.size ?? 0, live: this.slots.size, corpses: this.corpses.length, scorches: this.scorches.count, gibbed: this.corpses.filter((m) => m.a.isGibbed).length, map: MAP?.level.name ?? '', camera: this.director.mode, dist: +(this.director.pose?.dist ?? 0).toFixed(1) }; }
  dispose() {
    this.clearLevel(); this.scorches.dispose();
    for (const tw of this.spareTowers.values()) this.dropTower(tw);
    this.spareTowers.clear();
    this.scene.traverse(o => SHADOW_ONLY.delete(o));
    this.environment.dispose(); this.sun.shadow.dispose();
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.canvas.remove();
  }
}

function segDist(x: number, y: number, l: { x0: number; y0: number; x1: number; y1: number }) {
  const ex = l.x1 - l.x0, ey = l.y1 - l.y0, L2 = ex * ex + ey * ey || 1, u = Math.max(0, Math.min(1, ((x - l.x0) * ex + (y - l.y0) * ey) / L2));
  return Math.hypot(x - l.x0 - ex * u, y - l.y0 - ey * u);
}
function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => { const m = c as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
}
const syncTargets = new WeakMap<WebGL2RenderingContext, WebGLFramebuffer>(); const PX = new Uint8Array(4);
/** wait for the GPU (a one-pixel read of a tiny target of its own, so the canvas isn't resolved) */
function syncGpu(gl: WebGL2RenderingContext) {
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
