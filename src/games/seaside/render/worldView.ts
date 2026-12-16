// The production first-person view of a streamed voxel world: stage (sky, fog, lights), TerrainLOD streaming along the
// route, the rider's bars, look blending + dream dial, post, the chunky-pixel setting / automatic perf fallback, and
// HUD insets. The game renderer drives it with frame({ t, routeS, speed, look, dream }) every animation frame.
import * as THREE from 'three';
import { disposeSet } from './dispose';
import type { Insets } from '../../../contracts';
import { NO_INSETS } from '../../../contracts';
import { addGridWork, aimSun, makeStage, type Stage } from '../stills/stage';
import type { WorldDef } from '../world/def';
import { TerrainLOD, type TerrainLODOpts } from '../world/terrainLOD';
import { buildBars, KIT } from '../world/rider';
import { applyLookState, LookDirector } from './looks';
import { PerfGovernor, type PixelSetting } from './perf';
import { PostFX } from './post';
import { rowToCameraY, viewLayout } from './viewLayout';
import { warmScene } from '../../kit/warmScene';
import { finish, type Work } from '../../kit/sliced';

export interface WorldViewOpts {
  /** Drawing-buffer pixels per CSS pixel (default min(devicePixelRatio, 1.5)). */ pixelRatio?: number;
  pixel?: PixelSetting;
  workers?: number;
  stream?: TerrainLODOpts['stream'];
  /** Keep the drawing buffer (screenshots, capture scripts). */ preserve?: boolean;
  /** Dev builds: element that receives the fps / triangles / draw calls overlay text. */ overlay?: HTMLElement | null;
  /** Leave the build (bars, terrain, lights) to whoever runs `work` (a game loading in the background). */ defer?: boolean;
}

export interface WorldFrame {
  /** Story time (s): water, bob, look blends. */ t: number;
  routeS: number; speed: number;
  look?: string; dream?: number;
  /** Lateral offset from the route centre (m, + right); default the world's lane. */ lateral?: number;
  cadence?: number;
  /** Look at this world point instead of down the route (fishing stops look out to sea). */
  aim?: { x: number; y: number; z: number };
  /** Show the bars (default true; hidden while the rod is in hand). */
  bars?: boolean;
  /** The bike's direction of travel (world, horizontal): the bars point along it while the eyes look elsewhere
   *  (default: wherever the camera looks). */
  heading?: { x: number; y: number; z: number };
  /** Put the eye here instead of on the route (set pieces); the bob still applies. */
  eye?: { x: number; y: number; z: number };
  /** Override fog and sky for this frame (title fog, under water); omitted = the world's own. */
  atmos?: { fog: number; density: number; zenith?: number; horizon?: number; /** the sky's sun glow colour */ sunColor?: number; sunI?: number; hemiI?: number;
    /** direction toward the sun (the sky's glow and the light; the evening sets it low over the sea) */ sunDir?: readonly [number, number, number]; /** ink outline × (fog hides lines too) */ ink?: number };
  /** 0 = the world's swell, 1 = glassy water. */
  calm?: number;
  /** Extra camera roll (rad): the belly floor heaving. */
  roll?: number;
  /** Bars sinking out of view 0..1 (they unfold into the drill). */
  barsDrop?: number;
  /** How much of the scene's light reaches the bars and gloves (default 1). They sit unfogged half a metre from the
   *  eye, so in dark or torch-lit places they'd otherwise glow brighter than anything around them. */
  barsLight?: number;
  /** Post overrides on top of the look for this frame (waking haze). */
  post?: { bloom?: number; threshold?: number; shimmer?: number };
  /** Monotonic seconds for streaming, eviction and tile dissolves (default: the view's own wall clock in frame(),
   *  `t` in pose()). Story time can stand still (paused, shops); tiles must still arrive and fade in. */
  wall?: number;
}

const RIG = { lane: 0, gaze: { ahead: 30, d: 0, dy: -0.5 } };

export class WorldView {
  readonly stage: Stage;
  terrain!: TerrainLOD;
  /** The view's build, in pieces (see kit/sliced): done in the constructor unless `o.defer`red to whoever runs it. */
  readonly work: Work;
  readonly director: LookDirector;
  readonly governor: PerfGovernor;
  private post: PostFX;
  private bars = new THREE.Group(); private barsMat: THREE.MeshLambertMaterial | null = null;
  private uTime = { value: 0 };
  private uWaveK = { value: 1 };
  private skyU: { zen: { value: THREE.Color }; hor: { value: THREE.Color }; sunC: { value: THREE.Color }; sun: { value: THREE.Vector3 } } | null = null;
  private hemi: THREE.HemisphereLight | null = null;
  private extras: THREE.Object3D[] = [];
  private insets: Insets = NO_INSETS;
  private W = 1; private H = 1; private ratio: number;
  private lastT = -1; private lastReal = 0; private wallT = 0; private baseBarsY = -0.31;
  private overlayAcc = { n: 0, ms: 0, worst: 0, at: 0, text: '' };
  private tmpV = new THREE.Vector3(); private tmpQ = new THREE.Quaternion();

  constructor(canvas: HTMLCanvasElement, public world: WorldDef, private o: WorldViewOpts = {}) {
    // 1.5 drawing-buffer pixels per CSS pixel at most: the frame is fill-bound (scene + outline/bloom post), and at 2× a
    // Retina iPad shades 78 % more pixels for detail the chunky voxels and ink lines don't show
    this.ratio = o.pixelRatio ?? Math.min(globalThis.devicePixelRatio || 1, 1.5);
    const sk = world.sky;
    this.stage = makeStage(canvas, 1, 1, { ...sk, sunDir: new THREE.Vector3(...sk.sunDir) }, { preserve: o.preserve ?? false, shadowMap: 2048 });
    this.stage.renderer.setPixelRatio(1);
    this.stage.renderer.info.autoReset = false; // count the whole frame (scene + post passes) for the overlay
    this.post = new PostFX(this.stage.renderer, 1, 1);
    this.director = new LookDirector(world.look);
    this.governor = new PerfGovernor({}, o.pixel === 'on' ? 2 : 0);
    this.stage.camera.add(this.bars);
    this.work = this.build();
    if (!o.defer) finish(this.work);
  }

  private *build(): Work {
    yield;
    const bars = buildBars(); yield;
    yield* addGridWork(this.stage, 'bars', bars, { palette: KIT.linear, jitter: 0.04 }, this.bars, { cast: false, receive: false });
    this.bars.traverse((o) => { const m = (o as THREE.Mesh).material; if (m && !Array.isArray(m)) this.barsMat = m as THREE.MeshLambertMaterial; });
    this.terrain = this.makeTerrain(); yield;
    this.setupWorld();
  }

  private makeTerrain() {
    const t = new TerrainLOD(this.world, { workers: this.o.workers, water: { time: this.uTime, amp: this.world.waterAmp ?? 0.09, scale: this.uWaveK }, stream: this.o.stream });
    this.stage.scene.add(t.root);
    return t;
  }

  /** Lights, backdrop and fog for the current world (called on world switches). */
  private setupWorld() {
    const st = this.stage, sk = this.world.sky;
    disposeSet(...this.extras); this.extras = [];
    (st.scene.fog as THREE.FogExp2).color.set(sk.fog); (st.scene.fog as THREE.FogExp2).density = sk.fogDensity;
    st.sun.color.set(sk.sunColor); st.sun.intensity = sk.sunI; st.sun.castShadow = !!sk.shadows;
    st.renderer.shadowMap.enabled = !!sk.shadows;
    st.scene.traverse((o) => { if ((o as THREE.HemisphereLight).isHemisphereLight) { const h = (this.hemi = o as THREE.HemisphereLight); h.color.set(sk.hemiSky); h.groundColor.set(sk.hemiGround); h.intensity = sk.hemiI; } });
    st.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined; if (m?.uniforms?.zen) { this.skyU = m.uniforms as never; m.uniforms.zen.value.set(sk.zenith); m.uniforms.hor.value.set(sk.horizon); m.uniforms.sun.value.set(...sk.sunDir).normalize(); m.uniforms.sunC.value.set(sk.sunColor); } });
    if (sk.plane) { // open sea beyond the voxels: a backdrop drawn first that never occludes (a 30 km quad z-fights otherwise)
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshLambertMaterial({ color: new THREE.Color(sk.plane.color), depthWrite: false }));
      pl.rotation.x = -Math.PI / 2; pl.position.y = sk.plane.y; pl.renderOrder = -0.5;
      this.extras.push(pl);
    }
    for (const l of sk.lights ?? []) { const pl = new THREE.PointLight(l.color, l.intensity, l.dist, 1.6); pl.position.set(...l.p); this.extras.push(pl); }
    this.extras.forEach((e) => st.scene.add(e));
    this.director.set(this.world.look); this.director.snap();
  }

  /** Hide the voxel world and its backdrops (the sea plane, its lights): space, before re-entry clears the clouds. */
  showWorld(on: boolean): void {
    finish(this.work);
    this.terrain.root.visible = on;
    for (const e of this.extras) e.visible = on;
  }

  /** Switch worlds (scene transitions). The old world's tiles and workers are dropped. */
  setWorld(world: WorldDef): void {
    finish(this.work);
    if (world === this.world) return;
    this.stage.scene.remove(this.terrain.root); this.terrain.dispose();
    this.world = world; this.terrain = this.makeTerrain(); this.setupWorld();
  }

  setInsets(insets: Insets): void { this.insets = insets; this.applyView(); }

  /** Camera-space y (m) of the hands at 0.46 m in front of the eye: props held in place of the bars sit here. */
  get handsY(): number { return this.baseBarsY; }

  /** CSS size of the canvas. */
  resize(w: number, h: number): void {
    this.W = Math.max(1, Math.round(w * this.ratio)); this.H = Math.max(1, Math.round(h * this.ratio));
    this.stage.renderer.setSize(this.W, this.H, false);
    this.post.setSize(this.W, this.H);
    this.stage.camera.aspect = this.W / this.H;
    this.applyView();
  }

  private applyView() {
    const cam = this.stage.camera, H = this.H, k = this.ratio;
    const L = viewLayout(H, { ...this.insets, top: this.insets.top * k, bottom: this.insets.bottom * k });
    if (Math.abs(L.offsetY) > 0.5) cam.setViewOffset(this.W, H, 0, L.offsetY, this.W, H); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    // bars: rest on the bottom of the visible band (depth 0.46 m in front of the eye)
    this.bars.position.set(0, rowToCameraY(L.handsY, L, H, cam.fov, 0.46) - 0.06, -0.46);
    this.baseBarsY = this.bars.position.y;
  }

  /** Pose the camera on the route, stream, blend the look and render one frame. */
  frame(f: WorldFrame): void {
    finish(this.work);
    const realNow = globalThis.performance?.now() ?? 0, realDt = this.lastReal ? (realNow - this.lastReal) / 1000 : 0;
    this.lastReal = realNow;
    const dt = this.lastT < 0 ? 0 : Math.max(0, Math.min(0.25, f.t - this.lastT));
    this.lastT = f.t;
    this.wallT += realDt > 0 ? Math.min(0.25, realDt) : dt;
    this.stage.renderer.info.reset();
    this.pose({ ...f, wall: f.wall ?? this.wallT });
    this.applyAtmos(f);
    // look: the scene's preset blended in, the dream dial eased, the chunky-pixel level from the setting or the governor
    if (this.o.pixel === 'auto' || this.o.pixel === undefined) this.governor.sample(realDt);
    this.director.pixelLevel = this.o.pixel === 'off' ? 0 : this.o.pixel === 'on' ? 2 : this.governor.level;
    if (f.look) this.director.set(f.look, f.dream);
    const look = this.director.step(dt);
    applyLookState(look);
    Object.assign(this.post.p, look.post);
    if (f.atmos?.ink !== undefined) this.post.p.outline *= f.atmos.ink;
    if (f.post) Object.assign(this.post.p, f.post);
    this.post.render(this.stage.scene, this.stage.camera, f.t);
    this.overlay(realDt);
  }

  /** Draw the world a material at a time over a few frames (post passes included), so the next frame compiles nothing. */
  warm(cancelled: () => boolean): Promise<number> {
    finish(this.work);
    return warmScene(this.stage.scene, () => this.post.render(this.stage.scene, this.stage.camera, Math.max(0, this.lastT)), { cancelled });
  }

  /** Per-frame fog / sky / light / swell overrides, back to the world's own when omitted. */
  private applyAtmos(f: WorldFrame) {
    const sk = this.world.sky, a = f.atmos, fog = this.stage.scene.fog as THREE.FogExp2;
    fog.color.set(a?.fog ?? sk.fog); fog.density = a?.density ?? sk.fogDensity;
    if (this.skyU) {
      this.skyU.zen.value.set(a?.zenith ?? sk.zenith); this.skyU.hor.value.set(a?.horizon ?? sk.horizon); this.skyU.sunC.value.set(a?.sunColor ?? sk.sunColor);
      this.skyU.sun.value.set(...(a?.sunDir ?? sk.sunDir)).normalize();
    }
    this.stage.sun.intensity = a?.sunI ?? sk.sunI;
    if (this.hemi) this.hemi.intensity = a?.hemiI ?? sk.hemiI;
    this.uWaveK.value = 1 - Math.max(0, Math.min(1, f.calm ?? 0));
  }

  /** Camera + streaming only (no render): the headless hitch script measures this. */
  pose(f: WorldFrame): void {
    finish(this.work);
    const w = this.world, rig = w.rig ?? RIG, r = w.route, cam = this.stage.camera;
    const lane = f.lateral ?? rig.lane, ph = (f.t * (f.cadence ?? 86)) / 60 * Math.PI * 2;
    this.uTime.value = f.t;
    const p = r.offset(f.routeS, lane), g = r.offset(f.routeS + rig.gaze.ahead, rig.gaze.d);
    if (f.eye) cam.position.set(f.eye.x, f.eye.y + Math.sin(ph * 2) * 0.008, f.eye.z);
    else cam.position.set(p.x, p.y + w.eye + Math.sin(ph * 2) * 0.008, p.z);
    if (f.aim) cam.lookAt(f.aim.x, f.aim.y, f.aim.z); else cam.lookAt(g.x, g.y + rig.gaze.dy, g.z);
    this.bars.visible = f.bars ?? true;
    this.barsMat?.color.setScalar(f.barsLight ?? 1);
    cam.rotateZ(Math.sin(ph) * 0.006 + (f.roll ?? 0));
    cam.updateMatrixWorld();
    this.bars.position.set(0, this.baseBarsY + Math.sin(ph * 2) * 0.003 - 0.35 * (f.barsDrop ?? 0), -0.46);
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    this.bars.rotation.set(-Math.asin(Math.max(-1, Math.min(1, fwd.y))) + 0.12, 0, Math.sin(ph) * 0.02); // undo the pitch at any heading
    if (f.heading) this.turnBars(fwd, f.heading);
    aimSun(this.stage, cam.position.clone().addScaledVector(fwd, 55), new THREE.Vector3(...(f.atmos?.sunDir ?? w.sky.sunDir)), 75);
    this.terrain.update(cam.position, f.wall ?? f.t, { routeS: f.routeS, speed: f.speed });
  }

  /** Swing the bars about the eye (around world up) from where the eyes look to where the bike is going: a head turn. */
  private turnBars(fwd: THREE.Vector3, heading: { x: number; z: number }) {
    const fx = fwd.x, fz = fwd.z, fl = Math.hypot(fx, fz), hl = Math.hypot(heading.x, heading.z);
    if (fl < 1e-4 || hl < 1e-4) return;
    // signed angle about +y that turns the look direction onto the heading
    const a = Math.max(-1.2, Math.min(1.2, -Math.atan2(fx * heading.z - fz * heading.x, fx * heading.x + fz * heading.z)));
    if (Math.abs(a) < 1e-4) return;
    // looking well away from the way you're going (over the shoulder, out to sea): the bars drop out of view
    const off = Math.max(0, Math.min(1, (Math.abs(a) - 0.4) / 0.45));
    this.bars.position.y -= 0.4 * off * off * (3 - 2 * off);
    const up = this.tmpV.set(0, 1, 0).applyQuaternion(this.tmpQ.copy(this.stage.camera.quaternion).invert());
    const q = this.tmpQ.setFromAxisAngle(up, a);
    this.bars.position.applyQuaternion(q);
    this.bars.quaternion.premultiply(q);
  }

  /** Dev overlay: fps, worst frame, triangles, draw calls, streaming, look. */
  private overlay(realDt: number) {
    const el = this.o.overlay;
    if (!el) return;
    const a = this.overlayAcc, info = this.stage.renderer.info.render, ts = this.terrain.stats;
    a.n++; a.ms += realDt * 1000; a.worst = Math.max(a.worst, realDt * 1000);
    if (a.ms >= 1000) {
      a.text = `${((a.n * 1000) / a.ms).toFixed(1)} fps · worst ${a.worst.toFixed(0)} ms`;
      a.n = 0; a.ms = 0; a.worst = 0;
    }
    el.textContent = `${a.text}\n${this.W}×${this.H} · ${(info.triangles / 1e6).toFixed(2)} M tris · ${info.calls} calls\n`
      + `${this.world.id} · tiles ${ts.leaves} in ${ts.clusters} clusters · pending ${ts.pending} · ${ts.workers} workers\n`
      + `look ${this.director.target} · dream ${this.director.current.post.dream.toFixed(2)} · pixel ×${this.director.current.post.pixel} (governor ${this.governor.level}, ${this.governor.fps.toFixed(0)} fps)`;
  }

  dispose(): void {
    this.terrain?.dispose(); // unset when the build never finished
    this.post.dispose();
    this.stage.renderer.dispose();
  }
}
