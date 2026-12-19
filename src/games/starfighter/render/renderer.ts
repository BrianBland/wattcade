import { play } from '../../../audio/sfx';
import { killPitch, rideCues } from './sound';
import * as THREE from 'three';
import type { BikeState, GameRenderer, InputState, Insets, Profile } from '../../../contracts';
import { NO_INSETS } from '../../../contracts';
import { createSpring, isReducedMotion, motionScale } from '../../../core/feel';
import type { SfSnapshot } from '../sim/types';
import { batteryModel, bossModel, disposeModel, isSharedGeometry, heavyModel, shipModel } from './models';
import { FLAGSHIPS, flagshipClock, updateFlagship } from './flagships';
import { BOSS_MAIN_AT } from './blast';
import { hangarLayout, layout } from './layout';
import { createCameraFeel } from './cameraFeel';
import { hitFlash, hitPopScale, hurtKick } from './hitFeel';
import { createSpace } from './space';
import { createCombat } from './combat';
import { createBullets } from './bullets';
import { SquadronPost } from './post';
import { isKitGeometry, kitWork } from './kit';
import { SECTORS } from '../sim/content';
import { SquadronHud, bigPerfect } from './hud';
import { WING_OFFSETS } from '../sim/progression';
import { warmScene } from '../../kit/warmScene';
import { finish, sliced, type Work } from '../../kit/sliced';

type CraftParts = { engines: THREE.Object3D[]; tiers: Array<[number, THREE.Object3D]>; trim3: THREE.Object3D[]; stripe5: THREE.Object3D[] };
export class SfRenderer implements GameRenderer {
  private container?: HTMLElement; private webgl?: THREE.WebGLRenderer; private overlay?: HTMLDivElement;
  private warm: THREE.Object3D[] = [];
  private compiled = false;
  private world: Work = (function* () { /* built in mount */ })();
  private scene = new THREE.Scene(); // Far plane beyond the fog's end (1150), so a lowered camera never sees past the drawn world.
  private camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1600);
  private insets: Insets = NO_INSETS; private w = 800; private h = 600; private observer?: ResizeObserver;
  private profile?: Readonly<Profile>;
  private craft?: THREE.Group; private craftKind = ''; private color = '#5b8cff'; private send?: (a: unknown) => void;
  private enemies = new Map<number, THREE.Group>(); private wings: THREE.Group[] = [];
  private enemyFire?: ReturnType<typeof createBullets>;
  private combat?: ReturnType<typeof createCombat>; private ghosts: THREE.Group[] = [];
  private starfield?: THREE.Points; private shieldColor = new THREE.Color(); private space?: ReturnType<typeof createSpace>;
  private lastFxId = 0;
  private last?: SfSnapshot;
  private cameraBase = new THREE.Vector3(); private showPos = new THREE.Vector3();
  private camFeel = createCameraFeel(); private lastFrameT = -1;
  private groundPool: Array<{ x: number; z: number }> = []; private groundPts: Array<{ x: number; z: number }> = [];
  private lift = 0; private fovAdd = 0; private blizzard = 0; private turnRoll = 0; private post?: SquadronPost;
  private lastScoreAt = -1; private tierSeen = 0; private tierAt = new Map<number, number>(); private liveryKey = '';
  private heavy?: THREE.Group;
  private hurtSpring = createSpring(); private lastShield = -1; private live = new Set<number>();
  private hud!: SquadronHud; private lastGrazeId = 0; private lastEvadeAt = -99; private lastPerfectAt = -1;
  private controls = (event: Event) => {
    const el = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
    if (el?.dataset.action === 'flank' || el?.dataset.action === 'target') this.send?.({ type: 'flank', direction: Number(el.dataset.direction) });
    if (el?.dataset.action === 'nova') this.send?.({ type: 'nova' });
    if (el?.dataset.action === 'launch') this.send?.({ type: 'launch' });
    if (el?.dataset.action === 'craft') this.send?.({ type: 'craft', craft: el.dataset.craft });
  };
  mount(container: HTMLElement, ctx: { profile: Readonly<Profile>; send?: (a: unknown) => void; insets?: Insets; hudControls?: boolean }) {
    this.container = container; this.profile = ctx.profile; this.color = ctx.profile.color; this.send = ctx.send; this.insets = ctx.insets ?? NO_INSETS;
    const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    gl.setPixelRatio(Math.min(1.5, devicePixelRatio || 1)); gl.setClearColor('#050917', 0); gl.info.autoReset = false;
    gl.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    this.webgl = gl; container.appendChild(gl.domElement); this.post = new SquadronPost(gl, this.scene, this.camera);
    const overlay = document.createElement('div'); overlay.dataset.squadronBackdrop = ''; this.overlay = overlay;
    overlay.style.cssText = 'position:absolute;inset:0;color:#eaf5ff;font:14px system-ui;pointer-events:none;background:radial-gradient(ellipse at 70% 35%,#22456044,transparent 50%),radial-gradient(ellipse at 20% 70%,#6b235333,transparent 55%);';
    // Backdrop beneath the transparent Three.js surface, HUD above it.
    container.insertBefore(overlay, gl.domElement);
    this.hud = new SquadronHud(ctx.hudControls, isReducedMotion(ctx.profile)); const hud = this.hud.root; overlay.style.zIndex = '0'; gl.domElement.style.zIndex = '1';
    container.appendChild(hud); hud.style.zIndex = '2'; this.overlay = hud;
    hud.addEventListener('click', this.controls);
    this.scene.add(new THREE.HemisphereLight('#c6e9ff', '#142035', 2.7));
    const key = new THREE.DirectionalLight('#e6f3ff', 3); key.position.set(-25, 40, -30); this.scene.add(key);
    const rim = new THREE.DirectionalLight('#9574ff', 2); rim.position.set(30, 15, 40); this.scene.add(rim);
    this.camera.position.set(0, 110, 100); this.camera.lookAt(0, 0, -6);
    const stars = new Float32Array(240 * 3);
    for (let i = 0; i < 240; i++) { stars[i * 3] = ((i * 71) % 240) - 120; stars[i * 3 + 1] = -8 - (i % 7) * 3; stars[i * 3 + 2] = ((i * 43) % 220) - 110; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(stars, 3));
    this.starfield = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#7898bf', size: 0.4, transparent: true, opacity: 0.7 })); this.starfield.visible = false; this.scene.add(this.starfield);
    this.world = this.buildWorld();
    this.observer = new ResizeObserver(() => this.resize(container.clientWidth, container.clientHeight)); this.observer.observe(container);
    this.resize(container.clientWidth || 800, container.clientHeight || 600);
  }
  /** The world, a piece at a time (see kit/sliced): `prepare` spreads it over frames, `render` finishes it. */
  private *buildWorld(): Work {
    yield* kitWork(); // the scenery's shared geometry, a part per piece
    this.space = createSpace(this.scene); yield;
    this.combat = createCombat(this.scene); yield;
    // Compile every scenery shader now (all biomes), not mid-ride when a biome first appears. A flagship and a battery
    // join briefly so their hull and plasma shaders are ready before the first boss arrives (kept, not disposed, so the
    // programs stay cached).
    this.warm = [bossModel(0)]; yield; // compiled in prepare()
    this.warm.push(batteryModel(0)); yield;
    for (let i=0;i<2;i++) {
      const ghost=shipModel('#26dfff','player'); ghost.traverse(o=>{if(/^(tier|trim|stripe)-/.test(o.name))o.visible=false;});
      ghost.traverse(o=>{if(o instanceof THREE.Mesh) for(const m of Array.isArray(o.material)?o.material:[o.material]) {m.transparent=true;m.opacity=0.14;m.depthWrite=false;} });
      ghost.visible=false;this.ghosts.push(ghost);this.scene.add(ghost); yield;
    }
    this.enemyFire = createBullets(this.scene);
  }
  setInsets(insets: Insets) { this.insets = { ...insets }; this.resize(this.w, this.h); }
  resize(w: number, h: number) {
    this.w = Math.max(1, w); this.h = Math.max(1, h); this.webgl?.setSize(this.w, this.h, false); this.post?.setSize(this.w, this.h);
    const l = layout(this.w, this.h, this.insets), fw = Math.max(1, l.field.w), fh = Math.max(1, l.field.h), aspect = fw / fh;
    this.camera.aspect = aspect;
    const distance = Math.max(145, 130 / Math.max(0.2, aspect));
    this.camera.position.set(0, distance*0.74, distance*0.67); this.camera.lookAt(0, 0, -6); this.cameraBase.copy(this.camera.position);
    // Frame the play area in `field` while the scene itself fills the whole surface (full-bleed backdrop under the HUDs).
    this.camera.setViewOffset(fw, fh, -l.field.x, -l.field.y, this.w, this.h); this.camera.updateProjectionMatrix();
    this.hud?.place(l);
  }
  /** Warm every scenery shader (all biomes, plus a flagship and a battery) before the ride, a few per frame so the
   *  page keeps moving, not mid-ride when one first appears. */
  async prepare() {
    if (!this.webgl || this.compiled) return;
    if (!(await sliced(this.world, { cancelled: () => !this.webgl?.domElement.isConnected }))) return;
    for (const w of this.warm) this.scene.add(w);
    try {
      await warmScene(this.scene, () => { this.webgl!.setViewport(0, 0, this.w, this.h); this.post!.warmDraw(); }, { cancelled: () => !this.webgl?.domElement.isConnected || !this.post });
    } finally { for (const w of this.warm) this.scene.remove(w); }
    this.compiled = true;
  }

  /** Live ground units in scenery space, written into a reused array of pooled points (no per-frame allocation). */
  private groundUnits(s: SfSnapshot): Array<{ x: number; z: number }> {
    const pool = this.groundPool, out = this.groundPts; let n = 0;
    for (const e of s.enemies) if (e.ground && e.hp > 0) { const p = pool[n] ?? (pool[n] = { x: 0, z: 0 }); p.x = e.x; p.z = e.y - 50; out[n++] = p; }
    out.length = n;
    return out;
  }

  render(snapshot: unknown, _bike: Readonly<BikeState>, _input: Readonly<InputState>) {
    const s = snapshot as SfSnapshot;
    finish(this.world);
    const reduced = isReducedMotion(this.profile), mScale = motionScale(this.profile);
    this.hud?.setReducedMotion(reduced);
    if (this.last && s.t > this.last.t && s.t - this.last.t < 0.2) {
      for (const c of rideCues(this.last, s)) play(c.name, c); // drive changes, flagship warning, Nova ready, exposure
      if (s.locks.length > this.last.locks.length) play('uiTick', { vol: 0.5, pitch: 0.7 + s.locks.length * 0.09, minGapS: 0.12 });
      if (s.volleyFlash > this.last.volleyFlash) play('whoosh', { vol: 0.35, minGapS: 0.5 });
      if (s.selectedId !== this.last.selectedId && _input.pressed.size) play('uiMove', { vol: 0.6 });
      if (s.deaths > this.last.deaths) { this.camFeel.impulse(0.9); play('explode', { vol: 0.4, priority: true, minGapS: 1 }); }
      else if (s.shield < this.last.shield - 0.5) { this.camFeel.impulse(0.42); play('hurt', { vol: 0.28, minGapS: 0.25 }); }
    }
    let recentBoom = false, bossBoom = false, novaBlast = false;
    for (const f of s.fx) {
      if (f.id <= this.lastFxId || s.t - f.at >= 0.15) continue;
      if (f.kind === 'boom') { recentBoom = true; if ((f.size ?? 1) >= 2.5) bossBoom = true; }
      if (f.kind === 'nova') novaBlast = true;
    }
    if (bossBoom) { this.camFeel.impulse(0.85); play('bossDie', { vol: 0.45, priority: true, minGapS: 1 }); }
    else if (recentBoom) play('kill', { vol: 0.25, pitch: killPitch(s.combo), minGapS: 0.2 });
    if (novaBlast) { this.camFeel.impulse(0.55); play('emp', { vol: 0.4, priority: true, minGapS: 1 }); }
    for (const f of s.fx) if (f.id > this.lastFxId) this.lastFxId = f.id;
    this.last = { ...s, locks: [...s.locks] };
    let grazes = 0, grazeId = this.lastGrazeId;
    for (const f of s.fx) if (f.kind === 'graze' && f.id > this.lastGrazeId) { grazes++; if (f.id > grazeId) grazeId = f.id; }
    // Evasive roll: a quick rising whoosh the moment the rider steers, so the move is felt even before it is seen.
    if (s.evade > 0 && s.evadeAt !== this.lastEvadeAt) { this.lastEvadeAt = s.evadeAt; play('whoosh', { vol: 0.3, pitch: 1.5, minGapS: 0.15 }); }
    if (grazes) { play('uiTick', { vol: 0.16, pitch: 1.7 + Math.min(0.5, grazes * 0.1), minGapS: 0.09 }); this.lastGrazeId = grazeId; }
    if (s.clear.last?.perfect && s.clear.last.at !== this.lastPerfectAt) { this.lastPerfectAt = s.clear.last.at; if (bigPerfect(s.clear.streak)) play('milestone', { vol: 0.35, minGapS: 1 }); else play('uiTick', { vol: 0.25, pitch: 1.2 }); }
    if (s.scorecard && s.scorecard.at !== this.lastScoreAt) { this.lastScoreAt = s.scorecard.at; play(s.scorecard.grade === 'S' ? 'levelup' : 'reward', { vol: 0.35 }); }
    if (!this.webgl) return;
    this.webgl.info.reset(); // bloom renders in passes; count draw calls per frame
    if (this.craftKind !== s.craft) {
      if (this.craft) { this.scene.remove(this.craft); disposeModel(this.craft); }
      this.craft = shipModel(this.color, s.craft === 'cruiser' ? 'player' : s.craft); this.craftKind = s.craft; this.scene.add(this.craft);
      this.liveryKey = '';
    }
    const craft = this.craft!, hangar = s.phase === 'hangar', level = s.crafts[s.craft].level;
    // Hangar: show the craft large and turning in the free zone (right in landscape, bottom in portrait).
    const tier = hangar ? s.crafts[s.craft].arsenalCap : s.gunLevel, spin = reduced ? 1.2 : performance.now() / 1000;
    const hl = hangar ? hangarLayout(this.w, this.h, this.insets) : null;
    const show = hl ? this.showPos.set(hl.showcaseAnchor[0], hl.showcaseAnchor[1], hl.showcaseAnchor[2]).lerp(this.cameraBase, hl.showcaseLerp) : null;
    const hx = show ? show.x : s.shipX, hz = show ? show.z : s.shipY - 50, hy = show ? show.y : 10;
    // Barrel roll: a full turn over two beats (smootherstep), wingmen following a beat apart (suppressed under reducedMotion).
    const rollAt = (delay: number) => { const r = s.roll; if (!r || hangar || reduced) return 0; const u = (s.t - r.at - delay) / r.dur; if (u <= 0 || u >= 1) return 0; return r.dir * Math.PI * 2 * u * u * u * (u * (u * 6 - 15) + 10); };
    craft.position.set(hx, hy + (hangar ? 0 : s.lift * mScale), hz); craft.rotation.set(hangar ? 0.5 : 0, hangar ? spin * 0.45 : 0, hangar ? 0 : s.bank + this.turnRoll * 4 + rollAt(0));
    // A shield hit squashes the craft for a moment (volume-preserving spring; still under reduced motion).
    const fdt = this.lastFrameT < 0 || s.t < this.lastFrameT ? 1 / 60 : Math.min(0.1, Math.max(0, s.t - this.lastFrameT));
    if (hangar || s.t < this.lastFrameT) this.hurtSpring.reset();
    else if (this.lastShield >= 0 && s.shield < this.lastShield) this.hurtSpring.impulse(hurtKick(this.lastShield - s.shield, mScale));
    this.lastShield = s.shield;
    const craftScale = hl ? hl.showcaseScale : 1.55 + (tier - 1) * 0.055, squash = this.hurtSpring.step(fdt), bulge = this.hurtSpring.xz();
    craft.scale.set(craftScale * bulge, craftScale * squash, craftScale * bulge);
    if (tier > this.tierSeen) { for (let k = this.tierSeen + 1; k <= tier; k++) this.tierAt.set(k, this.tierSeen && !hangar ? s.t : -99); this.tierSeen = tier; }
    if (tier < this.tierSeen) { this.tierSeen = tier; }
    // Animated craft parts are found once per model, not by walking the craft every frame.
    let parts = craft.userData.animParts as CraftParts | undefined;
    if (!parts) {
      const found: CraftParts = { engines: [], tiers: [], trim3: [], stripe5: [] };
      craft.traverse(o => {
        if (o.name === 'engine') found.engines.push(o);
        else if (o.name.startsWith('tier-')) found.tiers.push([Number(o.name.slice(5)), o]);
        else if (o.name === 'trim-3') found.trim3.push(o);
        else if (o.name === 'stripe-5') found.stripe5.push(o);
      });
      parts = craft.userData.animParts = found;
    }
    for (const o of parts.engines) o.scale.z = 1.2 + s.beat * 0.8 + s.quality * 0.6;
    for (const [k, o] of parts.tiers) {
      {
        o.visible = k <= tier;
        // Unfold with a slight overshoot; afterburners breathe with the beat.
        const u = Math.min(1, Math.max(0, (s.t - (this.tierAt.get(k) ?? -99)) / 0.55)), grow = u >= 1 ? 1 : 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2);
        const base = o.userData.scale as THREE.Vector3 | undefined; if (base) o.scale.copy(base).multiplyScalar(Math.max(0.01, grow));
        if (k === 6 && base) o.scale.z = base.z * grow * (1 + s.beat * 0.35);
      }
    }
    for (const o of parts.trim3) o.visible = level >= 3;
    for (const o of parts.stripe5) o.visible = level >= 5;
    const key = `${s.craft}:${level}`;
    if (key !== this.liveryKey) {
      // Craft-level livery: tinted engines at 7, gold trim and accents at 10.
      this.liveryKey = key; const u = craft.userData as { trim: THREE.MeshBasicMaterial; engineGlow: THREE.MeshBasicMaterial; white: THREE.MeshStandardMaterial; plume: THREE.MeshBasicMaterial };
      const rider = new THREE.Color(this.color), gold = new THREE.Color('#ffd34d');
      u.trim.color.copy(level >= 10 ? gold : rider.clone().lerp(new THREE.Color('#ffffff'), 0.45));
      u.engineGlow.color.set(level >= 7 ? rider.clone().lerp(new THREE.Color('#ffffff'), 0.3) : new THREE.Color('#38edff'));
      u.plume.color.copy(level >= 7 ? rider.clone().lerp(new THREE.Color('#ffffff'), 0.5) : new THREE.Color('#7ff4ff'));
      u.white.color.set(level >= 10 ? '#ffe08a' : '#eaf6ff'); u.white.metalness = level >= 10 ? 0.85 : 0.4;
    }
    craft.visible = reduced || s.rejoinLeft <= 0 || Math.sin(s.t * 4) > 0;
    while (this.wings.length < s.wingmen) {
      // Wingmen fly in the rider's colours, without the lead craft's arsenal or livery parts.
      const wing = shipModel(new THREE.Color(this.color).lerp(new THREE.Color('#658dc5'), 0.35).getStyle(), 'player'); wing.scale.setScalar(0.5);
      wing.traverse(o => { if (/^(tier|trim|stripe)-/.test(o.name)) o.visible = false; });
      this.wings.push(wing); this.scene.add(wing);
    }
    const lift = hangar ? 2 : 1;
    this.wings.forEach((wing, i) => { wing.visible = i < s.wingmen; wing.scale.setScalar(hangar ? 1 : 0.5); wing.position.set(hx + WING_OFFSETS[i] * lift, hy + (hangar ? 0 : s.lift * 0.6 * mScale), hz + 3 * lift + (i > 1 ? 4 : 0)); wing.rotation.set(0, craft.rotation.y, hangar ? 0 : s.bank * 0.8 + rollAt((s.roll?.dur ?? 0) / 2 * (i + 1))); });
    if (s.heavy && !this.heavy) { this.heavy = heavyModel(this.color); this.heavy.scale.setScalar(1.1); this.scene.add(this.heavy); }
    if (this.heavy) { this.heavy.visible = s.heavy; this.heavy.position.set(hx, hy - 1, hz + 9 * lift); this.heavy.rotation.set(0, craft.rotation.y, hangar ? 0 : s.bank * 0.6); this.heavy.scale.setScalar(hangar ? 2 : 1.1); }
    // Dodge afterimages are motion streaks: none under reduced motion (the shield ring still flares).
    this.ghosts.forEach((g,i)=>{g.visible=!reduced&&(s.dodge>0.12||s.evade>0);g.position.set(s.shipX-s.bank*(i+1)*9,10,s.shipY-50+(i+1)*2);g.rotation.z=s.bank*0.6;g.scale.copy(this.craft!.scale);});
    // The shield: a shimmering ring of cells round the ship (gold when ace), brighter under cover and with ride quality.
    this.combat?.update(s, this.lift, this.blizzard, hangar ? null : { x: hx, y: hy + 0.4, z: hz, r: 5 + s.beat * 0.6 + s.dodge * 2 + s.evade * 3,
      color: this.shieldColor.set(s.ace ? '#ffd34d' : '#86e7ff'), alpha: (s.coverLeft > 0 ? 0.6 : 0.12 + s.quality * 0.22) * Math.min(1, s.shield / 40) });
    const live = this.live; live.clear();
    flagshipClock.time.value = s.t % 1000; flagshipClock.beat.value = s.beat;
    for (const e of s.enemies) {
      live.add(e.id); let model = this.enemies.get(e.id);
      const parent = e.parentId !== undefined ? s.enemies.find(p => p.id === e.parentId) : undefined;
      if (!model) { model = e.kind === 'boss' ? bossModel(e.bossStyle) : parent ? batteryModel(parent.bossStyle) : shipModel(e.elite ? '#ffd34d' : e.kind === 'armor' ? '#ffbc3d' : e.kind === 'weaver' ? '#ed3cc6' : '#ff704a', e.kind); model.scale.multiplyScalar(e.kind === 'boss' ? 1 : 1.1); this.enemies.set(e.id, model); this.scene.add(model);
        const lights: Array<[THREE.MeshBasicMaterial, THREE.Color]> = []; model.traverse(o => { if (o instanceof THREE.Mesh) for (const mm of Array.isArray(o.material) ? o.material : [o.material]) if (mm instanceof THREE.MeshBasicMaterial && !lights.some(([m]) => m === mm)) lights.push([mm, mm.color.clone()]); }); model.userData.lights = lights; model.userData.baseScale = model.scale.clone();
        // Aiming barrels are found once, not by walking every model every frame.
        const barrels: THREE.Object3D[] = []; model.traverse(o => { if (o.name === 'barrel') barrels.push(o); }); model.userData.barrels = barrels; }
      // Running lights breathe on the beat.
      // A hit pops fighters and ground units: a quick swell and a flare of their lights (flagships keep their own damage show).
      const ud = model.userData as { hp?: number; hitAt?: number; baseScale: THREE.Vector3 }, small = e.kind !== 'boss' && !parent;
      if (ud.hp !== undefined && e.hp < ud.hp) ud.hitAt = s.t;
      ud.hp = e.hp;
      const hitAge = small ? s.t - (ud.hitAt ?? -99) : -1, flare = hitFlash(hitAge, mScale);
      if (small) model.scale.copy(ud.baseScale).multiplyScalar(hitPopScale(hitAge, mScale));
      for (const [m, base] of (model.userData.lights ?? []) as Array<[THREE.MeshBasicMaterial, THREE.Color]>) m.color.copy(base).multiplyScalar(0.7 + s.beat * 0.55 + flare);
      model.position.set(e.x,e.ground?-3.8+this.lift:e.kind==='boss'?13-s.beat*0.25:10+Math.sin(e.age)*1.2-s.beat*0.35,e.y-50);
      model.rotation.z=e.ground?0:e.passing||e.entry&&e.age<e.entry.duration?Math.sin(e.heading??0)*-0.5:Math.sin(e.age*1.4)*0.22;
      if (e.kind === 'boss') { model.rotation.z = flagshipRoll(e); updateFlagship(model, s.t, Math.max(0, Math.min(1, (1 - e.hp / Math.max(1, e.maxHp)) * 1.25 - 0.1))); model.userData.at = [e.x, e.y]; }
      else if (parent) {
        // Batteries sit on their flagship's hardpoints and roll with it.
        const r = flagshipRoll(parent), spec = FLAGSHIPS[parent.bossStyle % FLAGSHIPS.length], my = (e.mountX ?? 0) === 0 ? spec.mount.c : spec.mount.s;
        model.position.y = 13 - s.beat * 0.25 - (e.mountX ?? 0) * Math.sin(r) + my * Math.cos(r); model.rotation.z = r;
      }
      model.rotation.y=e.ground?(e.kind==='tank'?Math.sin(e.age*0.6)*0.15:0):Math.PI;
      const barrels = model.userData.barrels as THREE.Object3D[];
      if (barrels.length) { const aim = Math.atan2(s.shipX - e.x, s.shipY - e.y) - model.rotation.y; for (const b of barrels) b.rotation.y = aim; }
    }
    for (const [id, model] of this.enemies) if (!live.has(id)) {
      // A destroyed flagship lingers as a burning wreck through its chain of detonations, listing and sinking, and is
      // gone when the reactor blows. Anything else is removed at once.
      const wreck = s.fx.find(f => f.kind === 'boom' && (f.size ?? 1) >= 2.5 && s.t - f.at < BOSS_MAIN_AT);
      if (model.userData.flagship !== undefined && wreck && Math.abs(wreck.x - model.position.x) < 1 && !hangar) {
        const u = (s.t - wreck.at) / BOSS_MAIN_AT;
        model.position.y = 13 - 4 * u * u; model.rotation.z = 0.35 * u * u; model.rotation.x = -0.12 * u; updateFlagship(model, s.t, 1); continue;
      }
      this.scene.remove(model); disposeModel(model); this.enemies.delete(id);
    }
    // Player pulse shots are drawn by the combat layer as glowing bolts (render/vfx.ts).
    this.enemyFire!.update(s.bolts, s.beat, s.shipX, s.shipY);
    this.starfield!.position.z = (s.t * 1.5) % 30;
    // The world passes beneath through the ship's route pose; the next biome takes over at its frame line.
    this.space?.update(s.t, s.intensity, SECTORS[(s.sector - 1) % 5].accent, s.beat, s.bar, s.bar > 0.0005 ? -Math.log(s.bar) / 3 : 9,
      { pose: s.world, f0: s.frames.cur, f1: s.frames.next, routeAhead: s.routeAhead },
      this.groundUnits(s), { beatIndex: s.beatIndex, bands: s.bands });
    // Frame-rate-independent camera damping, quadratic impact trauma, and reduced-motion comfort.
    const dt = this.lastFrameT < 0 || s.t < this.lastFrameT ? 1 / 60 : Math.min(0.1, Math.max(0, s.t - this.lastFrameT));
    this.lastFrameT = s.t;
    const cf = this.camFeel.step({
      dt, t: s.t, hangar, turn: s.world.turn, dip: s.drive.dip, fov: s.drive.fov, tilt: s.drive.tilt, bar: s.bar,
      arctic: s.frames.cur.biome === 4, driveLevel: s.drive.level, motionScale: mScale, shakeScale: s.shakeScale ?? 1,
    });
    this.turnRoll = cf.turnRoll; this.lift = cf.lift; this.blizzard = cf.blizzard;
    this.space?.setLift(this.lift); this.space?.setWeather(this.blizzard);
    if (Math.abs(cf.fovAdd - this.fovAdd) > 0.005) { this.fovAdd = cf.fovAdd; this.camera.fov = 48 + this.fovAdd; this.camera.updateProjectionMatrix(); }
    this.camera.position.set(
      this.cameraBase.x + cf.shakeX,
      this.cameraBase.y * (1 - cf.tilt) - cf.barBobY + cf.shakeY,
      this.cameraBase.z * (1 + cf.tilt * 0.35) - cf.barBobZ,
    );
    this.camera.up.set(Math.sin(this.turnRoll), Math.cos(this.turnRoll), 0); this.camera.lookAt(cf.shakeX * 0.35, cf.shakeY * 0.35, -6);
    this.webgl.setViewport(0, 0, this.w, this.h); this.post!.grade(s.section, s.intensity, dt); this.post!.render(this.scene, this.camera, cf.bloomPulse, performance.now());
    this.hud?.update(s, _bike.raw.cadence >= 5);
  }
  /** Dev only: toggles the per-frame building audit and returns the last frame's list. */
  debugAudit(on: boolean) { finish(this.world); return this.space?.auditBuildings(on) ?? null; }
  debugResources() { return { ...this.webgl?.info.memory, programs: this.webgl?.info.programs?.length ?? 0, enemies: this.enemies.size, drawCalls: this.webgl?.info.render.calls??0, ...this.space?.stats() }; }
  unmount() {
    this.observer?.disconnect(); this.overlay?.removeEventListener('click', this.controls);
    const mats = new Set<THREE.Material>(), geos = new Set<THREE.BufferGeometry>();
    this.scene.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { geos.add(o.geometry); for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m); } });
    for (const m of mats) m.dispose();
    // Shared model geometry lives for the module lifetime and supports repeated renderer mounts.
    for (const g of geos) if (!isSharedGeometry(g) && !isKitGeometry(g)) g.dispose();
    this.enemyFire?.dispose();
    for (const w of this.warm) disposeModel(w); this.warm = [];
    this.combat?.dispose(); this.space?.dispose();
    this.post?.dispose(); this.webgl?.dispose(); this.webgl?.domElement.remove(); this.overlay?.remove();
    this.container?.querySelector('[data-squadron-backdrop]')?.remove();
  }
}
/** A capital ship barely rolls: a slow sway, steadier than the fighters'. */
const flagshipRoll = (e: { age: number; entry?: { duration: number }; heading?: number }) => e.entry && e.age < e.entry.duration ? Math.sin(e.heading ?? 0) * -0.12 : Math.sin(e.age * 0.7) * 0.035;
