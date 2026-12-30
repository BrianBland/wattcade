// The run camera (owner: Run). It rides along with the RIDER, not the hero: sideways it holds the place the sim says he
// is at, with the road ahead open, so his leaps, blows and stumbles move him about the frame while the world rolls by at
// the pace of the legs. Up and down it keeps the ground he stands on in its place and moves only when he has new ground
// to come down to; a jump on the spot never moves it. Both ways are critically damped springs with a
// top speed (Sonic's camera has one): thrown a long way he outruns the shot, and it catches up. The faster the ride, the
// more road it shows ahead. A heavy that holds him gets the shot between the two of them. A boss's room and a tower
// hold it themselves. Every offset is × motionScale by the caller. Pure: the caller passes the play band.
import { damp } from '../../../../core/feel';
import type { Camera, Framing, HeroPose } from './types';
import { HERO_DRAW, HORIZON_RISE, VIEW_H, VIEW_W } from './tune';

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
  /** Lean HUD: the world runs on to `bottom` (the screen's edge), but the hero's ground stays above this CSS y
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
type CamInput = {
  dt: number;
  hero: HeroPose;
  /** Where the rider's pace has the shot (world x), and how fast that moves (u/s). */
  at: number;
  speed: number;
  /** The height of the ground under him, or of the ground he is about to come down on. */
  ground: number;
  /** The heavy he stands and fights (view x). */
  foe?: number;
  /** Juice shake in CSS px (already × motion). */
  shakeX: number;
  shakeY: number;
  /** The boss of the room (its feet, height and width, u): a screen too narrow for the room pans between them. */
  boss?: { x: number; y: number; h: number; w: number };
  /** The Afterimage: the whole presentation holds (the shot and its shake stay where they were). */
  frozen?: boolean;
  /** A boss room (run/arena.ts): the shot holds the whole room, its deck where the road was, and only pans when
   *  the screen is too narrow for it. `viewH`/`viewW`: the units it has to show. */
  room?: { x0: number; x1: number; y: number; viewH: number; viewW: number };
  /** A tower (run/tower.ts): the shot holds its width, `k` 0..1 of the way there, and climbs with him. */
  hall?: { cx: number; half: number; k: number };
  /** Motion scale: at 0 the cut to a room's zoom is not eased. */
  motion?: number;
};

/** Margins (u) the hero keeps from the band's bottom and top edges. */
const FOOT_M = 0.32,
  HEAD_M = 0.3;
/** Screen fraction the hero sits at, at rest and at full speed (u/s), and how fast the shot glides between them (1/s). */
const HERO_AT = 0.42,
  HERO_AT_FAST = 0.27,
  FAST = [3, 13] as const,
  GLIDE_K = 1.3;
/** The springs' rates (1/s): along the road and up and down (on new ground in about half a second). */
const ALONG_K = 5,
  UP_K = 6.5;
/** The shot's top speed (u/s): along the road over (or under) the rider's own, and up and down. */
const ALONG_CAP = 5,
  UP_CAP = 13;
/** A fight on the spot: how fast the shot turns to it (1/s), and how far it leans in (× motion). */
const FIGHT_K = 3,
  FIGHT_LEAN = 0.06;
/** Where the middle of the shot sits in the band (0 top, 1 bottom): a little low, so the hero plays in the darker
 *  stage band under the far plate's bright sky (Paint's play band, NOTES.md). */
const FOCUS_AT = 0.6;
/** Boss rooms: how fast the shot settles on the room (1/s), and how long its change of zoom takes (s). */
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
/** CSS y of a grounded hero's feet once the shot has settled: feet..head centred on the shot's focus. */
const groundOf = (v: CamView, zoom: number) => focusOf(v) + (HEAD / 2) * zoom;

/** CSS y of a boss room's deck: low in the frame, just over the reels, so the giant and the sky have the height (a tall
 *  screen shares what it has left over between the street under the deck and the sky). */
export const deckOf = (v: CamView, zoom: number, viewH: number) => footOf(v) - 0.32 * zoom - 0.3 * Math.max(0, footOf(v) - v.top - viewH * zoom);

/** The Paint seam (`RunFrame.framing`): band edges, the settled floor line and the horizon in stage art px, and the
 *  world the stage shows, for art px per unit `u` (the camera's, or `baseU(v)` at rest). */
export function framingOf(v: CamView, u = baseU(v)): Framing {
  const zoom = u * v.px;
  const ground = groundOf(v, zoom);
  return {
    u,
    worldW: v.w / zoom,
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
  private stepS = 0;
  private cold = true;
  private last: Camera | null = null;
  private held: { x: number; y: number } | null = null;
  /** The shot's own speed, both ways (u/s), and the rider's pace, smoothed. */
  private vx = 0;
  private vy = 0;
  private vs = 0;
  /** 0..1 of the way into a fight's framing, and the heavy it frames (view x). */
  private fight = 0;
  private foe = 0;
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
    this.vx = -this.vx;
    this.foe = 2 * c - this.foe;
    if (this.last) this.last = { ...this.last, x: this.x };
  }

  reset() {
    this.vs = this.vx = this.vy = this.fight = 0;
    this.pull = 1;
    this.pullS = Infinity;
    this.inRoom = false;
    this.outS = Infinity;
    this.cold = true;
    this.last = null;
    this.held = null;
  }

  update(p: CamInput, v: CamView): Camera & { pull: number; lean: number } {
    let base = p.room ? baseU({ ...v, viewH: p.room.viewH, viewW: p.room.viewW }) : baseU(v);
    if (this.cold || !this.u) this.u = base;
    if (p.frozen && this.last && !this.cold) {
      this.held ??= { x: p.shakeX, y: p.shakeY };
      return { ...this.last, shakeX: this.held.x, shakeY: this.held.y, pull: this.pull, lean: this.fight * FIGHT_LEAN * (p.motion ?? 1) };
    }
    this.held = null;
    base = this.roomPull(!!p.room, base, p.dt, p.motion ?? 1);
    const h = p.hero;
    this.stepS -= p.dt;
    if (this.u !== base && this.stepS <= 0) {
      this.u += this.u < base ? 1 : -1;
      this.stepS = 0.08;
    }
    if (Math.abs(this.u - base) > 1) this.u = base;
    const zoom = this.u * v.px;
    const viewW = v.w / zoom;
    const first = this.cold;
    this.cold = false;
    // Along: the rider's place left of centre, further left (more of the road ahead) the faster they go.
    this.vs = first ? p.speed : damp(this.vs, p.speed, GLIDE_K, p.dt);
    const fast = Math.max(0, Math.min(1, (this.vs - FAST[0]) / (FAST[1] - FAST[0])));
    let tx = p.at + (0.5 - (HERO_AT + (HERO_AT_FAST - HERO_AT) * fast)) * viewW,
      along = p.speed;
    if (p.foe !== undefined) this.foe = p.foe;
    this.fight = first ? 0 : damp(this.fight, p.foe !== undefined && !p.room ? 1 : 0, FIGHT_K, p.dt);
    if (this.fight > 1e-3) tx += ((h.x + this.foe) / 2 - tx) * this.fight;
    if (p.hall) {
      const slack = Math.max(0, p.hall.half - viewW / 2);
      tx += (Math.max(p.hall.cx - slack, Math.min(p.hall.cx + slack, tx)) - tx) * p.hall.k;
      along *= 1 - p.hall.k;
    }
    // Up and down: the ground under him stays where a grounded hero's feet belong.
    const ty = p.ground + (groundOf(v, zoom) - v.bottom / 2) / zoom;
    if (first) {
      this.x = tx;
      this.y = ty;
      this.vx = along;
      this.vy = 0;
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
      this.vx = this.vy = 0;
      this.last = { x: this.x, y: this.y, zoom, shakeX: p.shakeX, shakeY: p.shakeY };
      return { ...this.last, pull: this.pull, lean: this.fight * FIGHT_LEAN * (p.motion ?? 1) };
    }
    // (out of a room the shot picks him up gently: he can be half a screen from his place)
    this.outS += p.dt;
    const kx = ALONG_K * Math.min(1, (this.outS + 0.1) / PULL_S);
    for (let left = p.dt; left > 1e-9; left -= 1 / 60) {
      const q = Math.min(left, 1 / 60);
      this.vx += (kx * kx * (tx - this.x) + 2 * kx * (along - this.vx)) * q;
      this.vx = Math.max(along - ALONG_CAP, Math.min(along + ALONG_CAP, this.vx));
      this.x += this.vx * q;
      this.vy += (UP_K * UP_K * (ty - this.y) - 2 * UP_K * this.vy) * q;
      this.vy = Math.max(-UP_CAP, Math.min(UP_CAP, this.vy));
      this.y += this.vy * q;
    }
    // Hard limits: the hero never leaves the band, nor the screen sideways.
    this.y = clampY(this.y, zoom, v, h.y, h.y + HEAD);
    const cx0 = this.x;
    const minX = h.x - viewW * 0.5 + 1.0,
      // (at a tower's wall he has no road ahead to show: the shot does not jump as he turns)
      maxX = h.x + viewW * 0.5 - 2.2 + 1.2 * (p.hall?.k ?? 0);
    this.x = Math.max(minX, Math.min(maxX, this.x));
    if (this.x !== cx0) this.vx = along;
    this.last = { x: this.x, y: this.y, zoom, shakeX: p.shakeX, shakeY: p.shakeY };
    return { ...this.last, pull: this.pull, lean: this.fight * FIGHT_LEAN * (p.motion ?? 1) };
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
