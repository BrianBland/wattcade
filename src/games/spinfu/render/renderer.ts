// Spin-Fu Three.js + 2D Comic Overlay GameRenderer.
// Uses 9 distinct Katamari diorama locales, cel-shaded grounded 3D models, expanding 3D impact
// shock-rings, world-projected comic hit popups, HUD-safe insets, and complete GPU/audio disposal.
import * as THREE from 'three';
import { NO_INSETS, type BikeState, type GameRenderer, type InputState, type Insets, type Profile } from '../../../contracts';
import type { SpinFuSnapshot, WeaponId } from '../sim/types';
import { climbLoadY, FACTORY_PRESS_X, PAIRING_BY_ID, surgeOrbitRadius } from '../sim/roster';
import { SpinFuAudio } from './audio';
import { loadSpinFuFonts } from './fonts';
import { buildCableCarRig, type CableCarRig } from './cablecar';
import { buildTugRig, type TugRig } from './tugofwar';
import { buildSkyscraperRig, type SkyscraperRig } from './skyscraper';
import { fogRangeForDistance } from '../../kit/threeFx';
import { computeLayout } from './layout';
import { easeFraming, fitCamera, hudViewOffset, stageFraming, type StageFraming } from './camera';
import { buildLocaleStage, type LocaleRig } from './locales';
import {
  buildConveyorRig,
  buildEnemyMesh,
  buildRiderRig,
  buildWeaponRig,
  createFxGeoBank,
  createMatFactory,
  disposeObject,
  getDebrisMaterial,
  getMessMaterial,
  poseRiderRig,
  setRiderExpression,
  updateWeaponRig,
  type ConveyorRig,
  type FxGeoBank,
  type MatFactory,
  type RiderRig,
  type WeaponRig,
} from './models';
import { drawOverlay, type ProjectedImpact } from './overlay';
import { LOCALE_LOOK } from './lookdev';

const FEVER_RIM = new THREE.Color('#ffd836');

/** Keep the camera's content clear of the TV header strip and mode gauge drawn by overlay.ts. */
const HEADER_SAFE_PX = 96;

export class SpinFuRenderer implements GameRenderer {
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private overlayCanvas: HTMLCanvasElement | null = null;
  private overlayCtx: CanvasRenderingContext2D | null = null;

  private mats: MatFactory | null = null;
  private fxGeo: FxGeoBank | null = null;
  private localeStage: LocaleRig | null = null;
  private riderRig: RiderRig | null = null;
  private weaponRig: WeaponRig | null = null;
  private conveyorRig: ConveyorRig | null = null;
  private cableRig: CableCarRig | null = null;
  private tugRig: TugRig | null = null;
  private towerRig: SkyscraperRig | null = null;
  private fogRef: THREE.Fog | null = null;
  private hemi: THREE.HemisphereLight | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private lookLocale = '';
  private readonly rimBase = new THREE.Color();
  private readonly scratchDir = new THREE.Vector3();
  private fogBase = { near: 28, far: 60 };
  private readonly bikePulley = new THREE.Vector3(0.55, 1.38, 1.45);
  private audio: SpinFuAudio | null = null;

  private enemyMeshes = new Map<number, { mesh: THREE.Group; kind: string; blinkers: THREE.Object3D[] }>();
  private debrisMeshes = new Map<number, THREE.Mesh>();
  private messMeshes = new Map<number, THREE.Mesh>();
  private impactRings = new Map<number, THREE.Mesh>();
  private debrisPool: THREE.Mesh[] = [];
  private messPool: THREE.Mesh[] = [];
  private ringPool: THREE.Mesh[] = [];
  private activeEnemyIds = new Set<number>();
  private activeMessIds = new Set<number>();
  private activeDebrisIds = new Set<number>();
  private activeImpactIds = new Set<number>();
  private projVec = new THREE.Vector3();
  private framing: StageFraming | null = null;
  private framingKey = '';
  private lastFrameT = 0;
  private viewKey = '';

  private insets: Insets = NO_INSETS;
  private width = 800;
  private height = 600;
  private profileColor = '#ff4a7e';
  private ro: ResizeObserver | null = null;

  mount(
    container: HTMLElement,
    ctx: { profile: Readonly<Profile>; insets?: Insets },
  ): void {
    this.container = container;
    this.insets = ctx.insets ?? NO_INSETS;
    this.profileColor = ctx.profile.color || '#ff4a7e';
    this.width = Math.max(1, container.clientWidth || window.innerWidth || 800);
    this.height = Math.max(1, container.clientHeight || window.innerHeight || 600);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(this.width, this.height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const hud = document.createElement('canvas');
    hud.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    container.appendChild(hud);
    this.overlayCanvas = hud;
    this.overlayCtx = hud.getContext('2d');
    this.resizeOverlay();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#6ec6ff');
    this.scene = scene;

    // Pose, fov and HUD view offset are set every frame by the fit-to-content framing (camera.ts).
    const camera = new THREE.PerspectiveCamera(42, this.width / this.height, 0.5, 320);
    camera.position.set(0, 12.4, 15.0);
    camera.lookAt(0, 0.65, 0.2);
    this.camera = camera;

    const hemi = new THREE.HemisphereLight(0xfffdf5, 0x5c428a, 1.15);
    scene.add(hemi);
    this.hemi = hemi;
    const key = new THREE.DirectionalLight(0xfffaf0, 1.45);
    key.position.set(9, 19, 11);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 48;
    key.shadow.camera.left = -18;
    key.shadow.camera.right = 18;
    key.shadow.camera.top = 18;
    key.shadow.camera.bottom = -18;
    key.shadow.bias = -0.0005;
    scene.add(key);
    this.keyLight = key;
    const rimLight = new THREE.DirectionalLight(0xffb5e8, 0.45);
    rimLight.position.set(-11, 9, -10);
    scene.add(rimLight);
    this.rimLight = rimLight;

    this.mats = createMatFactory();
    this.fxGeo = createFxGeoBank();
    this.localeStage = buildLocaleStage(this.mats);
    scene.add(this.localeStage.root);

    this.riderRig = buildRiderRig(this.profileColor, this.mats);
    scene.add(this.riderRig.root);

    this.conveyorRig = buildConveyorRig(this.mats);
    scene.add(this.conveyorRig.root);
    this.cableRig = buildCableCarRig(this.mats);
    scene.add(this.cableRig.root);
    this.tugRig = buildTugRig(this.mats);
    scene.add(this.tugRig.root);
    this.towerRig = buildSkyscraperRig(this.mats);
    scene.add(this.towerRig.root);

    this.audio = new SpinFuAudio();

    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => {
        if (!this.container) return;
        this.resize(this.container.clientWidth, this.container.clientHeight);
      });
      this.ro.observe(container);
    }
  }

  async ready(): Promise<void> {
    await loadSpinFuFonts();
  }

  setInsets(insets: Insets): void {
    this.insets = insets;
  }

  resize(w: number, h: number): void {
    if (w <= 0 || h <= 0) return;
    this.width = w;
    this.height = h;
    if (this.renderer && this.camera) {
      this.renderer.setSize(w, h);
      this.applyViewOffset();
    }
    this.resizeOverlay();
  }

  /** Center the projection on the area between the TV header strip and the shell HUD (camera.ts). */
  private applyViewOffset(): void {
    if (!this.camera) return;
    const vo = hudViewOffset(this.width, this.height, this.insets.top + HEADER_SAFE_PX, this.insets.bottom);
    const key = `${vo.fullW}x${vo.fullH}:${vo.offY}:${vo.h}`;
    if (key === this.viewKey) return;
    this.viewKey = key;
    this.camera.fov = vo.fovDeg;
    this.camera.aspect = vo.fullW / vo.fullH;
    this.camera.setViewOffset(vo.fullW, vo.fullH, vo.offX, vo.offY, vo.w, vo.h);
    this.camera.updateProjectionMatrix();
  }

  private resizeOverlay(): void {
    if (!this.overlayCanvas || !this.overlayCtx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.overlayCanvas.width = Math.round(this.width * dpr);
    this.overlayCanvas.height = Math.round(this.height * dpr);
    this.overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  async prepare(snapshot: unknown): Promise<void> {
    if (!this.renderer || !this.scene || !this.camera) return;
    const snap = snapshot as SpinFuSnapshot | undefined;
    if (snap?.weapon?.id) {
      this.ensureWeapon(snap.weapon.id, snap.weapon.headCount, snap.weapon.accent);
    }
    // Pre-warm pooled FX geometries & shader permutations so the very first hit never hitches!
    if (this.mats && this.fxGeo && this.debrisPool.length === 0) {
      const warmMeshes: THREE.Mesh[] = [];
      const warmKinds = ['star', 'dust_puff', 'paper_sheet', 'water_drop', 'juice_drop', 'data_bit', 'melon_half'] as const;
      for (const k of warmKinds) {
        const m = new THREE.Mesh(this.fxGeo.debris(k), getDebrisMaterial(k, '#ffd836', this.mats));
        m.position.set(0, -100, 0);
        this.scene.add(m);
        warmMeshes.push(m);
      }
      const warmRing = new THREE.Mesh(
        this.fxGeo.impactRing,
        new THREE.MeshBasicMaterial({
          color: '#ffd836',
          transparent: true,
          opacity: 0.01,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      warmRing.rotation.x = -Math.PI / 2;
      warmRing.position.set(0, -100, 0);
      this.scene.add(warmRing);

      if (typeof this.renderer.compileAsync === 'function') {
        await this.renderer.compileAsync(this.scene, this.camera);
      }
      for (const m of warmMeshes) {
        m.visible = false;
        this.scene.remove(m);
        this.debrisPool.push(m);
      }
      warmRing.visible = false;
      this.scene.remove(warmRing);
      this.ringPool.push(warmRing);
      return;
    }
    if (typeof this.renderer.compileAsync === 'function') {
      await this.renderer.compileAsync(this.scene, this.camera);
    }
  }

  /**
   * Per-locale stage lighting (lookdev.ts) plus the view-space light directions the toon shader's cel rim
   * band and gloss read. Colours only change on a locale switch; the directions follow the camera.
   */
  private applyLook(locale: SpinFuSnapshot['locale'], fever: boolean, t: number): void {
    if (!this.renderer || !this.camera || !this.mats || !this.hemi || !this.keyLight || !this.rimLight) return;
    const look = LOCALE_LOOK[locale];
    if (this.lookLocale !== locale) {
      this.lookLocale = locale;
      this.hemi.color.set(look.fill.sky);
      this.hemi.groundColor.set(look.fill.ground);
      this.hemi.intensity = look.fill.intensity;
      this.keyLight.color.set(look.sun.color);
      this.keyLight.intensity = look.sun.intensity;
      this.rimLight.color.set(look.rim.color);
      this.rimLight.intensity = look.rim.intensity;
      this.renderer.toneMappingExposure = look.exposure;
      this.rimBase.set(look.rim.color).multiplyScalar(0.32 + look.rim.intensity * 0.42);
    }
    const u = this.mats.look;
    // Fever warms the rim band toward gold and lets it breathe with the beat.
    if (fever) {
      u.rimColor.value.copy(this.rimBase).lerp(FEVER_RIM, 0.55).multiplyScalar(1.15 + Math.sin(t * 10) * 0.2);
    } else {
      u.rimColor.value.copy(this.rimBase);
    }
    const view = this.camera.matrixWorldInverse;
    u.rimDir.value.copy(this.scratchDir.copy(this.rimLight.position).normalize()).transformDirection(view);
    u.keyDir.value.copy(this.scratchDir.copy(this.keyLight.position).normalize()).transformDirection(view);
    u.upDir.value.set(0, 1, 0).transformDirection(view);
  }

  private ensureWeapon(id: WeaponId, headCount: number, accent: string): void {
    if (!this.scene || !this.mats) return;
    if (this.weaponRig && this.weaponRig.weaponId === id) return;
    if (this.weaponRig) {
      this.scene.remove(this.weaponRig.root);
      for (const a of this.weaponRig.arms) {
        (a.trail.material as THREE.Material).dispose();
      }
      disposeObject(this.weaponRig.root, false);
    }
    this.weaponRig = buildWeaponRig(id, headCount, accent, this.mats);
    this.scene.add(this.weaponRig.root);
  }

  render(snapshot: unknown, _bike: Readonly<BikeState>, _input: Readonly<InputState>): void {
    const snap = snapshot as SpinFuSnapshot;
    if (!this.renderer || !this.scene || !this.camera || !this.mats || !this.fxGeo || !this.localeStage || !this.riderRig) return;

    this.audio?.process(snap.audioCues);
    this.audio?.syncBgm(snap.weightClass, snap.phase, snap.weapon.fever, snap.weapon.spinRpm, snap.waveMode, snap.locale);
    this.audio?.syncAmbience(snap.locale, snap.phase, snap.weapon.fever);
    const inConveyor = snap.conveyor.active;

    // 1. Fit-to-content camera: each stage frames the box it needs inside the HUD-safe area (landscape AND
    // portrait), easing as that box grows (tower floors, plate stacks, orbit swarms) — see camera.ts.
    this.applyViewOffset();
    const target = stageFraming(snap);
    const fKey = `${snap.pairingId}:${snap.conveyor.active ? snap.conveyor.mode : 'orbit'}`;
    const frameDt = Math.max(0, Math.min(0.1, snap.t - this.lastFrameT));
    this.lastFrameT = snap.t;
    this.framing = !this.framing || fKey !== this.framingKey ? target : easeFraming(this.framing, target, frameDt);
    this.framingKey = fKey;
    const pose = fitCamera(this.framing, hudViewOffset(this.width, this.height, this.insets.top + HEADER_SAFE_PX, this.insets.bottom).safeAspect);
    const shake = snap.studio.cameraShake;
    const punch = snap.studio.cameraZoomPunch;
    const sx = shake > 0.01 ? Math.sin(snap.t * 63) * shake * 0.45 : 0;
    const sy = shake > 0.01 ? Math.cos(snap.t * 79) * shake * 0.35 : 0;
    const zoomK = 1 - Math.min(0.12, punch * 0.07);
    this.camera.position.set(
      pose.lookX + (pose.x - pose.lookX) * zoomK + sx,
      pose.lookY + (pose.y - pose.lookY) * zoomK + sy,
      pose.lookZ + (pose.z - pose.lookZ) * zoomK,
    );
    this.camera.lookAt(pose.lookX, pose.lookY, pose.lookZ);
    this.camera.updateMatrixWorld();
    // Push linear fog back as the shot pulls out so zoomed-out stages (portrait, skyscraper) never wash out.
    const fog = this.scene.fog;
    if (fog instanceof THREE.Fog) {
      if (fog !== this.fogRef) {
        this.fogRef = fog;
        this.fogBase = { near: fog.near, far: fog.far };
      }
      const fr = fogRangeForDistance(this.fogBase.near, this.fogBase.far, 18, pose.dist * zoomK);
      fog.near = fr.near;
      fog.far = fr.far;
    }

    // 2. Unique Living Reactive Katamari Diorama Locale
    const impactPulse = Math.min(1, snap.studio.cameraShake * 1.45 + (snap.studio.impactFrameS > 0 ? 0.9 : 0));
    this.localeStage.update({
      locale: snap.locale,
      isLinear: inConveyor,
      turntableAngle: snap.studio.turntableAngle,
      propPop: snap.studio.propPop,
      t: snap.t,
      fever: snap.weapon.fever,
      lastSpurt: snap.studio.lastSpurt,
      impactPulse,
      midRushActive: snap.midRush.active || snap.midRush.telegraph,
      bonked: snap.rider.bonkedS > 0.05,
      scene: this.scene,
    });
    this.applyLook(snap.locale, snap.weapon.fever, snap.t);
    this.localeStage.sky.update(this.camera, snap.t);

    // 3. Center Stylized Cartoon Cyclist & 1:1 Spinning Geared Bike Hub
    // In linear battle-bike modes (conveyor/chomp/winch), the cyclist rides DIRECTLY ON THE CONVEYOR / PIER
    // facing LEFT (-X) with the front-wheel saw/shredder/grater/alligator/winch replacing their front wheel!
    // Right as curtains open, the cyclist + bike + weapon drop cleanly from above into center stage!
    const isWaterDock = inConveyor && (snap.conveyor.mode === 'chomp' || snap.conveyor.mode === 'winch');
    const riderDropY = snap.rider.dropY;
    const riderVisible = snap.weapon.visible && riderDropY < 12.5;
    this.riderRig.root.visible = riderVisible;
    this.riderRig.waiterProps.visible = inConveyor && snap.conveyor.mode === 'balance';
    const inCable = inConveyor && snap.pairingId === 'sky_cablecar';
    this.cableRig?.update({
      active: inCable,
      t: snap.t,
      dt: frameDt,
      angle: snap.rider.crankRevs * Math.PI * 2,
      speed: snap.conveyor.loadingStalled ? 0 : snap.conveyor.beltSpeed * 1.15,
      pct: snap.conveyor.loadingPct,
      stalled: snap.conveyor.loadingStalled,
    });
    const inTug = inConveyor && snap.conveyor.mode === 'tug';
    this.tugRig?.update({
      active: inTug,
      t: snap.t,
      pos: snap.conveyor.tugPos ?? 0,
      heave: snap.conveyor.tugHeave ?? 0,
      splash: snap.conveyor.tugSplash ?? null,
      resetS: snap.conveyor.tugResetS ?? 0,
      riderForce: snap.conveyor.tugRiderForce ?? 0,
      rivalForce: snap.conveyor.tugRivalForce ?? 0,
      rivalAngle: snap.conveyor.rivalAngle ?? 0,
      tension: snap.conveyor.winchTension,
      foe: snap.conveyor.tugFoe ?? 0,
    });
    const inClimb = inConveyor && snap.conveyor.mode === 'climb';
    this.bikePulley.set(0.55, 1.38 + riderDropY, 1.45);
    this.towerRig?.update({
      active: inClimb,
      t: snap.t,
      angle: snap.weapon.angle,
      loadY: climbLoadY(snap.conveyor.cuts, snap.conveyor.climbHeight ?? 0),
      slipping: Boolean(snap.conveyor.climbSlipping),
      tension: snap.conveyor.winchTension,
      bikePulley: this.bikePulley,
    });
    this.riderRig.root.rotation.z = 0;
    if (inCable && this.cableRig) {
      // Bike bolted inside the gondola, facing uphill (-X); the whole bike stays intact.
      const a = this.cableRig.riderAnchor;
      this.riderRig.root.position.set(a.x, a.y + riderDropY, a.z);
      this.riderRig.root.rotation.z = this.cableRig.riderTilt;
      this.riderRig.body.rotation.y = -Math.PI / 2;
      this.riderRig.frontWheel.visible = true;
      this.riderRig.wheelHub.visible = false;
    } else if (inTug && this.tugRig) {
      // Rider pulls left (facing -X) with the rope hitched behind the saddle; leans into the pull.
      const a = this.tugRig.riderAnchor;
      this.riderRig.root.position.set(a.x, a.y + riderDropY, a.z);
      this.riderRig.root.rotation.z = this.tugRig.riderTilt;
      this.riderRig.body.rotation.y = -Math.PI / 2;
      this.riderRig.frontWheel.visible = true;
      this.riderRig.wheelHub.visible = false;
    } else if (inConveyor) {
      if (snap.conveyor.mode === 'factory') {
        this.riderRig.root.position.set(FACTORY_PRESS_X - 2.3, 0.14 + riderDropY, 1.45);
        this.riderRig.body.rotation.y = Math.PI / 2;
        this.riderRig.frontWheel.visible = true;
        this.riderRig.wheelHub.visible = false;
      } else if (snap.conveyor.mode === 'launcher') {
        this.riderRig.root.position.set(-4.2, 0.14 + riderDropY, 1.45);
        this.riderRig.body.rotation.y = Math.PI / 2;
        this.riderRig.frontWheel.visible = true;
        this.riderRig.wheelHub.visible = false;
      } else if (snap.conveyor.mode === 'balance') {
        this.riderRig.root.position.set(0, 1.45 + riderDropY, 1.45);
        this.riderRig.body.rotation.y = Math.PI / 2;
        this.riderRig.frontWheel.visible = true;
        this.riderRig.wheelHub.visible = false;
      } else {
        this.riderRig.root.position.set(2.74, (isWaterDock ? 0.22 : 0.14) + riderDropY, 1.45);
        this.riderRig.body.rotation.y = -Math.PI / 2;
        this.riderRig.frontWheel.visible = false;
        this.riderRig.wheelHub.visible = false;
      }
    } else {
      this.riderRig.root.position.set(0, riderDropY, 0);
      this.riderRig.body.rotation.y = 0;
      this.riderRig.frontWheel.visible = true;
      this.riderRig.wheelHub.visible = true;
    }
    const crankAngle = snap.rider.crankRevs * Math.PI * 2;
    // Volume-preserving cartoon squash-and-stretch (sx * sy * sz ≈ 1):
    // combines mid-air drop stretch, underdamped landing bounce, bonk accordion, rhythmic pedal pump, and happy-hop stretch!
    // In linear battle-bike modes (alligator, saw, winch, loading), keep the cyclist+bike firmly planted on the dock/conveyor!
    const volXZ = (sy: number): number => 1 / Math.sqrt(Math.max(0.28, sy));
    const grounded = riderDropY <= 0.1;
    const pumpAmp = grounded
      ? inConveyor
        ? Math.min(0.018, (snap.weapon.spinRpm / 110) * 0.016)
        : snap.weapon.fever
          ? 0.065
          : Math.min(0.05, (snap.weapon.spinRpm / 110) * 0.048)
      : 0;
    const pedalPump = 1 + Math.sin(crankAngle * 2) * pumpAmp;
    const happyPhase = !inConveyor && snap.rider.happyS > 0 ? Math.abs(Math.sin(snap.t * 14)) : 0;
    const happyStretch =
      !inConveyor && snap.rider.happyS > 0
        ? happyPhase < 0.18
          ? 0.86 + (happyPhase / 0.18) * 0.14
          : 1 + Math.sin(Math.min(1, (happyPhase - 0.18) / 0.82) * Math.PI) * 0.18
        : 1;
    const riderSy = Math.max(0.46, Math.min(1.44, snap.rider.landSquash * pedalPump * happyStretch));
    const riderXZ = volXZ(riderSy);
    this.riderRig.body.scale.set(riderXZ, riderSy, riderXZ);

    // Subtle rubbery wheel-hub squash on landing impact!
    const hubSy = 1 + (snap.rider.landSquash - 1) * 0.42;
    const hubXZ = volXZ(hubSy);
    this.riderRig.wheelHub.scale.set(hubXZ, hubSy, hubXZ);

    // Sync 3D comedy visor splatter clutter (paper, sawdust, cheese, water, kelp)!
    const activeSplatter = snap.rider.faceSplatterS > 0 ? snap.rider.faceSplatterKind : 'none';
    for (const [k, grp] of Object.entries(this.riderRig.faceSplatter)) {
      grp.visible = k === activeSplatter;
      if (grp.visible) {
        grp.rotation.z = Math.sin(snap.t * 18) * 0.05;
      }
    }

    this.riderRig.wheelHub.rotation.y = -snap.weapon.angle;
    this.riderRig.crankSet.rotation.x = crankAngle;
    this.riderRig.frontWheel.rotation.x = crankAngle * 2.2;
    this.riderRig.rearWheel.rotation.x = crankAngle * 2.2;

    // Pedalling pose: two-bone IK keeps the shoes on the pedals; the face follows how the ride is going.
    const effort = snap.weapon.fever ? 1 : snap.studio.lastSpurt ? 0.7 : Math.min(0.6, snap.weapon.spinRpm / 180);
    poseRiderRig(this.riderRig, crankAngle, snap.t, effort);
    setRiderExpression(
      this.riderRig,
      snap.rider.bonkedS > 0
        ? 'dizzy'
        : snap.rider.happyS > 0
          ? 'cheer'
          : snap.weapon.fever || snap.studio.lastSpurt
            ? 'effort'
            : 'grin',
    );
    if (snap.rider.bonkedS > 0) this.riderRig.head.rotation.z = Math.sin(snap.t * 11) * 0.16;

    // Animated hero scarf billows faster with RPM, and whips UPWARD in follow-through during mid-air curtain drops!
    const scarfSpeed = 6 + Math.min(24, snap.weapon.spinRpm * 0.18);
    if (riderDropY > 0.25) {
      this.riderRig.scarfA.rotation.x = 0.78 + Math.sin(snap.t * 22) * 0.14;
      this.riderRig.scarfB.rotation.x = 1.05 + Math.cos(snap.t * 22) * 0.18;
      this.riderRig.scarfB.rotation.y = Math.sin(snap.t * 18) * 0.22;
    } else {
      this.riderRig.scarfA.rotation.x = -0.22 + Math.sin(snap.t * scarfSpeed) * 0.14;
      this.riderRig.scarfB.rotation.x = -0.1 + Math.sin(snap.t * scarfSpeed - 0.9) * 0.24;
      this.riderRig.scarfB.rotation.y = Math.cos(snap.t * scarfSpeed * 0.7) * 0.18;
    }

    // Diegetic exertion aura ring around the bike!
    const auraMat = this.riderRig.auraRing.material as THREE.MeshBasicMaterial;
    const ex = snap.rider.exertionState;
    this.riderRig.auraRing.visible = !inCable;
    if (ex === 'fever') {
      auraMat.color.set('#ffd836');
      auraMat.opacity = 0.65 + Math.sin(snap.t * 14) * 0.2;
      this.riderRig.auraRing.scale.setScalar(1.06 + Math.sin(snap.t * 14) * 0.08);
    } else if (ex === 'sweet') {
      auraMat.color.set('#2de2a6');
      auraMat.opacity = 0.44 + Math.sin(snap.t * 6) * 0.08;
      this.riderRig.auraRing.scale.setScalar(1.0);
    } else {
      auraMat.color.set('#5c7cff');
      auraMat.opacity = 0.2;
      this.riderRig.auraRing.scale.setScalar(0.94);
    }

    // Diegetic golden outer surge ring — shows the rider the exact outer orbit to whip their weapon into!
    const goldenOrbit =
      !inConveyor && riderVisible
        ? snap.enemies.find((e) => e.state === 'approach' && e.isGolden && e.orbitLife > 0)
        : undefined;
    if (goldenOrbit) {
      const pairing = PAIRING_BY_ID[snap.pairingId];
      const surgeR = pairing ? surgeOrbitRadius(pairing.weapon) : Math.hypot(goldenOrbit.x, goldenOrbit.z);
      const surgeMat = this.riderRig.surgeRing.material as THREE.MeshBasicMaterial;
      const inSurgeReach = snap.weapon.reach + snap.weapon.headRadius * 1.05 >= surgeR - goldenOrbit.r * 0.72;
      const exitFade = Math.min(1, goldenOrbit.orbitLife / 1.1);
      this.riderRig.surgeRing.visible = true;
      this.riderRig.surgeRing.scale.setScalar(surgeR);
      surgeMat.color.set(inSurgeReach ? '#fff699' : '#ffd836');
      surgeMat.opacity = (inSurgeReach ? 0.82 : 0.54 + Math.sin(snap.t * 8) * 0.14) * exitFade;
    } else {
      this.riderRig.surgeRing.visible = false;
    }

    if (snap.rider.bonkedS > 0) {
      this.riderRig.body.rotation.z = Math.sin(snap.t * 28) * (inConveyor ? 0.1 : 0.22);
      this.riderRig.stars.visible = true;
      this.riderRig.stars.rotation.y = snap.t * 6;
    } else {
      this.riderRig.body.rotation.z = Math.sin(crankAngle) * (inConveyor ? 0.022 : 0.07);
      this.riderRig.stars.visible = false;
    }
    const bounce = inConveyor ? 0 : happyPhase * 0.24;
    this.riderRig.body.position.y = 0.56 + bounce;

    if (snap.rider.shockwaveT > 0) {
      const u = 1 - snap.rider.shockwaveT / 0.65;
      this.riderRig.shockRing.visible = true;
      const sc = 1 + u * 5.2;
      this.riderRig.shockRing.scale.set(sc, sc, 1);
      (this.riderRig.shockRing.material as THREE.MeshToonMaterial).opacity = Math.max(0, 1 - u);
    } else {
      this.riderRig.shockRing.visible = false;
    }

    // 4. Orbit Weapon Rig OR Front-Wheel Battle-Bike Contraption (Conveyor / Gator Chomp / Harbor Winch / Loading Break)!
    if (inConveyor) {
      if (this.weaponRig) this.weaponRig.root.visible = false;
      if (this.conveyorRig && (inCable || inTug)) {
        this.conveyorRig.update({ active: false, visible: false, mode: 'loading', beltOffset: 0, angle: 0, dropY: 0, fever: false });
      } else if (this.conveyorRig) {
        this.conveyorRig.setWeapon(snap.weapon.id, snap.conveyor.mode);
        const catchItem =
          snap.conveyor.mode === 'winch'
            ? snap.enemies.find((e) => e.state === 'approach') ?? null
            : null;
        this.conveyorRig.update({
          active: true,
          visible: snap.weapon.visible,
          mode: snap.conveyor.mode,
          beltOffset: snap.conveyor.beltOffset,
          angle: snap.weapon.angle,
          dropY: riderDropY,
          landSquash: snap.rider.landSquash,
          fever: snap.weapon.fever,
          jamPct: snap.conveyor.jamPct,
          jawOpen: snap.conveyor.jawOpen,
          jawChatter: snap.conveyor.jawChatter,
          frenzy: snap.conveyor.frenzy,
          winchTension: snap.conveyor.winchTension,
          catchPos: catchItem ? { x: catchItem.x, y: catchItem.y } : null,
          loadingPct: snap.conveyor.loadingPct,
          loadingStalled: snap.conveyor.loadingStalled,
          rivalAngle: snap.conveyor.rivalAngle,
          rivalBonkedS: snap.conveyor.rivalBonkedS,
          rivalGuard: snap.conveyor.rivalGuard,
          laneWar: snap.pairingId === 'duck_lanewar',
          factoryCharge: snap.conveyor.factoryCharge,
          balanceTilt: snap.conveyor.balanceTilt,
          balanceStack: snap.conveyor.balanceStack,
          launchCharge: snap.conveyor.launchCharge,
          launchFlight: snap.conveyor.launchFlight,
          launchShotIndex: snap.conveyor.launchShotIndex,
          laundryPhase: snap.conveyor.laundryPhase,
          t: snap.t,
        });
      }
    } else {
      if (this.conveyorRig) {
        this.conveyorRig.update({
          active: false,
          visible: false,
          mode: 'conveyor',
          beltOffset: 0,
          angle: 0,
          dropY: 0,
          landSquash: 1,
          fever: false,
        });
      }
      this.ensureWeapon(snap.weapon.id, snap.weapon.headCount, snap.weapon.accent);
      if (this.weaponRig) {
        this.weaponRig.root.visible = riderVisible;
        const w = snap.weapon;
        this.weaponRig.root.rotation.y = -(w.angle - w.recoil);
        // Weapon drops attached right to the bike hub (riderDropY) — never floats separately at the top of the screen!
        this.weaponRig.root.position.y = 0.72 + riderDropY;
        updateWeaponRig(this.weaponRig, w.reach, w.spinRpm, w.fever, snap.t, w.accent, w.recoil, w.weightClass);
      }
    }

    // 5. Sync Enemies (with cel outlines, golden surge halos, move personalities, & Disney squash-stretch!)
    const activeEnemyIds = this.activeEnemyIds;
    activeEnemyIds.clear();
    for (const e of snap.enemies) {
      activeEnemyIds.add(e.id);
      let entry = this.enemyMeshes.get(e.id);
      if (!entry) {
        const mesh = buildEnemyMesh(e.kind, e.variant, this.mats, e.isGolden, e.side);
        this.scene.add(mesh);
        const blinkers: THREE.Object3D[] = [];
        mesh.traverse((o) => {
          if (o.name === 'blink') blinkers.push(o);
        });
        entry = { mesh, kind: e.kind, blinkers };
        this.enemyMeshes.set(e.id, entry);
      }
      // Idle blinks on a per-enemy rhythm; a hit squeezes the eyes shut.
      if (entry.blinkers.length > 0) {
        const blinkPhase = (snap.t + e.id * 1.37) % (3.2 + (e.id % 5) * 0.35);
        const eyeOpen = e.hitFlash > 0.2 ? 0.15 : blinkPhase < 0.13 ? 0.12 + (Math.abs(blinkPhase - 0.065) / 0.065) * 0.5 : 1;
        for (const b of entry.blinkers) b.scale.y = eyeOpen;
      }
      const m = entry.mesh;
      const body = m.getObjectByName('body') ?? m;
      const shadow = m.getObjectByName('shadow');
      const halo = m.getObjectByName('goldHalo');

      const hop =
        inConveyor
          ? (e.hitFlash > 0.1 ? Math.sin(e.wobble) * 0.08 : 0)
          : e.moveStyle === 'hop' || e.moveStyle === 'swoop' || e.moveStyle === 'stomp' || e.isGolden
            ? 0 // vertical motion already computed in sim!
            : e.state === 'approach'
              ? Math.abs(Math.sin(e.wobble)) * (e.isBoss ? 0.35 : 0.22)
              : 0;
      m.position.set(e.x, 0, e.z);
      body.position.y = e.y + hop;
      const rollZ =
        !inConveyor && e.state === 'approach'
          ? e.moveStyle === 'swoop'
            ? Math.sin(e.wobble * 0.65) * 0.42
            : e.moveStyle === 'waddle'
              ? Math.sin(e.wobble) * 0.28
              : Math.sin(e.wobble) * 0.14
          : e.kind === 'paperwork' && e.state === 'approach'
            ? Math.sin(snap.t * 7 + e.id) * 0.075
            : 0;
      const piranhaWag =
        e.kind === 'piranhas' && e.state === 'approach' ? Math.sin(e.wobble * 1.4) * 0.2 : 0;
      const clockRattle =
        e.kind === 'clocks' && e.state === 'approach'
          ? Math.sin(snap.t * (snap.midRush.active ? 54 : 26) + e.id) * (snap.midRush.active ? 0.22 : 0.08)
          : 0;
      body.rotation.set(e.rotX, e.rotY + piranhaWag, rollZ + clockRattle);

      if (halo) {
        halo.position.y = e.y + hop;
        halo.rotation.y = snap.t * 4.5;
      }

      // Authentic volume-preserving cartoon squash & stretch per movement style, jump/drop velocity, & cutter compression!
      let animSx = 1;
      let animSy = 1;
      let animSz = 1;
      if (e.state === 'knocked') {
        // Flying through the air -> vertical velocity stretch; ground-bounce pancake comes from e.squash!
        const airStretch = 1 + Math.min(0.32, Math.abs(e.vy) * 0.032);
        animSy = airStretch;
        const inv = volXZ(animSy);
        animSx = inv;
        animSz = inv;
      } else if (e.state === 'cling') {
        // Squishy panicked wiggle while clinging to the bike!
        animSy = 0.88 + Math.abs(Math.sin(e.wobble)) * 0.24;
        const inv = volXZ(animSy);
        animSx = inv;
        animSz = inv;
      } else if (inConveyor) {
        if (e.kind === 'piranhas') {
          // Leaping piranhas stretch aerodynamically along their forward (+Z local) dive arc!
          const leapAmt = Math.max(0, Math.min(1, (e.y - 0.65) / 1.1));
          animSz = 1 + leapAmt * 0.3;
          const inv = volXZ(animSz);
          animSx = inv;
          animSy = inv;
        } else if (e.kind === 'sea_catch') {
          // Giant harbor catches stretch elastically along the taut rope under winch tension!
          const pull = 1 + snap.conveyor.winchTension * 0.18;
          animSx = pull;
          animSy = volXZ(pull);
          animSz = animSy;
        } else {
          // Conveyor tunnel pop-in bounce + paperwork teeter + active cutter squish!
          const entryPop = e.x < -9.2 ? 1 + Math.max(0, (-9.2 - e.x) * 0.12) : 1;
          const chewSquish = e.hitFlash > 0.05 ? 1 + e.hitFlash * 0.24 : 1;
          const teeter = e.kind === 'paperwork' ? 0.96 + Math.sin(snap.t * 9 + e.id) * 0.06 : 1;
          animSy = entryPop * chewSquish * teeter;
          animSz = e.hitFlash > 0.05 ? Math.max(0.76, 1 - e.hitFlash * 0.26) : volXZ(animSy);
          animSx = volXZ(animSy);
        }
      } else if (e.isBoss) {
        animSy = 1 + Math.sin(e.wobble * 0.9) * 0.08;
        const inv = volXZ(animSy);
        animSx = inv;
        animSz = inv;
      } else {
        switch (e.moveStyle) {
          case 'hop': {
            // Classic bouncing-ball anticipation: squash wide on contact, stretch tall on launch & dive!
            const hp = Math.abs(Math.sin(e.wobble));
            animSy =
              hp < 0.2
                ? 0.72 + (hp / 0.2) * 0.28
                : hp < 0.82
                  ? 1 + Math.sin(((hp - 0.2) / 0.62) * Math.PI) * 0.26
                  : 1.03;
            const inv = volXZ(animSy);
            animSx = inv;
            animSz = inv;
            break;
          }
          case 'stomp': {
            // Heavyfoot lumbering stomp: wide squash on foot plant, tall heave on lift!
            const st = Math.sin(e.wobble);
            animSy = st <= -0.15 ? 0.8 : 1 + Math.max(0, st) * 0.15;
            const inv = volXZ(animSy);
            animSx = inv;
            animSz = inv;
            break;
          }
          case 'waddle': {
            animSy = 0.87 + Math.abs(Math.sin(e.wobble)) * 0.24;
            const inv = volXZ(animSy);
            animSx = inv;
            animSz = inv;
            break;
          }
          case 'swoop': {
            // Paper airplanes flex & elongate forward during fast swoop banks!
            animSz = 1.05 + Math.abs(Math.cos(e.wobble * 0.65)) * 0.18;
            const inv = volXZ(animSz);
            animSx = inv;
            animSy = inv;
            break;
          }
          default: {
            // Crisp bouncy cartoon march stride!
            const mp = Math.abs(Math.sin(e.wobble));
            animSy = mp < 0.18 ? 0.84 + (mp / 0.18) * 0.16 : 1 + (mp - 0.18) * 0.18;
            const inv = volXZ(animSy);
            animSx = inv;
            animSz = inv;
            break;
          }
        }
      }

      const finalSy = Math.max(0.14, e.squash * animSy);
      const hitXZ = e.squash < 0.99 ? volXZ(e.squash) : 1;
      body.scale.set(e.scale * animSx * hitXZ, e.scale * finalSy, e.scale * animSz * hitXZ);

      if (shadow) {
        const heightFactor = 1 / (1 + Math.max(0, e.y + hop) * 0.42);
        const squashSpread = 0.72 + Math.min(0.42, (animSx * hitXZ - 1) * 0.65);
        const shadowScale = Math.max(0.18, heightFactor * (0.28 + squashSpread)) * e.scale;
        shadow.scale.setScalar(shadowScale);
        shadow.visible = Math.hypot(e.x, e.z) < 11.4;
      }

      if (e.isBoss) {
        const a3 = body.getObjectByName('armor3');
        const a2 = body.getObjectByName('armor2');
        if (a3) a3.visible = e.armorStage >= 3;
        if (a2) a2.visible = e.armorStage >= 2;
      }

      if (e.kind === 'paperwork' && e.state === 'approach') {
        const topSheet = body.getObjectByName('topSheet');
        if (topSheet) {
          const flutter = Math.sin(snap.t * 11 + e.id * 1.9);
          topSheet.position.y = 1.44 + Math.max(0, flutter) * 0.22;
          topSheet.rotation.x = -Math.PI / 2 + flutter * 0.24;
          topSheet.rotation.z = Math.cos(snap.t * 8 + e.id) * 0.26;
        }
      }

      if (e.kind === 'butts') {
        const stride = e.state === 'approach' ? Math.sin(e.wobble * 1.35) * 0.52 : 0;
        const legL = body.getObjectByName('legL');
        const legR = body.getObjectByName('legR');
        const armL = body.getObjectByName('armL');
        const armR = body.getObjectByName('armR');
        if (legL) legL.rotation.x = stride;
        if (legR) legR.rotation.x = -stride;
        if (armL) armL.rotation.x = -stride * 0.85;
        if (armR) armR.rotation.x = stride * 0.85;
        const cl = body.getObjectByName('cheekL') as THREE.Mesh | undefined;
        const cr = body.getObjectByName('cheekR') as THREE.Mesh | undefined;
        if (cl && cr && e.state === 'approach') {
          cl.position.y = 0.72 + Math.max(0, stride) * 0.08;
          cr.position.y = 0.72 + Math.max(0, -stride) * 0.08;
        }
        if (e.blush > 0) {
          const blushMat = this.mats.toon('#ff3864', { emissive: '#ff1a4b', emissiveIntensity: 0.25 });
          if (cl) cl.material = blushMat;
          if (cr) cr.material = blushMat;
        }
      }

      if (e.kind === 'boots' && e.scrubbed) {
        const mud = body.getObjectByName('mudRing');
        if (mud) mud.visible = false;
        const bootBody = body.getObjectByName('bootBody') as THREE.Mesh | undefined;
        const bootToe = body.getObjectByName('bootToe') as THREE.Mesh | undefined;
        const cleanMat = this.mats.toon('#4de6ff', { emissive: '#9ef6ff', emissiveIntensity: 0.25 });
        if (bootBody) bootBody.material = cleanMat;
        if (bootToe) bootToe.material = cleanMat;
      }
    }
    for (const [id, entry] of this.enemyMeshes) {
      if (!activeEnemyIds.has(id)) {
        this.scene.remove(entry.mesh);
        disposeObject(entry.mesh, false);
        this.enemyMeshes.delete(id);
      }
    }

    // 5b. Sync Temporary Katamari Floor Mess (zero-allocation pooled meshes + shared FxGeoBank!)
    const activeMessIds = this.activeMessIds;
    activeMessIds.clear();
    for (const ms of snap.mess) {
      activeMessIds.add(ms.id);
      if (!this.messMeshes.has(ms.id)) {
        const geo = this.fxGeo.mess(ms.kind);
        const mat = getMessMaterial(ms.kind, ms.color, this.mats);
        let m = this.messPool.pop();
        if (m) {
          m.geometry = geo;
          m.material = mat;
          m.visible = true;
        } else {
          m = new THREE.Mesh(geo, mat);
          m.receiveShadow = true;
        }
        m.position.set(ms.x, ms.kind === 'sawdust' || ms.kind === 'cheese' ? ms.r * 0.14 : 0.03, ms.z);
        m.rotation.set(0, ms.rot, 0);
        m.scale.set(ms.r, ms.kind === 'sawdust' || ms.kind === 'cheese' ? ms.r : 1, ms.r);
        this.scene.add(m);
        this.messMeshes.set(ms.id, m);
      }
    }
    for (const [id, mesh] of this.messMeshes) {
      if (!activeMessIds.has(id)) {
        this.scene.remove(mesh);
        mesh.visible = false;
        this.messPool.push(mesh);
        this.messMeshes.delete(id);
      }
    }

    // 6. Sync Debris (zero-allocation pooled meshes + shared FxGeoBank!)
    const activeDebrisIds = this.activeDebrisIds;
    activeDebrisIds.clear();
    for (const d of snap.debris) {
      activeDebrisIds.add(d.id);
      let mesh = this.debrisMeshes.get(d.id);
      if (!mesh) {
        const geo = this.fxGeo.debris(d.kind);
        const mat = getDebrisMaterial(d.kind, d.color, this.mats);
        mesh = this.debrisPool.pop();
        if (mesh) {
          mesh.geometry = geo;
          mesh.material = mat;
          mesh.visible = true;
        } else {
          mesh = new THREE.Mesh(geo, mat);
        }
        this.scene.add(mesh);
        this.debrisMeshes.set(d.id, mesh);
      }
      mesh.position.set(d.x, d.y, d.z);
      mesh.rotation.set(d.rot, d.rot * 0.7, d.rot * 1.1);
      const fade = Math.max(0.01, 1 - d.life / d.maxLife);
      mesh.scale.setScalar((d.size / 0.24) * fade);
    }
    for (const [id, mesh] of this.debrisMeshes) {
      if (!activeDebrisIds.has(id)) {
        this.scene.remove(mesh);
        mesh.visible = false;
        this.debrisPool.push(mesh);
        this.debrisMeshes.delete(id);
      }
    }

    // 7. Expanding 3D Impact Shock-Rings (pooled + shared RingGeometry) + Project Weapon-Matched Hit FX to 2D!
    const activeImpactIds = this.activeImpactIds;
    activeImpactIds.clear();
    const projectedImpacts: ProjectedImpact[] = [];
    for (const im of snap.impacts) {
      activeImpactIds.add(im.id);
      const u = Math.min(1, im.life / Math.max(0.01, im.maxLife));
      let ring = this.impactRings.get(im.id);
      if (!ring) {
        ring = this.ringPool.pop();
        if (ring) {
          const rmat = ring.material as THREE.MeshBasicMaterial;
          rmat.color.set(im.color);
          rmat.opacity = 0.75;
          ring.visible = true;
        } else {
          ring = new THREE.Mesh(
            this.fxGeo.impactRing,
            new THREE.MeshBasicMaterial({
              color: im.color,
              transparent: true,
              opacity: 0.75,
              side: THREE.DoubleSide,
              depthWrite: false,
            }),
          );
          ring.rotation.x = -Math.PI / 2;
        }
        this.scene.add(ring);
        this.impactRings.set(im.id, ring);
      }
      ring.position.set(im.x, 0.14 + u * 0.35, im.z);
      ring.scale.setScalar(0.35 + u * im.ringRadius);
      (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - u) * 0.72);

      this.projVec.set(im.x, im.y + 0.45, im.z).project(this.camera);
      if (this.projVec.z < 1) {
        projectedImpacts.push({
          x: (this.projVec.x * 0.5 + 0.5) * this.width,
          y: (-this.projVec.y * 0.5 + 0.5) * this.height,
          style: im.style,
          word: im.word,
          color: im.color,
          accent: im.accent,
          size: im.size,
          seed: im.seed,
          u,
        });
      }
    }
    for (const [id, ring] of this.impactRings) {
      if (!activeImpactIds.has(id)) {
        this.scene.remove(ring);
        ring.visible = false;
        this.ringPool.push(ring);
        this.impactRings.delete(id);
      }
    }

    // 8. Render 3D scene + Tailored Comic Overlay
    this.renderer.render(this.scene, this.camera);
    if (this.overlayCtx) {
      drawOverlay(this.overlayCtx, this.width, this.height, computeLayout(this.width, this.height, this.insets), snap, projectedImpacts);
    }
  }

  unmount(): void {
    this.ro?.disconnect();
    this.ro = null;

    this.audio?.dispose();
    this.audio = null;

    if (this.scene) {
      for (const entry of this.enemyMeshes.values()) {
        this.scene.remove(entry.mesh);
        disposeObject(entry.mesh, false);
      }
      this.enemyMeshes.clear();

      for (const mesh of this.messMeshes.values()) {
        this.scene.remove(mesh);
      }
      this.messMeshes.clear();
      this.messPool.length = 0;

      for (const mesh of this.debrisMeshes.values()) {
        this.scene.remove(mesh);
      }
      this.debrisMeshes.clear();
      this.debrisPool.length = 0;

      for (const ring of this.impactRings.values()) {
        this.scene.remove(ring);
        (ring.material as THREE.Material).dispose();
      }
      this.impactRings.clear();
      for (const ring of this.ringPool) {
        (ring.material as THREE.Material).dispose();
      }
      this.ringPool.length = 0;

      if (this.weaponRig) {
        this.scene.remove(this.weaponRig.root);
        for (const a of this.weaponRig.arms) {
          (a.trail.material as THREE.Material).dispose();
        }
        disposeObject(this.weaponRig.root, false);
        this.weaponRig = null;
      }
      if (this.towerRig) {
        this.scene.remove(this.towerRig.root);
        this.towerRig.dispose();
        this.towerRig = null;
      }
      if (this.cableRig) {
        this.scene.remove(this.cableRig.root);
        this.cableRig.dispose();
        this.cableRig = null;
      }
      if (this.tugRig) {
        this.scene.remove(this.tugRig.root);
        this.tugRig.dispose();
        this.tugRig = null;
      }
      if (this.conveyorRig) {
        this.scene.remove(this.conveyorRig.root);
        this.conveyorRig.dispose();
        this.conveyorRig = null;
      }
      if (this.riderRig) {
        this.scene.remove(this.riderRig.root);
        (this.riderRig.auraRing.material as THREE.Material).dispose();
        (this.riderRig.surgeRing.material as THREE.Material).dispose();
        disposeObject(this.riderRig.root, false);
        this.riderRig = null;
      }
      if (this.localeStage) {
        this.scene.remove(this.localeStage.root);
        this.localeStage.dispose();
        this.localeStage = null;
      }
    }

    this.fxGeo?.dispose();
    this.fxGeo = null;

    this.mats?.disposeAll();
    this.mats = null;

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }
    if (this.overlayCanvas) {
      this.overlayCanvas.remove();
      this.overlayCanvas = null;
      this.overlayCtx = null;
    }

    this.scene = null;
    this.camera = null;
    this.container = null;
    this.hemi = null;
    this.keyLight = null;
    this.rimLight = null;
    this.lookLocale = '';
  }
}
