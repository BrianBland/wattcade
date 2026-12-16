import type { BikeState, GameRenderer, InputState, Insets, Profile } from '../../../contracts';
import { play, unlockAudio, type SfxName } from '../../../audio/sfx';
import { createTrauma, damp, isReducedMotion, motionScale } from '../../../core/feel';
import { fmtDur, fmtJ, fmtW } from '../sim/econ';
import type { HamsterSnapshot } from '../sim/sim';
import { COMIC, FONT, FURS, TAU, glow, hamster, rr } from './draw';
import { SCENES, type Box, type SceneState } from './scenes';
import { clearLayers } from './backdrop';
import { layout, TICKER_H } from './layout';
import { inventoryArt } from './art';
import { NewsTicker } from './ticker';
import { nextFrame } from '../../kit/sliced';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; kind: 'confetti' | 'spark' | 'text' | 'seed' | 'fw'; color: string; text?: string; size: number; rot: number }
interface Rect { x: number; y: number; w: number; h: number }
type Font = (px: number, weight?: number) => string;

const CUE_GAP: Partial<Record<SfxName, number>> = { select: 0.05, buy: 0.05, shrine: 0.4, potion: 0.2 };
const C = {
  panel: '#140e24', panel2: '#0d0918', card: 'rgba(16,11,32,0.78)', line: 'rgba(255,255,255,0.08)',
  text: '#f4f0ff', dim: '#a49cc4', faint: '#a297b6', gold: '#ffcf4a', green: '#6dffb0', pink: '#ff5fa8', cyan: '#4fd6ff', red: '#ff6a7a',
};
const EFFECT_ICON: Record<string, string> = { seeds: '🌻', bpc: '🩹', tb: '💉', pre: '⚡', crash: '😵', ozem: '💊', mk: '🦍', tren: '💪', vial: '🧪', stack: '🐉', frenzy: '🌟', quads: '🦵', solidarity: '🤝' };
const monoFace = (m: number) => (m < 1.5 ? '🙂' : m < 3 ? '😐' : m < 5 ? '😑' : m < 8 ? '😶' : '🫥');
const ease = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);

/** Honest subtitle + on-target state for Golden Hamster and Roid Rage event cards (matches personal power profile targets). */
export function burstEventCopy(
  kind: 'golden' | 'rage',
  ev: { progress: number; need: number; targetW?: number | null; active?: boolean },
  hardZone: number,
): { sub: string; onTarget: boolean } {
  const onTarget = ev.active ?? (hardZone >= 4);
  const prog = `${Math.floor(ev.progress)}/${ev.need}s`;
  const target = ev.targetW != null ? `${ev.targetW} W+` : 'Power Z4+';
  if (kind === 'golden') {
    return {
      onTarget,
      sub: onTarget ? `ON TARGET! Keep sprinting!  ·  ${prog}` : `Sprint ${target} for ${ev.need}s  ·  ${prog}`,
    };
  }
  return {
    onTarget,
    sub: onTarget ? `ON TARGET! Out-pedal Gerald!  ·  ${prog}` : `Sprint ${target} for ${ev.need}s  ·  ${prog}  ·  Gerald found reverse.`,
  };
}

export class HamsterRenderer implements GameRenderer {
  private canvas!: HTMLCanvasElement;
  private g!: CanvasRenderingContext2D;
  private dpr = 1; private W = 800; private H = 600; private insetB = 0;
  private send?: (a: unknown) => void;
  private last = 0; private time = 0; private spin = 0; private hue = 0;
  private parts: Particle[] = [];
  private uiParts: Particle[] = [];
  private lastCue = -1; private lastBuy = -1; private deliveredAt = -Infinity; private lastOwned = -1; private lastToast = -1; private textAcc = 0;
  private prevEra = -1; private trans: { from: number; t0: number } | null = null; private eraBanner: { text: string; sub: string; t0: number } | null = null;
  private trauma = createTrauma(2.4); private scroll = 0; private shownBank = 0;
  private ticker = new NewsTicker();
  private tickerRect: Rect | null = null;
  private tabRects: Array<Rect & { i: number }> = [];
  private rowRects: Array<Rect & { i: number }> = [];
  private acceptRect: Rect | null = null;
  private latestRect: Rect | null = null;
  private listRect: Rect | null = null;
  private maxScroll = 0;
  private manualScroll = false;
  private selected = { tab: '', row: -1 };
  private tappedRow: number | null = null;
  private gesture: { id: number; x: number; y: number; lastY: number; dragged: boolean; row: number | null } | null = null;
  private point(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private inside(b: Rect, p: { x: number; y: number }) { return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h; }
  private scrollBy(delta: number) { this.manualScroll = true; this.scroll = Math.max(0, Math.min(this.maxScroll, this.scroll + delta)); }
  private onPointer = (e: PointerEvent) => {
    if (this.gesture) return;
    unlockAudio(); const p = this.point(e);
    if (this.tickerRect && this.inside(this.tickerRect, p)) { this.ticker.paused = !this.ticker.paused; return; }
    if (this.listRect && this.inside(this.listRect, p)) {
      e.preventDefault();
      this.gesture = { id: e.pointerId, x: p.x, y: p.y, lastY: p.y, dragged: false, row: this.rowRects.find(r => this.inside(r, p))?.i ?? null };
      this.canvas.setPointerCapture?.(e.pointerId); return;
    }
    if (this.latestRect && this.inside(this.latestRect, p)) { this.send?.({ type: 'latest' }); this.manualScroll = false; return; }
    if (this.acceptRect && this.inside(this.acceptRect, p)) { this.send?.({ type: 'accept' }); return; }
    for (const r of this.tabRects) if (this.inside(r, p)) { this.send?.({ type: 'tab', i: r.i }); return; }
  };
  private onMove = (e: PointerEvent) => {
    const g = this.gesture; if (!g || g.id !== e.pointerId) return;
    const p = this.point(e), wasDragged = g.dragged;
    g.dragged ||= Math.hypot(p.x - g.x, p.y - g.y) > 8;
    if (g.dragged) { e.preventDefault(); this.scrollBy((wasDragged ? g.lastY : g.y) - p.y); }
    g.lastY = p.y;
  };
  private onUp = (e: PointerEvent) => {
    const g = this.gesture; if (!g || g.id !== e.pointerId) return;
    const p = this.point(e), top = document.elementFromPoint?.(e.clientX, e.clientY);
    // Releasing a capture through a newly opened overlay must not buy a row.
    if (!g.dragged && Math.hypot(p.x - g.x, p.y - g.y) <= 8 && (!top || top === this.canvas) && this.listRect && this.inside(this.listRect, p)) {
      const row = this.rowRects.find(r => this.inside(r, p))?.i;
      if (row != null && row === g.row) { this.tappedRow = row; this.send?.({ type: 'row', i: row }); }
    }
    this.cancelGesture();
  };
  private onCancel = (e: PointerEvent) => { if (this.gesture?.id === e.pointerId) this.cancelGesture(); };
  private cancelGesture = () => {
    const id = this.gesture?.id; this.gesture = null;
    if (id != null && this.canvas?.hasPointerCapture?.(id)) this.canvas.releasePointerCapture(id);
  };
  private onVisibility = () => { if (document.hidden) this.cancelGesture(); };
  private onWheel = (e: WheelEvent) => {
    if (!this.listRect || !this.inside(this.listRect, this.point(e))) return;
    e.preventDefault(); this.scrollBy(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.listRect.h : 1));
  };

  private reducedMotion = false;
  private motion = 1;
  mount(container: HTMLElement, ctx: { profile: Readonly<Profile>; send?: (a: unknown) => void; insets?: Insets }) {
    this.send = ctx.send;
    this.reducedMotion = isReducedMotion(ctx.profile);
    this.motion = motionScale(ctx.profile);
    this.insetB = ctx.insets?.bottom ?? 0;
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block;background:#0b0812;touch-action:none';
    container.appendChild(this.canvas);
    this.canvas.addEventListener('pointerdown', this.onPointer);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onCancel);
    this.canvas.addEventListener('lostpointercapture', this.onCancel);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('blur', this.cancelGesture);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.g = this.canvas.getContext('2d')!;
    this.dpr = Math.min(2, globalThis.devicePixelRatio ?? 1);
    this.resize(container.clientWidth || 800, container.clientHeight || 600);
  }
  /** Set a line in each weight of the game's type (and a few emoji) once, a weight per frame: the first frame would
   *  otherwise look up every font at once (tens of ms on some systems) while the page is still riding to the portal. */
  async prepare() {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const g = c.getContext('2d');
    if (!g) return;
    for (const w of [500, 600, 700, 800, 900]) {
      g.font = `${w} 12px ${FONT}`; g.fillText('Aa0·—▲▼×≈…∞→↓⚡', 0, 4);
      await nextFrame();
    }
    g.fillText('🐹🔥💪🌟✨', 0, 4);
  }
  resize(w: number, h: number) { this.cancelGesture(); this.W = w; this.H = h; this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr); }
  setInsets(i: Insets) { this.insetB = i.bottom; }
  unmount() {
    this.cancelGesture(); this.canvas?.removeEventListener('pointerdown', this.onPointer);
    this.canvas?.removeEventListener('pointermove', this.onMove); this.canvas?.removeEventListener('pointerup', this.onUp);
    this.canvas?.removeEventListener('pointercancel', this.onCancel); this.canvas?.removeEventListener('lostpointercapture', this.onCancel);
    this.canvas?.removeEventListener('wheel', this.onWheel); window.removeEventListener('blur', this.cancelGesture);
    document.removeEventListener('visibilitychange', this.onVisibility); this.canvas?.remove();
    clearLayers();
  }

  render(snapshot: unknown, bike: Readonly<BikeState>, _input: Readonly<InputState>) {
    const s = snapshot as HamsterSnapshot, g = this.g;
    const now = performance.now() / 1000, dt = this.last ? Math.min(0.1, now - this.last) : 0.016; this.last = now;
    this.time += dt; this.hue = (this.hue + dt * 90) % 360;
    const vibes = new Set(s.vibesOn), stopped = !s.unionOn;
    const speed = (s.t > 0 ? s.cadence : bike.raw.cadence) / 60;
    this.spin += speed * TAU * dt;
    this.audio(s);
    // the counter eases toward the real bank (in log space so big jumps still feel smooth)
    if (this.shownBank <= 0 || s.bank < this.shownBank * 0.5 || s.bank <= 0) this.shownBank = s.bank;
    else this.shownBank = Math.exp(damp(Math.log(this.shownBank), Math.log(Math.max(1e-9, s.bank)), 10, dt));
    this.trauma.tick(dt);

    const W = this.W, H = this.H;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#0b0812'; g.fillRect(0, 0, W, H);
    const { scene, panel, UH } = layout(W, H, this.insetB); // foreground lives above the HUD band; backgrounds are stretched under it below
    const family = vibes.has('comic') ? COMIC : FONT;
    const F: Font = (px, weight = 600) => `${weight} ${px}px ${family}`;

    this.spawn(s, scene, panel, vibes, stopped, dt);

    // ---------- scene ----------
    g.save();
    const sh = this.trauma.offset(this.time, this.motion);
    let sx = sh.x * 16, sy = sh.y * 16;
    if (this.motion > 0 && (s.effects.some((e) => e.id === 'pre') || s.rage)) {
      sx += Math.sin(this.time * 53.7) * 1.6; sy += Math.cos(this.time * 41.3) * 1.6;
    }
    if (sx !== 0 || sy !== 0) g.translate(sx, sy);
    g.beginPath(); g.rect(scene.x, scene.y, scene.w, scene.h); g.clip();
    const st: SceneState = { delivery: Math.max(0, 1 - (this.time - this.deliveredAt) / 2.5), s, time: this.time, spin: this.spin, speed, vibes, strikeOn: s.strike?.phase === 'active', stopped, hue: this.hue };
    const tr = this.trans && this.time - this.trans.t0 < 2.4 ? this.trans : null;
    if (tr) {
      const p = (this.time - tr.t0) / 2.4, e = p * p * (3 - 2 * p), cx = scene.x + scene.w / 2, cy = scene.y + scene.h / 2;
      if (this.reducedMotion) {
        SCENES[s.era](g, scene, st);
        g.save(); g.globalAlpha = 1 - e; SCENES[tr.from](g, scene, st); g.restore();
      } else {
        g.save(); g.translate(cx, cy); g.scale(3 - 2 * e, 3 - 2 * e); g.translate(-cx, -cy); SCENES[s.era](g, scene, st); g.restore();
        g.save(); g.globalAlpha = 1 - e; g.translate(cx, cy); const k = 1 - 0.92 * e; g.scale(k, k); g.rotate(e * 1.5); g.translate(-cx, -cy); SCENES[tr.from](g, scene, st); g.restore();
      }
    } else SCENES[s.era](g, scene, st);
    this.vibeOverlays(g, scene, s, vibes);
    this.pepOverlays(g, scene, s);
    // depth vignette
    const vg = g.createRadialGradient(scene.x + scene.w / 2, scene.y + scene.h * 0.55, Math.min(scene.w, scene.h) * 0.35, scene.x + scene.w / 2, scene.y + scene.h * 0.55, Math.max(scene.w, scene.h) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)'); g.fillStyle = vg; g.fillRect(scene.x, scene.y, scene.w, scene.h);
    if (stopped) this.breakOverlay(g, scene, F);
    if (s.golden) this.drawGolden(g, s, scene);
    this.parts = this.drawParticles(g, this.parts, dt, F);
    this.drawHeader(g, s, scene, F);
    this.drawEvents(g, s, scene, F);
    this.drawToasts(g, s, scene, F);
    this.drawTicker(g, s, scene, F, dt);
    this.drawEraBanner(g, scene, F);
    g.restore();

    this.drawPanel(g, s, panel, F, dt);
    if (this.uiParts.length) {
      g.save(); g.beginPath(); g.rect(panel.x, panel.y, panel.w, panel.h); g.clip();
      this.uiParts = this.drawParticles(g, this.uiParts, dt, F);
      g.restore();
    }

    // keep backgrounds full-bleed: stretch the last rows above the HUD down over the band it covers
    const band = H - UH;
    if (band > 0.5) {
      const d = this.dpr, sy = Math.max(0, Math.round(UH * d) - 3);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(this.canvas, 0, sy, this.canvas.width, 3, 0, Math.round(UH * d), this.canvas.width, this.canvas.height - Math.round(UH * d));
    }
  }

  // ---------- bookkeeping ----------
  private audio(s: HamsterSnapshot) {
    if (this.lastCue < 0) { this.lastCue = s.cues.length ? s.cues[s.cues.length - 1].id : 0; return; }
    for (const c of s.cues) if (c.id > this.lastCue) { this.lastCue = c.id; play(c.name as SfxName, { minGapS: CUE_GAP[c.name as SfxName] }); }
  }
  private spawn(s: HamsterSnapshot, scene: Box, panel: Box, vibes: Set<string>, stopped: boolean, dt: number) {
    if (this.lastBuy < 0) this.lastBuy = s.buySeq;
    const hired = this.lastOwned >= 0 && s.totalOwned > this.lastOwned;
    if (hired) this.deliveredAt = this.time;
    this.lastOwned = s.totalOwned;
    if (s.buySeq > this.lastBuy) {
      this.lastBuy = s.buySeq;
      if (vibes.has('shake')) this.trauma.add(0.75);
      const row = this.rowRects.find((r) => r.i === s.row), cx = row ? row.x + 36 : panel.x + 40, cy = row ? row.y + row.h / 2 : panel.y + 120;
      for (let i = 0; i < 18; i++) { const a = Math.random() * TAU, v = 70 + Math.random() * 200; this.uiParts.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 70, life: 0, max: 0.65, kind: 'spark', color: i % 2 ? C.gold : '#fff', size: 3.2, rot: 0 }); }
      if (hired) for (let i = 0; i < 10; i++) { const a = Math.random() * TAU, v = 50 + Math.random() * 140; this.parts.push({ x: scene.x + scene.w * 0.26, y: scene.y + scene.h * 0.65, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 70, life: 0, max: 0.75, kind: 'spark', color: i % 2 ? C.gold : C.green, size: 3, rot: 0 }); }
      if (vibes.has('confetti') && !this.reducedMotion) for (let i = 0; i < 80; i++) this.parts.push({ x: scene.x + Math.random() * scene.w, y: scene.y - 10, vx: (Math.random() - 0.5) * 80, vy: 40 + Math.random() * 160, life: 0, max: 3, kind: 'confetti', color: `hsl(${Math.random() * 360},90%,60%)`, size: 7, rot: Math.random() * 6 });
    }
    for (const t of s.toasts) if (t.id > this.lastToast) {
      this.lastToast = t.id;
      if (t.kind === 'milestone' || t.kind === 'era') {
        this.trauma.add(t.kind === 'era' ? 0.65 : 0.25);
        this.firework(scene.x + scene.w * (0.2 + Math.random() * 0.6), scene.y + scene.h * (0.25 + Math.random() * 0.2), t.kind === 'era' ? 80 : 36);
      }
    }
    if (this.prevEra >= 0 && s.era !== this.prevEra) {
      this.trans = { from: this.prevEra, t0: this.time };
      this.eraBanner = { text: s.eraName.toUpperCase(), sub: s.eraBlurb, t0: this.time };
      for (let i = 0; i < 5; i++) this.firework(scene.x + scene.w * (0.15 + i * 0.17), scene.y + scene.h * 0.35, 60);
    }
    this.prevEra = s.era;
    if (s.rate > 0 && !stopped) {
      this.textAcc += dt;
      if (this.textAcc > 0.8) {
        this.textAcc = 0;
        this.parts.push({ x: scene.x + scene.w * (0.12 + Math.random() * 0.4), y: scene.y + scene.h * (0.55 + Math.random() * 0.15), vx: (Math.random() - 0.5) * 20, vy: -46, life: 0, max: 1.8, kind: 'text', color: s.glow ? C.gold : C.green, text: `+${fmtJ(s.rate * 0.8)}`, size: 15, rot: 0 });
      }
    }
    if (s.effects.some((e) => e.id === 'seeds') && Math.random() < dt * 25) this.parts.push({ x: scene.x + Math.random() * scene.w, y: scene.y, vx: 0, vy: 120 + Math.random() * 80, life: 0, max: 4, kind: 'seed', color: '#2a2a2a', size: 5, rot: Math.random() * 6 });
    if (s.golden && Math.random() < dt * 40) { const gp = this.goldenPos(s, scene); this.parts.push({ x: gp.x + (Math.random() - 0.5) * 30, y: gp.y, vx: (Math.random() - 0.5) * 60, vy: -Math.random() * 60, life: 0, max: 0.8, kind: 'spark', color: '#fff6a0', size: 2.5, rot: 0 }); }
  }
  private firework(x: number, y: number, n: number) {
    const hue = Math.random() * 360;
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = 60 + Math.random() * 220; this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 1.2 + Math.random() * 0.6, kind: 'fw', color: `hsl(${hue + Math.random() * 60},95%,65%)`, size: 2.6, rot: 0 }); }
  }
  private drawParticles(g: CanvasRenderingContext2D, list: Particle[], dt: number, F: Font): Particle[] {
    const keep: Particle[] = [];
    for (const p of list) {
      p.life += dt; if (p.life >= p.max) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += dt * 5;
      if (p.kind === 'fw' || p.kind === 'spark') { p.vy += 160 * dt; p.vx *= 0.99; }
      const a = 1 - p.life / p.max;
      g.globalAlpha = Math.max(0, a);
      if (p.kind === 'text') {
        g.font = F(p.size, 800); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeText(p.text ?? '', p.x, p.y);
        g.fillStyle = p.color; g.fillText(p.text ?? '', p.x, p.y);
      } else if (p.kind === 'confetti') { g.save(); g.translate(p.x + Math.sin(p.rot) * 10, p.y); g.rotate(p.rot); g.scale(1, Math.cos(p.rot * 1.7)); g.fillStyle = p.color; g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); g.restore(); }
      else if (p.kind === 'seed') { g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = '#333'; g.beginPath(); g.ellipse(0, 0, 3, 6, 0, 0, TAU); g.fill(); g.strokeStyle = '#ddd'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -5); g.lineTo(0, 5); g.stroke(); g.restore(); }
      else { g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, TAU); g.fill(); }
      keep.push(p);
    }
    g.globalAlpha = 1;
    return keep.length > 900 ? keep.slice(-900) : keep;
  }

  // ---------- scene overlays ----------
  private breakOverlay(g: CanvasRenderingContext2D, b: Box, F: Font) {
    g.fillStyle = 'rgba(6,4,14,0.55)'; g.fillRect(b.x, b.y, b.w, b.h);
    const w = Math.min(420, b.w - 40), x = b.x + (b.w - w) / 2, y = b.y + b.h * 0.4;
    this.glass(g, x, y, w, 96, 18);
    g.textAlign = 'center';
    g.font = F(34); g.fillText('💤', b.x + b.w / 2, y + 40);
    g.fillStyle = C.text; g.font = F(19, 800); g.fillText('The hamsters are on break', b.x + b.w / 2, y + 66);
    g.fillStyle = C.dim; g.font = F(13); g.fillText('They only run when you run. Pedal to resume.', b.x + b.w / 2, y + 86);
    g.textAlign = 'left';
  }
  private goldenPos(s: HamsterSnapshot, b: Box) {
    const gd = s.golden!, p = (this.time * 0.16 + gd.x) % 1;
    return { x: b.x + b.w * (0.1 + 0.8 * (p < 0.5 ? p * 2 : 2 - p * 2)), y: b.y + b.h * 0.42 + Math.sin(this.time * 7) * 8, flip: p >= 0.5 };
  }
  private drawGolden(g: CanvasRenderingContext2D, s: HamsterSnapshot, b: Box) {
    const gp = this.goldenPos(s, b), gd = s.golden!;
    g.save(); g.globalCompositeOperation = 'lighter'; glow(g, gp.x, gp.y, 70, 'rgba(255,210,80,A)', 0.45); g.restore();
    for (let i = 0; i < 8; i++) { const a = this.time * 1.5 + (i / 8) * TAU; g.strokeStyle = 'rgba(255,230,140,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(gp.x + Math.cos(a) * 34, gp.y + Math.sin(a) * 34); g.lineTo(gp.x + Math.cos(a) * 54, gp.y + Math.sin(a) * 54); g.stroke(); }
    hamster(g, gp.x - 2, gp.y + 20, 54, this.time * 20, { fur: FURS.golden, flip: gp.flip, shades: true, noShadow: true }, this.time);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.2)'; g.lineWidth = 6; g.beginPath(); g.arc(gp.x, gp.y, 44, 0, TAU); g.stroke();
    g.strokeStyle = C.gold; g.beginPath(); g.arc(gp.x, gp.y, 44, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, gd.progress / gd.need)); g.stroke();
  }
  private vibeOverlays(g: CanvasRenderingContext2D, b: Box, s: HamsterSnapshot, v: Set<string>) {
    const t = this.time;
    if (v.has('disco')) {
      const cx = b.x + b.w / 2, cy = b.y + 140;
      g.strokeStyle = '#888'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx, b.y); g.lineTo(cx, cy - 22); g.stroke();
      g.save(); g.beginPath(); g.arc(cx, cy, 22, 0, TAU); g.clip();
      for (let i = 0; i < 64; i++) { const col = i % 8, row = Math.floor(i / 8); g.fillStyle = `hsl(${(i * 47 + this.hue) % 360},20%,${55 + 40 * Math.abs(Math.sin(t * 3 + i))}%)`; g.fillRect(cx - 22 + ((col * 6 + t * 20) % 48) - 2, cy - 22 + row * 6, 5, 5); }
      g.restore();
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 10; i++) { const x = b.x + b.w * (0.5 + 0.45 * Math.sin(t * 0.7 + i * 2.1)), y = b.y + b.h * (0.5 + 0.4 * Math.cos(t * 0.9 + i * 1.3)); glow(g, x, y, 46, `hsla(${(i * 40 + this.hue) % 360},100%,60%,A)`, 0.25); }
      g.restore();
    }
    if (v.has('lasers')) {
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineWidth = 3;
      for (let i = 0; i < 6; i++) { const ox = i % 2 ? b.x + b.w : b.x, a = (i % 2 ? Math.PI : 0) + (i % 2 ? 1 : -1) * (0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.3 + i))); g.strokeStyle = `hsla(${[120, 300, 180][i % 3]},100%,60%,0.7)`; g.beginPath(); g.moveTo(ox, b.y + b.h); g.lineTo(ox + Math.cos(a) * b.w * 1.5, b.y + b.h - Math.abs(Math.sin(a)) * b.w * 1.5); g.stroke(); }
      g.restore();
    }
    if (v.has('tesla') && s.unionOn) {
      g.save(); g.strokeStyle = '#d0e4ff'; g.shadowColor = '#7ab0ff'; g.shadowBlur = 14; g.lineWidth = 2;
      for (let k = 0; k < 2; k++) if (Math.random() < 0.5) {
        let x = b.x + b.w * (0.1 + Math.random() * 0.8), y = b.y + 120; g.beginPath(); g.moveTo(x, y);
        for (let i = 0; i < 10; i++) { x += (Math.random() - 0.5) * 40; y += b.h * 0.06; g.lineTo(x, y); }
        g.stroke();
      }
      g.restore();
    }
    if (s.mono > 1.5) { g.fillStyle = `rgba(200,180,140,${Math.min(0.16, (s.mono - 1.5) / 50)})`; g.fillRect(b.x, b.y, b.w, b.h); }
    if (v.has('fried')) {
      g.save(); g.globalCompositeOperation = 'overlay'; g.fillStyle = 'rgba(255,90,0,0.45)'; g.fillRect(b.x, b.y, b.w, b.h);
      g.globalCompositeOperation = 'color-dodge'; g.fillStyle = 'rgba(90,40,0,0.5)'; g.fillRect(b.x, b.y, b.w, b.h); g.restore();
      g.font = '28px sans-serif'; const em = ['😂', '💯', '🔥', '👌', '🅱️'];
      for (let i = 0; i < 7; i++) g.fillText(em[i % em.length], b.x + b.w * ((i * 0.37 + 0.1) % 1), b.y + b.h * ((i * 0.53 + 0.2) % 1));
    }
    if (v.has('crt')) {
      g.fillStyle = 'rgba(0,0,0,0.22)'; for (let y = b.y; y < b.y + b.h; y += 3) g.fillRect(b.x, y, b.w, 1);
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,0,60,0.03)'; g.fillRect(b.x + 1, b.y, b.w, b.h); g.fillStyle = 'rgba(0,120,255,0.03)'; g.fillRect(b.x - 1, b.y, b.w, b.h); g.restore();
    }
  }
  private pepOverlays(g: CanvasRenderingContext2D, b: Box, s: HamsterSnapshot) {
    const has = (id: string) => s.effects.some((e) => e.id === id);
    if (has('pre') && !this.reducedMotion) { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; for (let i = 0; i < 16; i++) { const y = b.y + ((i * 97 + this.time * 30) % b.h), x = b.x + b.w - ((this.time * 1400 + i * 211) % (b.w + 300)); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 120, y); g.stroke(); } }
    if (has('crash')) { g.fillStyle = 'rgba(60,60,70,0.4)'; g.fillRect(b.x, b.y, b.w, b.h); }
    if (has('tren') || s.rage) {
      const p = this.reducedMotion ? 0.3 : 0.35 + 0.25 * Math.sin(this.time * (s.rage ? 12 : 5));
      const vg = g.createRadialGradient(b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) * 0.3, b.x + b.w / 2, b.y + b.h / 2, Math.max(b.w, b.h) * 0.7);
      vg.addColorStop(0, 'rgba(255,0,0,0)'); vg.addColorStop(1, `rgba(220,0,0,${p})`); g.fillStyle = vg; g.fillRect(b.x, b.y, b.w, b.h);
    }
    if (s.glow) { g.save(); g.globalCompositeOperation = 'lighter'; glow(g, b.x + b.w * 0.3, b.y + b.h * 0.65, b.w * 0.6, 'rgba(255,210,60,A)', 0.3); g.restore(); }
    if (s.trial?.phase === 'active') { g.fillStyle = 'rgba(80,160,255,0.1)'; g.fillRect(b.x, b.y, b.w, b.h); }
    if (s.strike?.phase === 'active') { g.fillStyle = 'rgba(120,0,0,0.16)'; g.fillRect(b.x, b.y, b.w, b.h); }
  }

  // ---------- HUD ----------
  private glass(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 14, border = C.line) {
    g.save(); g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 18; g.shadowOffsetY = 4;
    g.fillStyle = C.card; rr(g, x, y, w, h, r); g.fill(); g.restore();
    g.strokeStyle = border; g.lineWidth = 1; rr(g, x + 0.5, y + 0.5, w - 1, h - 1, r); g.stroke();
    g.fillStyle = C.text;
  }
  private bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frac: number, fill: string | CanvasGradient, glowCol?: string) {
    g.fillStyle = 'rgba(255,255,255,0.08)'; rr(g, x, y, w, h, h / 2); g.fill();
    const fw = Math.max(h, w * Math.max(0, Math.min(1, frac)));
    if (frac <= 0) return;
    g.save(); if (glowCol) { g.shadowColor = glowCol; g.shadowBlur = 10; }
    g.fillStyle = fill; rr(g, x, y, fw, h, h / 2); g.fill(); g.restore();
    g.fillStyle = 'rgba(255,255,255,0.25)'; rr(g, x + 2, y + 1, fw - 4, h * 0.35, h * 0.2); g.fill();
  }
  private drawHeader(g: CanvasRenderingContext2D, s: HamsterSnapshot, b: Box, F: Font) {
    const pad = 12, narrow = b.w < 560;
    const lw = narrow ? b.w - pad * 2 : Math.min(360, b.w * 0.5 - pad * 1.5), lx = b.x + pad, ly = b.y + pad;
    // bank card
    this.glass(g, lx, ly, lw, 92);
    g.save(); g.translate(lx + 16, ly + 44);
    const bankTxt = fmtJ(this.shownBank);
    g.font = F(Math.min(36, lw / 9), 900);
    const tg = g.createLinearGradient(0, -30, 0, 4); tg.addColorStop(0, '#fff6c8'); tg.addColorStop(1, C.gold);
    g.shadowColor = 'rgba(255,200,60,0.5)'; g.shadowBlur = 12; g.fillStyle = tg; g.fillText(bankTxt, 0, 0);
    g.restore();
    // rate pill
    const rateTxt = `⚡ ${s.rate >= 0 ? '+' : ''}${fmtW(s.rate)}`;
    g.font = F(13, 800); const rw = g.measureText(rateTxt).width + 18;
    g.fillStyle = s.rate < 0 ? 'rgba(255,90,110,0.2)' : 'rgba(109,255,176,0.16)'; rr(g, lx + 14, ly + 54, rw, 22, 11); g.fill();
    g.fillStyle = s.rate < 0 ? C.red : C.green; g.fillText(rateTxt, lx + 23, ly + 70);
    g.font = F(12, 500); g.fillStyle = C.dim;
    g.save(); g.beginPath(); g.rect(lx + rw + 20, ly + 50, lw - rw - 26, 30); g.clip(); g.fillText(s.equiv, lx + rw + 22, ly + 70); g.restore();
    g.font = F(10.5, 600); g.fillStyle = C.faint;
    g.fillText(`🐹 ${fmtW(s.hamRate)}   🦵 ${fmtW(s.legRate)}   ·   Z${s.zone}  ${Math.round(s.cadence)} rpm`, lx + 16, ly + 86);
    // meters card
    const mw = narrow ? lw : b.w - lw - pad * 3, mx = narrow ? lx : lx + lw + pad, my = narrow ? ly + 100 : ly;
    if (mw < 160) return;
    this.glass(g, mx, my, mw, 92);
    const ix = mx + 14, iw = mw - 28;
    g.font = F(10.5, 800); g.fillStyle = C.dim; g.fillText('🌌 KARDASHEV', ix, my + 20);
    g.font = F(15, 900); g.fillStyle = C.text; g.textAlign = 'right'; g.fillText(s.k.toFixed(2), ix + iw, my + 21); g.textAlign = 'left';
    const kn = (k: number) => Math.max(0, Math.min(1, (k + 0.6) / 3.6));
    const kg = g.createLinearGradient(ix, 0, ix + iw, 0); kg.addColorStop(0, '#7a5aff'); kg.addColorStop(0.45, C.cyan); kg.addColorStop(0.72, C.gold); kg.addColorStop(1, C.pink);
    this.bar(g, ix, my + 27, iw, 9, kn(s.k), kg, 'rgba(120,200,255,0.6)');
    g.font = F(8.5, 700); g.fillStyle = C.faint;
    for (const [k, lab] of [[0, 'I'], [1, 'PLANET'], [2, 'STAR'], [3, 'GALAXY']] as const) { const tx = ix + iw * kn(k); g.fillRect(tx, my + 38, 1, 4); g.textAlign = k === 3 ? 'right' : 'center'; g.fillText(lab, k === 3 ? tx + 1 : tx, my + 50); }
    g.textAlign = 'left';
    const frac = (s.mono - 1) / Math.max(0.01, s.monoCap - 1);
    g.font = F(10.5, 800); g.fillStyle = C.dim; g.fillText(`${monoFace(s.mono)} MIND-NUMBING`, ix, my + 68);
    const trend = s.monoTrend > 0 ? 'stay boring ▲' : s.monoTrend < 0 ? 'too exciting ▼' : '';
    g.font = F(15, 900); g.fillStyle = C.text; g.textAlign = 'right'; g.fillText(`×${s.mono.toFixed(2)}`, ix + iw, my + 69);
    g.font = F(9.5, 700); g.fillStyle = s.monoTrend < 0 ? C.red : '#e8d8a8'; g.fillText(`${trend}  cap ×${s.monoCap}`, ix + iw - 58, my + 68); g.textAlign = 'left';
    const mg = g.createLinearGradient(ix, 0, ix + iw, 0); mg.addColorStop(0, '#a8987a'); mg.addColorStop(1, s.monoTrend < 0 ? '#ff8a6a' : '#ffe6a0');
    this.bar(g, ix, my + 74, iw, 9, frac, mg);
    if (s.monoTrend > 0) { // barber-pole shimmer while building
      g.save(); rr(g, ix, my + 74, iw * Math.max(0, Math.min(1, frac)), 9, 4.5); g.clip();
      g.fillStyle = 'rgba(255,255,255,0.18)'; for (let k = -2; k < iw / 10 + 2; k++) { const sx = ix + k * 10 + ((this.time * 20) % 10); g.beginPath(); g.moveTo(sx, my + 83); g.lineTo(sx + 5, my + 83); g.lineTo(sx + 10, my + 74); g.lineTo(sx + 5, my + 74); g.fill(); }
      g.restore();
    }
    // effect chips
    let cx = b.x + pad; const cy = (narrow ? my : ly) + 100;
    for (const e of s.effects) {
      const label = `${EFFECT_ICON[e.id] ?? '✨'} ${e.label}`;
      g.font = F(11, 800); const tw = g.measureText(label).width + 40;
      if (cx + tw > b.x + b.w - pad) break;
      const col = e.mult < 1 ? 'rgba(255,90,110,0.85)' : e.kind === 'leg' ? 'rgba(79,150,255,0.85)' : e.kind === 'nodecay' || e.kind === 'cheap' ? 'rgba(80,200,140,0.85)' : 'rgba(170,90,255,0.85)';
      g.fillStyle = col; rr(g, cx, cy, tw, 24, 12); g.fill();
      g.fillStyle = '#fff'; g.fillText(label, cx + 10, cy + 16);
      const rx = cx + tw - 14, ry = cy + 12, k = Math.max(0, e.left / e.total);
      g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 2.5; g.beginPath(); g.arc(rx, ry, 7, 0, TAU); g.stroke();
      g.strokeStyle = '#fff'; g.beginPath(); g.arc(rx, ry, 7, -Math.PI / 2, -Math.PI / 2 + TAU * k); g.stroke();
      cx += tw + 6;
    }
  }

  private drawEvents(g: CanvasRenderingContext2D, s: HamsterSnapshot, b: Box, F: Font) {
    this.acceptRect = null;
    let y = b.y + (b.w < 560 ? 240 : 140);
    const w = Math.min(460, b.w - 24), x = b.x + (b.w - w) / 2;
    const card = (accent: string, icon: string, title: string, sub: string, frac: number | null, pulse = false, offer = false) => {
      const h = offer ? 96 : frac == null ? 78 : 94;
      this.glass(g, x, y, w, h, 16, accent);
      g.save(); rr(g, x, y, w, h, 16); g.clip();
      const ag = g.createLinearGradient(x, 0, x + w * 0.5, 0); ag.addColorStop(0, accent.replace(')', ',0.28)').replace('rgb', 'rgba')); ag.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = ag; g.fillRect(x, y, w, h); g.restore();
      const sc = pulse && !this.reducedMotion ? 1 + 0.08 * Math.sin(this.time * 8) : 1;
      g.save(); g.translate(x + 32, y + 36); g.scale(sc, sc); g.font = F(30); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(icon, 0, 10); g.restore();
      g.textAlign = 'left';
      g.font = F(15, 900); g.fillStyle = C.text; this.wrap(g, title, x + 62, y + 26, w - 78, 16, 1);
      g.font = F(12, 500); g.fillStyle = C.dim; this.wrap(g, sub, x + 62, y + (offer ? 64 : 45), w - 78 - (offer ? 116 : 0), 14, 2);
      if (frac != null) this.bar(g, x + 62, y + 76, w - 78, 9, frac, accent, accent);
      const r = { x, y, w, h }; y += h + 8; return r;
    };
    if (s.rage) {
      const { sub, onTarget } = burstEventCopy('rage', s.rage, s.hardZone);
      card(onTarget ? 'rgb(109,255,176)' : 'rgb(255,70,90)', '😡', `ROID RAGE — ${Math.ceil(s.rage.left)}s`, sub, s.rage.progress / s.rage.need, !onTarget);
    }
    if (s.golden) {
      const { sub, onTarget } = burstEventCopy('golden', s.golden, s.hardZone);
      card(onTarget ? 'rgb(109,255,176)' : 'rgb(255,207,74)', '🌟', `GOLDEN HAMSTER — ${Math.ceil(s.golden.left)}s`, sub, s.golden.progress / s.golden.need, !onTarget);
    }
    if (s.spin) {
      const on = s.cadence >= s.spin.rpm;
      card('rgb(120,220,255)', '🚴', `SPIN CLASS — ${Math.ceil(s.spin.left)}s`, on ? `That's it! Keep spinning  ·  ${Math.floor(s.spin.progress)}/${s.spin.need}s` : `Easy gear, spin ${s.spin.rpm}+ rpm (you're at ${Math.round(s.cadence)})`, s.spin.progress / s.spin.need, !on);
    }
    if (s.strike) {
      if (s.strike.phase === 'warn') card('rgb(255,140,70)', '📢', `Union meeting… strike in ${Math.ceil(s.strike.left)}s`, 'When they walk out, hold power Z3+ to carry the grid.', null, true);
      else card('rgb(255,110,70)', '✊', `STRIKE! ${Math.ceil(s.strike.left)}s — hamsters at 10%`, `Hold power Z3+ to break it  ·  ${Math.floor(s.strike.progress)}/${s.strike.need}s`, s.strike.progress / s.strike.need);
    }
    if (s.trial) {
      if (s.trial.phase === 'offer') {
        const r = card('rgb(79,180,255)', '💉', `CLINICAL TRIAL · ${Math.ceil(s.trial.left)}s`, `${fmtDur(s.trial.duration)} · ${Math.round(s.trial.ftpFraction * 100)}% FTP · ERG`, null, true, true);
        const bw = 104, bx = r.x + r.w - bw - 12, by = r.y + 42;
        const bg = g.createLinearGradient(0, by, 0, by + 44); bg.addColorStop(0, '#6ac8ff'); bg.addColorStop(1, '#2a8ad8');
        g.fillStyle = bg; rr(g, bx, by, bw, 44, 12); g.fill();
        g.fillStyle = '#fff'; g.font = F(13, 900); g.textAlign = 'center'; g.fillText('Accept  (Z)', bx + bw / 2, by + 27); g.textAlign = 'left';
        this.acceptRect = { x: bx, y: by, w: bw, h: 44 };
      } else card('rgb(79,180,255)', '🧪', `TRIAL IN PROGRESS — ${Math.ceil(s.trial.left)}s`, `ERG holds the watts. Keep the cranks turning · compliance ${Math.round(s.trial.compliance * 100)}%`, s.trial.compliance);
    }
  }
  private drawToasts(g: CanvasRenderingContext2D, s: HamsterSnapshot, b: Box, F: Font) {
    const list = s.toasts.slice(b.w >= 560 ? -2 : -1);
    let y = b.y + b.h - 50 - list.length * 34;
    for (const t of list) {
      const age = s.t - t.t, a = age > 6 ? Math.max(0, 7 - age) : Math.min(1, age * 4), slide = (1 - ease(age * 4)) * 24;
      g.globalAlpha = a; g.font = F(13, 700);
      const tw = Math.min(b.w - 24, g.measureText(t.text).width + 28), x = b.x + (b.w - tw) / 2, yy = y + slide;
      const border = t.kind === 'milestone' ? 'rgba(255,207,74,0.6)' : t.kind === 'bad' ? 'rgba(255,90,110,0.6)' : t.kind === 'era' ? 'rgba(200,120,255,0.7)' : t.kind === 'event' ? 'rgba(79,214,255,0.5)' : C.line;
      this.glass(g, x, yy, tw, 28, 14, border);
      g.fillStyle = t.kind === 'milestone' ? C.gold : t.kind === 'bad' ? '#ffb0b8' : t.kind === 'era' ? '#e8c0ff' : C.text;
      g.save(); g.beginPath(); g.rect(x + 8, yy, tw - 16, 28); g.clip(); g.fillText(t.text, x + 14, yy + 19); g.restore();
      y += 34;
    }
    g.globalAlpha = 1;
  }
  private drawTicker(g: CanvasRenderingContext2D, s: HamsterSnapshot, b: Box, F: Font, dt: number) {
    const h = TICKER_H, y = b.y + b.h - h, badge = b.w < 480 ? 106 : 116;
    this.tickerRect = { x: b.x, y, w: b.w, h };
    g.fillStyle = '#171323'; g.fillRect(b.x, y, b.w, h);
    g.fillStyle = '#786039'; g.fillRect(b.x, y, b.w, 1);
    g.fillStyle = '#e6c77c'; g.fillRect(b.x + 5, y + 6, badge - 5, h - 12);
    g.fillStyle = '#302538'; g.font = F(b.w < 480 ? 9 : 10, 900);
    g.fillText(this.ticker.paused ? 'NEWS PAUSED' : 'HAMSTER NEWS', b.x + 12, y + 20);
    g.font = F(8, 700); g.fillText(this.ticker.paused ? 'TAP TO RESUME' : 'TRUTH, AS BUDGETED', b.x + 12, y + 32);
    const x = b.x + badge + 10, width = Math.max(1, b.w - badge - (this.reducedMotion ? 20 : 64));
    g.font = F(13, 600);
    const frame = this.ticker.frame(s.news, dt, width, text => g.measureText(text).width, this.reducedMotion);
    g.save(); g.beginPath(); g.rect(x, y, width, h); g.clip();
    g.fillStyle = '#ffe8a8'; g.fillText(frame.text, x + frame.offset, y + 27);
    g.restore();
    if (!this.reducedMotion) {
      const cx = b.x + b.w - 22;
      g.fillStyle = this.ticker.paused ? C.gold : C.dim;
      if (this.ticker.paused) { g.beginPath(); g.moveTo(cx - 4, y + 15); g.lineTo(cx + 6, y + 22); g.lineTo(cx - 4, y + 29); g.closePath(); g.fill(); }
      else { g.fillRect(cx - 5, y + 16, 3, 12); g.fillRect(cx + 2, y + 16, 3, 12); }
    }
  }
  private drawEraBanner(g: CanvasRenderingContext2D, b: Box, F: Font) {
    if (!this.eraBanner || this.time - this.eraBanner.t0 > 4.5) return;
    const p = (this.time - this.eraBanner.t0) / 4.5, a = p < 0.08 ? p / 0.08 : p > 0.8 ? (1 - p) * 5 : 1;
    const cx = b.x + b.w / 2, cy = b.y + b.h * 0.45;
    g.save(); g.globalAlpha = a;
    if (!this.reducedMotion) {
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 16; i++) { const an = this.time * 0.4 + (i / 16) * TAU; g.fillStyle = `hsla(${(this.hue + i * 22) % 360},100%,60%,0.12)`; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, b.w, an, an + 0.12); g.closePath(); g.fill(); }
      g.restore();
    }
    const sc = this.reducedMotion ? 1 : 0.7 + 0.3 * ease(p * 6);
    g.translate(cx, cy); g.scale(sc, sc); g.textAlign = 'center';
    g.font = F(14, 900); g.fillStyle = C.dim; g.fillText('NEW ERA UNLOCKED', 0, -44);
    g.font = F(Math.min(54, b.w / 11), 900);
    const tg = g.createLinearGradient(-200, 0, 200, 0); tg.addColorStop(0, `hsl(${this.hue},100%,70%)`); tg.addColorStop(1, `hsl(${(this.hue + 120) % 360},100%,70%)`);
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeText(this.eraBanner.text, 0, 6);
    g.fillStyle = tg; g.fillText(this.eraBanner.text, 0, 6);
    g.font = F(16, 600); g.fillStyle = C.text; g.fillText(this.eraBanner.sub, 0, 36);
    g.restore(); g.textAlign = 'left';
  }

  // ---------- shop panel ----------
  private drawPanel(g: CanvasRenderingContext2D, s: HamsterSnapshot, p: Box, F: Font, dt: number) {
    const bg = g.createLinearGradient(0, p.y, 0, p.y + p.h); bg.addColorStop(0, C.panel); bg.addColorStop(1, C.panel2);
    g.fillStyle = bg; g.fillRect(p.x, p.y, p.w, p.h);
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(p.x, p.y, 1, p.h);
    // logo: a tiny spinning wheel + gradient wordmark
    const lx = p.x + 18, ly = p.y + 26;
    g.strokeStyle = C.gold; g.lineWidth = 2.5; g.beginPath(); g.arc(lx + 9, ly - 6, 10, 0, TAU); g.stroke();
    g.lineWidth = 1.5; for (let i = 0; i < 4; i++) { const a = this.spin + (i / 4) * TAU; g.beginPath(); g.moveTo(lx + 9, ly - 6); g.lineTo(lx + 9 + Math.cos(a) * 10, ly - 6 + Math.sin(a) * 10); g.stroke(); }
    g.font = F(20, 900);
    const wg = g.createLinearGradient(lx + 26, 0, lx + 200, 0); wg.addColorStop(0, C.gold); wg.addColorStop(1, C.pink);
    g.fillStyle = wg; g.fillText('HAMSTERGRID', lx + 26, ly);
    g.font = F(11, 600); g.fillStyle = C.dim;
    g.fillText(`${s.eraName}  ·  ${s.totalOwned} rodents & contraptions${s.seeds ? `  ·  🌻 ${s.seeds}` : ''}`, lx, ly + 20);
    // tabs (segmented control)
    this.tabRects = [];
    const tx = p.x + 10, ty = p.y + 56, tw = p.w - 20, th = 50, n = s.tabs.length, cw = tw / n;
    g.fillStyle = 'rgba(255,255,255,0.05)'; rr(g, tx, ty, tw, th, 12); g.fill();
    s.tabs.forEach((t, i) => {
      const x = tx + i * cw, sel = t.id === s.tab;
      if (sel) { const sg = g.createLinearGradient(0, ty, 0, ty + th); sg.addColorStop(0, '#5a3aa8'); sg.addColorStop(1, '#3a2478'); g.fillStyle = sg; rr(g, x + 3, ty + 3, cw - 6, th - 6, 9); g.fill(); g.strokeStyle = 'rgba(255,207,74,0.6)'; g.lineWidth = 1; rr(g, x + 3.5, ty + 3.5, cw - 7, th - 7, 9); g.stroke(); }
      g.textAlign = 'center';
      g.globalAlpha = sel ? 1 : 0.75; inventoryArt(g, t.id === 'gens' ? 'gen:0' : `tab:${t.id}`, x + cw / 2 - 12, ty + 3, 24); g.globalAlpha = 1;
      g.font = F(cw < 80 ? 9 : 10, 800); g.fillStyle = sel ? '#fff' : C.dim; g.fillText(t.label, x + cw / 2, ty + 40);
      g.textAlign = 'left';
      if (t.badge) { g.fillStyle = C.pink; g.beginPath(); g.arc(x + cw - 10, ty + 9, 4.5, 0, TAU); g.fill(); g.strokeStyle = C.panel; g.lineWidth = 2; g.stroke(); }
      this.tabRects.push({ x, y: ty, w: cw, h: th, i });
    });
    const label = s.tabs.find((t) => t.id === s.tab)?.label ?? '';
    // list
    const market = s.tab === 'market';
    const introH = market ? 68 : 0;
    if (market) {
      const yy = ty + th + 9;
      g.fillStyle = '#2e2437'; rr(g, p.x + 10, yy, p.w - 20, 58, 8); g.fill();
      inventoryArt(g, 'pep:stock', p.x + 17, yy + 7, 42);
      g.fillStyle = '#eacb8d'; g.font = F(p.w < 360 ? 11 : 13, 900); g.fillText('GERALD’S UNLICENSED SUPPLY', p.x + 65, yy + 23);
      g.fillStyle = '#c4b4ca'; g.font = F(11, 600); g.fillText('No receipts. No questions. No refunds.', p.x + 65, yy + 42);
    }
    const ly0 = ty + th + 18 + introH, lh = p.y + p.h - ly0, rh = s.tab === 'rebirth' ? 192 : market ? 124 : 104, gap = 7;
    this.latestRect = null;
    if (s.tab === 'gens' && s.items.length > 4) {
      const r = { x: p.x + p.w - 102, y: ty + th + 2, w: 92, h: 26 };
      this.latestRect = r;
      g.fillStyle = '#e6c784'; g.font = F(11, 800); g.textAlign = 'right'; g.fillText('Latest unlock ↓', r.x + r.w - 4, r.y + 17); g.textAlign = 'left';
    }
    g.font = F(10, 800); g.fillStyle = C.faint; g.fillText(label.toUpperCase(), p.x + 14, ly0 + 2);
    const listY = ly0 + 10, listH = lh - 10;
    const target = Math.max(0, Math.min(s.row * (rh + gap) + rh / 2 - listH / 2, s.items.length * (rh + gap) - listH + 8));
    this.listRect = { x: p.x, y: listY, w: p.w, h: Math.max(0, listH) };
    this.maxScroll = Math.max(0, s.items.length * (rh + gap) - listH + 8);
    if (this.selected.tab !== s.tab) { this.scroll = 0; this.manualScroll = false; this.cancelGesture(); }
    else if (this.selected.row !== s.row && this.tappedRow !== s.row) this.manualScroll = false;
    this.selected = { tab: s.tab, row: s.row }; this.tappedRow = null;
    this.scroll = Math.max(0, Math.min(this.maxScroll, this.scroll));
    if (!this.manualScroll) this.scroll = damp(this.scroll, Math.max(0, target), 12, dt);
    this.rowRects = [];
    g.save(); g.beginPath(); g.rect(p.x, listY, p.w, listH); g.clip();
    const cheap = s.effects.some((e) => e.kind === 'cheap');
    s.items.forEach((it, i) => {
      const y = listY + 4 + i * (rh + gap) - this.scroll; if (y + rh < listY || y > p.y + p.h) return;
      const x = p.x + 10, w = p.w - 20, sel = i === s.row, owned = it.owned === true;
      const usable = it.can && !it.locked;
      // card
      g.fillStyle = sel ? 'rgba(120,90,220,0.22)' : 'rgba(255,255,255,0.035)'; rr(g, x, y, w, rh, 14); g.fill();
      if (sel) { g.save(); g.shadowColor = s.armed ? C.red : 'rgba(255,207,74,0.6)'; g.shadowBlur = 12; g.strokeStyle = s.armed ? C.red : C.gold; g.lineWidth = 2; rr(g, x + 1, y + 1, w - 2, rh - 2, 13); g.stroke(); g.restore(); }
      else { g.strokeStyle = usable ? 'rgba(109,255,176,0.25)' : C.line; g.lineWidth = 1; rr(g, x + 0.5, y + 0.5, w - 1, rh - 1, 14); g.stroke(); }
      g.globalAlpha = it.locked ? 0.45 : 1;
      // Bespoke illustrations use the same palette and character drawing as the world.
      const ix = x + 10, iy = y + 13, is = 52;
      g.fillStyle = sel ? '#46364f' : '#2c2336'; rr(g, ix, iy, is, is, 10); g.fill();
      if (it.locked) { g.fillStyle = C.dim; g.font = F(28, 800); g.fillText('?', ix + 18, iy + 36); }
      else { g.save(); rr(g, ix, iy, is, is, 10); g.clip(); inventoryArt(g, it.key, ix, iy, is); g.restore(); }
      if (typeof it.owned === 'number' && it.owned > 0) {
        g.font = F(11, 800); g.fillStyle = '#decfae'; g.textAlign = 'center'; g.fillText(`${it.owned} owned`, ix + is / 2, y + 81); g.textAlign = 'left';
      }
      const tx2 = ix + is + 12, costW = 100;
      const textW = w - (tx2 - x) - 12;
      g.fillStyle = it.on === false && owned ? C.dim : C.text; g.font = F(15, 800);
      this.wrap(g, it.name, tx2, y + 23, textW, 16, 1);
      g.fillStyle = it.benefit ? '#b9dcc9' : '#d2c4dd'; g.font = F(12, 650);
      this.wrap(g, it.benefit ?? it.desc, tx2, y + 46, it.benefit ? textW - costW - 6 : textW, 15, s.tab === 'rebirth' ? 7 : market ? 3 : 2);
      if (it.flavor) { g.fillStyle = '#b5a5bd'; g.font = F(11, 500); this.wrap(g, it.flavor, tx2, y + 81, textW, 13, 2); }
      if (it.tag && !it.benefit) {
        g.font = F(9, 800); g.fillStyle = '#c7ad80'; this.wrap(g, it.tag, tx2, y + (market ? 112 : 92), textW - costW - 8, 12, 1);
      }
      // cost column
      const cx2 = x + w - costW - 8;
      if (it.key.startsWith('vibe:') && owned) {
        const on = !!it.on, sw = 46, sx = cx2 + costW - sw, sy = y + 74;
        g.fillStyle = on ? C.green : 'rgba(255,255,255,0.15)'; rr(g, sx, sy, sw, 26, 13); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(on ? sx + sw - 13 : sx + 13, sy + 13, 10, 0, TAU); g.fill();
      } else if (!it.locked) {
        g.font = F(13, 900); const cw2 = Math.min(costW, g.measureText(it.costLabel).width + 18), px = cx2 + costW - cw2, py = y + (it.benefit ? 34 : rh - 30);
        if (usable) { const cg = g.createLinearGradient(0, py, 0, py + 26); cg.addColorStop(0, cheap && it.key.startsWith('gen:') ? '#9affd0' : '#7affb8'); cg.addColorStop(1, '#2ac87a'); g.fillStyle = cg; }
        else g.fillStyle = 'rgba(255,255,255,0.07)';
        rr(g, px, py, cw2, 26, 13); g.fill();
        g.fillStyle = usable ? '#062a18' : C.red; g.textAlign = 'center'; g.fillText(it.costLabel, px + cw2 / 2, py + 18); g.textAlign = 'left';
        const eta = s.rate > 0 ? (it.cost - s.bank) / s.rate : Infinity;
        if (!usable && it.cost > 0 && it.cost > s.bank && eta < 86400) {
          g.font = F(10.5, 700); g.fillStyle = C.faint; g.textAlign = 'right';
          g.fillText(`⏳ ${fmtDur(eta)}`, cx2 + costW, y + (it.benefit ? 70 : rh - 2)); g.textAlign = 'left';
        } else if (usable && it.ten?.can) {
          g.font = F(11, 800); g.fillStyle = C.green; g.textAlign = 'right'; g.fillText(`×10 · ${it.ten.costLabel}`, cx2 + costW, y + (it.benefit ? 70 : rh - 2), costW); g.textAlign = 'left';
        } else if (usable && it.key.startsWith('gen:') && sel) { g.font = F(10, 800); g.fillStyle = C.green; g.textAlign = 'right'; g.fillText('Buy 1', cx2 + costW, y + (it.benefit ? 70 : rh - 2)); g.textAlign = 'left'; }
      }
      // progress toward affordability
      if (!usable && !it.locked && it.cost > 0 && !owned) {
        const k = Math.max(0, Math.min(1, s.bank / it.cost));
        g.fillStyle = 'rgba(255,255,255,0.06)'; rr(g, x + 10, y + rh - 5, w - 20, 3, 1.5); g.fill();
        g.fillStyle = 'rgba(255,207,74,0.6)'; rr(g, x + 10, y + rh - 5, (w - 20) * k, 3, 1.5); g.fill();
      }
      g.globalAlpha = 1;
      const hitY = Math.max(listY, y), hitEnd = Math.min(p.y + p.h, y + rh);
      if (hitEnd > hitY) this.rowRects.push({ x, y: hitY, w, h: hitEnd - hitY, i });
    });
    g.restore();
    if (this.maxScroll > 0 && listH > 0) {
      const thumbH = Math.max(24, listH * listH / (listH + this.maxScroll));
      g.fillStyle = 'rgba(223,203,167,.45)'; rr(g, p.x + p.w - 5, listY + this.scroll / this.maxScroll * (listH - thumbH), 3, thumbH, 1.5); g.fill();
    }
    // scroll fades
    const fade = (y0: number, up: boolean) => { const fg = g.createLinearGradient(0, y0, 0, y0 + (up ? 24 : -24)); fg.addColorStop(0, C.panel2); fg.addColorStop(1, 'rgba(13,9,24,0)'); g.fillStyle = fg; g.fillRect(p.x + 1, up ? y0 : y0 - 24, p.w, 24); };
    if (this.scroll > 4) fade(listY, true);
    if (s.items.length * (rh + gap) - this.scroll > listH) fade(p.y + p.h, false);
  }
  private wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, lh: number, maxLines: number) {
    const words = text.split(' '); let line = '', n = 0;
    const drawLine = (value: string, truncated: boolean) => {
      let fitted = value;
      while (fitted.length && g.measureText(fitted + (truncated ? '…' : '')).width > w) { fitted = fitted.slice(0, -1); truncated = true; }
      g.fillText(fitted.trimEnd() + (truncated ? '…' : ''), x, y + n * lh);
    };
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (g.measureText(test).width > w && line) {
        if (n === maxLines - 1) { drawLine(line, true); return; }
        drawLine(line, false); n++; line = words[i];
      } else line = test;
    }
    if (line) drawLine(line, false);
  }
}
