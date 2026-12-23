// Watershed renderer: the valley as a 3D diorama. The terrain mesh follows the eroding heightfield, a translucent river
// surface follows the (time-smoothed) water-depth grid, and every water parcel is an exaggerated glossy drop stretched
// along its velocity: muddy when it carries silt, white when it's fast. Drops are extrapolated between sim ticks so
// motion stays smooth at any frame rate. Forest, clouds, sea swell, the salmon run, cue-driven sound and popups.
import * as THREE from 'three';
import type { BikeState, GameRenderer, InputState, Insets, Profile } from '../../../contracts';
import { createTrauma, damp, motionScale } from '../../../core/feel';
import { play, setAmbient, stopAmbient } from '../../../audio/sfx';
import type { Cue, WatershedSnapshot } from '../sim/sim';
import { SEA, sample } from '../sim/terrain';
import { SalmonLayer } from './creatures';
import { Hud } from './hud';
import { layout } from './layout';
import { cameraMotionOffsets, fitOverhead, overheadPitch, valleyOutline, type V3 } from './camFit';
import { applyFreeCam, easeHome, easeToward, focusState, FreeCamGestures, freeCamActive, freeCamHome, inwardYaw } from './freeCam';
import { landmarks, nextLandmark, type LandmarkId } from './landmarks';
import { Clouds, Forest, SKY, skyTexture } from './scenery';
import { SeaView } from './sea';
import { CropFields } from './fields';
import { TerrainView } from './terrainView';
import { OuterLand } from './outerLand';
import { Riverbank } from './riverbank';
import { SkyLayer } from './skyLayer';
import { JobsLayer } from './jobsLayer';
import { EventsLayer } from './eventsLayer';
import { WaterView } from './waterView';
import { CurrentLayer } from './currentLayer';
import { warmScene } from '../../kit/warmScene';
import { finish, sliced, type Work } from '../../kit/sliced';

const DROP_SCALE = 0.85;   // drop radius per cbrt(volume): exaggerated on purpose
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const C = {
  drop: new THREE.Color(0x56b4ff), mud: new THREE.Color(0xb89a5c), foam: new THREE.Color(0xeaf8ff),
};

/** Popup copy for cues: title, sub line, seconds, tone. */
const POPUPS: Record<string, [string, string, number, '' | 'salmon' | 'warn']> = {
  evaporate: ['Rise from the sea.', 'Spin to lift vapor · steer into the sunlight (paddles, ◀▶, shifters) · spin up hard for a heat wave', 6, ''],
  cloud: ['Gather your cloud.', 'Chase the drifting cloudlets (you can\'t catch them all) · spin up hard to inhale · a bigger cloud means more rain', 5, ''],
  rain: ['Rain on the mountains!', 'Grind for a downpour, spin for drizzle · your spring rises where it rains most', 6, ''],
  intro: ['You are the river.', 'Grind to carve deep · spin to carry silt · turn the glowing current ◀▶ to bend the river (spin turns sharp, grind turns wide)', 7, ''],
  salmonRun: ['The salmon are running!', 'Follow them home up the river you carved', 5, 'salmon'],
  salmonGo: ['Dodge the bears and eagles!', 'Steer with the paddles, ◀▶ or the shifters · spin up hard to sprint · past 95 rpm to leap falls', 6, 'salmon'],
  salmonStuck: ['Falls ahead!', 'Spin past 95 rpm to leap', 3, 'warn'],
};
const EVENT_TEXT: Record<string, { warn: [string, string]; hit: [string, string] }> = {
  earthquake: { warn: ['The ground is rumbling…', 'Hold on, something is shifting'], hit: ['Earthquake!', 'A saddle lifted shut and another opened: find the new path'] },
  landslide: { warn: ['Rocks are falling…', 'The valley wall is giving way'], hit: ['Landslide!', 'The river is dammed: grind through or go around'] },
  volcano: { warn: ['The mountain is waking up…', 'Smoke over the ridge'], hit: ['Eruption!', 'Lava has sealed the easy saddle: carve another way'] },
  meteor: { warn: ['Incoming!', 'Something is falling from the sky…'], hit: ['METEOR!', '…well, that\'s a new lake'] },
};
const JOB_DONE: Record<string, string> = { grist: 'The grist mill is grinding flour', saw: 'The sawmill is cutting planks', village: 'Millbrook stayed dry', dam: 'The beavers move on', fields: 'The fields are thriving',
  carve: 'You carved a valley', harvest: 'The barns are full', salmon: 'The salmon are home', delta: 'There\'s room for a harbour town' };
const JOB_MISS: Record<string, string> = { grist: 'Carve through to the mill and grind for heavy water', saw: 'The sawmill wants fast water: spin', village: 'The flood reached the houses', dam: 'Spin up hard (surge) to wear the dam down', fields: 'Run the river beside the fields',
  carve: 'Grind: heavy water carves', harvest: 'Run the river beside the fields, not over them', salmon: 'Dodge the bears and eagles', delta: 'Spin to carry more silt to the coast' };
const BOOST_TEXT: Record<string, string> = { evaporate: 'Heat wave!', cloud: 'Inhale!', rain: 'Cloudburst!', river: 'Surge!', salmon: 'Sprint!' };
const BLOCK_SUB: Record<string, string> = {
  grind: 'Grind it out: heavy water carves deep', spin: 'Spin it up: light water races silt to the sea',
  steady: 'Hold a steady spin', free: 'Ease off and watch the valley',
};


/** A tap this close (CSS px) counts as a tap on something. */
const TAP_PX = 44;
/** Grid rows either side of a ridge that count as tapping it. */
const GATE_TAP_ROWS = 5;
export class WatershedRenderer implements GameRenderer {
  private renderer?: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 4 / 3, 1, 1600);
  private sun = new THREE.DirectionalLight(0xffe9cc, 3.1);
  private hemi = new THREE.HemisphereLight(0xcfe6ff, 0x52603a, 1.05);
  /** Shared shader clock (terrain cloud shadows, caustics, outer land). */
  private clock = { value: 0 };
  private vignette?: HTMLDivElement;
  private world: Work | null = null;
  private terrainView?: TerrainView; private water?: WaterView; private outer?: OuterLand; private landTick = 0;
  private drops?: THREE.InstancedMesh; private spring = new THREE.Group(); private extraSprings: THREE.Group[] = []; private springRing?: THREE.Mesh;
  private forest?: Forest; private bank?: Riverbank; private skyLayer?: SkyLayer; private jobs?: JobsLayer; private geo?: EventsLayer; private clouds?: Clouds; private sea?: SeaView; private salmon?: SalmonLayer; private current?: CurrentLayer; private fields?: CropFields;
  private hud?: Hud;
  private ro?: ResizeObserver;
  private size: [number, number] = [800, 600]; private insetB = 0;
  private nx = 0; private ny = 0; private lastVersion = -1; private versionAt = 0; private lastFrame = 0; private lastCue = -1;
  private color = '#d64545';
  private profile?: Readonly<Profile>;
  private trauma = createTrauma(1.9);
  private camBase = { pos: new THREE.Vector3(), tgt: new THREE.Vector3() };
  private camPos = new THREE.Vector3(); private camTgt = new THREE.Vector3(); private camInit = false;
  private camMode: 'overhead' | 'intro' | 'chase' = 'overhead'; private introRun = 0;
  private introFrom = { pos: new THREE.Vector3(), tgt: new THREE.Vector3() };
  private camHead = new THREE.Vector3(-1, 0, 0);
  private cL = new THREE.Vector3(); private cH = new THREE.Vector3(); private cP = new THREE.Vector3(); private cT = new THREE.Vector3();
  private cA = new THREE.Vector3(); private cB = new THREE.Vector3(); private cC = new THREE.Vector3(); private cD = new THREE.Vector3();
  private treeAcc = 0; private dropsDirty = true; private dropK = 1;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private sc = new THREE.Vector3(); private dir = new THREE.Vector3();
  private X = new THREE.Vector3(1, 0, 0); private tmpC = new THREE.Color();
  // the player's free camera (pinch / drag / twist) on top of the auto camera; eases home when the scene changes
  private free = freeCamHome(); private freeKey = ''; private homing = false;
  /** The landmark the camera has flown to (Z or a tap on it); null = the auto camera (+ free offsets). */
  private focus: LandmarkId | null = null; private lastLook = -1; private focusRaise = 0;
  private freeView: { pos: V3; tgt: V3 } = { pos: { x: 0, y: 100, z: 0 }, tgt: { x: 0, y: 0, z: 0 } };
  private gest = new FreeCamGestures(this.free, () => ({ ...this.freeView, fovY: (this.camera.fov * Math.PI) / 180, H: this.size[1] }), () => { this.homing = true; this.focus = null; }, (x, y) => this.tap(x, y));
  private snap?: WatershedSnapshot; private send?: (a: unknown) => void;
  private detachGestures?: () => void;

  mount(container: HTMLElement, ctx: { profile: Readonly<Profile>; send?: (action: unknown) => void; insets?: Insets }) {
    this.insetB = ctx.insets?.bottom ?? 0;
    this.profile = ctx.profile;
    this.color = ctx.profile.color;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.08;
    r.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
    container.appendChild(r.domElement);
    // a soft vignette and a whisper of warm/cool grading, in CSS (free on the GPU), under the HUD
    const vig = this.vignette = document.createElement('div');
    vig.style.cssText = 'position:absolute;inset:0;pointer-events:none;'
      + 'background:radial-gradient(ellipse 85% 80% at 50% 45%, rgba(0,0,0,0) 58%, rgba(10,20,35,0.34) 100%),'
      + 'linear-gradient(180deg, rgba(255,236,200,0.06) 0%, rgba(0,0,0,0) 40%, rgba(20,40,70,0.08) 100%)';
    container.appendChild(vig);
    this.renderer = r;
    this.detachGestures = this.attachGestures(r.domElement);

    const s = this.scene;
    s.background = skyTexture();
    s.fog = new THREE.Fog(SKY.haze, 300, 950);
    // a lower, warmer late-morning sun from the upper left of the overview, so ridges, gullies and trees model in relief
    this.sun.position.set(-88, 96, -72);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera; sc.left = -112; sc.right = 112; sc.top = 100; sc.bottom = -100; sc.near = 10; sc.far = 420;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.1; this.sun.shadow.radius = 3;
    s.add(this.sun, this.sun.target, this.hemi);

    this.hud = new Hud(container);
    this.send = ctx.send; this.hud.setSend(ctx.send);
    if (ctx.insets) this.hud.setInsets(ctx.insets);
    this.hud.onResetView(() => { this.homing = true; this.focus = null; });
    this.resize(container.clientWidth || 800, container.clientHeight || 600);
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize(container.clientWidth || 800, container.clientHeight || 600));
      this.ro.observe(container);
    }
  }

  /** Grid (i across, j downstream) → world: X downstream (screen right), Z across (toward the camera), Y up. */
  private wx = (j: number) => j - this.ny / 2;
  private wz = (i: number) => i - this.nx / 2;

  /** The world for the first snapshot: built at once (`render`) or a piece per frame (`prepare`, see kit/sliced). */
  private ensureWorld(s: WatershedSnapshot): Work {
    this.world ??= this.build(s);
    return this.world;
  }

  private *build(s: WatershedSnapshot): Work {
    const { nx, ny } = s;
    this.nx = nx; this.ny = ny;
    this.terrainView = new TerrainView(nx, ny, this.wx, this.wz, this.clock); yield;
    this.water = new WaterView(nx, ny, this.wx, this.wz, this.sun.position); yield;

    // the sea: a translucent slab (sides) with a swelling surface on top
    // the sea runs to the horizon; the land beyond the valley continues into hills and peaks
    this.outer = new OuterLand(s, this.wx, this.wz, this.clock, true);
    yield* this.outer.work;
    const tv = this.terrainView, sx0 = this.wx(s.coastY) - 30, sx1 = this.outer.rect.x0 + this.outer.rect.w;
    this.sea = new SeaView({
      plane: { x: (sx0 + sx1) / 2, w: sx1 - sx0, z: this.outer.rect.z0 + this.outer.rect.d / 2, d: this.outer.rect.d, segX: 260, segZ: 200 },
      valley: { tex: tv.hTex, x0: this.wx(0), z0: this.wz(0), FX: tv.FX, FY: tv.FY },
      outer: { tex: this.outer.hTex, ...this.outer.rect },
    }, this.sun.position, { zenith: SKY.zenith, horizon: SKY.horizon });
    yield;

    // drops: one instanced glossy sphere per water parcel
    const dg = new THREE.SphereGeometry(1, 12, 8);
    this.drops = new THREE.InstancedMesh(dg, new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 160, specular: 0xcfeeff, emissive: 0x1a4a78 }), s.px.length);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drops.setColorAt(0, C.drop);
    this.drops.frustumCulled = false;

    // the spring: a ring of stones, a pulse ring and a pillar in the rider's colour
    const stone = new THREE.MeshLambertMaterial({ color: 0x9a948a, flatShading: true });
    for (let a = 0; a < 7; a++) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9), stone);
      m.position.set(Math.cos((a / 7) * Math.PI * 2) * 2.6, 0.3, Math.sin((a / 7) * Math.PI * 2) * 2.6);
      m.castShadow = true; this.spring.add(m);
    }
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 7, 8), new THREE.MeshLambertMaterial({ color: this.color, emissive: this.color, emissiveIntensity: 0.35 }));
    pillar.position.y = 3.5; pillar.castShadow = true; this.spring.add(pillar);
    this.springRing = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.12, 6, 32), new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.6 }));
    this.springRing.rotation.x = -Math.PI / 2; this.spring.add(this.springRing);

    // secondary springs: a smaller ring of stones each (no pillar; the rider steers the main one)
    for (let k = 0; k < 2; k++) {
      const g = new THREE.Group();
      for (let a = 0; a < 6; a++) {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.7), stone);
        m.position.set(Math.cos((a / 6) * Math.PI * 2) * 2, 0.25, Math.sin((a / 6) * Math.PI * 2) * 2); m.castShadow = true; g.add(m);
      }
      g.visible = false; this.extraSprings.push(g); this.scene.add(g);
    }
    yield;
    this.forest = new Forest(s, this.wx, this.wz); yield;
    this.bank = new Riverbank(s, this.wx, this.wz); yield;
    this.skyLayer = new SkyLayer(this.wx, this.wz, this.sun.position); yield;
    this.jobs = new JobsLayer(s, this.wx, this.wz, (x, y) => this.terrainView!.heightAt(x, y)); yield;
    this.fields = new CropFields(s, this.wx, this.wz, (x, y) => this.terrainView!.heightAt(x, y), this.forest.wind); yield;
    this.geo = new EventsLayer(this.wx, this.wz, (x, y) => this.terrainView!.heightAt(x, y)); yield;
    this.clouds = new Clouds(ny + 60); yield;
    this.salmon = new SalmonLayer(this.color, this.wx, this.wz); yield;
    this.current = new CurrentLayer(this.color, this.wx, this.wz); yield;

    this.scene.add(this.terrainView.mesh, this.water.mesh, this.outer.group, this.sea.mesh, this.drops, this.spring, this.forest.group, this.bank.group, this.skyLayer.group, this.jobs.group, this.fields.group, this.geo.group, this.clouds.group, this.salmon.group, this.current.group);
    // Seat terrain, water surface, and valley forest immediately so frame 0 (including the pre-game menu) never renders a bald valley.
    this.water.absorb(s); yield;
    this.terrainView.update(s, this.water.depth); yield;
    this.water.update(this.terrainView.fh); yield;
    this.forest.update(s, 0, (x, y) => this.terrainView!.heightAt(x, y));
    // this snapshot's land and water are seated: the first frame needn't redo them
    this.lastVersion = s.version; this.versionAt = now(); this.dropsDirty = true; this.landTick = 1;
    this.frameCamera();
  }

  /**
   * The overview: fitted to the screen (camFit). Upright it looks up the valley (spring at the top, sea at the bottom,
   * left/right across the valley); on a wide screen it turns sideways (spring left, sea right) so the long valley fills
   * the width under the HUD strip instead of a tall strip with forest either side.
   */
  private frameCamera() {
    if (!this.nx) return;
    const [w, h] = this.size, L = layout(w, h, this.insetB);
    const fit = fitOverhead(valleyOutline(this.nx, this.ny), (this.camera.fov * Math.PI) / 180, w / Math.max(1, h), L.band.yLo, L.band.yHi, overheadPitch(L.wide), L.wide);
    this.camBase.pos.set(fit.pos.x, fit.pos.y, fit.pos.z);
    this.camBase.tgt.set(fit.tgt.x, fit.tgt.y, fit.tgt.z);
    if (!this.camInit) { this.camPos.copy(this.camBase.pos); this.camTgt.copy(this.camBase.tgt); this.camInit = true; }
  }

  /** Pointer / wheel listeners for the free camera on the canvas (the HUD and touch pad sit above it). */
  private attachGestures(el: HTMLElement): () => void {
    const at = (e: PointerEvent) => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const; };
    const down = (e: PointerEvent) => {
      const [x, y] = at(e);
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
      this.gest.down(e.pointerId, x, y, e.timeStamp, e.button === 2 || e.shiftKey);
    };
    const move = (e: PointerEvent) => { const [x, y] = at(e); this.gest.move(e.pointerId, x, y); };
    const up = (e: PointerEvent) => this.gest.up(e.pointerId, e.timeStamp);
    const cancel = (e: PointerEvent) => this.gest.cancel(e.pointerId);
    const wheel = (e: WheelEvent) => { e.preventDefault(); this.gest.wheel(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY); };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', cancel);
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('contextmenu', menu);
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('wheel', wheel); el.removeEventListener('contextmenu', menu);
    };
  }

  /**
   * A tap on the world, for riders without a controller (each also has a button): a gap in a ridge calls the beavers
   * there, the thing you steer switches between overview and follow, a mill or the village brings the camera to it.
   */
  private tap(x: number, y: number) {
    const s = this.snap; if (!s || s.menu || !this.terrainView) return;
    if (s.level?.tools.includes('gate') && s.phase === 'river' && !s.salmon) {
      const g = this.groundAt(x, y);
      if (g && s.ridges.some((r) => Math.abs(r - g.y) <= GATE_TAP_ROWS)) { this.send?.({ type: 'gate', x: g.x, y: g.y }); return; }
    }
    const sky = s.phase === 'evaporate' || s.phase === 'cloud' || s.phase === 'rain';
    const c = s.current, ground = (gx: number, gy: number) => Math.max(SEA, this.terrainView!.heightAt(gx, gy));
    const me = sky ? this.skyLayer?.focus : s.salmon ? this.salmon?.leaderWorld(this.cL) : c ? this.cL.set(this.wx(c.y), ground(c.x, c.y), this.wz(c.x)) : null;
    if (me && this.screenDist(x, y, me) <= this.screenSize(me, sky ? this.skyLayer!.visualScale * 2.4 : 5)) { this.send?.({ type: 'view' }); return; }
    const near = landmarks(s).map((l) => ({ id: l.id, d: this.screenDist(x, y, this.cL.set(this.wx(l.y), ground(l.x, l.y) + 1.5, this.wz(l.x))) })).reduce((a, b) => (b.d < a.d ? b : a));
    if (near.d <= TAP_PX) this.focusOn(near.id);
  }
  /** Distance (CSS px) from a tap to a world point; Infinity behind the camera. */
  private screenDist(x: number, y: number, p: THREE.Vector3): number {
    const q = this.v.copy(p).project(this.camera);
    return q.z > 1 ? Infinity : Math.hypot((q.x * 0.5 + 0.5) * this.size[0] - x, (0.5 - q.y * 0.5) * this.size[1] - y);
  }
  /** On-screen radius of something `r` world units wide at `p`, never below a comfortable touch target. */
  private screenSize(p: THREE.Vector3, r: number): number {
    const d = Math.max(1, this.camera.position.distanceTo(p));
    return Math.max(TAP_PX, (r / d / Math.tan((this.camera.fov * Math.PI) / 360)) * (this.size[1] / 2));
  }
  /** Grid cell (x across, y downstream) under a screen point: marches the view ray to the terrain. */
  private groundAt(x: number, y: number): { x: number; y: number } | null {
    const o = this.camera.position, d = this.v.set((x / this.size[0]) * 2 - 1, 1 - (y / this.size[1]) * 2, 0.5).unproject(this.camera).sub(o).normalize();
    for (let t = 2; t < 700; t += 1) {
      const gx = o.z + d.z * t + this.nx / 2, gy = o.x + d.x * t + this.ny / 2;
      if (o.y + d.y * t <= Math.max(SEA, this.terrainView!.heightAt(gx, gy))) return gx >= 0 && gx < this.nx && gy >= 0 && gy < this.ny ? { x: gx, y: gy } : null;
    }
    return null;
  }

  /** Fly the camera to a landmark (again on the same one = back to the auto camera). */
  private focusOn(id: LandmarkId) {
    if (this.focus === id) { this.focus = null; this.homing = true; } else { this.focus = id; this.homing = false; }
  }

  /**
   * Layer the player's zoom / pan / rotate over the auto camera, easing it home when the phase or view changes.
   * A focused landmark (Z cycles them, or tap it) holds the camera on it, close and low, until the player
   * drags, resets or taps it again.
   */
  private applyFreeCamera(s: WatershedSnapshot, dt: number) {
    const marks = landmarks(s);
    const look = s.look ?? 0;
    if (this.lastLook < 0) this.lastLook = look;
    if (look !== this.lastLook) { this.lastLook = look; const n = nextLandmark(marks, this.focus); if (n) { this.focus = n.id; this.homing = false; } }
    const key = `${s.phase}|${s.view}|${s.salmon?.run ?? 0}`;
    if (key !== this.freeKey) { if (this.freeKey && !this.focus) this.homing = true; this.freeKey = key; }
    if (this.gest.touched || this.gest.active) { this.gest.touched = false; if (this.gest.active) { this.homing = false; this.focus = null; } }
    const lm = this.focus ? marks.find((m) => m.id === this.focus) : undefined;
    if (this.focus && !lm) { this.focus = null; this.homing = true; }
    if (lm) {
      const poi = { x: this.wx(lm.y), y: Math.max(SEA, this.terrainView!.heightAt(lm.x, lm.y)) + 1.5, z: this.wz(lm.x) };
      const at = { x: this.camTgt.x, y: this.camTgt.y, z: this.camTgt.z }, ap = this.camera.position;
      easeToward(this.free, focusState(poi, at, undefined, 1, inwardYaw(poi.z, { x: ap.x, y: ap.y, z: ap.z }, at)), dt);
    } else if (this.homing && easeHome(this.free, dt)) this.homing = false;
    const c = this.camera.position, pos = { x: c.x, y: c.y, z: c.z }, tgt = { x: this.camTgt.x, y: this.camTgt.y, z: this.camTgt.z };
    const on = freeCamActive(this.free);
    if (on) {
      applyFreeCam(this.free, pos, tgt, { x0: this.wx(0) - 10, x1: this.wx(this.ny - 1) + 40, z0: -this.nx / 2 - 10, z1: this.nx / 2 + 10 });
      const tv = this.terrainView!, ground = Math.max(SEA, tv.heightAt(pos.z + this.nx / 2, pos.x + this.ny / 2));
      pos.y = Math.max(pos.y, ground + 3);
      // a low landmark view must not look through a hillside: rise (smoothly) until the line of sight clears
      const need = lm ? this.clearHeight(pos, tgt) - pos.y : 0;
      this.focusRaise = damp(this.focusRaise, Math.max(0, need), 4, dt);
      pos.y += this.focusRaise;
      this.camera.position.set(pos.x, pos.y, pos.z);
      this.camera.lookAt(tgt.x, tgt.y, tgt.z);
    }
    this.freeView = { pos, tgt };
    this.hud?.setResetView(on && !this.homing);
  }

  /** World point on the river centreline at grid row y (from the salmon view's path), at the water surface. */
  private pathWorld(s: WatershedSnapshot, path: Array<[number, number]>, y: number, out: THREE.Vector3): THREE.Vector3 {
    const f = Math.max(0, Math.min(path.length - 1.001, y / 4)), k = Math.floor(f), u = f - k;
    const x = path[k][0] + (path[k + 1][0] - path[k][0]) * u, yy = path[k][1] + (path[k + 1][1] - path[k][1]) * u;
    const ground = Math.max(SEA, sample(s.h, s.nx, s.ny, x, yy)) + sample(this.water!.depth, s.nx, s.ny, x, yy) * 0.9;
    return out.set(this.wx(yy), ground, this.wz(x));
  }

  /**
   * Camera: the overhead diorama view, or during the salmon run a chase cam low behind the lead salmon facing upstream.
   * Each run opens with an intro (the sim holds the school still): the first one sweeps down the river from high above
   * the spring to the sea, then swings around behind the leader; later ones swoop from overhead into the chase.
   * Between runs the camera pulls back up to the overhead view.
   */
  private updateCamera(s: WatershedSnapshot, dt: number, t: number) {
    const alt = s.view === 'follow';  // Y toggles each phase's alternate view
    if ((s.phase === 'evaporate' || s.phase === 'cloud' || s.phase === 'rain') && !alt) {
      // ride behind the vapor column / cloud from the downstream side, looking inland at the mountains
      this.camMode = 'overhead';
      const F = this.skyLayer!.focus, vs = this.skyLayer!.visualScale;
      const back = 20 + vs * 4, up = 9 + vs * 1.8;
      const tgt = this.cT.set(F.x - 18, F.y - 8, F.z * 0.8), pos = this.cP.set(F.x + back, F.y + up, F.z * 0.85);
      const k = 1 - Math.exp(-dt * 1.5);
      this.camPos.lerp(pos, k); this.camTgt.lerp(tgt, k);
      this.camera.position.copy(this.camPos); this.camera.lookAt(this.camTgt);
      return;
    }
    const f = s.salmon, L = f ? this.salmon?.leaderWorld(this.cL) : null;
    if (s.phase === 'river' && alt) {
      // follow the spring down the valley
      const S = this.spring.position;
      const k = 1 - Math.exp(-dt * 1.5);
      this.camPos.lerp(this.cP.set(S.x + 42, S.y + 46, S.z * 0.7), k); this.camTgt.lerp(this.cT.set(S.x + 8, S.y - 4, S.z * 0.85), k);
      this.camera.position.copy(this.camPos); this.camera.lookAt(this.camTgt);
      return;
    }
    if (f && L && alt && !f.restarting && f.intro <= 0) {
      // overview of the run: high above the school
      const k = 1 - Math.exp(-dt * 1.5);
      this.camPos.lerp(this.cP.set(L.x + 34, L.y + 70, L.z * 0.6), k); this.camTgt.lerp(this.cT.set(L.x - 16, L.y, L.z * 0.6), k);
      this.camera.position.copy(this.camPos); this.camera.lookAt(this.camTgt);
      return;
    }
    // pull up to the overview between runs, and as the school reaches the steep head of the valley (arrival from above)
    if (!f || !L || f.restarting || (f.y < 14 && f.intro <= 0)) {
      this.camMode = 'overhead';
      const k = 1 - Math.exp(-dt * (f ? 1.6 : 1.2));
      this.camPos.lerp(this.camBase.pos, k); this.camTgt.lerp(this.camBase.tgt, k);
      const { sway } = cameraMotionOffsets(t, 0, 0, motionScale(this.profile));
      this.camera.position.set(this.camPos.x + sway.x, this.camPos.y + sway.y, this.camPos.z);
      this.camera.lookAt(this.camTgt);
      return;
    }
    // smoothed upstream heading in world space (grid y → world X, grid x → world Z)
    this.cH.set(f.heading.y, 0, f.heading.x).normalize();
    this.camHead.lerp(this.cH, this.camMode === 'chase' ? 1 - Math.exp(-dt * 2) : 1).normalize();
    // rail cam: ride the traced channel downstream of the leader (so bends and canyon walls stay out of the way),
    // shifted toward the leader's lane, and look ahead along the channel
    const up = 14, back = 19;
    const chasePos = this.pathWorld(s, f.path, Math.min(s.ny - 1, f.y + back), this.cP);
    const onPath = this.pathWorld(s, f.path, f.y, this.cC);
    chasePos.x += (L.x - onPath.x) * 0.6; chasePos.z += (L.z - onPath.z) * 0.6;
    chasePos.y = Math.max(chasePos.y, L.y) + up;
    const chaseTgt = this.pathWorld(s, f.path, Math.max(0, f.y - 9), this.cT);
    chaseTgt.lerp(L, 0.5);
    // approaching the steep head of the valley: start looking down at the school
    const head = Math.min(1, Math.max(0, 1 - (f.y - 14) / 12));
    chaseTgt.lerp(L, head * 0.6); chasePos.y += head * 10;

    if (f.intro > 0) {
      if (this.camMode !== 'intro' || f.run !== this.introRun) {
        this.camMode = 'intro'; this.introRun = f.run;
        this.introFrom.pos.copy(this.camera.position); this.introFrom.tgt.copy(this.camTgt);
      }
      const u = 1 - f.intro / Math.max(0.01, f.introTotal);
      const ease = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
      const pos = this.cA, tgt = this.cB;
      if (f.run === 1) {
        const leadY = f.y;
        if (u < 0.62) {
          // phase A: fly down the river from high above the spring, looking downstream
          const a = ease(u / 0.62), ys = 6 + (leadY - 16 - 6) * a;
          this.pathWorld(s, f.path, ys, pos); pos.y += 48 + (18 - 48) * a;
          this.pathWorld(s, f.path, Math.min(s.ny - 1, ys + 22), tgt);
          const k = ease(a / 0.2);
          pos.lerpVectors(this.introFrom.pos, pos, k); tgt.lerpVectors(this.introFrom.tgt, tgt, k);
        } else {
          // phase B: swing around the leader from upstream-high to the chase seat, turning to face upstream
          const b = ease((u - 0.62) / 0.38);
          this.pathWorld(s, f.path, leadY - 16, this.cC); this.cC.y += 18;
          const o0x = this.cC.x - L.x, o0z = this.cC.z - L.z, o1x = chasePos.x - L.x, o1z = chasePos.z - L.z;
          const th0 = Math.atan2(o0z, o0x), r0 = Math.hypot(o0x, o0z), r1 = Math.hypot(o1x, o1z);
          let dth = Math.atan2(o1z, o1x) - th0;
          while (dth <= 0) dth += Math.PI * 2;                    // swing via the viewer's side (+z) …
          if (Math.sin(th0 + dth / 2) < 0) dth -= Math.PI * 2;    // … whichever way that is
          const th = th0 + dth * b, r = r0 + (r1 - r0) * b;
          pos.set(L.x + Math.cos(th) * r, this.cC.y + (chasePos.y - this.cC.y) * b, L.z + Math.sin(th) * r);
          this.pathWorld(s, f.path, Math.min(s.ny - 1, leadY - 16 + 22), this.cD);
          tgt.lerpVectors(this.cD, chaseTgt, b);
        }
      } else {
        const k = ease(u);
        pos.lerpVectors(this.introFrom.pos, chasePos, k); tgt.lerpVectors(this.introFrom.tgt, chaseTgt, k);
      }
      this.camPos.copy(pos); this.camTgt.copy(tgt);
    } else {
      this.camMode = 'chase';
      const k = 1 - Math.exp(-dt * 3);
      this.camPos.lerp(chasePos, k); this.camTgt.lerp(chaseTgt, k);
    }
    this.liftClear(this.camPos, L, dt);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTgt);
  }

  /** Aerial perspective scaled to the view: haze starts just past what the camera is looking at. */
  private updateAtmosphere() {
    const f = this.scene.fog as THREE.Fog, d = this.camera.position.distanceTo(this.camTgt);
    f.near = Math.max(40, d * 1.15); f.far = Math.max(260, d * 4.2);
  }

  /** Raise `cam` until its line of sight to `look` clears the terrain (canyon walls, ridges) with some margin. */
  /** Camera height at (cam.x, cam.z) whose line of sight to `look` clears the terrain (and water) by a margin. */
  private clearHeight(cam: V3, look: V3): number {
    const tv = this.terrainView!, hAt = (wx: number, wz: number) => Math.max(SEA, tv.heightAt(wz + this.nx / 2, wx + this.ny / 2));
    let need = hAt(cam.x, cam.z) + 3;
    for (let k = 1; k < 10; k++) {
      const t = k / 10, ground = hAt(cam.x + (look.x - cam.x) * t, cam.z + (look.z - cam.z) * t);
      need = Math.max(need, (ground + 4 - look.y * t) / (1 - t));   // + clearance for trees on the way
    }
    return need;
  }

  private liftClear(cam: THREE.Vector3, look: THREE.Vector3, dt: number) {
    const tv = this.terrainView!, hAt = (wx: number, wz: number) => tv.heightAt(wz + this.nx / 2, wx + this.ny / 2);
    let need = hAt(cam.x, cam.z) + 3;
    for (const t of [0.2, 0.4, 0.6, 0.75]) {
      const ground = hAt(cam.x + (look.x - cam.x) * t, cam.z + (look.z - cam.z) * t);
      need = Math.max(need, (ground + 1.5 - look.y * t) / (1 - t));
    }
    const floor = hAt(cam.x, cam.z) + 2;
    if (cam.y < floor) cam.y = floor;                     // never inside the ground
    if (cam.y < need) cam.y = damp(cam.y, need, 10, dt);  // frame-rate-independent ease above ridges
  }

  /** Place drops, extrapolated `ahead` seconds along their velocity (smooth between 30 Hz sim ticks). */
  private updateDrops(s: WatershedSnapshot, ahead: number) {
    const d = this.drops!, { nx, ny, h } = s;
    const n = Math.min(s.n, s.px.length);
    for (let q = 0; q < n; q++) {
      const vx = s.pvx[q], vy = s.pvy[q], vol = s.pvol[q];
      const x = s.px[q] + vx * ahead, y = s.py[q] + vy * ahead;
      const land = this.terrainView!.heightAt(x, y), ground = Math.max(SEA, land), depth = sample(this.water!.depth, nx, ny, x, y);
      // the water surface is the river; drops only appear as whitewater spray where the water is fast or falling
      // (the spring, rapids, falls: the foam field) and are hidden everywhere else
      const spray = land < SEA ? 0 : Math.max(sample(this.water!.foam, nx, ny, x, y) * 1.4, y < 4 ? 1 : 0, Math.min(1, Math.max(0, (Math.hypot(vx, vy) - 7) / 3)));
      if (spray < 0.08) { this.m.makeScale(0, 0, 0); d.setMatrixAt(q, this.m); continue; }
      const r = DROP_SCALE * this.dropK * Math.cbrt(vol) * Math.min(1, spray) * 0.8;
      const sp = Math.hypot(vx, vy);
      const groundAhead = Math.max(SEA, sample(h, nx, ny, x + vx * 0.1, y + vy * 0.1));
      this.dir.set(vy, (groundAhead - ground) * 10, vx);
      if (this.dir.lengthSq() < 1e-6) this.dir.set(1, 0, 0);
      this.dir.normalize();
      this.q.setFromUnitVectors(this.X, this.dir);
      this.v.set(this.wx(y), ground + depth * 0.9 + r * 0.6, this.wz(x));
      this.sc.set(r * (1 + Math.min(1, sp * 0.07)), r * 0.9, r * 0.9);
      this.m.compose(this.v, this.q, this.sc);
      d.setMatrixAt(q, this.m);
      if (this.dropsDirty) {
        this.tmpC.copy(C.drop).lerp(C.mud, Math.min(0.45, (s.psed[q] / Math.max(0.01, vol)) * 2)).lerp(C.foam, 0.35 + Math.min(0.4, Math.max(0, sp - 5) * 0.1));
        d.setColorAt(q, this.tmpC);
      }
    }
    d.count = n;
    d.instanceMatrix.needsUpdate = true;
    if (this.dropsDirty && d.instanceColor) d.instanceColor.needsUpdate = true;
    this.dropsDirty = false;
  }

  private cues(s: WatershedSnapshot) {
    const list: Cue[] = s.cues ?? [];
    if (this.lastCue < 0) {
      // first frame: don't replay history, but greet a fresh ride
      this.lastCue = list.length ? list[list.length - 1].id : 0;
      if (s.t < 8 && !s.menu) this.popup(s.phase === 'evaporate' ? 'evaporate' : 'intro');
      return;
    }
    for (const c of list) {
      if (c.id <= this.lastCue) continue;
      this.lastCue = c.id;
      const d = c.data ?? {};
      switch (c.type) {
        case 'blockStart':
          if (d.firstOfPhase && (d.phase === 'cloud' || d.phase === 'rain')) { this.popup(d.phase as 'cloud' | 'rain'); play('chime', { vol: 0.7 }); }
          else if (d.phase === 'river' && Number(d.index) > 0 && !d.firstOfPhase) { this.hud?.popup(String(d.name), BLOCK_SUB[String(d.style)] ?? '', 3.5); play('chime', { vol: 0.7 }); }
          break;
        case 'springRises': this.popup('intro'); play('splash'); play('chime', { vol: 0.8 }); break;
        case 'cloudlet': play('pickup', { vol: 0.6 }); break;
        case 'menuMove': play('uiMove'); break;
        case 'rideLength': play('uiSelect'); if (!d.skipWarmup) this.popup('evaporate'); break;   // else the rain block's popup greets
        case 'objective': this.hud?.popup(String(d.title), String(d.goal), 5); play('horn', { vol: 0.5 }); break;
        case 'objectiveDone': this.hud?.popup('Done! ✓', JOB_DONE[String(d.kind)] ?? 'Nice work', 3, 'salmon'); play('reward'); break;
        case 'objectiveFailed': this.hud?.popup('Missed it', JOB_MISS[String(d.kind)] ?? 'Next time', 3, 'warn'); play('deny', { vol: 0.5 }); break;
        case 'beavers': this.hud?.popup('Beavers!', 'They are damming the river. Spin to flush the dam away', 4, 'warn'); play('plop'); break;
        case 'damBroken': this.hud?.popup('Dam broken!', 'The river runs free', 2.5, 'salmon'); this.trauma.add(0.68); play('explode', { vol: 0.4 }); play('splash'); break;
        case 'flooding': this.hud?.popup('Millbrook is flooding!', 'Steer the current away, grind a deeper channel', 2.5, 'warn'); play('bell', { vol: 0.6 }); break;
        case 'millTurning': play('chime', { vol: 0.5, minGapS: 3 }); break;
        case 'harvest': play('coin', { vol: 0.4, minGapS: 1 }); break;
        case 'boost': this.trauma.add(0.28); play('surge', { vol: 0.5 }); this.hud?.popup(BOOST_TEXT[String(d.phase)] ?? 'Boost!', '', 1.6); break;
        case 'sunlit': play('chime', { vol: 0.35, minGapS: 2 }); break;
        case 'salmonRun':
          if (s.salmon?.run === 1) this.popup('salmonRun'); else this.hud?.popup(`Salmon run ${s.salmon?.run ?? ''}`, 'A new school sets off from the sea', 3, 'salmon');
          play('splash'); play('reward', { vol: 0.6 }); break;
        case 'salmonGo':
          if (Number(d.run) === 1) this.popup('salmonGo'); else this.hud?.popup('Go!', 'Dodge, and spin to leap the falls', 2, 'salmon');
          play('go', { vol: 0.7 }); break;
        case 'salmonHome': this.hud?.popup(`${d.fish} salmon home!`, 'They made it to the spring', 3, 'salmon'); play('reward'); break;
        case 'salmonStuck': this.popup('salmonStuck'); play('deny', { vol: 0.6 }); break;
        case 'fork': this.hud?.popup('Fork ahead!', 'Steer ◀ or ▶ to choose a branch', 2.5, 'salmon'); play('uiMove'); break;
        case 'salmonLeap': this.trauma.add(0.22); play('whoosh'); play('splash', { vol: 0.6 }); break;
        case 'predatorWarn': play(d.kind === 'bear' ? 'roar' : 'screech', { vol: 0.8 }); break;
        case 'predatorStrike':
          play('splash', { vol: 0.8 });
          if (Number(d.caught) > 0) { this.trauma.add(0.45); play('hurt', { vol: 0.5 }); this.hud?.popup(`${d.kind === 'bear' ? 'Bear' : 'Eagle'} took ${d.caught}!`, 'Dodge to the far side', 2, 'warn'); }
          else play('plop');
          break;
        case 'gorge': this.trauma.add(0.2); play('milestone'); this.hud?.popup(`Gorge ${Number(d.depth) * 4} m deep`, 'Heavy water cuts deep', 2.5); break;
        case 'deltaGrew': play('chime', { vol: 0.6 }); break;
        case 'rideDone': play('unique'); break;
        default: this.levelCue(c.type, d);
      }
    }
  }
  /** Campaign level cues: the goal at the start, beaver gates, the levee, surges and the level result. */
  private levelCue(type: string, d: NonNullable<Cue['data']>) {
    const drops = (n: number) => '💧'.repeat(n) + '○'.repeat(Math.max(0, 3 - n));
    switch (type) {
      case 'levelStart': this.hud?.popup(`Level ${d.n}: ${d.name}`, `${d.goal}. ${d.teaches}`, 6); play('horn', { vol: 0.5 }); break;
      case 'gate': this.hud?.popup('Beaver gate', 'The crew is damming that saddle. Hold the band: they build faster', 3); play('plop'); break;
      case 'gateBuilt': this.hud?.popup('Gate built!', 'The river has to find another way', 2.5, 'salmon'); play('chime'); break;
      case 'levee': this.hud?.popup(`Levee ${d.built}% built`, Number(d.built) >= 100 ? 'Millbrook is walled in' : 'Hold the band: the villagers keep digging', 2.5); play('chime', { vol: 0.6 }); break;
      case 'surgeHeld': this.hud?.popup('Surge held!', `Millbrook stayed dry (${d.held} of 3)`, 3, 'salmon'); play('reward', { vol: 0.7 }); break;
      case 'surgeLost': this.hud?.popup('Millbrook flooded', 'The surge reached the houses', 3, 'warn'); play('deny', { vol: 0.5 }); break;
      case 'levelDone': this.hud?.popup(d.goal ? `Level ${d.n} cleared! ${drops(Number(d.drops))}` : `Level ${d.n} not cleared`, d.goal ? `${d.campaignDrops} drops in the campaign` : 'Try it again from the level picker', 8, d.goal ? 'salmon' : 'warn'); play(d.goal ? 'reward' : 'deny'); break;
    }
  }
  /** Popups and sounds as geological events change state. */
  private eventCue(kind: string, state: string) {
    const T = EVENT_TEXT[kind];
    if (!T) return;
    if (state === 'warning') { this.hud?.popup(T.warn[0], T.warn[1], 4, 'warn'); play(kind === 'meteor' ? 'whoosh' : 'thunder', { vol: 0.7 }); }
    if (state === 'active') { this.hud?.popup(T.hit[0], T.hit[1], 4, 'warn'); play(kind === 'volcano' ? 'bossStart' : kind === 'earthquake' ? 'thunder' : 'explode', { vol: kind === 'meteor' ? 0.9 : 0.6 }); }
  }
  private popup(key: keyof typeof POPUPS) { const [t, sub, sec, tone] = POPUPS[key]; this.hud?.popup(t, sub, sec, tone); }

  private sound(s: WatershedSnapshot) {
    const flow = Math.min(1, s.n / 2200);
    // the river: a low rumble when grinding (heavy water), a bright hiss when spinning (light, fast water)
    const sky = s.phase === 'evaporate' || s.phase === 'cloud' || s.phase === 'rain';
    setAmbient('river', sky ? 0.04 * flow : 0.06 + 0.28 * flow, 260 + 1500 * s.cadNorm, 0.9);
    setAmbient('rain', s.phase === 'rain' ? Math.min(0.3, s.sky.raining * 0.02) : 0, 2600 - 1400 * (1 - s.cadNorm), 0.5);
    setAmbient('wind', s.phase === 'cloud' ? 0.12 : s.phase === 'evaporate' ? 0.05 : 0, 380, 0.4);
    setAmbient('surf', 0.07, 420, 0.5);
  }

  /** Build the world for the first snapshot and warm its shaders a few per frame. */
  async prepare(snapshot: unknown) {
    const s = snapshot as WatershedSnapshot;
    if (!this.renderer || !s || !s.h) return;
    const cancelled = () => !this.renderer?.domElement.isConnected;
    if (!(await sliced(this.ensureWorld(s), { cancelled }))) return;
    await warmScene(this.scene, () => this.renderer?.render(this.scene, this.camera), { cancelled });
  }

  render(snapshot: unknown, _bike: Readonly<BikeState>, _input: Readonly<InputState>) {
    const s = snapshot as WatershedSnapshot; this.snap = s;
    if (!this.renderer || !s || !s.h) return;
    finish(this.ensureWorld(s));
    const tNow = now();
    const dt = this.lastFrame ? Math.min(0.1, (tNow - this.lastFrame) / 1000) : 1 / 60;
    this.lastFrame = tNow;
    if (s.version !== this.lastVersion) {
      this.lastVersion = s.version; this.versionAt = tNow; this.dropsDirty = true;
      this.water!.absorb(s);
      // the land changes slowly: rebuild it ~10×/s; the water surface ~15×/s
      if (this.landTick++ % 3 === 0) this.terrainView!.update(s, this.water!.depth);
      if (this.landTick % 2 === 0) this.water!.update(this.terrainView!.fh);
      this.treeAcc += dt;
      if (this.treeAcc > 0.25) { this.forest!.update(s, this.treeAcc, (x, y) => this.terrainView!.heightAt(x, y)); this.treeAcc = 0; }
    }
    // during the salmon run the river becomes the backdrop: smaller drops so the school stands out
    this.dropK = damp(this.dropK, s.salmon ? (this.camMode === 'overhead' ? 0.55 : 0.38) : 1, 2, dt);
    this.updateDrops(s, Math.min(1 / 20, (tNow - this.versionAt) / 1000));
    const t = s.t, mScale = motionScale(this.profile);
    this.spring.position.set(this.wx(2), sample(s.h, s.nx, s.ny, s.sourceX, 2), this.wz(s.sourceX));
    const ph = (t * (s.boost.active ? 1.6 : 0.8)) % 1;
    this.springRing!.scale.setScalar((1 + (s.boost.active ? 0.65 : 0.25) * ph) * (s.boost.active ? 1.25 : 1));
    (this.springRing!.material as THREE.MeshBasicMaterial).opacity = (s.boost.active ? 0.9 : 0.6) * (1 - ph);
    this.spring.visible = !s.salmon && (s.phase === 'river');
    this.extraSprings.forEach((g, k) => {
      const sp = s.springs[k + 1];
      g.visible = !!sp && this.spring.visible;
      if (sp) g.position.set(this.wx(2), this.terrainView!.heightAt(sp.x, 2), this.wz(sp.x));
    });
    this.clouds!.update(dt);
    this.sea!.update(tNow / 1000);
    this.water!.tick(tNow / 1000);
    this.clock.value = tNow / 1000;
    this.forest!.wind.value = tNow / 1000;
    this.bank!.update(s, this.water!, (x, y) => this.terrainView!.heightAt(x, y), dt, tNow / 1000);
    this.skyLayer!.update(s, dt, tNow / 1000, (x, y) => this.terrainView!.heightAt(x, y));
    this.jobs!.update(s, dt, tNow / 1000, mScale);
    this.fields!.update(s, dt);
    this.geo!.update(s, dt, tNow / 1000, (kind, state) => this.eventCue(kind, state));
    this.salmon!.update(s, s.salmon, dt, tNow / 1000);
    this.current!.update(s, this.water!.depth, (x, y) => this.terrainView!.heightAt(x, y), dt, tNow / 1000);
    this.updateCamera(s, dt, tNow / 1000);
    this.applyFreeCamera(s, dt);
    this.cues(s);
    this.trauma.tick(dt);
    const { shake } = cameraMotionOffsets(tNow / 1000, this.trauma.intensity(1.8), this.geo!.shake, mScale);
    if (shake.x || shake.y || shake.z) this.camera.position.add(this.cA.set(shake.x, shake.y, shake.z));
    // the boundary fence lights up near whatever the rider is steering
    const sky = s.phase === 'evaporate' || s.phase === 'cloud' || s.phase === 'rain';
    const focus = sky ? this.skyLayer!.focus : s.salmon ? (this.salmon!.leaderWorld(this.cD) ?? this.spring.position) : this.spring.position;
    this.outer!.setFocus(focus);
    this.updateAtmosphere();
    this.sound(s);
    this.hud?.setRpmRange(s.rpmLow, s.rpmHigh);
    this.hud?.update(s);
    this.hud?.tick(dt);
    this.renderer.render(this.scene, this.camera);
  }

  resize(w: number, h: number) {
    this.renderer?.setSize(w, h, false);
    this.size = [w, h];
    this.camera.aspect = w / Math.max(1, h);
    this.hud?.setSize(w, h);
    this.frameCamera(); this.applyView();
  }

  setInsets(i: Insets) { this.insetB = i.bottom; this.hud?.setInsets(i); this.frameCamera(); this.applyView(); }

  /** Render edge-to-edge, but shift the view so the valley is centred above the shell HUD. */
  private applyView() {
    const [w, h] = this.size, off = layout(w, h, this.insetB).viewOffsetY;
    if (off > 0) this.camera.setViewOffset(w, Math.max(1, h), 0, off, w, Math.max(1, h)); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  unmount() {
    this.ro?.disconnect();
    this.detachGestures?.();
    stopAmbient();
    this.terrainView?.dispose();
    this.hud?.unmount();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
    if (this.scene.background instanceof THREE.Texture) this.scene.background.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    this.renderer = undefined;
    this.vignette?.remove();
  }
}
