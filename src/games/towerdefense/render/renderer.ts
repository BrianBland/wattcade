// The WebGL battlefield, with a canvas for projected markers and DOM ride controls.
import { isReducedMotion } from '../../../core/feel';
import type { BikeState, CoachCue, GameRenderer, InputState, Insets, Profile } from '../../../contracts';
import { WEAPON_BUTTON, WEAPON_MATCH_CUE } from '../sim/coach';
import { WEAPONS } from '../sim/defs';
import { play, stopAmbient, type SfxName } from '../../../audio/sfx';
import { TOWERS, LEVEL_RANGE } from '../sim/defs';
import { LEVEL_0, levelGeometry, type TdGeometry, type TdLevel } from '../sim/level';
import { BOSS_NAME, BOSS_TRICK } from '../sim/boss';
import type { EnemyView, TdSnapshot } from '../sim/types';
import { bossCard, layout, layoutStillFits, type TdLayout } from './layout';
import { COL, LIGHT, WEAPON_COLOR, glowAt, TOWER_ICON_COLOR } from './sprites';
import { TD } from './theme';
import { TdHud, type Hit } from './panels';
import { drawConstruction } from './construction';
import { DynamoSound } from './dynamoSound';
import { shimmerBands, stepBlend } from './overdrive';
import { HitFeedback, type Callout, type HitEvent } from './hitFeedback';
import { ALARM_EVERY_S, FALL_S, HEAD_DELAY_S, damageState, pipFlash } from './structureFx';
import { prefetchLevel } from './levelPool';
import { BAKED_LEVELS, specKey } from '../sim/baked';
import { knownLevel } from '../sim/levelCache';
import { battlefieldKey, LevelArt } from './levelArt';
import type { World3D } from '../render3d/world';
import { SfxBus } from './sfxBus';
import { Coach } from './coach';
import { FrameStats, reportLine } from './frameStats';
import { COMFORT_SCALE, shakeComfort } from '../render3d/shake';

const TAU = Math.PI * 2;
// cue -> sound, with a rate limit (s) and volume
const CUES: Record<string, { s: SfxName; gap?: number; vol?: number; pitch?: number }> = {
  shoot: { s: 'shoot', gap: 0.07, vol: 0.45 }, zap: { s: 'teslaCrack', gap: 0.08, vol: 0.7 }, fireball: { s: 'mortarThump', gap: 0.12, vol: 0.8 }, flameTower: { s: 'shoot', gap: 0.5, vol: 0.12, pitch: 0.5 }, mortar: { s: 'mortarThump', gap: 0.15, vol: 0.55, pitch: 0.8 },
  explode: { s: 'explode', gap: 0.12, vol: 0.55 }, lens: { s: 'prismBeam', gap: 0.1 }, rail: { s: 'railShot' }, railReady: { s: 'railReady' },
  swap: { s: 'swap' }, kill: { s: 'chitinCrunchBig', gap: 0.05, vol: 0.9 }, bossStart: { s: 'bossStart' }, bossDie: { s: 'bossDie' },
  build: { s: 'rivetBuild' }, upgrade: { s: 'boltOn' }, deny: { s: 'deny' }, coin: { s: 'coin' }, repair: { s: 'potion' }, buy: { s: 'buy' },
  select: { s: 'uiMove' }, uiOpen: { s: 'uiSelect' }, uiClose: { s: 'uiBack' }, waveStart: { s: 'hiveHorn' }, waveClear: { s: 'waveClearTd' },
  baseHit: { s: 'hurt', gap: 0.15, vol: 0.5 }, baseHitHeavy: { s: 'hurt', gap: 0.15, vol: 1, pitch: 0.8 }, baseFell: { s: 'lampOut' },
  surge: { s: 'surge' }, emp: { s: 'emp' }, overdrive: { s: 'overdrive' }, spin: { s: 'chime' }, overclock: { s: 'overdrive', pitch: 1.5 }, alarm: { s: 'alarm' }, go: { s: 'go' }, gameOver: { s: 'gameOver' },
};

interface Particle { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string; kind: 'spark' | 'ember' | 'smoke' | 'ring' | 'text' | 'shard' | 'streak'; text?: string; grow?: number; rot?: number; spin?: number; key?: string }
export class TdRenderer implements GameRenderer {
  private canvas!: HTMLCanvasElement;
  private mounted = false;
  /** The next Quick Ride and Endless maps last handed to the background pool. */
  private prefetched = '';
  private g!: CanvasRenderingContext2D;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private W = 800; private H = 600; private dpr = 1;
  private L!: TdLayout;
  private stack: HTMLDivElement | null = null;
  private art = new LevelArt();
  private readySent = false;
  private heldDim = false;
  /** Insets the current layout was made for, and (after the build menu closes) when to stop waiting for the HUD to return. */
  private laidInsets = ''; private menuHold = false; private holdUntil = 0; private insetsDirty = false;
  private send?: (a: unknown) => void;
  private hits: Hit[] = [];
  private hud!: TdHud;
  private dynamo = new DynamoSound();
  private particles: Particle[] = [];
  private lastCue = -1; private lastFx = 0;
  private shake = 0; private flash: { color: string; a: number; vignette?: boolean } = { color: '#fff', a: 0 }; private lastT = -1; private wall = 0;
  private hitStopUntil = 0;
  /** the first frame of a hit-stop is drawn (hot, in 3D: an impact frame); the rest hold it */
  private heldFrame = false;
  /** one-shots go through a bus: priority within a frame, pitch variety */
  private sfx = new SfxBus(play);
  /** teaching prompts (render/coach.ts) */
  private tips = new Coach();
  /** frame times over the ride (render/frameStats.ts); its one-line report shows on the results with debug stats on */
  private frames = new FrameStats(); private frameAt = -1; private riding = false; private perfLine = ''; private debugStats = false;
  /** the rider's shake comfort (render3d/shake.ts) */
  private comfort = 1;
  /** the tier last drawn and when the rider last shifted (performance.now ms) */
  private tierSeen = 0; private shiftAt = -1e9;
  /** 0..1 smoothed Overdrive (sprinting) for cable heat, flame, muzzle and edge shimmer */
  private odBlend = 0;
  private hitFx = new HitFeedback();
  /** per pad: the tower's last seen level and when (sim time, so pauses freeze it) its build/upgrade drop started; landing dust fired? */
  private drops = new Map<number, { kind: string; level: number; from: number; at: number; built: boolean; landed: number }>();
  private alarmAt = -99; private ventAt = 0;
  /** base-damage sparks and steam: drawn after the outpost, which would otherwise cover them */
  private baseFx: Particle[] = [];
  /** boss arrival name card start (wall clock) and wave; Exposed window bookkeeping for the first-hit slow-down */
  private intro: { at: number; wave: number; color: 'blue' | 'red' | 'purple' } = { at: -99, wave: 0, color: 'purple' };
  private exposedWindow = { open: false, since: 0, slowed: false };
  private snap: TdSnapshot | null = null;
  /** The level being drawn (from the snapshot; level 0 until the first frame). */
  private geo: TdGeometry = levelGeometry(LEVEL_0);
  private onPointer = (e: PointerEvent) => this.tap(e);
  private heldPointers = new Map<number, { epoch: number; kind: 'rail' | 'boost' }>();
  private onUp = (e: PointerEvent) => { this.releaseHold(e.pointerId, false); this.touchUp(e); };
  private onCancel = (e: PointerEvent) => { this.releaseHold(e.pointerId, true); this.touches.delete(e.pointerId); };
  /** 3D: fingers on the battlefield (a tap picks a pad when it lifts; a drag, pinch or twist moves the camera) */
  private touches = new Map<number, { x: number; y: number; x0: number; y0: number; moved: boolean }>();
  private lastTap = { t: -1, x: 0, y: 0 };
  private recenter: HTMLButtonElement | null = null;
  private onBlur = () => {
    for (const id of [...this.heldPointers.keys()]) this.releaseHold(id, true);
    this.send?.({ type: 'railCancel' }); this.send?.({ type: 'boostCancel' });
  };
  private onVisibility = () => { if (document.hidden) this.onBlur(); };
  private onMove = (e: PointerEvent) => {
    const f = this.touches.get(e.pointerId);
    if (f && this.world) {
      const q = this.local(e), prev = { x: f.x, y: f.y };
      if (!f.moved && Math.hypot(q.x - f.x0, q.y - f.y0) < 10 && this.touches.size === 1) return;
      for (const o of this.touches.values()) o.moved = true;
      const other = [...this.touches.entries()].find(([id]) => id !== e.pointerId)?.[1];
      f.x = q.x; f.y = q.y;
      if (other) this.world.gesture([prev, { x: other.x, y: other.y }], [q, { x: other.x, y: other.y }]);
      else this.world.gesture([prev], [q]);
      return;
    }
    if (!this.heldPointers.has(e.pointerId)) return;
    const r = this.canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) * this.W / r.width, py = (e.clientY - r.top) * this.H / r.height;
    const b = this.heldPointers.get(e.pointerId)!.kind === 'boost' ? this.L.dock.workshop : this.L.dock.actions[2];
    if (px < b.x || px > b.x + b.w || py < b.y || py > b.y + b.h) this.releaseHold(e.pointerId, true);
  };

  private hudControls = false;
  private profile?: Readonly<Profile>;
  private world!: World3D;
  private worldLoad?: Promise<void>;
  private worldBuilt: TdLevel | null = null;
  private worldKey = '';
  private worldProgress = 0;
  private worldToken = 0;
  private build: Promise<void> = Promise.resolve();
  private loadFailed = false;
  mount(container: HTMLElement, ctx: { profile: Readonly<Profile>; send?: (a: unknown) => void; insets?: Insets; hudControls?: boolean }) {
    this.mounted = true;
    this.profile = ctx.profile;
    this.hudControls = !!ctx.hudControls;
    this.insets = ctx.insets ?? { top: 0, right: 0, bottom: 0, left: 0 };
    this.debugStats = !!ctx.profile.settings?.debugStats;
    this.comfort = COMFORT_SCALE[shakeComfort()];
    this.send = ctx.send;
    this.dpr = Math.min(2, (globalThis as { devicePixelRatio?: number }).devicePixelRatio ?? 1);
    this.canvas = document.createElement('canvas');
    const stack = this.stack = document.createElement('div');
    stack.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;background:#0c0e14';
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
    this.worldLoad = import('../render3d/world').then(({ World3D }) => {
      if (!this.mounted) return;
      try { this.world = new World3D(); }
      catch (e) { throw new Error('Dynamo Defense could not open its 3D battlefield. Check that WebGL 2 is available and reopen the game.', { cause: e }); }
      this.world.onHitch = (what, ms) => { if (this.riding && ms > 8) this.frames.mark(what, ms, this.frames.frames / 60); };
      stack.prepend(this.world.canvas);
      this.world.setView(this.W, this.H, this.dpr, this.L.field, this.L.area);
    });
    stack.appendChild(this.canvas);
    container.appendChild(stack);
    const rc = this.recenter = document.createElement('button');
    rc.textContent = 'Recenter';
    rc.style.cssText = 'position:absolute;display:none;padding:8px 14px;border-radius:8px;border:1px solid #b58a3c;background:rgba(24,20,14,0.82);color:#f0d28a;font:600 14px system-ui,sans-serif;touch-action:manipulation';
    rc.addEventListener('click', () => { this.world.director.manual = null; rc.style.display = 'none'; });
    stack.appendChild(rc);
    this.hud = new TdHud(ctx.send, () => { this.worldKey = ''; });
    this.hud.art = l => this.art.url(l);
    container.appendChild(this.hud.root);
    // hold each new level until its art is drawn (the sim waits for levelReady; see render)
    ctx.send?.({ type: 'loadGate', untilReady: true });
    this.g = this.canvas.getContext('2d')!;
    this.canvas.addEventListener('pointerdown', this.onPointer);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onCancel);
    this.canvas.addEventListener('lostpointercapture', this.onCancel);
    this.canvas.addEventListener('pointermove', this.onMove);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.resize(container.clientWidth || 800, container.clientHeight || 600);
  }
  async ready() { await this.worldLoad; }

  async prepare(snapshot: unknown) {
    await this.ready();
    if (!this.mounted) return;
    const s = snapshot as TdSnapshot;
    this.prefetchMaps(s);
    const target = s.garage ? this.menuLevel(s) : s.level;
    if (!target) return;
    this.setLevel(target);
    const build = this.ensureWorld(target);
    // The selector already has its pictures and accepts input while the field warms.
    if (!s.garage) await build;
  }
  resize(w: number, h: number) {
    for (const id of [...this.heldPointers.keys()]) this.releaseHold(id, true);
    const same = this.W === Math.max(1, w) && this.H === Math.max(1, h);
    this.W = Math.max(1, w); this.H = Math.max(1, h);
    if (!this.canvas) return;
    if (same && this.L) return; // a HUD change can arrive as a same-size resize: setInsets handles it
    this.canvas.width = Math.round(this.W * this.dpr); this.canvas.height = Math.round(this.H * this.dpr);
    this.relayout(true);
  }
  // The shell may send the build menu's HUD before the frame that shows the menu: re-lay at the next frame, when
  // the snapshot says whether the menu is open.
  setInsets(i: Insets) { if (JSON.stringify(i) !== JSON.stringify(this.insets)) { this.insets = i; this.insetsDirty = true; } }
  /** The shell's Coach: the wrong-weapon nudge lights the counter's weapon button, names it on the radar and rings the leading brood's blips. */
  coach(cue: CoachCue | null) {
    const button = cue?.id === WEAPON_MATCH_CUE ? cue.show?.button : undefined;
    if (this.hud) this.hud.coachWeapon = WEAPONS.find((w) => WEAPON_BUTTON[w] === button) ?? null;
  }
  unmount() {
    this.mounted = false;
    this.art.stop();
    this.onBlur(); window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas?.removeEventListener('pointerdown', this.onPointer);
    this.canvas?.removeEventListener('pointerup', this.onUp);
    this.canvas?.removeEventListener('pointercancel', this.onCancel);
    this.canvas?.removeEventListener('lostpointercapture', this.onCancel);
    this.canvas?.removeEventListener('pointermove', this.onMove);
    this.canvas?.remove();
    this.worldToken++; this.world?.dispose(); this.stack?.remove();
    this.hud?.root.remove();
    stopAmbient(); this.dynamo.stop();
  }
  /** A new map: geometry, ground, machinery positions and the field layout (its HUD clearance) all follow it. */
  private setLevel(level: TdLevel) {
    this.geo = levelGeometry(level);
    this.drops.clear();
    if (this.canvas) this.relayout(true);
  }
  /**
   * Lay out for the current size and HUD. While the build menu is open (and briefly after it closes, until the
   * HUD returns) a HUD change keeps the in-play layout when it still fits, so the battlefield never moves.
   */
  /** the D-pad steps pads as the map lies on screen: the 3D view always lies turret-left like the 2D landscape field, mirrored on some levels */
  private sendPadOrder(force = true) {
    if (!this.world) return;
    const turned = true, mirrored = this.world.mirrored, key = `${turned}${mirrored}`;
    if (!force && key === this.padKey) return;
    this.padKey = key; this.send?.({ type: 'padOrder', turned, mirrored });
  }
  private padKey = '';
  private relayout(force = false) {
    const key = JSON.stringify(this.insets);
    if (!force && this.L && this.menuHold) {
      if (key === this.laidInsets) return;
      if (layoutStillFits(this.L, this.W, this.H, this.insets, this.geo.level)) return;
    }
    this.laidInsets = key; this.insetsDirty = false;
    this.L = layout(this.W, this.H, this.insets, this.hudControls, this.geo.level); this.hud?.resize(this.L, this.W);
    this.world?.setView(this.W, this.H, this.dpr, this.L.field, this.L.area);
    this.sendPadOrder();
  }

  /**
   * The build menu holds the layout. After it closes the shell HUD changes back a moment later (its new insets
   * normally restore the held layout exactly); if it has not within half a second, lay out for what is there.
   */
  private holdForMenu(open: boolean) {
    if (open) { this.menuHold = true; this.holdUntil = 0; return; }
    if (!this.menuHold) return;
    const now = performance.now();
    if (!this.holdUntil) this.holdUntil = now + 500;
    else if (now >= this.holdUntil || JSON.stringify(this.insets) === this.laidInsets) {
      this.menuHold = false; this.holdUntil = 0;
      if (JSON.stringify(this.insets) !== this.laidInsets) this.relayout();
    }
  }
  /** The canvas keeps its last (menu) frame under the loading card, dimmed once. */
  private holdMenuFrame() {
    if (this.heldDim) return;
    this.heldDim = true;
    const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = 'rgba(6,8,14,0.55)'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }
  private prefetchMaps(s: TdSnapshot) {
    if (s.garage?.page !== 'modes' || !s.garage.rows.some(r => r.kind === 'quick') || !s.nextMaps) return;
    const key = s.nextMaps.map(specKey).join(',');
    if (key === this.prefetched) return;
    this.prefetched = key;
    for (const spec of s.nextMaps) void prefetchLevel(spec);
  }

  private menuLevel(s: TdSnapshot): TdLevel | null {
    const g = s.garage;
    if (!g) return null;
    if (g.nextMap) {
      void prefetchLevel(g.nextMap);
      return knownLevel(g.nextMap);
    }
    const row = g.rows[g.sel]?.kind;
    if (g.page === 'modes' && (row === 'quick' || row === 'start')) {
      const spec = s.nextMaps?.[row === 'quick' ? 0 : 1];
      return spec ? knownLevel(spec) : null;
    }
    return BAKED_LEVELS[g.levels[g.campaignSel]?.key] ?? null;
  }

  private P(x: number, y: number) { return this.world.project(x, y); }
  private get k() { return this.world.k; }

  // ---------- taps ----------
  private tap(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) * (this.W / r.width), py = (e.clientY - r.top) * (this.H / r.height);
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
        e.preventDefault();
        const a = h.action as { type?: string; epoch?: number } | null;
        if (a?.type === 'railHold' || a?.type === 'boostHold') {
          const kind = a.type === 'railHold' ? 'rail' : 'boost';
          this.heldPointers.set(e.pointerId, { epoch: a.epoch!, kind });
          this.canvas.setPointerCapture?.(e.pointerId);
          this.send?.({ type: `${kind}Down`, pointer: e.pointerId, epoch: a.epoch });
        } else if (h.action) this.send?.(h.action);
        return;
      }
    }
    const s = this.snap; if (!s || s.phase !== 'run' || s.loading || !this.worldBuilt || s.over || py > this.L.UH) return;
    if (this.world && !s.workshop && this.touches.size < 2) { // decide on lift: a tap picks a pad, a drag moves the camera
      e.preventDefault(); this.canvas.setPointerCapture?.(e.pointerId);
      this.touches.set(e.pointerId, { x: px, y: py, x0: px, y0: py, moved: false });
      return;
    }
    this.padTap(px, py, e);
  }
  private local(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (this.W / r.width), y: (e.clientY - r.top) * (this.H / r.height) };
  }
  private touchUp(e: PointerEvent) {
    const f = this.touches.get(e.pointerId); if (!f) return;
    this.touches.delete(e.pointerId);
    if (this.canvas.hasPointerCapture?.(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (f.moved || this.touches.size) return;
    const now = performance.now() / 1000;
    if (!this.padTap(f.x0, f.y0, e) && this.world) {
      // a double tap on open ground: the whole map, or back to the action
      if (now - this.lastTap.t < 0.35 && Math.hypot(f.x0 - this.lastTap.x, f.y0 - this.lastTap.y) < 40) { this.world.director.recenter(); this.lastTap.t = -1; }
      else this.lastTap = { t: now, x: f.x0, y: f.y0 };
    }
  }
  /** a tap at (px, py) on the field: the build menu of the pad (or base) under it; false when none is */
  private padTap(px: number, py: number, e: Event): boolean {
    const s = this.snap; if (!s || s.phase !== 'run' || s.over) return false;
    const w = this.world.pick(px, py);
    const targets = [...this.geo.pads, { id: this.geo.basePad, x: this.geo.base.x, y: this.geo.base.y }].map(p => ({ ...p, distance: Math.hypot(w.x - p.x, w.y - p.y) }))
      .sort((a, b) => a.distance - b.distance);
    const closest = targets[0];
    if (closest.distance < Math.max(closest.id === this.geo.basePad ? 10 : 5.5, 22 / this.k)) {
      e.preventDefault(); this.send?.({ type: 'pad', pad: closest.id, epoch: s.inputEpoch });
      return true;
    }
    return false;
  }
  private releaseHold(id: number, cancel: boolean) {
    const pointer = this.heldPointers.get(id); if (!pointer) return;
    this.heldPointers.delete(id);
    this.send?.({ type: `${pointer.kind}${cancel ? 'Cancel' : 'Up'}`, pointer: id, epoch: pointer.epoch });
    if (this.canvas.hasPointerCapture?.(id)) this.canvas.releasePointerCapture(id);
  }

  /** a regular polygon (n sides, radius r game units) lying on the 3D ground around (x, y), as a path */
  private groundPoly(g: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, a0: number) {
    g.beginPath();
    for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU, q = this.P(x + Math.cos(a) * r, y + Math.sin(a) * r); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }
    g.closePath();
  }
  /** an open arc lying on the 3D ground plane around (x, y) from angle a0 to a1 */
  private groundArc(g: CanvasRenderingContext2D, x: number, y: number, r: number, a0: number, a1: number, steps = 40) {
    const n = Math.max(2, Math.round((Math.abs(a1 - a0) / TAU) * steps));
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n), q = this.P(x + Math.cos(a) * r, y + Math.sin(a) * r);
      i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y);
    }
  }
  // ---------- particles ----------
  private burst(x: number, y: number, color: string, n: number, speed: number, size: number, life = 0.6) {
    for (let i = 0; i < n && this.particles.length < 600; i++) {
      const a = Math.random() * TAU, v = speed * (0.3 + Math.random());
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: life * (0.5 + Math.random() * 0.7), size: size * (0.5 + Math.random()), color, kind: 'spark' });
    }
  }
  /** Hit feedback by matchup: strong = a brood-coloured spray, resisted = grey sparks, a ricochet streak and a clank. */
  private hitFeedback(h: HitEvent) {
    const k = this.k, { x, y } = this.P(h.x, h.y), room = () => this.particles.length < 600;
    if (h.cls === 'strong') {
      if (h.element === 'blue') for (let i = 0; i < 5 && room(); i++) { // crystal shards
        const a = Math.random() * TAU, v = (14 + Math.random() * 22) * k;
        this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.35 + Math.random() * 0.2, size: (0.5 + Math.random() * 0.5) * k, color: Math.random() < 0.5 ? '#bfefff' : COL.blue, kind: 'shard', rot: a, spin: (Math.random() - 0.5) * 20 });
      } else if (h.element === 'red') { // fuel spatters out as burning embers
        for (let i = 0; i < 5 && room(); i++) { const a = Math.random() * TAU, v = (8 + Math.random() * 12) * k; this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.82 - 4 * k, age: 0, life: 0.35 + Math.random() * 0.2, size: (0.3 + Math.random() * 0.25) * k, color: '', kind: 'ember', spin: Math.random() * TAU }); }
      } else { // armour plate chips
        for (let i = 0; i < 4 && room(); i++) { const a = Math.random() * TAU, v = (10 + Math.random() * 16) * k; this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.4, size: (0.6 + Math.random() * 0.4) * k, color: Math.random() < 0.5 ? '#612c57' : COL.purple, kind: 'shard', rot: a, spin: (Math.random() - 0.5) * 14 }); }
      }
    } else if (h.cls === 'resisted') {
      this.burst(x, y, '#c8ccd2', 3, 24 * k, 0.35 * k, 0.22);
      if (room()) { const a = Math.random() * TAU, v = 60 * k; this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.16, size: 2.2 * k, color: '#eef2f6', kind: 'streak' }); }
      this.sfx.want('clank', { minGapS: 0.07, vol: 0.55, pitch: 0.95 });
    }
    if (h.big && h.dmg >= 1) this.particles.push({ x: x + (Math.random() - 0.5) * 2 * k, y: y - 3 * k, vx: 0, vy: -14 * k, age: 0, life: 0.6, size: Math.max(11, 2.2 * k), color: h.cls === 'strong' ? '#ffe9a8' : h.cls === 'resisted' ? '#b8bcc4' : '#ffffff', kind: 'text', text: `${Math.round(h.dmg)}` });
  }
  /** Chain / multikill callouts: one text per key, updated in place as a chain counts up. */
  private callout(c: Callout) {
    const k = this.k, size = Math.max(14, 3.2 * k * c.size);
    const p = this.particles.find((q) => q.key === c.key);
    if (p) { p.text = c.text; p.age = Math.min(p.age, 0.2); p.size = size; return; }
    this.particles.push({ ...this.P(c.x, c.y), vx: 0, vy: -4 * k, age: 0, life: 1.6, size, color: c.color, kind: 'text', text: c.text, key: c.key });
  }
  /** Notices builds and upgrades (renderer-side, by level change) and fires the landing dust once each part lands. */
  private trackDrops(s: TdSnapshot, firstFrame: boolean) {
    const live = new Set<number>(), k = this.k;
    for (const tw of s.towers) {
      live.add(tw.pad);
      const d = this.drops.get(tw.pad);
      if (!d || d.kind !== tw.kind) this.drops.set(tw.pad, { kind: tw.kind, level: tw.level, from: 0, at: firstFrame ? -99 : s.t, built: true, landed: 0 });
      else if (tw.level > d.level) Object.assign(d, { from: d.level, level: tw.level, at: s.t, built: false, landed: 0 });
      const dd = this.drops.get(tw.pad)!, age = s.t - dd.at, landings = dd.built ? [FALL_S, HEAD_DELAY_S + FALL_S] : [FALL_S];
      while (dd.landed < landings.length && age >= landings[dd.landed]) { // thump: dust puff, ring, a little shake
        dd.landed++;
        if (age > landings[dd.landed - 1] + 0.2) continue; // stale (e.g. on mount)
        const p = this.geo.pads[tw.pad], { x, y } = this.P(p.x, p.y);
        for (let i = 0; i < 7; i++) { const a = Math.random() * TAU; this.particles.push({ x: x + Math.cos(a) * 3 * k, y: y + Math.sin(a) * 2 * k, vx: Math.cos(a) * 9 * k, vy: Math.sin(a) * 5 * k - 2 * k, age: 0, life: 0.7, size: 1.6 * k, color: '', kind: 'smoke' }); }
        this.ring(x, y, 'rgba(255,230,190,0.35)', 2.5 * k, 5 * k, 0.25); this.shake = Math.max(this.shake, 0.18);
      }
    }
    for (const pad of this.drops.keys()) if (!live.has(pad)) this.drops.delete(pad);
  }
  /**
   * World-space UI, above the actors, the bridge decks and their effects: pad markers, the selected pad's range ring,
   * the D-pad cursor and its 'A · Build' tag, tower level pips, and enemy markers (reticles, boss shield/charge, daze).
   */
  private drawWorldUi(g: CanvasRenderingContext2D, s: TdSnapshot, t: number, marks: ReadonlyArray<() => void>) {
    for (const m of marks) m();
    const k = this.k;
    for (const tw of s.towers) {
      const p = this.P(this.geo.pads[tw.pad].x, this.geo.pads[tw.pad].y), d = this.drops.get(tw.pad)!;
      this.levelPips(g, tw.level, p.x, p.y + 5.1 * k, d.built ? 0 : pipFlash(s.t - d.at));
    }
    this.drawPads(g, s, t);
  }
  /** Five small diamonds under a tower, filled to its level; the newest flashes after an upgrade. */
  private levelPips(g: CanvasRenderingContext2D, level: number, x: number, y: number, flash: number) {
    const k = this.k, r = 0.58 * k, gap = 1.45 * k;
    for (let i = 0; i < 5; i++) {
      const px = x + (i - 2) * gap, on = i < level;
      g.fillStyle = on ? '#ffd24a' : 'rgba(255,255,255,0.18)'; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(px, y - r); g.lineTo(px + r, y); g.lineTo(px, y + r); g.lineTo(px - r, y); g.closePath(); g.fill(); g.stroke();
      if (on && i === level - 1 && flash > 0) { g.globalCompositeOperation = 'lighter'; glowAt(g, '#ffe27a', px, y, 2.2 * k, flash); g.globalCompositeOperation = 'source-over'; }
    }
  }
  /** Base damage: sparks from the deck edge (< 75%), steam from the generator (< 50%), warning lights and an alarm (< 25%). */
  private baseDamage(g: CanvasRenderingContext2D, s: TdSnapshot, bx: number, by: number) {
    if (s.over) return;
    const st = damageState(s.baseHp / s.baseMaxHp), k = this.k;
    const fx = this.baseFx, dt = 1 / 60;
    if (st.sparks && fx.length < 80 && Math.random() < (st.steam ? 0.35 : 0.15)) { // a short fizz somewhere on the rim
      const a = Math.random() * TAU, x = bx + Math.cos(a) * 9.5 * k, y = by + Math.sin(a) * 9.5 * k;
      for (let i = 0; i < 4; i++) { const b = a + (Math.random() - 0.5) * 1.6, v = (8 + Math.random() * 16) * k; fx.push({ x, y, vx: Math.cos(b) * v, vy: Math.sin(b) * v, age: 0, life: 0.3, size: 0.32 * k, color: Math.random() < 0.5 ? '#ffd08a' : '#ffffff', kind: 'spark' }); }
    }
    if (st.steam && this.wall - this.ventAt > 0.12 && fx.length < 80) { // the generator vents
      this.ventAt = this.wall; const gx = bx + 8 * k, gy = by + 3 * k;
      fx.push({ x: gx, y: gy, vx: (Math.random() - 0.3) * 4 * k, vy: -(6 + Math.random() * 5) * k, age: 0, life: 1.1, size: 1.4 * k, color: 'steam', kind: 'smoke' });
    }
    for (const p of fx) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.kind === 'smoke') { p.vy -= 8 * dt; p.size *= 1 + dt * 1.2; } else { const d = Math.exp(-5 * dt); p.vx *= d; p.vy *= d; } }
    this.baseFx = fx.filter((p) => p.age < p.life);
    for (const p of this.baseFx) {
      const f = 1 - p.age / p.life;
      if (p.kind === 'smoke') { g.fillStyle = `rgba(225,230,236,${0.32 * f})`; g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill(); }
      else { g.fillStyle = p.color; g.globalAlpha = f; g.beginPath(); g.arc(p.x, p.y, p.size * f + 0.5, 0, TAU); g.fill(); g.globalAlpha = 1; }
    }
    if (st.lights) { // two rotating amber beacons on the deck rim, and the alarm
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const side of [-1, 1]) {
        const lx = bx + side * 10 * k, ly = by - 3 * k, a = this.wall * 5 + (side > 0 ? Math.PI : 0);
        const gr = g.createRadialGradient(lx, ly, 0, lx, ly, 14 * k); gr.addColorStop(0, 'rgba(255,150,40,0.55)'); gr.addColorStop(1, 'rgba(255,90,20,0)');
        g.fillStyle = gr; g.beginPath(); g.moveTo(lx, ly); g.arc(lx, ly, 14 * k, a - 0.35, a + 0.35); g.closePath(); g.fill();
        glowAt(g, '#ff9a3a', lx, ly, 1.6 * k, 0.9);
      }
      g.restore();
      if (this.wall - this.alarmAt > ALARM_EVERY_S) { this.alarmAt = this.wall; this.sfx.want('alarm', { vol: 0.4 }); }
    }
  }
  private ring(x: number, y: number, color: string, r0: number, grow: number, life: number) {
    this.particles.push({ x, y, vx: 0, vy: 0, age: 0, life, size: r0, grow, color, kind: 'ring' });
  }
  private stepParticles(dt: number) {
    for (const p of this.particles) {
      p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'spark' || p.kind === 'shard') { const d = Math.exp(-5 * dt); p.vx *= d; p.vy *= d; }
      else if (p.kind === 'ember') { p.vy *= Math.exp(-0.8 * dt); p.vx += Math.sin(p.age * 6 + (p.spin ?? 0)) * 6 * this.k * dt; }
      else if (p.kind === 'smoke' && p.color === 'soot') { p.vx *= Math.exp(-0.5 * dt); p.size *= 1 + dt * 0.9; }
      else if (p.kind === 'smoke') { p.vy -= 8 * dt; p.size *= 1 + dt * 1.2; }
      else if (p.kind === 'text') p.vy *= 0.94;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
  }
  private drawParticles(g: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      const f = 1 - p.age / p.life;
      if (p.kind === 'ring') {
        g.strokeStyle = p.color; g.globalAlpha = f * 0.9; g.lineWidth = Math.max(1.5, 3 * f * this.k * 0.4);
        g.beginPath(); g.arc(p.x, p.y, p.size + (p.grow ?? 0) * (p.age / p.life), 0, TAU); g.stroke(); g.globalAlpha = 1;
      } else if (p.kind === 'shard') {
        g.save(); g.translate(p.x, p.y); g.rotate((p.rot ?? 0) + (p.spin ?? 0) * p.age); g.globalAlpha = f; g.fillStyle = p.color;
        g.beginPath(); g.moveTo(p.size * 1.4, 0); g.lineTo(-p.size, p.size * 0.7); g.lineTo(-p.size * 0.6, -p.size * 0.6); g.closePath(); g.fill(); g.restore();
      } else if (p.kind === 'streak') {
        const sp = Math.hypot(p.vx, p.vy) || 1;
        g.strokeStyle = p.color; g.globalAlpha = f; g.lineWidth = Math.max(1, 0.25 * this.k); g.lineCap = 'round';
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx / sp * p.size * 3, p.y - p.vy / sp * p.size * 3); g.stroke(); g.globalAlpha = 1;
      } else if (p.kind === 'smoke') {
        g.fillStyle = p.color === 'steam' ? `rgba(225,230,236,${0.3 * f})` : p.color === 'soot' ? `rgba(38,32,30,${0.22 * f * Math.min(1, p.age * 3)})` : `rgba(40,40,48,${0.35 * f})`; g.beginPath(); g.arc(p.x, p.y, p.size, 0, TAU); g.fill();
      } else if (p.kind === 'text') {
        g.globalAlpha = Math.min(1, f * 2); g.font = `800 ${Math.round(p.size)}px system-ui, sans-serif`; g.textAlign = 'center';
        g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.strokeText(p.text ?? '', p.x, p.y); g.fillStyle = p.color; g.fillText(p.text ?? '', p.x, p.y);
        g.textAlign = 'left'; g.globalAlpha = 1;
      } else if (p.kind === 'ember') {
        g.globalCompositeOperation = 'lighter';
        const tw = 0.6 + 0.4 * Math.sin(p.age * 23 + (p.spin ?? 0));
        glowAt(g, f > 0.5 ? '#ffb347' : '#ff6a20', p.x, p.y, p.size * 4, f * 0.5 * tw);
        g.globalAlpha = f * tw; g.fillStyle = f > 0.4 ? '#fff1c0' : '#ffae50'; g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size); g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      } else { // sparks: normal blending so a burst doesn't saturate to white
        g.fillStyle = p.color; g.globalAlpha = f; g.beginPath(); g.arc(p.x, p.y, p.size * f + 0.5, 0, TAU); g.fill(); g.globalAlpha = 1;
      }
    }
  }

  /** cadence eased over a fraction of a stroke (the 3 s average lags a surge by seconds): the hum follows the legs */
  private cadenceQ = 0; private cadenceAt = 0;
  private quickCadence(bike: Readonly<BikeState>): number {
    const now = performance.now(), dt = this.cadenceAt ? Math.min(0.1, (now - this.cadenceAt) / 1000) : 1; this.cadenceAt = now;
    const raw = bike.raw?.cadence ?? bike.cadence3s;
    this.cadenceQ += (raw - this.cadenceQ) * Math.min(1, dt / 0.35);
    return this.cadenceQ;
  }
  /** Frame times while riding; when a ride ends, its report becomes the results' perf line (and the console's). */
  private trackFrames(s: TdSnapshot, run: boolean, nowMs: number) {
    if (run) {
      if (!this.riding) { this.riding = true; this.frames.reset(); this.frameAt = -1; }
      if (this.frameAt > 0) this.frames.add(nowMs - this.frameAt);
      this.frameAt = nowMs;
      return;
    }
    this.frameAt = -1;
    if (s.loading) return; // a level change mid-ride: the ride goes on
    if (!this.riding) return;
    this.riding = false;
    if (this.frames.frames < 600) return; // under ~10 s: nothing to say
    const r = this.frames.report();
    this.perfLine = reportLine(r);
    console.info('[td] frame report', r);
    try { const k = 'td.perf', list = JSON.parse(localStorage.getItem(k) ?? '[]') as unknown[]; list.unshift({ at: new Date().toISOString(), ...r }); localStorage.setItem(k, JSON.stringify(list.slice(0, 5))); } catch { /* storage unavailable */ }
  }
  /** New sim fx (by id) become particles / shake / flashes once. */
  private consumeFx(s: TdSnapshot, allowHitStop: boolean) {
    const k = this.k;
    for (const f of s.fx) {
      if (f.id <= this.lastFx) continue;
      this.lastFx = Math.max(this.lastFx, f.id);
      if (f.kind === 'burst' && allowHitStop) this.sfx.want('ignite', { minGapS: 0.08, vol: 0.8 });
      if (f.kind === 'death') {
        const { x, y } = this.P(f.x, f.y);
        if (allowHitStop && !f.big) this.sfx.want('chitinCrunch', { minGapS: 0.05, vol: 0.7 });
        if (f.color === 'gold') { // the Hive Tyrant comes apart in a gold shard shower
          this.shake = Math.max(this.shake, 1.2); this.flash = { color: COL.gold, a: 0.5 };
          for (let i = 0; i < 46 && this.particles.length < 600; i++) {
            const a = Math.random() * TAU, v = (20 + Math.random() * 50) * k;
            this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 0.8 + Math.random() * 0.8, size: (0.6 + Math.random() * 0.8) * k, color: Math.random() < 0.6 ? COL.gold : '#fff2b0', kind: 'shard', rot: a, spin: (Math.random() - 0.5) * 16 });
          }
          this.ring(x, y, COL.gold, 3 * k, 40 * k, 0.8);
        }
      } else if (f.kind === 'bossIntro') {
        if (!allowHitStop) continue;
        this.intro = { at: this.wall, wave: f.wave, color: f.color }; this.shake = Math.max(this.shake, 0.55); this.sfx.want('rumble', { vol: 1.2 }); this.sfx.want('roar', { vol: 0.6, pitch: 0.7 });
      } else if (f.kind === 'hitStop') {
        if (allowHitStop) this.hitStopUntil = Math.max(this.hitStopUntil, performance.now() + Math.min(0.1, f.seconds) * 1000);
      } else if (f.kind === 'boom' && f.mortar) { // a Mortar shell throws gravel and hot shrapnel, not fire
        this.shake = Math.max(this.shake, 0.3);
      } else if (f.kind === 'boom' || f.kind === 'burst') {
        this.shake = Math.max(this.shake, 0.25);
      } else if (f.kind === 'baseHit') {
        this.shake = Math.max(this.shake, Math.min(1, 0.2 + f.dmg / 15));
        if (f.dmg >= 5) this.flash = { color: '#ff3020', a: Math.min(0.42, 0.14 + f.dmg / 60), vignette: true };
        const b = this.P(this.geo.base.x, this.geo.base.y - 5); this.burst(b.x, b.y, '#ff7a5a', 8, 30 * k, 0.7 * k, 0.4);
      } else if (f.kind === 'beam') {
        // Keep the battlefield crisp: subtle edge vignette (RailTrace owns the 3D beam, muzzle flare & shock rings; 2D fallback keeps sparks)
        this.flash = { color: COL.purple, a: Math.max(this.flash.a, 0.14), vignette: true }; this.shake = Math.max(this.shake, 0.45);
        if (!this.world) {
          const m = this.P(this.geo.base.x + Math.sin(f.angle) * 6.4, this.geo.base.y - Math.cos(f.angle) * 6.4);
          this.burst(m.x, m.y, LIGHT.purple, 7, 26 * k, 0.42 * k, 0.24);
        }
      } else if (f.kind === 'text') {
        const q = this.P(f.x, f.y);
        this.particles.push({ x: q.x, y: q.y, vx: 0, vy: -16 * k, age: 0, life: 1.1, size: Math.max(12, 3.2 * k), color: f.color, kind: 'text', text: f.text });
      } else if (f.kind === 'tracer' && f.hit) {
        const q = this.P(f.x1, f.y1); this.burst(q.x, q.y, LIGHT.blue, 2, 20 * k, 0.4 * k, 0.2);
      }
    }
  }

  private playCues(s: TdSnapshot) {
    if (this.lastCue < 0) { this.lastCue = s.cues.length ? s.cues[s.cues.length - 1].id : 0; return; } // don't replay history on mount
    for (const c of s.cues) {
      if (c.id <= this.lastCue) continue;
      this.lastCue = c.id;
      const m = CUES[c.name]; if (m) this.sfx.want(m.s, { minGapS: m.gap, vol: m.vol, pitch: m.pitch });
      this.dynamo.cue(c.name);
    }
  }

  // ---------- frame ----------
  render(snapshot: unknown, bike: Readonly<BikeState>, _input: Readonly<InputState>) {
    const s = snapshot as TdSnapshot;
    for (const [id, pointer] of this.heldPointers) if (s.inputEpoch !== pointer.epoch || s.phase !== 'run' || s.over ||
      (pointer.kind === 'boost' && (s.workshop || s.boss?.weapon !== 'rail' || !(s.boss.telegraph || s.boss.exposed)))) this.releaseHold(id, true);
    if (!this.world) return;
    if (s.garage && this.snap?.phase === 'run') {
      this.world.resetRun(); this.dynamo.stop();
      this.lastT = -1; this.particles.length = this.baseFx.length = 0;
      this.drops.clear(); this.intro.at = -99; this.shake = this.flash.a = this.hitStopUntil = 0;
    }
    this.snap = s;

    this.holdForMenu(!!s.workshop);
    if (this.insetsDirty) { this.insetsDirty = false; this.relayout(); }
    this.prefetchMaps(s);
    if (!this.L) this.relayout();
    const target = s.garage ? this.menuLevel(s) : s.level;
    if (s.garage?.page === 'modes' && s.garage.rows.some(r => r.kind === 'quick')) {
      this.art.want((s.nextMaps ?? []).map(knownLevel).filter((l): l is TdLevel => !!l));
    } else this.art.pause();
    if (target) {
      if (this.geo.level !== target) this.setLevel(target);
      void this.ensureWorld(target);
    }
    const world = this.worldBuilt && target && this.worldKey === battlefieldKey(target) ? this.world : null;
    const waiting = s.phase === 'run' && !world;
    if (!s.loading) this.readySent = false;
    else if (world && !this.readySent) { this.readySent = true; this.send?.({ type: 'levelReady' }); }
    const nowMs = performance.now(), run = s.phase === 'run' && !s.over && !s.loading;
    this.trackFrames(s, run, nowMs);
    if (run && this.tierSeen && s.tier !== this.tierSeen) { // a shift answers at once: clunk, turret rock, tier flash
      const dir = Math.sign(s.tier - this.tierSeen);
      this.sfx.want('clank', { vol: 0.9, pitch: dir > 0 ? 1.3 : 0.8 }, 10); this.shiftAt = nowMs; this.world?.shiftTier(dir);
    }
    this.tierSeen = run ? s.tier : 0;
    const intro = this.world?.director.introduces(s);
    const liveWatts = Number.isFinite(bike.power3s) ? bike.power3s : (bike.raw?.power ?? 0);
    const liveRpm = this.quickCadence(bike);
    const extras = {
      tip: this.tips.tip(s, intro ? { kind: intro.kind, element: intro.element } : null),
      shiftK: Math.max(0, 1 - (nowMs - this.shiftAt) / 600),
      perf: this.debugStats ? this.perfLine : '',
      bike: { watts: liveWatts, rpm: liveRpm, hr: bike.hr5s ?? bike.raw?.hr ?? null, elapsedS: bike.activeSeconds || s.t },
    };
    this.hud.render(s, this.L, this.W, waiting ? { progress: this.worldProgress, failed: this.loadFailed } : null, extras);
    if (!world) { this.hits = []; this.holdMenuFrame(); this.playCues(s); this.sfx.flush(); return; }
    this.heldDim = false;
    if (s.garage) {
      this.world.overview();
      this.g.setTransform(1, 0, 0, 1, 0, 0);
      this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      // Soft atmospheric scrim over the live 3D backdrop so the centered garage menu pops cleanly
      this.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const vg = this.g.createRadialGradient(this.W / 2, this.L.UH / 2, Math.min(this.W, this.L.UH) * 0.2, this.W / 2, this.L.UH / 2, Math.max(this.W, this.L.UH) * 0.72);
      vg.addColorStop(0, 'rgba(10, 9, 8, 0.36)'); vg.addColorStop(1, 'rgba(6, 7, 10, 0.72)');
      this.g.fillStyle = vg; this.g.fillRect(0, 0, this.W, this.H);
      this.hits = []; this.recenter!.style.display = 'none';
      this.playCues(s); this.sfx.flush();
      return;
    }
    const g = this.g, L = this.L;
    const firstFrame = this.lastT < 0;
    const realDt = 1 / 60;
    this.lastT = s.t; this.wall += realDt;
    const t = s.t;
    this.playCues(s);
    this.consumeFx(s, !firstFrame);
    if (s.phase === 'run') {
      for (const h of this.hitFx.hits(s.enemies, s.t)) this.hitFeedback(h);
      for (const c of this.hitFx.callouts(s.fx, s.t)) { this.callout(c); if (c.key.startsWith('multi') && !firstFrame) this.hitStopUntil = Math.max(this.hitStopUntil, performance.now() + 45); }
    }
    { // Exposed window: the first hit on the boss lands in slow motion (one short freeze, capped like hit-stop)
      const b = s.enemies.find((e) => e.kind === 'boss'), w = this.exposedWindow;
      if (b?.exposed && !w.open) { w.open = true; w.since = s.t; w.slowed = false; } else if (!b?.exposed) w.open = false;
      if (b && w.open && !w.slowed && b.hitT >= w.since && b.hitT > 0 && !firstFrame) { w.slowed = true; this.hitStopUntil = Math.max(this.hitStopUntil, performance.now() + 100); this.flash = { color: COL.gold, a: Math.max(this.flash.a, 0.18) }; }
    }
    this.dynamo.update({
      active: s.phase === 'run' && !s.over, cadence: this.quickCadence(bike), ftpFraction: bike.ftpFraction, crankRevs: bike.crankRevs, overdrive: s.overdrive,
      weapon: s.weapon, gatlingFiring: s.fx.reduce((n, f) => n + (f.kind === 'tracer' && t - f.t0 < 0.2 ? 1 : 0), 0),
      flaming: s.flaming, flamePower: s.flamePower, railCharging: s.railCharging, railProgress: s.railProgress, railFull: s.railCharges >= s.railMaxCharges,
    }, s.t, realDt);
    this.sfx.flush();
    // hit-stop: the world holds still for a few frames (the DOM HUD and sound carry on); its first frame is drawn hot
    if (performance.now() < this.hitStopUntil) {
      if (this.heldFrame) return;
      this.heldFrame = true; this.world.impact = 1;
    } else this.heldFrame = false;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    world.shake = this.shake * this.comfort;
    world.reducedMotion = isReducedMotion(this.profile);
    world.render(s, bike);
    this.sendPadOrder(false);
    const rc = this.recenter, free = world.director.mode === 'free';
    if (rc && (rc.style.display !== 'none') !== free) {
      const R = this.L.area;
      rc.style.display = free ? 'block' : 'none'; rc.style.right = `${Math.max(8, this.W - (R.x + R.w) + 8)}px`; rc.style.top = `${Math.max(8, R.y + 8)}px`;
    }
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.hits = [];

    // camera shake (field only)
    this.shake = Math.max(0, this.shake - realDt * 2.5);
    const { x: bx, y: by } = this.P(this.geo.base.x, this.geo.base.y);
    g.save();
    this.overlay3d(g, s, t, realDt, firstFrame, bx, by);
    this.stepParticles(realDt);
    g.restore();
    if (s.phase === 'run') for (const b of shimmerBands(this.wall, this.W, L.UH, this.odBlend)) { // heat haze at the edges
      const gr = b.x === 0 ? g.createLinearGradient(0, 0, b.w, 0) : b.y === 0 ? g.createLinearGradient(0, 0, 0, b.h) : g.createLinearGradient(b.x + b.w, 0, b.x, 0);
      gr.addColorStop(0, `rgba(255,140,50,${b.alpha})`); gr.addColorStop(1, 'rgba(255,140,50,0)');
      g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(b.x, b.y, b.w, Math.min(b.h, L.UH - b.y)); g.globalCompositeOperation = 'source-over';
    }

    // foreground UI (never under the HUD band)
    if (s.phase === 'run') {
      if (s.workshop) this.hits.push(...drawConstruction(g, s, L, this.W, (p) => this.P(p.x, p.y)));
    }

    { // boss arrival name card: slams in, holds, fades (2.8 s), centred where the event banner sits
      const age = this.wall - this.intro.at;
      if (s.phase === 'run' && age >= 0 && age < 2.8) {
        const k2 = Math.min(1, age / 0.25), a = age < 2.2 ? 1 : 1 - (age - 2.2) / 0.6, scale = 1.35 - 0.35 * (1 - Math.pow(1 - k2, 3));
        const size = Math.round(Math.min(L.banner.w * 0.075, 64 * L.u));
        const title = BOSS_NAME[this.intro.color].toUpperCase().split('').join(' ');
        const sub = `${BOSS_TRICK[this.intro.color]} · shift to V when Exposed`;
        g.save(); g.textAlign = 'center';
        g.font = `900 ${size}px system-ui, sans-serif`; const titleW = g.measureText(title).width;
        g.font = `700 ${Math.round(size * 0.32)}px system-ui, sans-serif`; const subW = g.measureText(sub).width;
        const card = bossCard(L, titleW, subW); // centred over the field, clear of the landscape status column
        g.globalAlpha = a * k2; g.translate(card.x, card.y); g.scale(scale * card.fit, scale * card.fit);
        g.font = `900 ${size}px system-ui, sans-serif`;
        g.lineWidth = Math.max(4, size * 0.12); g.strokeStyle = 'rgba(20,12,0,0.85)';
        g.strokeText(title, 0, 0); const gr = g.createLinearGradient(0, -size, 0, 0); gr.addColorStop(0, '#fff2b0'); gr.addColorStop(1, COL[this.intro.color]);
        g.fillStyle = gr; g.fillText(title, 0, 0);
        g.font = `700 ${Math.round(size * 0.32)}px system-ui, sans-serif`; g.fillStyle = 'rgba(255,236,190,0.9)'; g.lineWidth = 3;
        g.strokeText(sub, 0, size * 0.62); g.fillText(sub, 0, size * 0.62); g.restore();
      }
    }
    // full-screen / edge-vignette impact flashes
    if (this.flash.a > 0) {
      if (this.flash.vignette) {
        const cx = this.W / 2, cy = L.UH / 2, r0 = Math.min(this.W, L.UH) * 0.32, r1 = Math.max(this.W, L.UH) * 0.78;
        const vg = g.createRadialGradient(cx, cy, r0, cx, cy, r1);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, this.flash.color);
        g.globalAlpha = this.flash.a; g.fillStyle = vg; g.fillRect(0, 0, this.W, this.H); g.globalAlpha = 1;
      } else {
        g.globalAlpha = this.flash.a; g.fillStyle = this.flash.color; g.fillRect(0, 0, this.W, this.H); g.globalAlpha = 1;
      }
      this.flash.a = Math.max(0, this.flash.a - realDt * 2.1);
    }
    if (s.baseHp / s.baseMaxHp < 0.25 && s.phase === 'run' && !s.over) { // low-HP vignette pulse
      const a = 0.1 + 0.06 * Math.sin(this.wall * 6); // subtler now that the base shows its own damage
      const vg = g.createRadialGradient(this.W / 2, L.UH / 2, Math.min(this.W, L.UH) * 0.35, this.W / 2, L.UH / 2, Math.max(this.W, L.UH) * 0.75);
      vg.addColorStop(0, 'rgba(255,40,30,0)'); vg.addColorStop(1, `rgba(255,40,30,${a})`);
      g.fillStyle = vg; g.fillRect(0, 0, this.W, this.H);
    }
    if (s.over) { g.fillStyle = 'rgba(5,6,10,0.5)'; g.fillRect(0, 0, this.W, this.H); }
  }

  /**
   * The 3D battlefield's overlay (the world itself is drawn underneath, render3d/world.ts): the aim line, enemy
   * markers, hit sparks and callouts, pads and the D-pad cursor, tower level pips, base damage sparks and the Railgun's
   * charge ring. Everything the 3D scene shows itself (ground, cables, towers, aliens, turret, shots, fire) is left out.
   */
  private overlay3d(g: CanvasRenderingContext2D, s: TdSnapshot, t: number, realDt: number, firstFrame: boolean, bx: number, by: number) {
    const k = this.k;
    if (s.phase !== 'run') { this.drawPads(g, s, t); return; }
    this.odBlend = stepBlend(this.odBlend, s.overdrive && !s.over, realDt);
    this.trackDrops(s, firstFrame);
    const aim = s.aimAngle, tip = this.geo.base, reach = s.weapon === 'flame' ? s.flameRange : 100;
    const end = this.P(tip.x + Math.sin(aim) * reach, tip.y - Math.cos(aim) * reach);
    g.strokeStyle = WEAPON_COLOR[s.weapon]; g.globalAlpha = s.targetId ? 0.18 : 0; g.lineWidth = Math.max(1, k * 0.3); g.setLineDash([2 * k, 2 * k]);
    g.beginPath(); g.moveTo(bx, by); g.lineTo(end.x, end.y); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    const marks: Array<() => void> = [];
    for (const e of s.enemies) {
      const { x, y } = this.P(e.x, e.y), lift = (e.flying ? 3 : 1) * k;
      if (e.kind === 'boss') marks.push(() => this.bossTrick(g, e, x, y - lift, t));
      if (e.id === s.targetId || e.id === s.lock?.id) marks.push(() => this.reticle(g, e, x, y - lift, t, e.id === s.lock?.id));
      if (e.dazed) marks.push(() => this.daze(g, e, x, y - lift, t));
    }
    this.drawParticles(g);
    this.drawWorldUi(g, s, t, marks);
    this.baseDamage(g, s, bx, by);
    if (s.weapon === 'rail' && s.swapLeft <= 0) this.railRing(g, s, bx, by, k, t);
  }
  /** Build the 3D world for the level the sim is on (once per level; a newer level cancels an older build). */
  private ensureWorld(level: TdLevel): Promise<void> {
    const key = battlefieldKey(level);
    if (key === this.worldKey) return this.build;
    this.worldKey = key;
    this.worldBuilt = null;
    this.worldProgress = 0;
    this.loadFailed = false;
    const token = ++this.worldToken;
    const stale = () => token !== this.worldToken || !this.mounted;
    this.build = this.world.load(level, stale, progress => { if (!stale()) this.worldProgress = progress; })
      .then(ok => { if (ok && !stale()) this.worldBuilt = level; })
      .catch(error => {
        if (stale()) return;
        console.error('Dynamo Defense battlefield preparation failed', error);
        this.loadFailed = true;
      });
    return this.build;
  }

  private drawPads(g: CanvasRenderingContext2D, s: TdSnapshot, t: number) {
    const k = this.k, ws = s.workshop;
    for (const p of this.geo.pads) {
      const sel = ws?.pad === p.id, built = s.towers.find((q) => q.pad === p.id);
      if (sel) {
        const kind = built?.kind ?? ws!.rows[ws!.row]?.tower, lv = built ? Math.min(5, built.level + (ws!.rows[ws!.row]?.kind === 'upgrade' ? 1 : 0)) : 1;
        if (kind) {
          const rr = TOWERS[kind].range * LEVEL_RANGE[lv - 1] * k;
          const ring = () => this.groundPoly(g, p.x, p.y, rr / k, 48, 0);
          g.fillStyle = TOWER_ICON_COLOR[kind] + '14'; ring(); g.fill();
          g.strokeStyle = TOWER_ICON_COLOR[kind] + '88'; g.lineWidth = Math.max(1, k * 0.3); g.setLineDash([1.5 * k, 1.5 * k]);
          ring(); g.stroke(); g.setLineDash([]);
        }
        g.strokeStyle = '#ffd24a'; g.lineWidth = Math.max(2, k * 0.5);
        this.groundPoly(g, p.x, p.y, 3.4 + Math.sin(t * 6) * 0.2, 6, Math.PI / 6);
        g.stroke();
      } else if (!built && s.phase === 'run' && s.scrap >= 60) {
        g.strokeStyle = `rgba(255,210,74,${0.3 + 0.2 * Math.sin(t * 3 + p.id)})`; g.lineWidth = Math.max(1.5, k * 0.25);
        this.groundPoly(g, p.x, p.y, 2.75, 6, Math.PI / 6); g.stroke();
      }
    }
    if (ws?.pad === this.geo.basePad) {
      g.strokeStyle = '#ffd24a'; g.lineWidth = Math.max(2, k * 0.5);
      this.groundPoly(g, this.geo.base.x, this.geo.base.y, 7.6, 36, 0); g.stroke();
    }
    if (s.padCursor >= 0 && !s.over) this.drawCursor(g, s, t);
  }
  /** The D-pad's pad cursor: ground-plane brass hex/circle corner brackets around the pad (or base) and a crisp tag above it. */
  private drawCursor(g: CanvasRenderingContext2D, s: TdSnapshot, t: number) {
    const k = this.k, base = s.padCursor === this.geo.basePad, pad = base ? null : this.geo.pads[s.padCursor];
    if (!base && !pad) return;
    const gx = base ? this.geo.base.x : pad!.x, gy = base ? this.geo.base.y : pad!.y;
    const gr = (base ? 8.1 : 3.7) * (1 + 0.04 * Math.sin(t * 5));
    const n = 6, a0 = Math.PI / 6;
    const pts = Array.from({ length: n }, (_, i) => {
      const a = a0 + (i / n) * TAU;
      return this.P(gx + Math.cos(a) * gr, gy + Math.sin(a) * gr);
    });
    const topY = Math.min(...pts.map((p) => p.y));
    const cx = pts.reduce((sum, p) => sum + p.x, 0) / n;
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    // Project 6 chamfered corner ticks along the ground-plane hex so the cursor hugs the 3D surface
    const drawBrackets = (w: number, col: string) => {
      g.strokeStyle = col; g.lineWidth = w;
      for (let i = 0; i < n; i++) {
        const prev = pts[(i + n - 1) % n], cur = pts[i], next = pts[(i + 1) % n];
        const f = 0.28;
        g.beginPath();
        g.moveTo(cur.x + (prev.x - cur.x) * f, cur.y + (prev.y - cur.y) * f);
        g.lineTo(cur.x, cur.y);
        g.lineTo(cur.x + (next.x - cur.x) * f, cur.y + (next.y - cur.y) * f);
        g.stroke();
      }
    };
    drawBrackets(Math.max(4.5, k * 0.95), '#000b');
    drawBrackets(Math.max(2.2, k * 0.48), TD.brassHi);
    const built = !base && s.towers.some((q) => q.pad === s.padCursor);
    const label = `A · ${base ? 'Repair' : built ? 'Upgrade' : 'Build'}`, font = getComputedStyle(g.canvas).fontFamily;
    g.font = `800 ${Math.round(Math.max(11, Math.min(14, k * 2.2)))}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(label).width + 14, th = Math.max(19, Math.min(23, k * 3.5));
    const ty = Math.max(th / 2 + 6, topY - th / 2 - 6);
    g.fillStyle = '#120f0cf0'; g.strokeStyle = TD.brass; g.lineWidth = 1.25;
    g.beginPath(); g.roundRect(cx - tw / 2, ty - th / 2, tw, th, 4); g.fill(); g.stroke();
    g.fillStyle = TD.brassHi; g.fillText(label, cx, ty + 0.5);
    g.restore();
  }

  /**
   * The Railgun's charge as a ground-plane ring around the turret deck: it fills with banked watts in true 3D
   * perspective so it hugs the Outpost rim instead of floating over it or clipping the HUD.
   */
  private railRing(g: CanvasRenderingContext2D, s: TdSnapshot, _x: number, _y: number, k: number, t: number) {
    const p = Math.max(0, Math.min(1, s.railProgress)), ready = p >= 1;
    const gx = this.geo.base.x, gy = this.geo.base.y, gr = 7.3;
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = '#000a'; g.lineWidth = Math.max(4.5, k * 1.15);
    this.groundPoly(g, gx, gy, gr, 40, 0); g.stroke();
    if (p > 0) {
      g.strokeStyle = ready ? '#ff8ae0' : COL.purple;
      g.lineWidth = Math.max(2.6, k * 0.72);
      g.globalAlpha = ready ? 0.8 + 0.2 * Math.sin(t * 7) : 0.88;
      if (ready) { g.shadowColor = COL.purple; g.shadowBlur = 14; }
      this.groundArc(g, gx, gy, gr, -Math.PI / 2, -Math.PI / 2 + TAU * p, 44);
      g.stroke();
    }
    g.restore();
  }

  /** The turret's target gets a white reticle; a rider's lock gets a gold one that holds still. */
  /** Purple's shield plates ring the boss and fall away as they break; red's charge warning flashes ahead of it. */
  private bossTrick(g: CanvasRenderingContext2D, e: EnemyView, x: number, y: number, t: number) {
    const r = (e.radius + 2.2) * this.k;
    if (e.shield > 0) {
      const plates = 8, lit = Math.ceil(e.shield * plates);
      g.save(); g.lineWidth = Math.max(2, this.k * 0.7); g.lineCap = 'round';
      for (let i = 0; i < plates; i++) {
        const a = t * 0.6 + i * TAU / plates;
        g.strokeStyle = i < lit ? COL.purple : 'rgba(240,140,210,0.15)'; g.globalAlpha = i < lit ? 0.85 : 1;
        g.beginPath(); g.arc(x, y, r, a + 0.08, a + TAU / plates - 0.08); g.stroke();
      }
      g.restore();
    }
  }
  private reticle(g: CanvasRenderingContext2D, e: EnemyView, x: number, y: number, t: number, locked = false) {
    const r = (e.radius + 1.6) * this.k, a = locked ? Math.PI / 4 : t * 2;
    g.strokeStyle = locked ? '#ffd24a' : 'rgba(255,255,255,0.75)'; g.lineWidth = locked ? 2.5 : 1.5;
    for (let i = 0; i < 4; i++) { const q = a + i * Math.PI / 2; g.beginPath(); g.arc(x, y, r, q, q + 0.6); g.stroke(); }
  }

  /** Mortar concussion: little sparks circling over a dazed alien's head, fading as it recovers. */
  private daze(g: CanvasRenderingContext2D, e: EnemyView, x: number, y: number, t: number) {
    const k = this.k, r = (e.radius * 0.7 + 0.6) * k, cy = y - e.radius * k * 0.9, a = Math.min(1, (e.dazed ?? 0) * 2);
    g.save(); g.globalAlpha = a; g.fillStyle = TOWER_ICON_COLOR.mortar;
    for (let i = 0; i < 3; i++) {
      const q = t * 5 + i * TAU / 3, sx = x + Math.cos(q) * r, sy = cy + Math.sin(q) * r * 0.35;
      g.beginPath(); g.arc(sx, sy, Math.max(1, 0.4 * k), 0, TAU); g.fill();
    }
    g.restore();
  }

  /** Fireballs climb from the launcher's mouth and drop onto their road point; Mortar rounds arc high from their barrel's mouth. */
}
