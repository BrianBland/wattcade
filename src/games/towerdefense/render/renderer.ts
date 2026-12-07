// Dynamo Defense renderer (Canvas 2D). Loaded via dynamic import; reads TdSnapshot only.
import type { BikeState, CoachCue, GameRenderer, InputState, Insets, Profile } from '../../../contracts';
import { WEAPON_BUTTON, WEAPON_MATCH_CUE } from '../sim/coach';
import { WEAPONS } from '../sim/defs';
import { play, stopAmbient, type SfxName } from '../../../audio/sfx';
import { TOWERS, LEVEL_RANGE } from '../sim/defs';
import { LEVEL_0, levelGeometry, type TdGeometry, type TdLevel } from '../sim/level';
import { BOSS_NAME, BOSS_TRICK } from '../sim/boss';
import { toScreen, toWorld } from './fieldView';
import type { EnemyView, Fx, TdSnapshot, TowerView } from '../sim/types';
import { bossCard, layout, layoutStillFits, type TdLayout } from './layout';
import { COL, LIGHT, WEAPON_COLOR, drawBase, drawEnemy, drawTower, glowAt, TOWER_ICON_COLOR } from './sprites';
import { TD } from './theme';
import { NARROW_W, TdHud, type Hit } from './panels';
import { drawConstruction, drawDock } from './construction';
import { AlienLayer, type View } from './aliens/layer';
import { Battlefield } from './battlefield';
import { decks, onDeck, underDeck } from './ground/deck';
import { Machinery } from './machinery';
import { along, cableRoutes, culvertPlates, strokeCrossings } from './cables';
import { DynamoSound } from './dynamoSound';
import { cableHeat, mixHex, shimmerBands, stepBlend } from './overdrive';
import { bakeCables, blitCables, lampLook, lightFor, powerState, type CableBake, type PowerState } from './cableArt';
import { HitFeedback, type Callout, type HitEvent } from './hitFeedback';
import { ALARM_EVERY_S, FALL_S, HEAD_DELAY_S, damageState, dropDone, pipFlash } from './structureFx';
import { prefetchLevel } from './levelPool';
import { BAKED_LEVELS, specKey } from '../sim/baked';
import { knownLevel } from '../sim/levelCache';
import { LevelArt, type ArtWish } from './levelArt';
import { levelKey } from './ground/bake';
import { Blasts, FLAME_REACH_S, prepareBlastSprites } from './blastFx';
import { drawFx, fxStrip, loadFxArt } from './fxArt';
import { SQUASH, drawBurnFlames, drawBurnGround, fireShares, flameHeat, prepareBurnSprites, trackPatches, type Patch } from './burnFx';
import type { World3D } from '../render3d/world';
import { want3d } from './view3d';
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
const hash = (n: number) => { let h = (n * 374761393) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class TdRenderer implements GameRenderer {
  private canvas!: HTMLCanvasElement;
  private mounted = false;
  /** The next Quick Ride and Endless maps last handed to the background pool. */
  private prefetched = '';
  private g!: CanvasRenderingContext2D;
  private color = '#4cc9f0';
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private W = 800; private H = 600; private dpr = 1;
  private L!: TdLayout;
  private bg: HTMLCanvasElement | null = null;
  /** 3D mode: the box holding the 3D canvas under this one */
  private stack: HTMLDivElement | null = null;
  /** The background holds the level's real ground (not the vector stand-in). */
  private bgReal = false;
  /** Menu and loading-card pictures of the levels. */
  private art: LevelArt | null = null;
  /** The menu's wish list last handed to `art`, the loading episode's levelReady sent, the held menu frame dimmed. */
  private artWish = ''; private readySent = false; private heldDim = false;
  /** Insets the current layout was made for, and (after the build menu closes) when to stop waiting for the HUD to return. */
  private laidInsets = ''; private menuHold = false; private holdUntil = 0; private insetsDirty = false;
  private send?: (a: unknown) => void;
  private hits: Hit[] = [];
  private hud!: TdHud;
  private dynamo = new DynamoSound();
  /** Burning-road patches being drawn, including cooling scars. */
  private patches: Patch[] = [];
  private particles: Particle[] = [];
  /** Pixel-art shells and blasts: the Fireball's molten ball and burst, Mortar gravel/shrapnel, dust and craters. */
  private blasts = new Blasts();
  private lastCue = -1; private lastFx = 0;
  private heading = new Map<number, { x: number; y: number; h: number }>();
  private shake = 0; private flash = { color: '#fff', a: 0 }; private lastT = -1; private wall = 0;
  /** Power pulses: sim time of each pedal half-stroke still travelling down the cables. */
  private pulses: number[] = []; private pulseRevs: number | null = null;
  /** Painted cables for the current level and built pads (render/cableArt.ts). */
  private cables: CableBake | null = null; private cablesLevel: TdLevel | null = null;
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
  /** cut-out alien puppets (falls back to the vector sprites until their frames are built) */
  private aliens: AlienLayer | null = null;
  private battlefield!: Battlefield;
  private machinery!: Machinery;
  private view: View = { P: (x, y) => this.P(x, y), rot: 0, turned: false, k: 1, dpr: 1 };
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
  /**
   * The battlefield in 3D (render3d/world.ts) under this canvas, which then keeps only the HUD, menus and world-space
   * UI (pads, cursor, reticles, hit sparks, callouts). Null: the 2D battlefield (a setting, or no WebGL2).
   */
  private world: World3D | null = null;
  private worldLoad: Promise<unknown> | null = null;
  /** the level the 3D world holds or is building, the build's progress, and a token that cancels a superseded build */
  private worldLevel: TdLevel | null = null; private worldBuilt: TdLevel | null = null; private worldProgress = 0; private worldToken = 0;
  mount(container: HTMLElement, ctx: { profile: Readonly<Profile>; send?: (a: unknown) => void; insets?: Insets; hudControls?: boolean }) {
    this.mounted = true;
    this.hudControls = !!ctx.hudControls;
    this.insets = ctx.insets ?? { top: 0, right: 0, bottom: 0, left: 0 };
    this.color = ctx.profile.color || this.color;
    this.debugStats = !!ctx.profile.settings?.debugStats;
    this.comfort = COMFORT_SCALE[shakeComfort()];
    this.aliens = new AlienLayer(import.meta.env.BASE_URL);
    this.battlefield = new Battlefield(import.meta.env.BASE_URL, (baked) => { this.bg = null; if (baked) this.art?.offer(baked, this.view.turned); });
    this.machinery = new Machinery(import.meta.env.BASE_URL);
    this.art = new LevelArt(import.meta.env.BASE_URL, this.machinery, () => {});
    this.machinery.profile = ctx.profile;
    this.send = ctx.send;
    this.dpr = Math.min(2, (globalThis as { devicePixelRatio?: number }).devicePixelRatio ?? 1);
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block;background:#0a0e16;touch-action:none';
    if (want3d()) { // the 3D battlefield underneath; this canvas goes see-through over it
      const stack = document.createElement('div'); stack.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden';
      this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;background:transparent;touch-action:none';
      container.appendChild(stack); this.stack = stack;
      this.worldLoad = import('../render3d/world').then((m) => {
        if (!this.mounted) return;
        try { this.world = new m.World3D(); } catch (err) { console.warn('3D battlefield unavailable, drawing 2D', err); this.world = null; return; }
        stack.insertBefore(this.world.canvas, stack.firstChild);
        this.world.onHitch = (what, ms) => { if (import.meta.env.DEV) console.debug('[td] hitch', what, Math.round(ms)); if (this.riding && ms > 8) this.frames.mark(what, ms, this.frames.frames / 60); };
        this.bg = null; if (this.L) this.world.setView(this.W, this.H, this.dpr, this.L.field, this.L.area); this.sendPadOrder();
      }).catch((err) => console.warn('3D battlefield failed to load, drawing 2D', err));
      stack.appendChild(this.canvas);
      // back to the director's view after a gesture (it also returns on its own)
      const rc = this.recenter = document.createElement('button');
      rc.textContent = 'Recenter';
      rc.style.cssText = 'position:absolute;display:none;padding:8px 14px;border-radius:8px;border:1px solid #b58a3c;background:rgba(24,20,14,0.82);color:#f0d28a;font:600 14px system-ui,sans-serif;touch-action:manipulation';
      rc.addEventListener('click', () => { if (this.world) this.world.director.manual = null; rc.style.display = 'none'; });
      stack.appendChild(rc);
    } else container.appendChild(this.canvas);
    this.hud = new TdHud(ctx.send);
    this.hud.art = (l, turned, preview) => this.art?.url(l, turned, preview) ?? null;
    container.appendChild(this.hud.root);
    // hold each new level until its art is drawn (the sim waits for levelReady; see render)
    ctx.send?.({ type: 'loadGate' });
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
  async ready() {
    await this.worldLoad;
    await Promise.all([this.battlefield.loaded, this.machinery.loaded, this.aliens!.loaded, prepareBurnSprites(() => !this.mounted), Promise.resolve().then(prepareBlastSprites), loadFxArt(import.meta.env.BASE_URL)]);
    if (!this.mounted) return;
    let scale: number;
    if (!this.world) do {
      scale = this.k; this.view.k = scale; this.view.dpr = this.dpr;
      await this.aliens!.prepare(this.view, () => !this.mounted);
    } while (this.mounted && this.k !== scale);
    this.bg = null;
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
    this.art?.stop();
    this.onBlur(); window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas?.removeEventListener('pointerdown', this.onPointer);
    this.canvas?.removeEventListener('pointerup', this.onUp);
    this.canvas?.removeEventListener('pointercancel', this.onCancel);
    this.canvas?.removeEventListener('lostpointercapture', this.onCancel);
    this.canvas?.removeEventListener('pointermove', this.onMove);
    this.canvas?.remove();
    this.worldToken++; this.world?.dispose(); this.world = null; this.stack?.remove();
    this.hud?.root.remove();
    stopAmbient(); this.dynamo.stop();
  }
  /** A new map: geometry, ground, machinery positions and the field layout (its HUD clearance) all follow it. */
  private setLevel(level: TdLevel) {
    this.geo = levelGeometry(level);
    this.battlefield.geo = this.geo; this.machinery.geo = this.geo;
    this.drops.clear();
    if (this.canvas) this.relayout(true);
  }
  /**
   * Lay out for the current size and HUD. While the build menu is open (and briefly after it closes, until the
   * HUD returns) a HUD change keeps the in-play layout when it still fits, so the battlefield never moves.
   */
  /** the D-pad steps pads as the map lies on screen: the 3D view always lies turret-left like the 2D landscape field, mirrored on some levels */
  private sendPadOrder(force = true) {
    const turned = this.world ? true : this.view.turned, mirrored = !!this.world?.mirrored, key = `${turned}${mirrored}`;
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
    this.L = layout(this.W, this.H, this.insets, this.hudControls, this.geo.level); this.hud?.resize(this.L, this.W); this.bg = null;
    this.view.turned = this.L.field.turned; this.view.rot = this.L.field.turned ? Math.PI / 2 : 0;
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
  /** The view a level would be drawn in now (its own layout clearance), for baking it ahead of time. */
  private viewFor(level: TdLevel): View {
    const f = layout(this.W, this.H, this.insets, this.hudControls, level).field;
    return { P: (x, y) => toScreen(f, { x, y }), rot: f.turned ? Math.PI / 2 : 0, turned: f.turned, k: f.k, dpr: this.dpr };
  }
  /**
   * In the menus: bake the level that A (or the auto-start) would start, at its in-game size, so it appears at once;
   * and make the menu pictures, the ones on screen first.
   */
  private readyMenu(s: TdSnapshot) {
    const gv = s.garage!, turned = this.view.turned;
    const tile = (i: number) => { const t = gv.levels[i]; return t ? BAKED_LEVELS[t.key] ?? null : null; };
    const quick = s.nextMaps?.[0] ? knownLevel(s.nextMaps[0]) : null, endless = s.nextMaps?.[1] ? knownLevel(s.nextMaps[1]) : null;
    if (gv.nextMap) void prefetchLevel(gv.nextMap);
    const next = gv.nextMap ? knownLevel(gv.nextMap) : null, campaign = tile(gv.campaignSel);
    const row = gv.rows[gv.sel]?.kind;
    const primary = gv.nextMap ? next
      : gv.page === 'campaign' ? (gv.levels[gv.levelSel]?.locked ? campaign : tile(gv.levelSel))
      : row === 'quick' ? quick : row === 'start' ? endless : campaign;
    if (primary) this.battlefield.prepare(primary, this.viewFor(primary), this.W, this.H);
    const centre = gv.page === 'campaign' ? gv.levelSel : gv.campaignSel;
    const order = [...gv.levels.keys()].sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre)).map(tile);
    // the ride-select cards get card-sized pictures (landscape-shaped on a narrow screen's one-column cards)
    const cardTurned = turned || this.W < NARROW_W;
    const cards = gv.page === 'modes' ? [campaign, quick, endless].filter((l): l is TdLevel => !!l).map((level) => ({ level, turned: cardTurned, big: true })) : [];
    const tiles = [primary, next, campaign, quick, endless].filter((l): l is TdLevel => !!l).map((level) => ({ level, turned }));
    // the campaign grid's tiles are landscape-shaped in every orientation
    const grid = order.filter((l): l is TdLevel => !!l).map((level) => ({ level, turned: true }));
    if (gv.page !== 'campaign') grid.length = 0;
    const wish: ArtWish[] = gv.page === 'campaign' ? [...tiles.slice(0, 1), ...grid, ...tiles.slice(1)] : [...cards, ...tiles, ...order.filter((l): l is TdLevel => !!l).map((level) => ({ level, turned }))];
    const key = wish.map((w) => `${levelKey(w.level)}${w.turned ? 'L' : 'P'}${w.big ? 'B' : ''}`).join(',');
    if (key !== this.artWish) { this.artWish = key; this.art?.want(wish); }
  }

  // ---------- coordinates ----------
  private P(x: number, y: number) { return this.world ? this.world.project(x, y) : toScreen(this.L.field, { x, y }); }
  private get k() { return this.world ? this.world.k : this.L.field.k; }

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
    const s = this.snap; if (!s || s.phase !== 'run' || s.over || py > this.L.UH) return;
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
    const w = this.world ? this.world.pick(px, py) : toWorld(this.L.field, { x: px, y: py });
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

  // ---------- background (cached per size) ----------
  private buildBg(): HTMLCanvasElement {
    const c = document.createElement('canvas'); c.width = this.canvas.width; c.height = this.canvas.height;
    const g = c.getContext('2d')!; g.scale(this.dpr, this.dpr);
    this.view.k = this.k; this.view.dpr = this.dpr;
    this.bgReal = this.battlefield.paint(g, this.view, this.W, this.H);
    if (!this.bgReal) this.vectorGround(g);
    return c;
  }
  /** Stand-in ground until a painting loads: rock, the road from the hive mouth, pad clearings and the turret apron. */
  private vectorGround(g: CanvasRenderingContext2D) {
    const W = this.W, H = this.H, k = this.k, mid = this.P(40, 56);
    const gr = g.createRadialGradient(mid.x, mid.y, 0, mid.x, mid.y, Math.max(W, H) * 0.75);
    gr.addColorStop(0, '#1d2230'); gr.addColorStop(0.6, '#141923'); gr.addColorStop(1, '#090c12');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 320; i++) { // rocks and scorch
      const x = hash(i * 3 + 1) * W, y = hash(i * 3 + 2) * H, r = hash(i * 3 + 3);
      g.fillStyle = r < 0.6 ? 'rgba(0,0,0,0.25)' : 'rgba(150,160,190,0.05)';
      g.beginPath(); g.ellipse(x, y, (1.5 + r * 4) * k, (1 + r * 2.5) * k, r * 6, 0, TAU); g.fill();
    }
    const hive = this.P(this.geo.level.hiveMouth.x, this.geo.level.hiveMouth.y), hg = g.createRadialGradient(hive.x, hive.y, 0, hive.x, hive.y, 60 * k);
    hg.addColorStop(0, 'rgba(70,24,100,0.7)'); hg.addColorStop(1, 'rgba(70,24,100,0)');
    g.fillStyle = hg; g.fillRect(0, 0, W, H);
    const path = () => { g.beginPath(); for (const line of this.geo.roads) line.forEach((p, i) => { const q = this.P(p.x, p.y); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    path(); g.strokeStyle = '#3b3328'; g.lineWidth = (this.geo.level.roadHalfWidth + this.geo.level.shoulder) * 2 * k; g.stroke();
    path(); g.strokeStyle = '#7a6448'; g.lineWidth = this.geo.level.roadHalfWidth * 2 * k; g.stroke();
    g.fillStyle = '#12080f'; g.beginPath(); g.arc(hive.x, hive.y, 8 * k, 0, TAU); g.fill();
    for (const lane of this.geo.lanes.slice(1)) { const m = this.P(lane.mouth.x, lane.mouth.y); g.beginPath(); g.arc(m.x, m.y, 8 * k, 0, TAU); g.fill(); }
    for (const p of this.geo.pads) { const q = this.P(p.x, p.y); g.fillStyle = '#4a3f33'; g.beginPath(); g.arc(q.x, q.y, 4.8 * k, 0, TAU); g.fill(); }
    const b = this.P(this.geo.base.x, this.geo.base.y);
    g.fillStyle = '#2a2620'; g.beginPath(); g.arc(b.x, b.y, (this.geo.level.turretR + 1) * k, 0, TAU); g.fill();
  }
  /** a regular polygon (n sides, radius r game units) lying on the 3D ground around (x, y), as a path */
  private groundPoly(g: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, a0: number) {
    g.beginPath();
    for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU, q = this.P(x + Math.cos(a) * r, y + Math.sin(a) * r); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }
    g.closePath();
  }
  private hex(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
    g.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + Math.PI / 6; i ? g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r) : g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath();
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
        for (let i = 0; i < 5 && room(); i++) { const a = Math.random() * TAU, v = (8 + Math.random() * 12) * k; this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * SQUASH - 4 * k, age: 0, life: 0.35 + Math.random() * 0.2, size: (0.3 + Math.random() * 0.25) * k, color: '', kind: 'ember', spin: Math.random() * TAU }); }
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
  /** A fuel-blooded red alien killed by fire bursts into flame: the painted ignition burst. */
  private fireBurst(x: number, y: number, size: number) {
    this.blasts.ignite(x, y, size * 2.4);
    this.shake = Math.max(this.shake, 0.3);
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
      } else if (p.kind === 'ember' && fxStrip('ember')) { // painted ember sprites, twinkling as they drift and cool
        const tw = 0.6 + 0.4 * Math.sin(p.age * 23 + (p.spin ?? 0)), w = p.size * 5;
        g.globalAlpha = f * tw; drawFx(g, 'ember', ((p.spin ?? 0) * 10) % 6, p.x - w / 2, p.y - w / 2, w, w); g.globalAlpha = 1;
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
        const c = COL[f.color], { x, y } = this.P(f.x, f.y);
        if (allowHitStop && !f.big) this.sfx.want('chitinCrunch', { minGapS: 0.05, vol: 0.7 });
        if (!this.world) this.burst(x, y, c, f.big ? (this.aliens?.ready ? 10 : 26) : 8, (f.big ? 40 : 26) * k, (f.big && !this.aliens?.ready ? 1 : 0.6) * k, f.big ? 0.6 : 0.45); // puppets: gibs carry heavy deaths
        if (f.big && !this.world) { // (3D: the alien's own gibs, ichor and fire carry its death)
          if (!f.fire) this.ring(x, y, c, 1 * k, 9 * k, 0.45); // a fire death bursts into painted flame instead
          // Killed in the fire: the smoke climbs away with the fire's soot instead of parking a grey cloud over the flames.
          for (let i = 0; i < 4; i++) this.particles.push(f.fire
            ? { x: x + (Math.random() - 0.5) * 3 * k, y, vx: (Math.random() - 0.5) * 4 * k, vy: -(5 + Math.random() * 4) * k, age: 0, life: 1.1, size: 1.4 * k, color: 'soot', kind: 'smoke' }
            : { x, y, vx: (Math.random() - 0.5) * 8 * k, vy: (Math.random() - 0.5) * 8 * k, age: 0, life: 1.2, size: 2 * k, color: '', kind: 'smoke' });
        }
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
        const { x, y } = this.P(f.x, f.y);
        if (!this.world) this.blasts.mortar(x, y, f.x, f.y, f.r, k, s.t);
        this.shake = Math.max(this.shake, 0.3);
      } else if (f.kind === 'boom' || f.kind === 'burst') {
        const { x, y } = this.P(f.x, f.y);
        if (this.world) { this.shake = Math.max(this.shake, 0.25); continue; } // 3D: the lava bomb's own burst and burning ground
        if (f.kind === 'burst') this.blasts.ignite(x, y, f.r * k * 2.6); // a red alien's ignition splashes its neighbours
        else this.blasts.fireball(x, y, f.r, k);
        // A fireball splashes burning embers outward; the ground fire (burnFx) and a hot flash (drawFx) do the rest.
        for (let i = 0; i < 10 && this.particles.length < 600; i++) {
          const a = Math.random() * TAU, v = (8 + Math.random() * 16) * k;
          this.particles.push({ x, y: y - k, vx: Math.cos(a) * v, vy: Math.sin(a) * v * SQUASH - 6 * k, age: 0, life: 0.45 + Math.random() * 0.35, size: (0.25 + Math.random() * 0.25) * k, color: '', kind: 'ember', spin: Math.random() * TAU });
        }
        // The impact throws up a little soot that climbs away, so it doesn't park a grey disc over the burning road.
        for (let i = 0; i < 2; i++) this.particles.push({ x: x + (Math.random() - 0.5) * 3 * k, y: y - k, vx: (Math.random() - 0.5) * 4 * k, vy: -(6 + Math.random() * 4) * k, age: 0, life: 0.9, size: 1.3 * k, color: 'soot', kind: 'smoke' });
        this.shake = Math.max(this.shake, 0.25);
      } else if (f.kind === 'baseHit') {
        this.shake = Math.max(this.shake, Math.min(1, 0.2 + f.dmg / 15));
        if (f.dmg >= 5) this.flash = { color: '#ff3020', a: Math.min(0.45, 0.12 + f.dmg / 60) };
        const b = this.P(this.geo.base.x, this.geo.base.y - 5); this.burst(b.x, b.y, '#ff7a5a', 8, 30 * k, 0.7 * k, 0.4);
      } else if (f.kind === 'beam') {
        this.flash = { color: COL.purple, a: Math.max(this.flash.a, 0.28) }; this.shake = Math.max(this.shake, 0.5);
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
    this.snap = s;
    if (s.level && s.level !== this.geo.level) this.setLevel(s.level);
    this.holdForMenu(!!s.workshop);
    if (this.insetsDirty) { this.insetsDirty = false; this.relayout(); }
    if (s.nextMaps) { const k = s.nextMaps.map(specKey).join(','); if (k !== this.prefetched) { this.prefetched = k; for (const m of s.nextMaps) void prefetchLevel(m); } }
    if (!this.L) this.relayout();
    if (s.garage) this.readyMenu(s);
    else if (this.artWish) { this.artWish = ''; this.art?.want([]); } // no menu art baking during play
    if (this.world) this.ensureWorld();
    else if (!this.bg) this.bg = this.buildBg();
    // A new level waits (sim `loading`) until its real ground is drawable (3D: its world is built); meanwhile the menu
    // frame stays up under the loading card. Usually the menu already baked it (2D), and the level appears at once.
    const world = this.world && this.worldBuilt === this.geo.level ? this.world : null;
    const waiting = !!s.loading && (this.world ? !world : !this.bgReal);
    if (!s.loading) this.readySent = false;
    else if (!waiting && !this.readySent) { this.readySent = true; cableRoutes(this.geo.level); this.send?.({ type: 'levelReady' }); } // routes are cached: plan them under the loading card
    const nowMs = performance.now(), run = s.phase === 'run' && !s.over && !s.loading;
    this.trackFrames(s, run, nowMs);
    if (run && this.tierSeen && s.tier !== this.tierSeen) { // a shift answers at once: clunk, turret rock, tier flash
      const dir = Math.sign(s.tier - this.tierSeen);
      this.sfx.want('clank', { vol: 0.9, pitch: dir > 0 ? 1.3 : 0.8 }, 10); this.shiftAt = nowMs; this.world?.shiftTier(dir);
    }
    this.tierSeen = run ? s.tier : 0;
    const intro = this.world?.director.introduces(s);
    const extras = { tip: this.tips.tip(s, intro ? { kind: intro.kind, element: intro.element } : null), shiftK: Math.max(0, 1 - (nowMs - this.shiftAt) / 600), perf: this.debugStats ? this.perfLine : '' };
    this.hud.render(s, this.L, this.W, waiting ? { progress: this.world ? this.worldProgress : this.battlefield.progress(this.geo.level) } : null, extras);
    if (waiting) { this.holdMenuFrame(); return; }
    this.heldDim = false;
    const g = this.g, k = this.k, L = this.L;
    const firstFrame = this.lastT < 0;
    const dt = this.lastT < 0 ? 0 : Math.max(0, Math.min(0.1, s.t - this.lastT));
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
      this.heldFrame = true; if (this.world) this.world.impact = 1; else this.flash = { color: '#fff6e0', a: Math.max(this.flash.a, 0.1) };
    } else this.heldFrame = false;

    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.world) {
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (world) world.shake = this.shake * this.comfort;
      world?.render(s, bike); this.sendPadOrder(false);
      const rc = this.recenter, free = world?.director.mode === 'free';
      if (rc && (rc.style.display !== 'none') !== free) {
        const R = this.L.area;
        rc.style.display = free ? 'block' : 'none'; rc.style.right = `${Math.max(8, this.W - (R.x + R.w) + 8)}px`; rc.style.top = `${Math.max(8, R.y + 8)}px`;
      }
    }
    else g.drawImage(this.bg!, 0, 0);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.hits = [];

    // camera shake (field only)
    this.shake = Math.max(0, this.shake - realDt * 2.5);
    // (3D: the world's camera shakes instead, and the overlay follows it through project())
    const sh = this.world ? 0 : this.shake * this.shake * 1.6 * k * this.comfort;
    g.save(); g.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);

    const { x: bx, y: by } = this.P(this.geo.base.x, this.geo.base.y), rot = this.view.rot;
    this.view.k = k; this.view.dpr = this.dpr;
    if (this.world) this.overlay3d(g, s, t, realDt, firstFrame, bx, by);
    else {
    this.battlefield.hive(g, this.view, s);
    // Shade and light the ground before actors: coloured silhouettes retain their contrast.
    this.battlefield.lighting(g, this.view, s, this.W, this.H);
    if (s.phase === 'run') {
      this.drawCables(g, s, bike);
      this.drawCulverts(g);
      this.drawBurns(g, s, dt);
      this.blasts.drawGround(g, this.view.P, k, s.t);
      this.aliens?.update(s, this.view, dt, (x, y, size) => this.fireBurst(x, y, size));
      this.aliens?.drawGround(g, this.view, t);
      this.odBlend = stepBlend(this.odBlend, s.overdrive && !s.over, realDt);
      this.trackDrops(s, firstFrame);
      for (const tw of s.towers) {
        const p = this.P(this.geo.pads[tw.pad].x, this.geo.pads[tw.pad].y), d = this.drops.get(tw.pad)!, age = s.t - d.at;
        const drop = dropDone(age, d.built ? HEAD_DELAY_S : 0) ? undefined : { level: d.level, from: d.from, built: d.built, age };
        this.contactShadow(g, p.x, p.y, k);
        if (!this.machinery.tower(g, tw, this.view, s, drop)) drawTower(g, { ...tw, angle: tw.angle + rot }, p.x, p.y, k, t, s.grid);
      }
      this.drawTowerFlames(g, s, t, dt);
      // aim line, from the muzzle along the turret's screen heading
      const muzzle = this.machinery.muzzle(this.view, s), aim = s.aimAngle + rot;
      g.strokeStyle = WEAPON_COLOR[s.weapon]; g.globalAlpha = s.targetId ? 0.18 : 0; g.lineWidth = Math.max(1, k * 0.3); g.setLineDash([2 * k, 2 * k]);
      const reach = (s.weapon === 'flame' ? s.flameRange : 100) * k;
      g.beginPath(); g.moveTo(muzzle.x, muzzle.y); g.lineTo(bx + Math.sin(aim) * reach, by - Math.cos(aim) * reach); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      // enemies, back to front: cut-out puppets, or the vector sprites until their frames exist
      const puppets = this.aliens?.ready ? this.aliens : null;
      if (puppets) puppets.draw(g, s, this.view, t, (e, h) => { const q = this.P(e.x, e.y); drawEnemy(g, e, q.x, q.y, k, h + rot, t); });
      puppets?.drawGibs(g, this.view, t);
      const live = new Set<number>(), marks: Array<() => void> = [];
      for (const e of [...s.enemies].sort((a, b) => a.y - b.y)) {
        live.add(e.id);
        const { x, y } = this.P(e.x, e.y);
        const prev = this.heading.get(e.id);
        let h = prev?.h ?? Math.atan2(by - y, bx - x);
        if (prev && Math.hypot(x - prev.x, y - prev.y) > 0.3) { const nh = Math.atan2(y - prev.y, x - prev.x); h = prev.h + angleLerp(prev.h, nh, 0.3); }
        this.heading.set(e.id, { x, y, h });
        if (!puppets) drawEnemy(g, e, x, y, k, h, t);
        // Markers wait for the world-UI pass, so a bridge deck never hides them.
        if (e.kind === 'boss') marks.push(() => this.bossTrick(g, e, s, x, y, h, t));
        if (e.id === s.targetId || e.id === s.lock?.id) marks.push(() => this.reticle(g, e, x, y, t, e.id === s.lock?.id));
        if (e.dazed) marks.push(() => this.daze(g, e, x, y, t));
      }
      for (const id of this.heading.keys()) if (!live.has(id)) this.heading.delete(id);
      drawBurnFlames(g, this.patches, this.view.P, k, s.t);
      this.drawDecks(g, s, t, puppets);
      this.drawBridgeCables(g, s);
      this.drawFx(g, s, muzzle, t);
      this.drawParticles(g);
      this.blasts.draw(g, k);
      this.drawWorldUi(g, s, t, marks);
      this.contactShadow(g, bx, by, k * 2.4);
      if (!this.machinery.base(g, this.view, s, bike)) drawBase(g, {
        x: bx, y: by, k, t, spin: bike.crankRevs * TAU * 0.5, grid: s.grid, color: this.color, hpFrac: s.baseHp / s.baseMaxHp, hurt: s.baseHurt,
        weapon: s.weapon, aim, swapK: s.swapLeft > 0 ? 1 - s.swapLeft / s.swapS : 1, muzzle: s.fx.some((f) => f.kind === 'tracer' && t - f.t0 < 0.05) ? 1 : 0, overdrive: s.overdrive,
        railCharge: s.railCharges / Math.max(1, s.railMaxCharges), flaming: s.flaming,
      });
      this.baseDamage(g, s, bx, by);
      if (s.weapon === 'rail' && s.swapLeft <= 0) this.railRing(g, s, bx, by, k, t);
      // Fireballs arc over everything, from the launcher.
      this.drawShells(g, s, muzzle);
      if (this.odBlend > 0.02) { // Overdrive: a white-hot muzzle that flares with each shot
        const shot = s.fx.some((f) => f.kind === 'tracer' && t - f.t0 < 0.05) ? 1 : 0, fl = 0.75 + 0.25 * Math.sin(t * 37);
        g.globalCompositeOperation = 'lighter';
        glowAt(g, '#ff8a2a', muzzle.x, muzzle.y, (5 + 4 * shot) * k * this.odBlend, 0.55 * fl);
        glowAt(g, '#fff4d0', muzzle.x, muzzle.y, (2 + 2 * shot) * k * this.odBlend, 0.8 * fl);
        g.globalCompositeOperation = 'source-over';
      }
    } else {
      this.drawPads(g, s, t);
      if (!this.machinery.base(g, this.view, s, bike)) drawBase(g, { x: bx, y: by, k, t, spin: bike.crankRevs * TAU * 0.5, grid: 0.5, color: this.color, hpFrac: 1, hurt: 99, weapon: 'gatling', aim: Math.sin(t * 0.5) * 0.6 + rot, swapK: 1, muzzle: 0, overdrive: false, railCharge: 0, flaming: false });
    }
    }
    this.stepParticles(realDt);
    this.blasts.step(realDt, k);
    g.restore();
    if (s.phase === 'run') for (const b of shimmerBands(this.wall, this.W, L.UH, this.odBlend)) { // heat haze at the edges
      const gr = b.x === 0 ? g.createLinearGradient(0, 0, b.w, 0) : b.y === 0 ? g.createLinearGradient(0, 0, 0, b.h) : g.createLinearGradient(b.x + b.w, 0, b.x, 0);
      gr.addColorStop(0, `rgba(255,140,50,${b.alpha})`); gr.addColorStop(1, 'rgba(255,140,50,0)');
      g.globalCompositeOperation = 'lighter'; g.fillStyle = gr; g.fillRect(b.x, b.y, b.w, Math.min(b.h, L.UH - b.y)); g.globalCompositeOperation = 'source-over';
    }

    // foreground UI (never under the HUD band)
    if (s.phase === 'run') {
      if (!this.hudControls) this.hits.push(...drawDock(g, s, L, bike.powerZone));
      if (s.workshop) this.hits.push(...drawConstruction(g, s, L, this.W, this.world ? (p) => this.P(p.x, p.y) : undefined));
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
    // full-screen flashes
    if (this.flash.a > 0) {
      g.globalAlpha = this.flash.a; g.fillStyle = this.flash.color; g.fillRect(0, 0, this.W, this.H); g.globalAlpha = 1;
      this.flash.a = Math.max(0, this.flash.a - realDt * 1.6);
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
    const live = new Set<number>(), marks: Array<() => void> = [];
    for (const e of s.enemies) {
      live.add(e.id);
      const { x, y } = this.P(e.x, e.y), lift = (e.flying ? 3 : 1) * k, prev = this.heading.get(e.id);
      let h = prev?.h ?? Math.atan2(by - y, bx - x);
      if (prev && Math.hypot(x - prev.x, y - prev.y) > 0.3) { const nh = Math.atan2(y - prev.y, x - prev.x); h = prev.h + angleLerp(prev.h, nh, 0.3); }
      this.heading.set(e.id, { x, y, h });
      if (e.kind === 'boss') marks.push(() => this.bossTrick(g, e, s, x, y - lift, h, t));
      if (e.id === s.targetId || e.id === s.lock?.id) marks.push(() => this.reticle(g, e, x, y - lift, t, e.id === s.lock?.id));
      if (e.dazed) marks.push(() => this.daze(g, e, x, y - lift, t));
    }
    for (const id of this.heading.keys()) if (!live.has(id)) this.heading.delete(id);
    this.drawParticles(g);
    this.drawWorldUi(g, s, t, marks);
    this.baseDamage(g, s, bx, by);
    if (s.weapon === 'rail' && s.swapLeft <= 0) this.railRing(g, s, bx, by, k, t);
  }
  /** Build the 3D world for the level the sim is on (once per level; a newer level cancels an older build). */
  private ensureWorld() {
    const world = this.world!, level = this.geo.level;
    if (this.worldLevel === level) return;
    this.worldLevel = level; this.worldBuilt = null; this.worldProgress = 0;
    const token = ++this.worldToken;
    if (this.L) world.setView(this.W, this.H, this.dpr, this.L.field, this.L.area);
    void world.load(level, () => token !== this.worldToken || !this.mounted, (p) => { if (token === this.worldToken) this.worldProgress = p; })
      .then((ok) => { if (ok && token === this.worldToken) this.worldBuilt = level; })
      .catch((err) => { console.error('3D battlefield failed to build', err); if (token === this.worldToken) this.worldBuilt = level; });
  }
  /**
   * Power cables from under the deck to each built tower (routes: render/cables.ts; painted bitmaps and the power
   * indicator: render/cableArt.ts). At ordinary power the cables are quiet with a steady green socket lamp per tower;
   * under power the lamps blink amber (red when the dynamo stalls); overclocked, cyan pulses run down the cables
   * with every pedal half-stroke; in Overdrive the cables go white-hot with gold pulses.
   */
  private drawCables(g: CanvasRenderingContext2D, s: TdSnapshot, bike: Readonly<BikeState>) {
    const k = this.k, speed = 55, H = cableHeat(this.odBlend), power = powerState(s.grid, s.stalled, s.overdrive);
    const n = this.pulseRevs === null ? 0 : strokeCrossings(this.pulseRevs, bike.crankRevs);
    this.pulseRevs = bike.crankRevs;
    if (lampLook(power, s.t).pulses) for (let i = 0; i < n; i++) this.pulses.push(s.t);
    this.pulses = this.pulses.filter((t0) => s.t >= t0 && (s.t - t0) * speed < 160).slice(-16);
    const bake = this.cableArt(s);
    if (!bake) return;
    if (bake.ground) blitCables(g, this.view, bake.ground, power, this.odBlend);
    const routes = cableRoutes(this.geo.level);
    g.save(); g.globalCompositeOperation = 'lighter';
    const pulseColor = power.kind === 'over' && this.odBlend < 0.5 ? '#7ff2ff' : H.pulseColor;
    const pulseA = power.kind === 'over' ? 0.3 + 0.4 * power.amount : 0.75;
    for (const tw of s.towers) {
      const c = routes.find((r) => r.pad === tw.pad); if (!c) continue;
      for (const t0 of this.pulses) {
        const f = (s.t - t0) * speed * H.pulseSpeed / c.length; if (f > 1) continue;
        const q = along(c.pts, c.length, f), p = this.P(q.x, q.y);
        glowAt(g, pulseColor, p.x, p.y, 1.3 * k * H.pulseSize, pulseA);
      }
    }
    g.restore();
    this.drawLamps(g, s, bake, power);
  }
  /** The socket lamp where each tower's cable enters its clearing. */
  private drawLamps(g: CanvasRenderingContext2D, s: TdSnapshot, bake: CableBake, power: PowerState) {
    const k = this.k, look = lampLook(power, s.t);
    for (const so of bake.sockets) {
      const p = this.P(so.at.x, so.at.y), on = look.on;
      // ok: a small steady pilot light; anything else throws a halo onto the ground around the socket
      const halo = power.kind === 'ok' ? 1.1 : 2.6;
      g.save(); g.globalCompositeOperation = 'lighter'; glowAt(g, look.color, p.x, p.y, halo * k * (0.6 + 0.4 * on), (power.kind === 'ok' ? 0.35 : 0.75) * on); g.restore();
      g.fillStyle = on > 0.3 ? mixHex(look.color, '#ffffff', 0.35 * on) : '#2a2622';
      g.beginPath(); g.arc(p.x, p.y, Math.max(1.2, (power.kind === 'ok' ? 0.24 : 0.36) * k), 0, TAU); g.fill();
    }
  }
  /** The painted cables for the built pads, re-painted when a tower is built or sold or the view changes. */
  private cableArt(s: TdSnapshot): CableBake | null {
    if (!s.towers.length) return null;
    const K = Math.max(8, Math.min(14, Math.round(this.k * this.dpr))), pads = s.towers.map((t) => t.pad).sort((a, b) => a - b);
    const key = `${this.geo.level.id}|${this.view.turned}|${K}|${pads.join(',')}`;
    if (this.cables?.key !== key || this.cablesLevel !== this.geo.level) {
      this.cables = bakeCables(this.geo.level, new Set(pads), K, lightFor(this.view.turned), key);
      this.cablesLevel = this.geo.level;
    }
    return this.cables;
  }
  /** Cables clamped along a bridge deck's side cross over the road below it, so they draw after the decks. */
  private drawBridgeCables(g: CanvasRenderingContext2D, s: TdSnapshot) {
    const b = this.cables?.bridge;
    if (!b || this.cablesLevel !== this.geo.level) return;
    blitCables(g, this.view, b, powerState(s.grid, s.stalled, s.overdrive), this.odBlend);
  }
  /** Steel covers where cables run under the road (forks and merges): drawn over the cables, so they pass beneath. */
  private drawCulverts(g: CanvasRenderingContext2D) {
    const plates = culvertPlates(this.geo.level);
    if (!plates.length) return;
    const k = this.k, rot = this.view.rot;
    for (const c of plates) {
      const q = this.P(c.x, c.y), a = c.across * k, l = c.along * k;
      g.save(); g.translate(q.x, q.y); g.rotate(c.angle + rot);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(-l / 2 + 0.4 * k, -a / 2 + 0.6 * k, l, a);
      g.fillStyle = '#3a3f44'; g.fillRect(-l / 2, -a / 2, l, a);
      g.strokeStyle = '#1b1e21'; g.lineWidth = Math.max(1, 0.3 * k);
      for (let i = 1; i < 5; i++) { const y = -a / 2 + a * i / 5; g.beginPath(); g.moveTo(-l / 2 + 0.4 * k, y); g.lineTo(l / 2 - 0.4 * k, y); g.stroke(); }
      g.strokeStyle = '#80868c'; g.lineWidth = Math.max(1, 0.25 * k); g.strokeRect(-l / 2, -a / 2, l, a);
      g.restore();
    }
  }
  /**
   * Bridge decks over the walkers below them: those show through as an x-ray outline in their brood colour, and
   * whatever is on the deck (walkers on the upper pass, gliders) is drawn again on top of it.
   */
  private drawDecks(g: CanvasRenderingContext2D, s: TdSnapshot, t: number, puppets: AlienLayer | null) {
    const ds = decks(this.geo.level);
    if (!ds.length || !this.battlefield.deck(g, this.view)) return;
    const k = this.k, top: EnemyView[] = [];
    for (const e of s.enemies) {
      if (!onDeck(ds, e, e.radius)) continue;
      if (e.flying || (e.lane ?? 0) > 0 || !underDeck(ds, e.progress * this.geo.roadLength)) { top.push(e); continue; }
      const q = this.P(e.x, e.y), pulse = 0.55 + 0.2 * Math.sin(t * 6 + e.id);
      g.save(); g.globalAlpha = pulse; g.strokeStyle = COL[e.element]; g.lineWidth = Math.max(1, 0.35 * k); g.setLineDash([0.9 * k, 0.6 * k]);
      g.beginPath(); g.arc(q.x, q.y, e.radius * k, 0, TAU); g.stroke(); g.restore();
    }
    if (!top.length) return;
    const rot = this.view.rot;
    if (puppets) puppets.drawLive(g, top, this.view, t, (e, h) => { const q = this.P(e.x, e.y); drawEnemy(g, e, q.x, q.y, k, h + rot, t); });
    else for (const e of top) { const q = this.P(e.x, e.y), h = this.heading.get(e.id)?.h ?? 0; drawEnemy(g, e, q.x, q.y, k, h, t); }
  }

  /** Burning road left by the fireballs: a charred scorch with glowing coals (layered flames draw over the actors). */
  private drawBurns(g: CanvasRenderingContext2D, s: TdSnapshot, dt: number) {
    this.patches = trackPatches(this.patches, s.burns, s.t);
    drawBurnGround(g, this.patches, this.view.P, this.k, s.t);
    // Embers spark up and drift; smoke rises as the fire dies. Rates are per second, so frame rate doesn't matter.
    const k = this.k;
    const shares = fireShares(this.patches);
    for (const [i, p] of this.patches.entries()) {
      const share = shares[i], heat = p.outT == null ? flameHeat(p.k) : 0, { x, y } = this.P(p.x, p.y), r = p.r * k;
      const embers = heat * share * 7 * dt, smoke = (p.outT == null ? (0.2 + 0.8 * (1 - p.k)) * share : Math.max(0, 0.8 - (s.t - p.outT) * 0.4)) * dt;
      if (Math.random() < embers && this.particles.length < 600) {
        const a = Math.random() * TAU, d = r * 0.6 * Math.sqrt(Math.random());
        this.particles.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * SQUASH - r * 0.3, vx: (Math.random() - 0.5) * 4 * k, vy: -(5 + Math.random() * 7) * k, age: 0, life: 0.8 + Math.random() * 0.8, size: (0.18 + Math.random() * 0.2) * k, color: '', kind: 'ember', spin: Math.random() * TAU });
      }
      if (Math.random() < smoke && this.particles.length < 560) {
        const a = Math.random() * TAU, d = r * 0.5 * Math.sqrt(Math.random());
        this.particles.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * SQUASH - r * 0.5, vx: (Math.random() - 0.5) * 1.5 * k, vy: -(4 + 2 * Math.random()) * k, age: 0, life: 1.4 + Math.random() * 0.8, size: r * 0.2, color: 'soot', kind: 'smoke' });
      }
    }
  }
  /** A soft shadow under machinery, falling downward with the top light, so towers sit in their clearings. */
  private contactShadow(g: CanvasRenderingContext2D, x: number, y: number, k: number) {
    const r = 4.4 * k, gr = g.createRadialGradient(x, y + r * 0.35, r * 0.2, x, y + r * 0.35, r * 1.15);
    gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(x, y + r * 0.35, r * 1.15, r * 0.9, 0, 0, TAU); g.fill();
  }
  /** Flame towers spray a short cone from the nozzle while they burn something. */
  private drawTowerFlames(g: CanvasRenderingContext2D, s: TdSnapshot, t: number, dt: number) {
    const k = this.k;
    for (const tw of s.towers) {
      if (tw.kind !== 'flamer' || s.grid <= 0) continue;
      const m = this.machinery.towerMuzzle(tw as TowerView, this.view, t), a = tw.angle + this.view.rot, L = tw.level;
      // Bursts: aim locked while it fires (sim), then a short cool-off; the fire travels out, then recedes into the mouth (blastFx).
      const age = tw.burstAt != null ? s.t - tw.burstAt : -1, dur = tw.burstS ?? 0;
      const firing = age >= 0 && age <= dur, range = TOWERS.flamer.range * LEVEL_RANGE[L - 1] * k, half = TOWERS.flamer.cone ?? 0.5;
      // The mouth's heat lights the pad and road around it: wider and hotter every level, flaring while it fires.
      const fl = 0.85 + 0.15 * Math.sin(t * 13 + tw.pad) * Math.sin(t * 7.3 + tw.pad * 2);
      g.save(); g.globalCompositeOperation = 'lighter';
      glowAt(g, L >= 5 ? '#ffd27a' : '#ff8a3a', m.x, m.y, (1.6 + 0.45 * L + (firing ? 2 : 0)) * k, (0.12 + 0.07 * L + (firing ? 0.2 : 0)) * fl * Math.min(1, s.grid));
      if (firing) { // a faint light under the jet; the flame itself is painted (blastFx)
        const lit = range * Math.min(1, age / FLAME_REACH_S), gr = g.createRadialGradient(m.x, m.y, 0, m.x, m.y, lit);
        gr.addColorStop(0, 'rgba(255,150,60,0.14)'); gr.addColorStop(1, 'rgba(255,60,20,0)');
        g.fillStyle = gr; g.beginPath(); g.moveTo(m.x, m.y); g.arc(m.x, m.y, lit, a - Math.PI / 2 - half, a - Math.PI / 2 + half); g.closePath(); g.fill();
      }
      g.restore();
      // The duckbill mouth is about 80 px of the 224 px rig, drawn at 8.4k per 136 px.
      this.blasts.burner(m.x, m.y, a, 80 * 8.4 * k / 136, L, k, dt > 0 ? Math.min(dt, 0.05) : 0, age >= 0 ? { age, dur, range } : undefined, tw.pad);
    }
  }

  private drawPads(g: CanvasRenderingContext2D, s: TdSnapshot, t: number) {
    const k = this.k, ws = s.workshop;
    for (const p of this.geo.pads) {
      const { x, y } = this.P(p.x, p.y), sel = ws?.pad === p.id, built = s.towers.find((q) => q.pad === p.id);
      if (sel) {
        const kind = built?.kind ?? ws!.rows[ws!.row]?.tower, lv = built ? Math.min(5, built.level + (ws!.rows[ws!.row]?.kind === 'upgrade' ? 1 : 0)) : 1;
        if (kind) {
          const rr = TOWERS[kind].range * LEVEL_RANGE[lv - 1] * k;
          const ring = () => this.world ? this.groundPoly(g, p.x, p.y, rr / k, 48, 0) : (g.beginPath(), g.arc(x, y, rr, 0, TAU));
          g.fillStyle = TOWER_ICON_COLOR[kind] + '14'; ring(); g.fill();
          g.strokeStyle = TOWER_ICON_COLOR[kind] + '88'; g.lineWidth = Math.max(1, k * 0.3); g.setLineDash([1.5 * k, 1.5 * k]);
          ring(); g.stroke(); g.setLineDash([]);
        }
        g.strokeStyle = '#ffd24a'; g.lineWidth = Math.max(2, k * 0.5);
        if (this.world) this.groundPoly(g, p.x, p.y, 3.4 + Math.sin(t * 6) * 0.2, 6, Math.PI / 6); else this.hex(g, x, y, (5.2 + Math.sin(t * 6) * 0.3) * k);
        g.stroke();
        if (!built && kind && !this.world) { g.globalAlpha = 0.45; drawTower(g, { pad: p.id, kind, level: 1, angle: 0, charge: 1, firedAt: -9 }, x, y, k, t, 1); g.globalAlpha = 1; }
      } else if (!built && s.phase === 'run') {
        // The build marker: a hex outline, brighter when a tower is affordable (3D: on the pad's own plate, only then)
        if (this.world) {
          if (s.scrap < 60) continue;
          g.strokeStyle = `rgba(255,210,74,${0.3 + 0.2 * Math.sin(t * 3 + p.id)})`; g.lineWidth = Math.max(1.5, k * 0.25);
          this.groundPoly(g, p.x, p.y, 2.75, 6, Math.PI / 6); g.stroke(); continue;
        }
        g.strokeStyle = s.scrap >= 60 ? `rgba(255,210,74,${0.45 + 0.25 * Math.sin(t * 3 + p.id)})` : 'rgba(255,255,255,0.18)';
        g.lineWidth = Math.max(1.5, k * 0.3); this.hex(g, x, y, 3.6 * k); g.stroke();
      }
    }
    if (ws?.pad === this.geo.basePad) { const b = this.P(this.geo.base.x, this.geo.base.y); g.strokeStyle = '#ffd24a'; g.lineWidth = Math.max(2, k * 0.5); g.beginPath(); g.arc(b.x, b.y, (this.geo.level.turretR + 1) * k, 0, TAU); g.stroke(); }
    if (s.padCursor >= 0 && !s.over) this.drawCursor(g, s, t);
  }
  /** The D-pad's pad cursor: brass corner brackets around the pad (or the base) and a tag for what A does there. */
  private drawCursor(g: CanvasRenderingContext2D, s: TdSnapshot, t: number) {
    const k = this.k, base = s.padCursor === this.geo.basePad, pad = base ? null : this.geo.pads[s.padCursor];
    if (!base && !pad) return;
    const c = base ? this.P(this.geo.base.x, this.geo.base.y) : this.P(pad!.x, pad!.y);
    const r = (base ? this.geo.level.turretR + 1.5 : 5.6) * k * (1 + 0.04 * Math.sin(t * 5)), arm = r * 0.42;
    g.save(); g.lineCap = 'square';
    for (const [w, col] of [[Math.max(4, k * 0.9), '#000a'], [Math.max(2, k * 0.45), TD.brass]] as const) {
      g.strokeStyle = col; g.lineWidth = w;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        g.beginPath(); g.moveTo(c.x + sx * r, c.y + sy * (r - arm)); g.lineTo(c.x + sx * r, c.y + sy * r); g.lineTo(c.x + sx * (r - arm), c.y + sy * r); g.stroke();
      }
    }
    const built = !base && s.towers.some((q) => q.pad === s.padCursor);
    const label = `A · ${base ? 'Repair' : built ? 'Upgrade' : 'Build'}`, font = getComputedStyle(g.canvas).fontFamily;
    g.font = `800 ${Math.round(Math.max(11, Math.min(14, k * 2.2)))}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(label).width + 12, th = Math.max(18, Math.min(22, k * 3.4)), ty = c.y - r - th / 2 - 4;
    g.fillStyle = '#120f0ce6'; g.strokeStyle = TD.edge; g.lineWidth = 1;
    g.beginPath(); g.rect(c.x - tw / 2, ty - th / 2, tw, th); g.fill(); g.stroke();
    g.fillStyle = TD.brass; g.fillText(label, c.x, ty + 0.5);
    g.restore();
  }

  /**
   * The Railgun's charge as a ring round the turret: it fills with banked watts, drains by what each shot spends
   * (each full pulse empties it), and pulses once a full pulse is ready.
   */
  private railRing(g: CanvasRenderingContext2D, s: TdSnapshot, x: number, y: number, k: number, t: number) {
    const r = k * 6.2, p = Math.max(0, Math.min(1, s.railProgress)), ready = p >= 1;
    g.save(); g.lineCap = 'round';
    g.strokeStyle = '#0009'; g.lineWidth = Math.max(4, k * 1.2);
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
    if (p > 0) {
      g.strokeStyle = COL.purple; g.lineWidth = Math.max(2.5, k * 0.8);
      g.globalAlpha = ready ? 0.75 + 0.25 * Math.sin(t * 7) : 0.85;
      if (ready) { g.shadowColor = COL.purple; g.shadowBlur = 12; }
      g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * p); g.stroke();
    }
    g.restore();
  }

  /** The turret's target gets a white reticle; a rider's lock gets a gold one that holds still. */
  /** Purple's shield plates ring the boss and fall away as they break; red's charge warning flashes ahead of it. */
  private bossTrick(g: CanvasRenderingContext2D, e: EnemyView, s: TdSnapshot, x: number, y: number, heading: number, t: number) {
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
    const charge = s.boss?.id === e.id ? s.boss.charge : null;
    if (charge && !this.world) { // (3D: the charge streak burns down the road itself, render3d/telegraph.ts)
      const pulse = charge === 'warn' ? 0.5 + 0.5 * Math.sin(t * 16) : 1, len = r * (charge === 'warn' ? 1.6 : 2.4);
      g.save(); g.globalAlpha = 0.35 + 0.5 * pulse; g.strokeStyle = COL.red; g.lineWidth = Math.max(2, this.k * 0.6);
      for (let i = 0; i < 3; i++) { // chevrons along its heading
        const d = r + len * (i / 3), cx = x + Math.cos(heading) * d, cy = y + Math.sin(heading) * d, w = r * 0.45;
        g.beginPath();
        g.moveTo(cx - Math.cos(heading) * w + Math.sin(heading) * w, cy - Math.sin(heading) * w - Math.cos(heading) * w);
        g.lineTo(cx, cy);
        g.lineTo(cx - Math.cos(heading) * w - Math.sin(heading) * w, cy - Math.sin(heading) * w + Math.cos(heading) * w);
        g.stroke();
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
  private drawShells(g: CanvasRenderingContext2D, s: TdSnapshot, muzzle: { x: number; y: number }) {
    const k = this.k, dt = 1 / 60;
    for (const sh of s.shells) {
      if (sh.tower) {
        // Launch from the barrel's mouth (the art's `muzzle` anchor at rest, so the barrel's recoil doesn't drag it).
        const a = this.towerOrigin(s, sh.pad, Infinity) ?? this.P(sh.x0, sh.y0), end = this.P(sh.x1, sh.y1), x = a.x + (end.x - a.x) * sh.k, y0 = a.y + (end.y - a.y) * sh.k;
        const lift = Math.sin(Math.PI * sh.k) * 20 * k, sc = 1 + 0.5 * Math.sin(Math.PI * sh.k);
        this.blasts.drawShell(g, x, y0, lift, sc, k, dt);
        continue;
      }
      const end = this.P(sh.x1, sh.y1), x = muzzle.x + (end.x - muzzle.x) * sh.k, y0 = muzzle.y + (end.y - muzzle.y) * sh.k;
      const lift = Math.sin(Math.PI * sh.k) * 12 * k, dLift = Math.cos(Math.PI * sh.k) * 12 * k * Math.PI; // d(lift)/dk
      g.save(); g.globalCompositeOperation = 'lighter'; glowAt(g, '#ff8a3a', x, y0 - lift, 2.6 * k, 0.45); g.restore(); // its light, under the pixels
      this.blasts.drawFireball(g, x, y0, lift, end.x - muzzle.x, end.y - muzzle.y - dLift, k, s.t);
    }
  }

  /** Where a tower's shot leaves its art (the manifest `muzzle` anchor), or null so the caller uses the sim's point. */
  private towerOrigin(s: TdSnapshot, pad: number | undefined, t: number) {
    const tw = pad === undefined ? undefined : s.towers.find((q) => q.pad === pad);
    return tw ? this.machinery.towerAnchor(tw as TowerView, this.view, t) : null;
  }
  /** Turret shots start at the muzzle; tower shots at their art's muzzle anchor (Prism crystal, Tesla orb). */
  private drawFx(g: CanvasRenderingContext2D, s: TdSnapshot, muzzle: { x: number; y: number }, t: number) {
    const k = this.k, rot = this.view.rot;
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const f of s.fx as Fx[]) {
      const age = t - f.t0, life = 1 - age / f.life;
      if (life <= 0) continue;
      if (f.kind === 'tracer') {
        g.strokeStyle = COL.blue; g.globalAlpha = life; g.lineWidth = Math.max(1, k * 0.45);
        const end = this.P(f.x1, f.y1), x0 = muzzle.x, y0 = muzzle.y, q = Math.min(1, age / f.life + 0.3);
        g.beginPath(); g.moveTo(x0 + (end.x - x0) * (q - 0.3), y0 + (end.y - y0) * (q - 0.3)); g.lineTo(x0 + (end.x - x0) * q, y0 + (end.y - y0) * q); g.stroke();
        g.globalAlpha = 1;
      } else if (f.kind === 'beam') {
        const a = f.angle + rot, ex = muzzle.x + Math.sin(a) * 160 * k, ey = muzzle.y - Math.cos(a) * 160 * k;
        // the pulse is as wide as the tier's beam (field units)
        g.strokeStyle = COL.purple; g.globalAlpha = life * 0.6; g.lineWidth = Math.max(2.5, (f.width ?? 1.5) * k) * life;
        g.beginPath(); g.moveTo(muzzle.x, muzzle.y); g.lineTo(ex, ey); g.stroke();
        g.strokeStyle = '#ffffff'; g.globalAlpha = life; g.lineWidth = 1.2 * k * life;
        g.beginPath(); g.moveTo(muzzle.x, muzzle.y); g.lineTo(ex, ey); g.stroke(); g.globalAlpha = 1;
      } else if (f.kind === 'zap') {
        g.strokeStyle = LIGHT.blue; g.globalAlpha = life; g.lineWidth = Math.max(1, k * 0.4);
        g.beginPath();
        const pts = f.pts.map((p, i) => i ? this.P(p.x, p.y) : this.towerOrigin(s, f.pad, t) ?? this.P(p.x, p.y));
        pts.forEach(({ x, y }, i) => {
          if (!i) { g.moveTo(x, y); return; }
          const pr = pts[i - 1];
          for (let j = 1; j < 5; j++) g.lineTo(pr.x + (x - pr.x) * j / 5 + (Math.random() - 0.5) * 2.2 * k, pr.y + (y - pr.y) * j / 5 + (Math.random() - 0.5) * 2.2 * k);
          g.lineTo(x, y);
        });
        g.stroke();
        for (const q of pts.slice(1)) glowAt(g, COL.blue, q.x, q.y, 2.5 * k, life);
        g.globalAlpha = 1;
      } else if (f.kind === 'lens') {
        const a = this.towerOrigin(s, f.pad, t) ?? this.P(f.x0, f.y0), b = this.P(f.x1, f.y1);
        g.strokeStyle = COL.purple; g.globalAlpha = life * 0.7; g.lineWidth = 2 * k * life;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
        g.strokeStyle = '#fff'; g.globalAlpha = life; g.lineWidth = 0.6 * k;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.globalAlpha = 1;
        glowAt(g, COL.purple, b.x, b.y, 3 * k, life);
      } else if (f.kind === 'boom' || f.kind === 'burst') { // the blast lights the ground around it (the shapes are painted sprites)
        const q = this.P(f.x, f.y), mortar = f.kind === 'boom' && f.mortar, hot = Math.max(0, 1 - age / (mortar ? 0.18 : 0.35));
        if (hot > 0) glowAt(g, mortar ? '#f4e65c' : '#ff7a2a', q.x, q.y, f.r * k * (mortar ? 0.9 : 1.1), hot * (mortar ? 0.35 : 0.4));
      }
    }
    // rail targeting laser
    if (s.laserId) {
      const e = s.enemies.find((q) => q.id === s.laserId);
      if (e) {
        const { x, y } = this.P(e.x, e.y), fl = 0.6 + 0.4 * Math.sin(t * 40);
        g.strokeStyle = COL.purple; g.globalAlpha = 0.5 * fl; g.lineWidth = Math.max(1, 0.6 * k);
        g.beginPath(); g.moveTo(muzzle.x, muzzle.y); g.lineTo(x, y); g.stroke(); g.globalAlpha = 1;
        glowAt(g, COL.purple, x, y, 2.4 * k, fl);
      }
    }
    g.globalCompositeOperation = 'source-over';
  }
}

function angleLerp(a: number, b: number, f: number) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d * f;
}
