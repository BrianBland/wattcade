// The run camera (owner: Run): a smooth follow with look-ahead that grows with speed, real vertical travel (it
// frames between the hero and where he will land), a zoom-out by whole art pixels per unit on big leaps, a zoom-in
// punch on heavy hits and the juice shake. Every offset is × motionScale. Pure: the caller passes the play band.
import { damp } from '../../../../core/feel';
import type { Camera, FoePlace, HeroPose } from './types';
import { LOOK_MAX, LOOK_S, VIEW_H, WIDE_STEPS } from './tune';

/** The render surface in CSS px: the play band runs from `top` (under the timeline strip) to `bottom` (above the
 *  deck and the shell's HUD inset). The stage covers the whole surface; the camera centre is `bottom / 2`. */
export type CamView = { w: number; h: number; top: number; bottom: number; px: number };
export type CamInput = {
  dt: number;
  hero: HeroPose;
  /** Where the current air move comes down, if airborne. */
  landing: { x: number; y: number } | null;
  /** Hero speed (u/s). */
  speed: number;
  foes: readonly FoePlace[];
  /** Juice shake in CSS px (already × motion), and a zoom punch to add (fraction, already × motion). */
  shakeX: number;
  shakeY: number;
  punch: number;
  /** World x of a boss to keep framed (boss stages). */
  boss?: number;
};

/** Margin (CSS px) the hero keeps from the band edges; the hero's head is 1 u above his feet. */
const EDGE = 10;
/** Screen fraction the hero sits at, at rest and at full speed. */
const HERO_AT = 0.36,
  HERO_AT_FAST = 0.27;

/** Art pixels per world unit at rest for a band: VIEW_H units fill it, rounded so baked art blits 1:1. */
export function baseU(v: CamView) {
  return Math.max(4, Math.round((v.bottom - v.top) / VIEW_H / v.px));
}

/** World → CSS px for a camera (the stage's mapping before its snap to whole art pixels). */
export function project(cam: Pick<Camera, 'x' | 'y' | 'zoom'>, v: CamView, x: number, y: number): [number, number] {
  return [v.w / 2 + (x - cam.x) * cam.zoom, v.bottom / 2 + (cam.y - y) * cam.zoom];
}

/** Keep feet at y in the band (feet above the bottom edge, head under the top): the camera y that does it. */
export function clampY(camY: number, zoom: number, v: CamView, feet: number, head: number) {
  // screen y of world Y: bottom/2 + (camY - Y) * zoom
  const maxCam = feet + (v.bottom - EDGE - v.bottom / 2) / zoom; // feet at the bottom edge
  const minCam = head + (v.top + EDGE - v.bottom / 2) / zoom; // head at the top edge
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

  reset() {
    this.cold = true;
  }

  update(p: CamInput, v: CamView): Camera & { punch: number } {
    const base = baseU(v);
    if (this.cold || !this.u) this.u = base;
    // Zoom out a step or two while a big vertical move is in the air; hold it a little after.
    const h = p.hero;
    const drop = p.landing ? Math.abs(p.landing.y - h.y) : 0;
    const big = !h.grounded && (drop > 2.6 || h.y - (p.landing?.y ?? h.y) > 2.6 || Math.abs(h.vy) > 14);
    this.wideS = big ? 0.7 : Math.max(0, this.wideS - p.dt);
    // Boss fights stay wide: the giant and the hero share the frame.
    this.uTarget = this.wideS > 0 || p.boss !== undefined ? base - WIDE_STEPS : base;
    this.stepS -= p.dt;
    if (this.u !== this.uTarget && this.stepS <= 0) {
      this.u += this.u < this.uTarget ? 1 : -1;
      this.stepS = 0.09;
    }
    if (this.u > base + 1 || this.u < base - WIDE_STEPS - 1) this.u = base;
    const zoom = this.u * v.px;
    const viewW = v.w / zoom;
    // Horizontal: the hero left of centre, further left (more look-ahead) the faster he goes.
    const fast = Math.max(0, Math.min(1, (p.speed - 4) / 10));
    const at = HERO_AT + (HERO_AT_FAST - HERO_AT) * fast;
    const look = Math.max(0, Math.min(LOOK_MAX, p.speed * LOOK_S));
    let tx = h.x + (0.5 - at) * viewW + look * 0.35;
    // A boss stays framed at ~70 % of the width (its bulk fits), as long as the hero keeps 16 % on his left.
    if (p.boss !== undefined) tx = Math.max(tx, Math.min(p.boss - viewW * 0.2, h.x + viewW * (0.5 - 0.16)));
    // Vertical: frame between the hero and his landing, the hero a little below centre.
    const aimY = p.landing && !h.grounded ? h.y * 0.55 + p.landing.y * 0.45 : h.y;
    const band = v.bottom - v.top;
    const focusAt = v.top + band * 0.6; // CSS y the focus sits at
    let ty = aimY + 0.5 + (focusAt - v.bottom / 2) / zoom;
    if (this.cold) {
      this.x = tx;
      this.y = ty;
      this.cold = false;
    }
    this.x = damp(this.x, tx, 5, p.dt);
    this.y = damp(this.y, ty, h.grounded ? 3.2 : 2.2, p.dt);
    // Hard limits: the hero never leaves the band, nor the screen sideways.
    this.y = clampY(this.y, zoom, v, h.y, h.y + 1.15);
    const minX = h.x - viewW * 0.5 + 1.2,
      maxX = h.x + viewW * 0.5 - 2.2;
    this.x = Math.max(minX, Math.min(maxX, this.x));
    ty = this.y;
    return { x: this.x, y: ty, zoom, shakeX: p.shakeX, shakeY: p.shakeY, roll: 0, punch: p.punch };
  }
}

/** The actors' clip rectangle in stage art px: everything above the band's bottom edge (the HUD deck and inset). */
export function actorClip(v: CamView): { x: number; y: number; w: number; h: number } {
  return { x: 0, y: 0, w: Math.ceil(v.w / v.px), h: Math.floor(v.bottom / v.px) };
}
