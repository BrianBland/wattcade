import * as THREE from 'three';
import type { BikeState, GameRenderer, InputState, Insets, MusicFx, Profile } from '../../../contracts';
import { play } from '../../../audio/sfx';
import { createTrauma, motionScale } from '../../../core/feel';
import type { CadenzaSnapshot } from '../sim/sim';
import { sampleAt, zoneIndexAt, type Track } from '../sim/track';
import { Blocks, updateBandColors } from './blocks';
import { MixerRig } from './mixerRig';
import { hasRibbons, ShipRibbons } from './ribbons';
import { cameraMotionFx, createChaseCameraScratch, portraitFovBoost, solveChaseCamera } from './camera';
import { advanceDegradation, type Degradation } from './degradation';
import { disposeObjects } from './dispose';
import { makeStage, STAGE_GRADE, STAGE_ORDER, stageFade, stageFor, type Stage, type StageKind } from './stages';
import { Craft, isCraftKind } from './craft';
import { chimeRatio } from './chime';
import { selectedShip, type ShipId } from '../ships';
import { Gauge, gaugeMarks } from './gauge';
import { Hud } from './hud';
import { layout } from './layout';
import { paletteRow, U } from './look';
import { newFrame, Path } from './path';
import { Post } from './post';
import { LeanPost } from './leanPost';
import { advanceScale, initialScale, type ScaleState } from './renderScale';
import { SteeringInterpolation } from './steering';
import { buildTrackMeshes } from './trackMesh';
import { bakeSpectrum, ObsidianTrack } from './obsidian';
import { warmScene } from '../../kit/warmScene';
import { nextFrame } from '../../kit/sliced';
import { cornerLift } from '../../kit/hudCorner';

/**
 * Wipeout HD Zone meets Tron / Blade Runner 2049: a neon ribbon through a smoggy megacity whose towers stretch with
 * the music, tunnels of light rings, hard banked turns, blocks that pulse on the beat and get sucked into the ship
 * (or shatter), acid colour in drops. All shaders share the uniforms in look.ts; this file just drives them.
 */
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
/** The next window starts building (a piece a frame) this far into the current 30 s one. */
const PREBUILD_AFTER_S = 15;
/** A window of the world being built ahead of time. */
interface PendingWorld {
  track: Track; bucket: number; art: boolean; stage: StageKind; fromS: number; toS: number; step: number;
  spec?: ReturnType<typeof bakeSpectrum>; obsidian?: ObsidianTrack; trackMeshes?: THREE.Object3D; blocks?: Blocks; stageObj?: Stage;
}
/** Pieces of a window, built one a frame ahead of time: spectrum, road, pickups, stage. */
const BUILD_STEPS = 4;
/** Half-width (m) of a speed streak at its head; the tail tapers to a fifth of it. */
const STREAK_W = 0.08;

export class CadenzaRenderer implements GameRenderer {
  private renderer?: THREE.WebGLRenderer; private post?: Post;
  /** The lean post chain (snapshot `leanPost`), at an adaptive pixel ratio (`scaleState`, capped by `renderScale`). */
  private lean?: LeanPost; private useLean = false; private scaleState = initialScale(1); private pixelRatio = 1; private leanFlash = 0;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 4 / 3, 0.3, 2000);
  private musicFx?: (fx: MusicFx) => void;
  /** Art pass on (snapshot `art`): the world is rebuilt when it flips. */
  private art = false;
  /** The art pass road (else the shipped ribbon from `buildTrackMeshes`). */
  private obsidian?: ObsidianTrack;
  /** The stage (world around the track): the city unless the art pass picks one per song. */
  private stageKind: StageKind = 'city';
  private hitOnsets: ReadonlyArray<{ t: number; band: number; s: number }> | null = null; private hitT = new Float64Array(0);
  /** Triad's mixer meters, on the current craft (while `s.mixer`). */
  private mixerRig?: MixerRig;
  /** Lancer / Manta waveform ribbons (art pass), on the current craft. */
  private ribbons?: ShipRibbons;
  /** debugStats readout: frames and the worst frame over the current ~1 s window. */
  private debugStats = false; private perfN = 0; private perfS = 0; private perfWorst = 0;
  private hud?: Hud; private ro?: ResizeObserver; private flash?: HTMLDivElement;
  private size: [number, number] = [800, 600]; private insets: Insets | null = null;
  private profile?: Readonly<Profile>;
  private color = '#00f0ff';
  private windowBucket = -1; private pending?: PendingWorld; private track?: Track; private path?: Path; private world = new THREE.Group();
  private blocks?: Blocks; private stage?: Stage; private craft?: Craft; private gauge?: Gauge;
  private craftKind: ShipId = 'triad'; private craftAs?: ShipId;
  /** Launch exit burst (0..1 by rating, decays), and queued fireworks [time, kind]. */
  private launchKick = 0; private fireworks: Array<{ at: number; c: THREE.Color }> = []; private lastRecap = -2; // -2 = not primed (never replay a recap on mount)
  private streaks?: THREE.Mesh; private streakPos = new Float32Array(0); private streakQuad = new Float32Array(0);
  private hue = 200; private hueTarget = 200; private lastZone = -1; private lastCue = -1; private lastT = now(); private lastX = 0; private bank = 0;
  private degradation: Degradation = { belowS: 0, level: 0 }; private lastP = 0;
  private steering = new SteeringInterpolation();
  private trauma = createTrauma(2.2); private hurt = 0; private down = 0; private lastDown = -1; private lastCountdown: number | null = null;
  private motion = 0.6;
  private camPos = new THREE.Vector3(); private camLook = new THREE.Vector3(); private camUp = new THREE.Vector3(0, 1, 0); private camInit = false;
  private camTarget = new THREE.Vector3(); private camLookTarget = new THREE.Vector3(); private camUpTarget = new THREE.Vector3();
  private camScratch = createChaseCameraScratch();
  private fr = newFrame(); private fc = newFrame(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private m = new THREE.Matrix4();
  /** Art pass: a few seconds of every per-window piece (each stage, road with an iris, pickups, gauge), warmed at load
   *  and kept (never drawn) so their materials hold the shader programs. three frees a program when its last material
   *  is disposed, and a new window's hidden pieces (searchlights in a build, an iris, the gauge in a recovery) haven't
   *  claimed theirs yet when the old window retires: without these a stage change, or the first iris or searchlight
   *  after a swap, compiled mid-ride (a visible stall on iPad). */
  private keepers: Array<{ add(s: THREE.Scene): void; remove(s: THREE.Scene): void; dispose(): void }> = [];
  /** Disposes the previous world window once the new one has drawn a frame (see `build`). */
  private retire?: () => void;
  private white = new THREE.Color('#ffffff');
  /** Art pass palette (eased toward the zone's row). */
  private palAcc = new THREE.Color(); private palAcc2 = new THREE.Color(); private palInit = false; private v2 = new THREE.Vector2();
  private leanFlashPeak = 0; private leanFlashColor = new THREE.Color('#ffffff');

  mount(container: HTMLElement, ctx: { profile: Readonly<Profile>; send?: (action: unknown) => void; insets?: Insets; musicFx?: (fx: MusicFx) => void }) {
    this.profile = ctx.profile; this.debugStats = !!ctx.profile.settings?.debugStats;
    this.musicFx = ctx.musicFx;
    this.insets = ctx.insets ?? null;
    this.color = ctx.profile.color;
    // no canvas MSAA: every frame is drawn into render targets first, the canvas only ever gets a full-screen quad
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.pixelRatio = Math.min(2, dpr()); r.setPixelRatio(this.pixelRatio);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
    r.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
    container.appendChild(r.domElement);
    this.renderer = r;
    this.scene.background = new THREE.Color('#05040c');
    this.scene.add(this.world, this.camera);
    const ship = selectedShip(ctx.profile); this.craftKind = ship; // built by the first prepare or render (ensureCraft)
    this.craftAs = isCraftKind(ship) ? ship : undefined;
    this.buildStreaks();
    this.post = new Post(r, this.scene, this.camera);
    this.flash = document.createElement('div');
    this.flash.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:#fff;opacity:0;transition:opacity .25s';
    container.appendChild(this.flash);
    this.hud = new Hud(container); this.hud.setSend(ctx.send);
    this.resize(container.clientWidth || 800, container.clientHeight || 600);
    if (typeof ResizeObserver !== 'undefined') { this.ro = new ResizeObserver(() => this.resize(container.clientWidth || 800, container.clientHeight || 600)); this.ro.observe(container); }
  }

  setInsets(insets: Insets) { this.insets = insets; this.resize(...this.size); }
  resize(w: number, h: number) {
    this.size = [w, h];
    if (!this.renderer) return;
    this.renderer.setSize(w, h, false); this.post?.setSize(w, h);
    if (this.lean) { const b = this.renderer.getDrawingBufferSize(this.v2); this.lean.setSize(b.x, b.y); }
    this.camera.aspect = w / h;
    const L = layout(w, h, this.insets?.bottom ?? 0, (x, bw) => cornerLift(this.insets, h, x, bw));
    this.camera.setViewOffset(w, h, 0, L.viewOffsetY, w, h);
    this.camera.updateProjectionMatrix();
    this.hud?.place(L);
  }
  unmount() {
    this.musicFx?.({ degrade: 0 });
    this.ro?.disconnect(); this.hud?.dispose(); this.flash?.remove(); this.retire?.(); this.retire = undefined;
    this.dropPending(); for (const k of this.keepers) k.dispose(); this.keepers = []; disposeObjects(this.scene); this.scene.clear(); this.obsidian?.dispose(); this.obsidian = undefined;
    this.post?.dispose(); this.lean?.dispose(); this.renderer?.dispose(); this.renderer?.domElement.remove();
  }

  private buildStreaks() {
    const n = 110; this.streakPos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) this.respawnStreak(i, -Math.random() * 140);
    // tapered quads, not 1 px lines (a hairline is half a CSS pixel on a retina screen and reads as a scratch)
    this.streakQuad = new Float32Array(n * 12);
    const col = new Float32Array(n * 12), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      col.set([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0], i * 12); // bright head, fading tail
      const v = i * 4; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.streakQuad, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx);
    this.streaks = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
    this.streaks.frustumCulled = false;
    this.camera.add(this.streaks);
  }
  private respawnStreak(i: number, z: number) {
    const a = Math.random() * Math.PI * 2, r = 9 + Math.random() * 16, x = Math.cos(a) * r, y = Math.sin(a) * r * 0.65;
    this.streakPos.set([x, y, z, x, y, z - 3 - Math.random() * 7], i * 6);
  }

  /** The 30 s window bucket's stretch of the ride: 20 s behind, 90 s past its end. */
  private windowOf(t: Track, bucket: number, art: boolean, stage: StageKind): PendingWorld {
    return { track: t, bucket, art, stage, step: 0, fromS: Math.max(0, bucket * 30 - 20), toS: Math.min(t.durationS, (bucket + 1) * 30 + 90) };
  }
  /** Build one more piece of a window (spectrum, road, pickups, stage); true once all are built. */
  private buildStep(w: PendingWorld): boolean {
    const path = this.path!;
    if (w.step === 0) { if (w.art) w.spec = bakeSpectrum(path, w.fromS, w.toS); }
    else if (w.step === 1) { if (w.art) w.obsidian = new ObsidianTrack(path, w.fromS, w.toS, w.spec); else w.trackMeshes = buildTrackMeshes(path, w.fromS, w.toS); }
    else if (w.step === 2) w.blocks = new Blocks(path, w.fromS, w.toS, w.art);
    else if (w.step === 3) w.stageObj = makeStage(w.stage, path, w.fromS, w.toS, w.art);
    if (w.step < BUILD_STEPS) w.step++;
    return w.step >= BUILD_STEPS;
  }
  private dropPending() {
    const w = this.pending; this.pending = undefined;
    if (!w) return;
    if (w.trackMeshes) disposeObjects(w.trackMeshes);
    if (w.blocks) disposeObjects(w.blocks.group);
    if (w.obsidian) w.obsidian.dispose(); else { w.spec?.tex.dispose(); w.spec?.ons.dispose(); }
    w.stageObj?.dispose();
  }

  private build(t: Track, p: number, art = false) {
    const trackChanged = t !== this.track;
    if (trackChanged) { this.path = new Path(t); this.lastRecap = -2; }
    const bucket = Math.floor(p / 30), w = this.pending;
    // the next window was built ahead, a piece a frame: swap it in (no 30 s hitch); otherwise build it all now
    const ready = !trackChanged && w && w.step >= BUILD_STEPS && w.track === t && w.bucket === bucket && w.art === art && w.stage === this.stageKind;
    if (ready) this.pending = undefined;
    else this.dropPending();
    const nw = ready ? w : this.windowOf(t, bucket, art, this.stageKind);
    while (!this.buildStep(nw)) { /* build every piece now */ }
    this.art = art; this.track = t; this.windowBucket = bucket;
    const prevGauge = this.gauge?.currentFill ?? 0;
    // the new window is built before the old one is disposed: its materials keep the shader programs alive, so the
    // new world reuses them instead of recompiling every shader mid-ride
    const oldWorld = [...this.world.children], oldObsidian = this.obsidian, oldStage = this.stage;
    this.obsidian = nw.obsidian;
    this.world.add(nw.obsidian ? nw.obsidian.group : nw.trackMeshes!);
    this.blocks = nw.blocks!;
    this.gauge = new Gauge(this.path!, trackChanged ? 0 : prevGauge, art);
    this.world.add(this.blocks.group, this.gauge.mesh);
    this.stage = nw.stageObj!;
    this.stage.addTo(this.scene);
    this.world.remove(...oldWorld); oldStage?.removeFrom(this.scene, true);
    this.retire?.(); // a rebuild before the last one drew
    this.retire = () => { disposeObjects(...oldWorld); oldObsidian?.dispose(); oldStage?.dispose(); };
  }

  /** Warm the scene's shaders (bloom chain included) a few per frame, so the page keeps moving while it loads. */
  async prepare(snapshot: unknown) {
    const s = snapshot as CadenzaSnapshot | undefined;
    if (!this.renderer || !this.post) return;
    this.ensureCraft(s?.ship); // the ship and track the first frame shows, a frame each
    await nextFrame();
    if (s?.track) this.syncWorld(s, s.menu ? 0 : Math.max(0, s.p));
    if (s) this.choosePost(s, 0);
    const keep = s?.art && this.path ? this.keepersFor(this.path) : [];
    for (const k of keep) k.add(this.scene);
    this.keepers.push(...keep);
    try {
      await warmScene(this.scene, () => this.draw(), { cancelled: () => !this.renderer?.domElement.isConnected || !this.post });
    } finally { for (const k of keep) k.remove(this.scene); }
  }
  private keepersFor(path: Path): typeof this.keepers {
    const t = path.track, ph = t.phrases.find((x) => x > 1) ?? 0, from = Math.max(0, ph - 4), to = Math.min(t.durationS, from + 8);
    const obj = (o: THREE.Object3D, extra?: () => void) => ({ add: (sc: THREE.Scene) => sc.add(o), remove: (sc: THREE.Scene) => sc.remove(o), dispose: () => { disposeObjects(o); extra?.(); } });
    const road = new ObsidianTrack(path, from, to), blocks = new Blocks(path, from, to, true), gauge = new Gauge(path, 0, true);
    return [
      ...STAGE_ORDER.map((k) => { const st = makeStage(k, path, from, to, true); return { add: (sc: THREE.Scene) => st.addTo(sc), remove: (sc: THREE.Scene) => st.removeFrom(sc, true), dispose: () => st.dispose() }; }),
      obj(road.group, () => road.dispose()), obj(blocks.group), obj(gauge.mesh),
    ];
  }

  /** The post chain this snapshot asks for, and (lean) the adaptive pixel ratio after a frame of `dt` seconds. */
  private choosePost(s: CadenzaSnapshot, dt: number) {
    const r = this.renderer; if (!r) return;
    const lean = !!s.leanPost;
    const msaa = Math.round(s.msaa ?? 0);
    if (lean && this.lean?.msaa !== msaa) { this.lean?.dispose(); this.lean = new LeanPost(r, this.scene, this.camera, msaa); this.resize(...this.size); }
    let pr = Math.min(2, dpr());
    if (lean) {
      const max = Math.min(dpr(), s.renderScale ?? 1.25);
      if (!this.useLean) this.scaleState = initialScale(max);
      this.scaleState = advanceScale(this.scaleState, dt, max);
      pr = this.scaleState.scale;
    }
    this.useLean = lean;
    if (Math.abs(pr - this.pixelRatio) > 1e-3) { this.pixelRatio = pr; r.setPixelRatio(pr); this.resize(...this.size); }
  }
  private lastT0 = 0;
  /** Once a second: mean fps, worst frame, pixel ratio and drawing-buffer size (debugStats only, for on-device checks). */
  private trackPerf(raw: number) {
    if (!(raw > 0 && raw < 1)) return; // first frame and tab-away gaps
    this.perfN++; this.perfS += raw; this.perfWorst = Math.max(this.perfWorst, raw);
    if (this.perfS < 1) return;
    const b = this.renderer!.getDrawingBufferSize(this.v2);
    this.hud?.perf(`${(this.perfN / this.perfS).toFixed(0)} fps · worst ${(this.perfWorst * 1000).toFixed(0)} ms · ×${this.pixelRatio.toFixed(2)}${this.useLean ? ' lean' : ''} · ${b.x}×${b.y}`);
    this.perfN = 0; this.perfS = 0; this.perfWorst = 0;
  }
  private draw() { if (this.useLean) this.lean?.render(); else this.post?.render(); }

  /** The ship model and the stretch of track around `p` for this snapshot. */
  private syncWorld(s: CadenzaSnapshot, p: number) {
    this.ensureCraft(s.ship);
    const stage: StageKind = s.art ? stageFor(s.track, s.track.zones[zoneIndexAt(s.track, p)]?.song ?? 0) : 'city';
    if (s.track !== this.track || Math.floor(p / 30) !== this.windowBucket || !!s.art !== this.art || stage !== this.stageKind) { this.stageKind = stage; this.build(s.track, p, !!s.art); return; }
    // halfway through a window, start building the next one a piece per frame (its stage as the next window opens)
    if (p - this.windowBucket * 30 < PREBUILD_AFTER_S) return;
    const next = this.windowBucket + 1, art = !!s.art;
    const nextStage: StageKind = art ? stageFor(s.track, s.track.zones[zoneIndexAt(s.track, next * 30)]?.song ?? 0) : 'city';
    const w = this.pending;
    if (w && (w.track !== s.track || w.bucket !== next || w.art !== art || w.stage !== nextStage)) this.dropPending();
    if (next * 30 >= s.track.durationS) return;
    this.pending ??= this.windowOf(s.track, next, art, nextStage);
    if (this.pending.step < BUILD_STEPS) this.buildStep(this.pending);
  }

  /** Per-band onset envelopes into `U.uHits`: each band's strongest recent onset, decaying (allocation-free per frame). */
  private updateHits(t: Track, p: number, fx: number) {
    if (t.onsets !== this.hitOnsets) { this.hitOnsets = t.onsets; this.hitT = Float64Array.from(t.onsets, (o) => o.t); }
    let x = 0, y = 0, z = 0;
    for (let i = lastLE(this.hitT, p); i >= 0 && p - t.onsets[i].t < 0.6; i--) {
      const o = t.onsets[i], e = o.s * Math.exp(-(p - o.t) * HIT_DECAY[o.band]);
      if (o.band === 0) x = Math.max(x, e); else if (o.band === 1) y = Math.max(y, e); else z = Math.max(z, e);
    }
    U.uHits.value.set(x, y, z).multiplyScalar(fx);
  }

  /** The ship model (`ship`, else the one chosen at mount), built on first need and swapped when the ship changes. */
  private ensureCraft(ship?: ShipId): Craft {
    if (ship && ship !== this.craftKind) { this.craftKind = ship; this.craftAs = ship; }
    else if (this.craft) return this.craft;
    if (this.craft) {
      this.scene.remove(this.craft.group, this.craft.trailMesh);
      disposeObjects(this.craft.group); disposeObjects(this.craft.trailMesh);
    }
    this.craft = new Craft(this.color, this.craftAs);
    this.scene.add(this.craft.group, this.craft.trailMesh);
    return this.craft;
  }

  render(snapshot: unknown, bike: Readonly<BikeState>, _input: Readonly<InputState>) {
    const s = snapshot as CadenzaSnapshot;
    if (!this.renderer || !this.post || !this.hud) return;
    this.ensureCraft(s.ship);
    if (!this.craft) return;
    const p = s.menu ? 0 : Math.max(0, s.p);
    const seek = Math.abs(p - this.lastP) > 3;
    if (seek) this.camInit = false; // seeks snap the chase camera to the new road
    this.syncWorld(s, p);
    const t = this.track!, path = this.path!;
    const tNow = now(), dt = Math.min(0.1, tNow - this.lastT); this.lastT = tNow;
    this.choosePost(s, dt);
    if (this.debugStats) this.trackPerf(tNow - this.lastT0); this.lastT0 = tNow;
    const shipX = this.steering.sample(s, tNow, seek || !!s.menu);
    const motionTarget = s.effort.phase === 'recover' ? 0.12 : s.effort.phase === 'cruise' ? 0.55 : 1;
    this.motion += (motionTarget - this.motion) * (1 - Math.exp(-dt / 1.2));
    const preFx = cameraMotionFx({
      profile: this.profile, reducedFlash: s.reducedFlash, motion: this.motion,
      traumaIntensity: this.trauma.intensity(), roll: 0, launchKick: this.launchKick,
      drop: s.effort.phase === 'sprint', overdrive: s.overdrive, bass: 0,
    });
    const reduced = preFx.reduced, fx = preFx.fx;
    this.hud.setReducedMotion(reduced);
    U.uMotion.value = fx;

    // cues → sounds and callouts (never replay history on mount)
    if (this.lastCue < 0) this.lastCue = s.cues.length ? s.cues[s.cues.length - 1].id : 0;
    for (const c of s.cues) {
      if (c.id <= this.lastCue) continue;
      this.lastCue = c.id;
      if (c.type === 'effort' && c.data?.phase === 'sprint') { this.flashOnce(0.25 * preFx.flashScale); this.trauma.add(0.45); }
      else if (c.type === 'dropout') play('lampOut');
      else if (c.type === 'reboot') { play('railReady'); this.hud.pop('REBOOTED', tNow); }
      else if (c.type === 'cleanZone') { play('reward', { vol: 0.6 }); this.hud.pop(`+${c.data?.bonus ?? ''}`, tNow); if (s.effort.phase !== 'recover') this.queueFireworks(tNow, 5); }
      else if (c.type === 'launch' && c.data) {
        const k = ({ perfect: 1, great: 0.66, good: 0.33, weak: 0 } as Record<string, number>)[String(c.data.rating)] ?? 0;
        this.launchKick = k; this.trauma.add(0.75 * k); this.craft.absorb(this.white); this.craft.ring(k);
        if (k > 0) this.flashOnce(0.3 * preFx.flashScale * k);
        play(k >= 1 ? 'levelup' : k > 0 ? 'reward' : 'deny', { vol: 0.7 });
        if (k >= 1) this.queueFireworks(tNow, 6);
      }
      else if (c.type === 'chain' && c.data) { const n = Number(c.data.n); this.hud.pop(`CHAIN ${n}`, tNow); this.craft.ring(Math.min(1, n / 100)); play('pickup', { vol: 0.5 }); }
      else if (c.type === 'chainBreak' && c.data) { this.hud.pop(`CHAIN ${c.data.n} BROKEN`, tNow, true); }
      else if (c.type === 'dropHeld') play('milestone', { vol: 0.6 });
      else if (c.type === 'overdrive') play('overdrive', { vol: 0.4 });
      else if (c.type === 'grey') play('hurt', { vol: 0.6 });
      else if (c.type === 'newBest') play('levelup');
      else if (c.type === 'menuMove') play('uiMove');
    }

    // 3-2-1 sprint countdown audio telegraph (ascending tuned chimes, no TTS dependency)
    const cd = s.menu ? null : s.effort.countdown;
    if (cd !== this.lastCountdown) {
      if (cd !== null && cd >= 1 && cd <= 3 && !seek) {
        play('uiMove', { vol: 0.36, pitch: 0.88 + (4 - cd) * 0.14, jitter: 0 });
      }
      this.lastCountdown = cd;
    }

    // music-driven uniforms
    const zone = t.zones[zoneIndexAt(t, p)], drop = s.effort.phase === 'sprint';
    if (s.zone.index !== this.lastZone) { this.lastZone = s.zone.index; this.hueTarget = s.zone.hue; if (s.menu) this.hue = s.zone.hue; }
    const b0 = sampleAt(t.bands[0], t.hz, p), b1 = sampleAt(t.bands[1], t.hz, p), b2 = sampleAt(t.bands[2], t.hz, p);
    if (s.art) {
      // art pass: the zone's curated palette row (no complementary mud), eased in RGB, with only a slight drift
      const row = paletteRow(this.hueTarget), k = s.menu || !this.palInit ? 1 : 1 - Math.exp(-dt / (reduced ? 0.8 : 0.4));
      this.palAcc.lerp(row.acc, k); this.palAcc2.lerp(row.acc2, k); U.uSky.value.lerp(row.sky, k); this.palInit = true;
      const drift = (6 * Math.sin(tNow * 0.35) + 8 * b1) * fx / 360;
      U.uAcc.value.copy(this.palAcc).offsetHSL(drift, 0, 0); U.uAcc2.value.copy(this.palAcc2).offsetHSL(drift, 0, 0);
      U.uFog.value.copy(U.uSky.value).multiplyScalar(drop ? 0.07 : 0.035);
    } else {
      const drift = (18 * Math.sin(tNow * 0.35) + 22 * b1) * fx;
      const dh = ((this.hueTarget - this.hue + 540) % 360) - 180;
      this.hue = (this.hue + dh * (1 - Math.exp(-dt * (reduced ? 2 : 10))) + 360) % 360;
      const h = (((this.hue + drift) % 360) + 360) % 360 / 360;
      U.uAcc.value.setHSL(h, 1, 0.5); U.uAcc2.value.setHSL((h + 0.5) % 1, 1, 0.55);
      U.uFog.value.setHSL(h, 0.65, drop ? 0.03 : 0.013).lerp(U.uWarm.value, 0.04);
      this.palInit = false;
    }
    (this.scene.background as THREE.Color).copy(U.uFog.value);
    const bi = lastLE(t.beats, p), lastBeat = bi >= 0 ? t.beats[bi] : -9;
    const di = lastLE(t.downbeats, p);
    if (di !== this.lastDown && di >= 0 && !s.menu) { this.lastDown = di; this.down = 1; }
    this.down = Math.max(0, this.down - dt * 3);
    const beat = s.menu ? 0 : Math.exp(-(p - lastBeat) * 7);
    U.uBeat.value = beat * fx; U.uDown.value = this.down * fx; U.uBeatAge.value = s.menu ? 9 : p - lastBeat;
    U.uBands.value.set(b0, b1, b2).multiplyScalar(s.menu ? 0.3 : fx);
    U.uTime.value = tNow % 1000;
    const buildProg = s.effort.phase === 'climb' && zone.kind === 'build' ? (p - zone.t0) / Math.max(1, zone.t1 - zone.t0) : 0;
    U.uAcid.value = (drop ? 0.85 : s.overdrive ? 0.6 : buildProg * 0.35) * fx;
    // per-band hit envelopes and section envelopes (the art pass stages read them)
    this.updateHits(t, s.menu ? -9 : p, fx);
    const launching = !!s.launch?.active, since = p - zone.t0;
    const phase = launching ? 'launch' : zone.kind === 'drop' ? 'drop' : zone.kind === 'build' ? 'build' : zone.kind === 'break' ? 'break' : 'other';
    const opening = phase === 'drop' || phase === 'launch';
    U.uDrop.value = (opening ? smooth01(since / 1.2) : phase === 'break' ? 0.15 : phase === 'build' ? 0 : 0.35) * fx;
    U.uBuild.value = phase === 'build' ? Math.min(1, Math.max(0, since / Math.max(1, zone.t1 - zone.t0))) : 0;
    U.uFlash.value = opening ? Math.exp(-since * 1.8) * fx * preFx.flashScale : 0;
    this.stage?.update({ p, phase, since, onsets: t.onsets, stretch: s.cityStretch ?? 1 });
    this.obsidian?.update(p, !!s.roadPulse);

    // craft on the (banked) track
    const dCraft = path.distAt(p);
    U.uCraftM.value = dCraft;
    path.at(dCraft, this.fr);
    const vx = (shipX - this.lastX) / Math.max(dt, 1e-3); this.lastX = shipX;
    this.bank += (THREE.MathUtils.clamp(-vx * 0.035, -0.3, 0.3) - this.bank) * (1 - Math.exp(-8 * dt));
    path.point(dCraft, shipX, 0.9, this.fr, this.v);
    this.craft.group.position.copy(this.v);
    this.m.makeBasis(this.fr.r, this.fr.u, this.s.copy(this.fr.f).negate());
    this.craft.group.quaternion.setFromRotationMatrix(this.m);
    if (s.menu || p < this.lastP) this.degradation = { belowS: 0, level: 0 };
    this.lastP = p;
    this.degradation = advanceDegradation(this.degradation, s.menu ? 0 : s.effort.under, dt);
    const under = this.degradation.level, over = s.menu ? 0 : s.effort.over * this.motion;
    const tier = s.chain >= 100 ? 3 : s.chain >= 50 ? 2 : s.chain >= 25 ? 1 : 0;
    const ms = motionScale(this.profile);
    const rollNow = s.launch?.active ? Math.sin(Math.PI * Math.min(1, s.launch.progress * 1.15)) : 0;
    this.craft.update(dt, tNow, { overdrive: s.overdrive, ghost: !!s.dropout, bank: this.bank, beat: beat * fx, over, under, tier, motionScale: ms, roll: rollNow, rim: s.art ? 1 : 0 }, this.fr.r, this.fr.u);
    // Triad's mixer meters on the nozzles (while the mixer is on)
    if (s.mixer && s.ship === 'triad') {
      if (this.mixerRig?.craft !== this.craft) { this.mixerRig?.remove(); this.mixerRig = new MixerRig(this.craft); }
      updateBandColors(U.uAcc.value, U.uAcc2.value);
      this.mixerRig.update(tNow, s.mixer, U.uBands.value, beat * fx);
    } else if (this.mixerRig) { if (this.mixerRig.craft === this.craft) this.mixerRig.remove(); this.mixerRig = undefined; }
    // Lancer / Manta waveform ribbons (art pass)
    if (s.art && hasRibbons(s.ship)) {
      if (this.ribbons?.craft !== this.craft) this.ribbons = new ShipRibbons(this.craft, s.ship as 'lancer' | 'manta'); // an old craft took its ribbons with it
      this.ribbons.update(dt, fx, rollNow);
    } else if (this.ribbons) { if (this.ribbons.craft === this.craft) this.ribbons.remove(); this.ribbons = undefined; }
    this.musicFx?.({ degrade: under, ...(s.mixer ? { bands: s.mixer.levels } : {}) });

    // blocks
    const speed = s.menu ? 0 : sampleAt(t.speed, t.hz, p);
    this.blocks!.update(s.blockState, this.craft.group.position, dCraft, this.fr.f, speed, dt, tNow, {
      absorb: (c) => {
        this.craft!.absorb(c);
        // the chain climbs the song's own pentatonic scale (zero random pitch jitter, so it stays in tune)
        play('coin', { vol: 0.14, minGapS: 0.05, pitch: chimeRatio(s.chain, s.song?.key), jitter: 0 });
      },
      greyHit: () => { this.craft!.greyHit(); this.trauma.add(0.95); this.hurt = 1; },
    });

    // the power gauge on the track edges (rpm against ergFloorRpm in ERG, where the trainer holds the watts)
    const ef = s.effort;
    const gm = ef.erg ? gaugeMarks(ef.cadence, ef.phase === 'recover' ? 0 : (ef.ergFloorRpm ?? 55), 0) : gaugeMarks(ef.ftp, ef.floorFtp, ef.ceilingFtp);
    this.gauge!.update(dCraft, gm, tNow, dt, s.menu || s.launch?.active ? 0 : 1);
    // fireworks (clean zones, perfect launches): bursts high over the track ahead, on a stagger
    this.fireworks = this.fireworks.filter((f) => {
      if (s.effort.phase === 'recover') return false;
      if (tNow < f.at) return true;
      path.point(dCraft + 70 + Math.random() * 30, (Math.random() - 0.5) * 8, 14 + Math.random() * 10, this.fc, this.v);
      this.blocks!.firework(this.v, f.c); play('explode', { vol: 0.25, minGapS: 0.1, pitch: 1.4 + 0.4 * Math.random() });
      return false;
    });

    // speed streaks (stronger in drops / Overdrive / tunnels, and a burst out of a launch)
    this.launchKick = Math.max(0, this.launchKick - dt * 0.6);
    const sl = this.streaks!, sm = sl.material as THREE.MeshBasicMaterial;
    sm.opacity = Math.min(0.95, (drop ? 0.35 : 0.1) + (s.overdrive ? 0.35 : 0) + this.fr.tunnel * 0.25 + 0.6 * this.launchKick) * (s.menu ? 0 : fx * fx);
    sm.color.copy(U.uAcc2.value).lerp(this.white, 0.3 + 0.4 * this.launchKick);
    for (let i = 0; i < this.streakPos.length / 6; i++) {
      const step = speed * (1.6 + 2.5 * this.launchKick) * dt, z = this.streakPos[i * 6 + 2] + step;
      if (z > 2) this.respawnStreak(i, -130 - Math.random() * 20);
      else { this.streakPos[i * 6 + 2] = z; this.streakPos[i * 6 + 5] += step; }
      // widen across the radial direction (perpendicular to both the streak and the line of sight)
      const x = this.streakPos[i * 6], y = this.streakPos[i * 6 + 1], k = STREAK_W / Math.max(0.01, Math.hypot(x, y));
      const tx = -y * k, ty = x * k, z0 = this.streakPos[i * 6 + 2], z1 = this.streakPos[i * 6 + 5];
      this.streakQuad.set([x - tx, y - ty, z0, x + tx, y + ty, z0, x - tx * 0.2, y - ty * 0.2, z1, x + tx * 0.2, y + ty * 0.2, z1], i * 12);
    }
    (sl.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // chase camera, rolling with the bank. A launch punches in close for the roll, then flings back out wide.
    const roll = s.launch?.active ? Math.sin(Math.PI * Math.min(1, s.launch.progress * 1.15)) : 0;
    solveChaseCamera(path, dCraft, shipX, roll, this.camTarget, this.camLookTarget, this.camUpTarget, this.camScratch);
    if (!this.camInit) { this.camPos.copy(this.camTarget); this.camLook.copy(this.camLookTarget); this.camUp.copy(this.camUpTarget); this.camInit = true; }
    this.camPos.lerp(this.camTarget, 1 - Math.exp(-8 * dt));
    this.camLook.lerp(this.camLookTarget, 1 - Math.exp(-10 * dt));
    this.camUp.lerp(this.camUpTarget, 1 - Math.exp(-5 * dt)).normalize();
    this.trauma.tick(dt); this.hurt = Math.max(0, this.hurt - dt * 2);
    const camFx = cameraMotionFx({
      profile: this.profile, reducedFlash: s.reducedFlash, motion: this.motion,
      traumaIntensity: this.trauma.intensity(), roll, launchKick: this.launchKick,
      drop, overdrive: s.overdrive, bass: b0,
    });
    const sh = camFx.shakeAmp;
    this.camera.position.copy(this.camPos).add(this.s.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh));
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(this.camLook);
    const fovTarget = camFx.fov + portraitFovBoost(this.camera.aspect);
    if (Math.abs(this.camera.fov - fovTarget) > 0.05) { this.camera.fov += (fovTarget - this.camera.fov) * (1 - Math.exp(-dt * (roll > 0 ? 9 : 4))); this.camera.updateProjectionMatrix(); }
    this.stage!.follow(this.camera, this.fr.f, tNow);

    const launchDamp = 1 - 0.35 * roll;
    // art pass: dip through dark where the next song brings a different stage
    let fade = 1;
    if (s.art && !s.menu) {
      const zs = t.zones, zi = zoneIndexAt(t, p), cur = zs[zi]?.song ?? 0, depth = reduced ? 0.5 : 0.85;
      let n = zi; while (n < zs.length && zs[n].song === cur) n++; // first zone of the next song
      let c0 = zi; while (c0 > 0 && zs[c0 - 1].song === cur) c0--;  // first zone of this song
      if (n < zs.length && stageFor(t, zs[n].song) !== this.stageKind) fade = Math.min(fade, stageFade(p, zs[n].t0, depth));
      if (c0 > 0 && stageFor(t, zs[c0 - 1].song) !== this.stageKind) fade = Math.min(fade, stageFade(p, zs[c0].t0, depth));
    }
    this.leanFlash = Math.max(0, this.leanFlash - dt / 0.35);
    (this.useLean ? this.lean! : this.post).set({
      flash: this.leanFlash * this.leanFlashPeak, flashColor: this.leanFlashColor, fade, ...(s.art ? { grade: STAGE_GRADE[this.stageKind] } : {}),
      bloom: (0.26 + 0.22 * this.motion + (drop ? 0.14 : 0) + 0.18 * beat * fx + (s.overdrive ? 0.12 : 0)) * 0.85 * launchDamp,
      aberr: (0.0012 + 0.006 * this.down + 0.004 * beat * (drop ? 1 : 0.4) + 0.01 * this.hurt) * camFx.aberrScale,
      hurt: this.hurt * camFx.flashScale, time: tNow % 100, gray: under * (reduced ? 0.5 : 1),
    });
    if (this.lastRecap === -2) this.lastRecap = s.recaps.length - 1;
    else if (s.recaps.length - 1 > this.lastRecap) { this.lastRecap = s.recaps.length - 1; this.hud.recap(s.recaps[this.lastRecap], tNow); }
    this.hud.update(s, `#${U.uAcc.value.getHexString()}`, tNow, bike.power3s);
    this.draw();
    if (this.retire) { this.retire(); this.retire = undefined; } // the new world has drawn: its programs are live
  }

  private queueFireworks(t: number, n: number) {
    // in the track's palette: accent, its complement, and white-hot
    const palette = [U.uAcc.value, U.uAcc2.value, this.white];
    for (let i = 0; i < n; i++) this.fireworks.push({ at: t + 0.12 + i * 0.28, c: palette[(i + Math.floor(t)) % palette.length].clone() });
  }

  private flashOnce(opacity: number, color = '#ffffff') {
    if (this.useLean) { if (opacity > 0) { this.leanFlash = 1; this.leanFlashPeak = opacity; this.leanFlashColor.set(color); } return; }
    const f = this.flash; if (!f || opacity <= 0) return;
    f.style.transition = 'none'; f.style.background = color; f.style.opacity = String(opacity);
    requestAnimationFrame(() => { f.style.transition = 'opacity .35s'; f.style.opacity = '0'; });
  }
}

const dpr = () => (typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1);
const smooth01 = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };
/** Seconds-ish decay rate of a hit envelope per band (kicks linger, hats snap). */
const HIT_DECAY = [7, 10, 16] as const;
function lastLE(xs: ArrayLike<number>, v: number): number {
  let lo = 0, hi = xs.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (xs[m] <= v) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}
