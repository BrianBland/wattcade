// The run camera (owner: Run): a wide follow (v5b: ~14 u across a landscape iPad, the hero 1/6 of the band), leads
// along his travel (the faster he goes, the further left he sits), frames vertically toward where he is going (his
// landing, his next victim, the foes ahead), zooms out WIDE_STEPS whole art pixels when a move cannot be framed, holds
// still through hitstop and keeps a boss's whole body under the HUD panels. Every offset is × motionScale by the
// caller. Pure: the caller passes the play band.
import { damp } from '../../../../core/feel';
import type { Camera, FoePlace, Framing, HeroPose } from './types';
import { BOSS_GAP, HERO_DRAW, HORIZON_RISE, VIEW_H, VIEW_W, WIDE_STEPS } from './tune';

/** The render surface in CSS px: the play band runs from `top` (under the timeline strip) to `bottom` (above the
 *  deck and the shell's HUD inset). The stage covers the whole surface; the camera centre is `bottom / 2`.
 *  `clearTop`: a CSS y the HUD's panels reach down to over the band (a boss's head stays under it). */
export type CamView = {
  w: number;
  h: number;
  top: number;
  bottom: number;
  px: number;
  clearTop?: number;
  /** v8's lean HUD: the world runs on to `bottom` (the screen's edge), but the hero's ground stays above this CSS y
   *  (the reels stand under it). Absent: `bottom`. */
  foot?: number;
  /** Units of play height and least width this view shows, and where the shot's middle sits in it (VIEW_H, VIEW_W, FOCUS_AT). */
  viewH?: number;
  viewW?: number;
  focus?: number;
};
/** The band the actors play in: from under the HUD's top to where the hero's ground must stop. */
const footOf = (v: CamView) => v.foot ?? v.bottom;
const focusOf = (v: CamView) => v.top + (footOf(v) - v.top) * (v.focus ?? FOCUS_AT);
export type CamInput = {
  dt: number;
  hero: HeroPose;
  /** Where the current air move comes down, if airborne. */
  landing: { x: number; y: number } | null;
  /** Where the hero will be ~0.5 s from now (the plan). */
  ahead?: { x: number; y: number };
  /** The next victim the blade is heading for (world feet), if any. */
  target?: { x: number; y: number };
  /** Hero speed (u/s). */
  speed: number;
  foes: readonly FoePlace[];
  /** Juice shake in CSS px (already × motion), and a zoom punch to add (fraction, already × motion). */
  shakeX: number;
  shakeY: number;
  punch: number;
  /** A boss to keep framed (boss stages): its feet, height and width (u). */
  boss?: { x: number; y: number; h: number; w: number };
  /** Hitstop: the whole presentation holds (the camera and its shake offset stay where the hit froze them). */
  frozen?: boolean;
  /** v8: a boss room (run/arena.ts): the shot holds the whole room, its deck where the road was, and only pans when
   *  the screen is too narrow for it. `viewH`/`viewW`: the units it has to show. */
  room?: { x0: number; x1: number; y: number; viewH: number; viewW: number };
  /** v8: a tower (run/tower.ts): the shot holds its width, `k` 0..1 of the way there, and climbs with him. */
  hall?: { cx: number; half: number; k: number };
  /** Motion scale: at 0 the cut to a room's zoom is not eased. */
  motion?: number;
};

/** Margins (u) the hero keeps from the band's bottom and top edges. */
const FOOT_M = 0.32,
  HEAD_M = 0.3;
/** Screen fraction the hero sits at, at rest and at full speed: the left-centre third, with the road ahead open. The
 *  follow leads by his smoothed speed (the spring's lag), so he really sits there (he drifted to 0.39-0.49 before). */
const HERO_AT = 0.36,
  HERO_AT_FAST = 0.3;
/** The follow spring's rate (1/s); its steady lag at speed v is v / FOLLOW_K. */
const FOLLOW_K = 6;
/** Where the middle of the shot sits in the band (0 top, 1 bottom): a little low, so the hero plays in the darker
 *  stage band under the far plate's bright sky (Paint's play band, NOTES.md). */
export const FOCUS_AT = 0.6;
/** The least screen fraction the hero keeps on his left when a boss pulls the frame forward. */
const HERO_MIN = 0.14;
/** v8 boss rooms: how fast the shot settles on the room (1/s), and how long its change of zoom takes (s). */
const ROOM_K = 3.2,
  PULL_S = 0.9;
/** Hero height plus the hood/halo above it (u). */
const HEAD = 1.15 * HERO_DRAW;

/** Art pixels per world unit at rest for a band: VIEW_H units fill its height (and at least VIEW_W units its width,
 *  for portrait), rounded so baked art blits 1:1. */
export function baseU(v: CamView) {
  const byH = (footOf(v) - v.top) / (v.viewH ?? VIEW_H) / v.px,
    byW = v.w / (v.viewW ?? VIEW_W) / v.px;
  return Math.max(4, Math.round(Math.min(byH, byW)));
}
/** Art px per unit for a boss stage: the boss's whole body, plus a margin, fits between the HUD panels and the
 *  band's bottom, and the hero (14 % in from the left) plus the boss (BOSS_GAP past him, `w` wide) fit across
 *  (never closer than the base zoom). */
export function bossU(v: CamView, h: number, w = 0) {
  const top = Math.max(v.top, v.clearTop ?? v.top);
  const across = w > 0 ? Math.floor(v.w / ((w + BOSS_GAP + 1.6) / (1 - HERO_MIN)) / v.px) : Infinity;
  return Math.max(4, Math.min(baseU(v), across, Math.floor((footOf(v) - top) / (h + 0.75) / v.px)));
}

/** CSS y of a grounded hero's feet once the shot has settled: feet..head centred on the shot's focus. */
const groundOf = (v: CamView, zoom: number) => focusOf(v) + (HEAD / 2) * zoom;

/** CSS y of a boss room's deck: low in the frame, just over the reels, so the giant and the sky have the height (a tall
 *  screen shares what it has left over between the street under the deck and the sky). */
export const deckOf = (v: CamView, zoom: number, viewH: number) => footOf(v) - 0.32 * zoom - 0.3 * Math.max(0, footOf(v) - v.top - viewH * zoom);

/** The Paint seam (`RunFrame.framing`): band edges, the settled floor line and the horizon in stage art px, and the
 *  world the stage shows, for art px per unit `u` (the camera's, or `baseU(v)` at rest). */
export function framingOf(v: CamView, u = baseU(v)): Framing {
  const band = v.bottom - v.top,
    zoom = u * v.px;
  const ground = groundOf(v, zoom);
  return {
    u,
    worldW: v.w / zoom,
    worldH: band / zoom,
    bandTop: v.top / v.px,
    bandBottom: v.bottom / v.px,
    groundY: ground / v.px,
    horizonY: (ground - HORIZON_RISE * zoom) / v.px,
  };
}

/** World → CSS px for a camera (the stage's mapping before its snap to whole art pixels). */
export function project(cam: Pick<Camera, 'x' | 'y' | 'zoom'>, v: CamView, x: number, y: number): [number, number] {
  return [v.w / 2 + (x - cam.x) * cam.zoom, v.bottom / 2 + (cam.y - y) * cam.zoom];
}

/** Camera y range that keeps world [lo, hi] inside the band (lo above the bottom margin, hi under the top). */
function yRange(zoom: number, v: CamView, lo: number, hi: number, top = v.top) {
  // screen y of world Y: bottom/2 + (camY - Y) * zoom
  const maxCam = lo + (footOf(v) - FOOT_M * zoom - v.bottom / 2) / zoom; // lo at the bottom edge
  const minCam = hi + (top + HEAD_M * zoom - v.bottom / 2) / zoom; // hi at the top edge
  return [minCam, maxCam] as const;
}

/** Keep feet at y in the band (feet above the bottom edge, head under the top): the camera y that does it. */
export function clampY(camY: number, zoom: number, v: CamView, feet: number, head: number) {
  const [minCam, maxCam] = yRange(zoom, v, feet, head);
  if (minCam > maxCam) return (minCam + maxCam) / 2;
  return Math.max(minCam, Math.min(maxCam, camY));
}

export class RunCamera {
  x = 0;
  y = 0;
  /** Art px per unit now (whole), and the zoom it settles to. */
  u = 0;
  private uTarget = 0;
  private stepS = 0;
  private wideS = 0;
  private cold = true;
  private last: Camera | null = null;
  /** The shake offset the hitstop froze on (the whole frame holds, the jolt included). */
  private held: { x: number; y: number } | null = null;
  /** The hero's speed, smoothed (dashes and knocks are spikes), for the follow's lead. */
  private vs = 0;
  /** A room's change of zoom: the stage takes its new scale at once (its art is baked per scale) and the final blit
   *  makes up the difference, easing it out. `pull`: that extra scale (1 = none), from `pull0`, `pullS` seconds in. */
  private pull = 1;
  private pull0 = 1;
  private pullS = Infinity;
  private inRoom = false;
  /** Seconds since he ran out of a room: the follow picks him up gently (he can be half a screen from his place). */
  private outS = Infinity;

  /** A boss room turned round about world x `c`: the shot stays put. */
  mirror(c: number) {
    this.x = 2 * c - this.x;
    this.vs = -this.vs;
    if (this.last) this.last = { ...this.last, x: this.x };
  }

  reset() {
    this.vs = 0;
    this.pull = 1;
    this.pullS = Infinity;
    this.inRoom = false;
    this.outS = Infinity;
    this.cold = true;
    this.last = null;
    this.held = null;
  }

  update(p: CamInput, v: CamView): Camera & { punch: number; pull: number } {
    let base = p.room ? baseU({ ...v, viewH: p.room.viewH, viewW: p.room.viewW }) : p.boss ? bossU(v, p.boss.h, p.boss.w) : baseU(v);
    if (this.cold || !this.u) this.u = base;
    if (p.frozen && this.last && !this.cold) {
      this.held ??= { x: p.shakeX, y: p.shakeY };
      return { ...this.last, shakeX: this.held.x, shakeY: this.held.y, punch: p.punch, pull: this.pull };
    }
    this.held = null;
    base = this.roomPull(!!p.room, base, p.dt, p.motion ?? 1);
    const h = p.hero;
    const band = footOf(v) - v.top;
    // What the shot must hold vertically: the hero, and where he is going (landing, victim, the plan ahead).
    let lo = h.y,
      hi = h.y + HEAD;
    const goal = !h.grounded && p.landing ? p.landing : p.ahead;
    if (goal) {
      lo = Math.min(lo, goal.y);
      hi = Math.max(hi, goal.y + HEAD);
    }
    if (p.target && Math.abs(p.target.x - h.x) < 6) {
      lo = Math.min(lo, p.target.y);
      hi = Math.max(hi, p.target.y + 1);
    }
    // The next foes ahead stay in the shot too, as long as the hero and his goal still fit.
    const fit = (band - 6) / (base * v.px) - FOOT_M - HEAD_M;
    const reach = (v.w / (base * v.px)) * (1 - HERO_AT_FAST) - 0.8;
    const ahead = p.foes.filter((f) => f.reaction !== 'dead' && f.x > h.x - 0.5 && f.x < h.x + reach).sort((a, b) => a.x - b.x);
    for (const f of ahead.slice(0, 3)) {
      const l2 = Math.min(lo, f.y),
        h2 = Math.max(hi, f.y + 1);
      if (h2 - l2 <= fit) {
        lo = l2;
        hi = h2;
      }
    }
    // Zoom out a step or two only when that span cannot fit; hold the wide shot a little after.
    const need = (hi - lo + FOOT_M + HEAD_M) * base * v.px;
    this.wideS = need > band ? 0.6 : Math.max(0, this.wideS - p.dt);
    const extra = this.wideS > 0 ? Math.min(WIDE_STEPS, Math.ceil((need / band - 1) * base)) : 0;
    this.uTarget = base - Math.max(0, extra);
    this.stepS -= p.dt;
    if (this.u !== this.uTarget && this.stepS <= 0) {
      this.u += this.u < this.uTarget ? 1 : -1;
      this.stepS = 0.08;
    }
    if (this.u > base + 1 || this.u < base - WIDE_STEPS - 1) this.u = base;
    const zoom = this.u * v.px;
    const viewW = v.w / zoom;
    // Horizontal: the hero left of centre, further left (more of the road ahead) the faster he goes.
    const fast = Math.max(0, Math.min(1, (p.speed - 4) / 9));
    const at = HERO_AT + (HERO_AT_FAST - HERO_AT) * fast;
    this.vs = this.cold ? Math.max(0, h.vx) : damp(this.vs, Math.max(-4, Math.min(14, h.vx)), 3, p.dt);
    let tx = h.x + (0.5 - at) * viewW + this.vs / FOLLOW_K;
    if (p.hall) {
      const slack = Math.max(0, p.hall.half - viewW / 2);
      tx += (Math.max(p.hall.cx - slack, Math.min(p.hall.cx + slack, tx)) - tx) * p.hall.k;
    }
    // A boss stays framed (its bulk fits on the right), as long as the hero keeps 14 % on his left. A floor as well as
    // a target: the follow spring lags ~1 u at a run, which left the Archbishop's right side (and the bell it swings
    // out there) off screen half the time.
    const bossFloor = p.boss ? Math.min(p.boss.x + p.boss.w / 2 + 0.4 - viewW * 0.5, h.x + viewW * (0.5 - HERO_MIN)) : -Infinity;
    tx = Math.max(tx, bossFloor);
    // Vertical: the middle of what must be held, nudged so the hero sits a little below centre.
    const mid = (lo + hi) / 2;
    const focusAt = focusOf(v);
    let ty = mid + (focusAt - v.bottom / 2) / zoom;
    // Keep the hero and his goal inside, the hero first.
    const [a0, a1] = yRange(zoom, v, lo, hi);
    if (a0 <= a1) ty = Math.max(a0, Math.min(a1, ty));
    if (p.boss) {
      // The boss's feet above the band's bottom and its head under the HUD panels.
      const [b0, b1] = yRange(zoom, v, Math.min(p.boss.y, h.y), p.boss.y + p.boss.h, Math.max(v.top, v.clearTop ?? v.top));
      if (b0 <= b1) ty = Math.max(b0, Math.min(b1, ty));
    }
    const first = this.cold;
    if (this.cold) {
      this.x = tx;
      this.y = ty;
      this.cold = false;
    }
    if (p.room) {
      const r = p.room;
      const slack = Math.max(0, (r.x1 - r.x0 + 1.2 - viewW) / 2),
        cx = (r.x0 + r.x1) / 2;
      // (too narrow for the whole room: between him and the boss)
      const mid = p.boss ? (h.x + p.boss.x + p.boss.w * 0.3) / 2 : h.x;
      const at = Math.max(cx - slack, Math.min(cx + slack, mid)),
        deck = r.y + (deckOf(v, zoom, r.viewH) - v.bottom / 2) / zoom;
      this.x = first ? at : damp(this.x, at, ROOM_K, p.dt);
      this.y = first ? deck : damp(this.y, deck, ROOM_K, p.dt);
      this.last = { x: this.x, y: this.y, zoom, shakeX: p.shakeX, shakeY: p.shakeY, roll: 0 };
      return { ...this.last, punch: p.punch, pull: this.pull };
    }
    this.outS += p.dt;
    this.x = Math.max(damp(this.x, tx, FOLLOW_K * Math.min(1, (this.outS + 0.1) / PULL_S), p.dt), bossFloor);
    this.y = damp(this.y, ty, h.grounded ? 4 : 3, p.dt);
    // Hard limits: the hero never leaves the band, nor the screen sideways.
    this.y = clampY(this.y, zoom, v, h.y, h.y + HEAD);
    const minX = h.x - viewW * 0.5 + 1.0,
      // (at a tower's wall he has no road ahead to show: the shot does not jump as he turns)
      maxX = h.x + viewW * 0.5 - 2.2 + 1.2 * (p.hall?.k ?? 0);
    this.x = Math.max(minX, Math.min(maxX, this.x));
    this.last = { x: this.x, y: this.y, zoom, shakeX: p.shakeX, shakeY: p.shakeY, roll: 0 };
    return { ...this.last, punch: p.punch, pull: this.pull };
  }

  /** The zoom between the road and a room, eased by the final blit. Returns the art scale to draw at: widening takes it
   *  at once and lets the blit's magnification run out; closing in magnifies first, then takes it. */
  private roomPull(room: boolean, base: number, dt: number, motion: number): number {
    if (room !== this.inRoom) {
      this.inRoom = room;
      if (!room) this.outS = 0;
      this.pullS = 0;
      this.pull0 = this.u / base;
      if (motion <= 0) this.pullS = Infinity;
    }
    if (this.pullS >= PULL_S) {
      this.pull = 1;
      return base;
    }
    this.pullS += dt;
    const k = Math.min(1, this.pullS / PULL_S);
    const e = k * k * (3 - 2 * k);
    if (this.pull0 >= 1) {
      this.pull = this.pull0 + (1 - this.pull0) * e;
      return base;
    }
    this.pull = 1 + (1 / this.pull0 - 1) * e;
    if (k >= 1) this.pull = 1;
    return k >= 1 ? base : Math.max(4, Math.round(base * this.pull0));
  }
}

/** The actors' clip rectangle in stage art px: everything above the band's bottom edge (the HUD deck and inset). */
export function actorClip(v: CamView): { x: number; y: number; w: number; h: number } {
  return { x: 0, y: 0, w: Math.ceil(v.w / v.px), h: Math.floor(v.bottom / v.px) };
}
