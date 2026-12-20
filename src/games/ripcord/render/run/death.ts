// The hanged death beat and the respawn (owner: Run). Stakes' `stakes.dying` ({ at, cause, until }) starts it; the
// world keeps moving. Quick and stylised, never lingering: the hero freezes and goes to silhouette, his own crimson
// ripcord whips down from the dark and snaps taut, and he is yanked straight up out of the frame while the stage
// irises to near-black around the cord. The dark holds until the new run is dealt: just before `until` the iris opens
// on him dropping back in, still a silhouette, so the dead run's hand and blade never show (a new run, the same ride).
// Pure timeline math here (tests);
// the drawing is plain pixel fills into the stage. Reduced motion: no yank or whip (he fades to silhouette and the
// iris closes and opens), the darkness ramps the same (the photosensitivity guard holds it to its luma limits).
import type { HeroPose } from './types';
import { HERO_DRAW } from './tune';

/** What the director reads (Stakes' snapshot; absent = no death). */
export type Dying = { at: number; cause: 'health' | 'blind'; until: number };

/** Beat timings (s from `at`), at a nominal 1.6 s beat; a shorter beat compresses them. */
export const DEATH = {
  /** silhouette in, the world dims */
  freeze: 0.1,
  /** the cord whips down and snaps taut */
  taut: 0.24,
  /** yanked up and out of the frame */
  gone: 0.72,
  /** the respawn drop */
  respawn: 0.55,
  /** the respawn drop starts this long before the new run (s): his silhouette covers the hand change */
  hold: 0.12,
  /** how dark the stage gets (black overlay alpha), outside the iris */
  dark: 0.86,
  /** how far up he is yanked (u): well past the top of the band */
  lift: 9,
};

export type DeathView = {
  cause: Dying['cause'];
  /** Seconds since `at` (beat) or since `until` (respawn). */
  s: number;
  phase: 'freeze' | 'whip' | 'yank' | 'dark' | 'respawn';
  /** 0..1 silhouette blend of the hero. */
  silhouette: number;
  /** Black overlay alpha outside the iris (0..DEATH.dark), and the iris (world u) round `focus`. */
  dark: number;
  iris: number;
  focus: { x: number; y: number };
  /** The cord: from the anchor (top) to the hero's neck, `drop` 0..1 how far it has whipped down, slack 0..1. */
  cord: { x0: number; y0: number; x1: number; y1: number; drop: number; slack: number } | null;
  /** Where the hero is drawn this frame (feet) and the pose override. */
  hero: HeroPose;
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const easeIn = (u: number) => u * u * u;

/** The beat at render time t for a death that froze the hero at `pose`; `live` is the run's own pose (where he
 *  respawns), `top` a world y over the band's top edge, `anchor` a gate's lintel (a failed blind) if there is one.
 *  Null when no beat shows. */
export function deathView(
  d: Dying | null | undefined,
  t: number,
  pose: HeroPose,
  live: HeroPose,
  top: number,
  motion: number,
  anchor?: { x: number; y: number } | null,
): DeathView | null {
  if (!d) return null;
  const len = Math.max(0.5, d.until - d.at);
  const k = Math.min(1, len / 1.6);
  const fz = DEATH.freeze * k,
    ta = DEATH.taut * k,
    go = DEATH.gone * k;
  const s = t - d.at;
  if (s < 0) return null;
  const m = clamp(motion, 0, 1);
  const neck = (p: { x: number; y: number }) => ({ x: p.x + 0.04, y: p.y + 0.86 * HERO_DRAW });
  const ax = anchor ? anchor.x : pose.x + 0.04;
  const ay = anchor ? anchor.y : top;
  // The respawn drop starts `DEATH.hold` before `until` (he is still a silhouette when the sim deals the new run), at
  // least 0.15 s after he is out of the frame. Stakes' beat is 1 s, so the black holds about 0.7 s.
  const back = Math.max(go + 0.15, len - DEATH.hold);
  if (s < back) {
    // ---- the beat ----
    const phase: DeathView['phase'] = s < fz ? 'freeze' : s < ta ? 'whip' : s < go ? 'yank' : 'dark';
    const yu = phase === 'yank' ? easeIn((s - ta) / (go - ta)) : phase === 'dark' ? 1 : 0;
    // the snap: a 0.08 s jolt up as the cord takes him, then the haul (none at reduced motion: he stays and fades)
    const jolt = phase === 'whip' ? 0 : phase === 'yank' ? 0.18 * Math.sin(Math.min(1, (s - ta) / 0.08) * Math.PI) * (1 - yu) : 0;
    const lift = (yu * DEATH.lift + jolt) * m;
    // (a gate's noose lifts him at most 1 u off where he stood, so the held shot keeps him: a tall lintel pays out cord)
    const y = Math.min(pose.y + lift, anchor ? Math.max(pose.y, Math.min(anchor.y - 0.86 * HERO_DRAW, pose.y + 1)) + jolt * m : Infinity);
    const swing = phase === 'yank' || phase === 'dark' ? 0.25 * Math.sin((s - ta) * 13) * (1 - yu * 0.6) * m : 0;
    // on a gate's noose he is hauled in under its lintel as he rises
    const x = anchor ? pose.x + (anchor.x - 0.04 - pose.x) * clamp(yu * 1.6 + (phase === 'yank' ? 0.2 : 0), 0, 1) * (m > 0 ? 1 : 0) : pose.x;
    const hero: HeroPose = {
      ...pose,
      x,
      y,
      vx: 0,
      vy: phase === 'yank' ? 20 * yu : 0,
      move: phase === 'freeze' ? pose.move : 'fall',
      moveT: 0.5,
      moveS: s,
      grounded: phase === 'freeze' && pose.grounded,
      lean: phase === 'freeze' ? pose.lean : -0.15,
      spin: phase === 'freeze' ? pose.spin : swing,
      slop: { kind: 'hanged', k: clamp(s / back, 0, 1) },
    };
    delete hero.next;
    const nk = neck(hero);
    const drop = m > 0 ? clamp((s - fz * 0.5) / Math.max(0.05, ta - fz * 0.5), 0, 1) : s >= ta ? 1 : 0;
    const dark = DEATH.dark * clamp(s / Math.max(0.08, go), 0, 1) ** 0.7;
    // the iris starts wide on him and closes on the cord as he leaves (at reduced motion it closes where he stands)
    const iris = clamp(4.2 - 3.6 * clamp((s - fz) / Math.max(0.1, go - fz), 0, 1), 0.6, 4.2);
    const focus = m > 0 ? { x, y: Math.min(nk.y, top - 0.6) } : { x: pose.x, y: pose.y + 0.6 };
    return {
      cause: d.cause,
      s,
      phase,
      silhouette: clamp(s / Math.max(0.04, fz), 0, 1),
      dark,
      iris,
      focus,
      cord: s >= fz * 0.5 && (m > 0 || anchor) ? { x0: ax, y0: Math.max(ay, nk.y + 0.3), x1: nk.x, y1: nk.y, drop, slack: phase === 'whip' ? 1 - drop : 0 } : null,
      hero,
    };
  }
  // ---- the respawn: the iris opens on the run's hero dropping back in ----
  const r = s - back;
  if (r >= DEATH.respawn) return null;
  const u = r / DEATH.respawn;
  const fall = (1 - u) * (1 - u) * 3.2 * m;
  const hero: HeroPose = fall > 0.02 ? { ...live, y: live.y + fall, vy: -12 * (1 - u), move: 'fall', grounded: false, moveS: r } : live;
  return {
    cause: d.cause,
    s: r,
    phase: 'respawn',
    silhouette: clamp(1 - u * 2.2, 0, 1),
    dark: DEATH.dark * (1 - u) ** 1.4,
    iris: 0.8 + 6 * u,
    focus: { x: live.x, y: live.y + 0.6 },
    cord: null,
    hero,
  };
}

type G = CanvasRenderingContext2D;
type ToScreen = (x: number, y: number) => [number, number];

/** The cord: a 1-art-px crimson line from the anchor down to his neck, whipping down (with a slack bow) before it
 *  snaps taut. Drawn into the stage in art px. */
export function drawCord(g: G, v: DeathView, toScreen: ToScreen) {
  const c = v.cord;
  if (!c) return;
  const [x0, y0] = toScreen(c.x0, c.y0);
  const [x1, y1] = toScreen(c.x1, c.y1);
  const yEnd = y0 + (y1 - y0) * c.drop;
  const xEnd = x0 + (x1 - x0) * c.drop;
  const n = Math.max(2, Math.ceil(Math.abs(yEnd - y0)));
  g.fillStyle = '#e8203a';
  for (let i = 0; i <= n; i++) {
    const q = i / n;
    const bow = Math.sin(q * Math.PI) * c.slack * 5;
    g.fillRect(Math.round(x0 + (xEnd - x0) * q + bow), Math.round(y0 + (yEnd - y0) * q), 1, 1);
  }
  // a dark core every other pixel down the cord reads as a braided line at 1 px
  g.fillStyle = '#7a0c1e';
  for (let i = 1; i < n; i += 3) {
    const q = i / n;
    g.fillRect(Math.round(x0 + (xEnd - x0) * q + Math.sin(q * Math.PI) * c.slack * 5), Math.round(y0 + (yEnd - y0) * q), 1, 1);
  }
}

/** The darkness: black over the stage outside a hard-edged pixel iris round the focus (a stepped ring at the edge,
 *  no checker dither). */
export function drawDark(g: G, v: DeathView, toScreen: ToScreen, u: number, w: number, h: number) {
  if (v.dark <= 0.01) return;
  const [cx, cy] = toScreen(v.focus.x, v.focus.y);
  const r = v.iris * u;
  g.save();
  g.fillStyle = '#05030a';
  // outer field
  g.globalAlpha = v.dark;
  g.beginPath();
  g.rect(0, 0, w, h);
  g.arc(Math.round(cx), Math.round(cy), Math.max(1, Math.round(r)), 0, Math.PI * 2, true);
  g.fill('evenodd');
  // a softer band just inside the edge (two steps, posterised)
  g.globalAlpha = v.dark * 0.45;
  g.beginPath();
  g.arc(Math.round(cx), Math.round(cy), Math.max(1, Math.round(r)), 0, Math.PI * 2);
  g.arc(Math.round(cx), Math.round(cy), Math.max(1, Math.round(r * 0.78)), 0, Math.PI * 2, true);
  g.fill('evenodd');
  g.restore();
}

/** The hero as a silhouette: draw him into a stage-sized buffer with the stage's own transform (his particles and
 *  chain land where they would), then stamp a crimson rim and a near-black body over the stage. */
export class Silhouette {
  private c: HTMLCanvasElement | OffscreenCanvas | null = null;
  private rim: HTMLCanvasElement | OffscreenCanvas | null = null;
  private w = 0;
  private h = 0;
  private make(w: number, h: number) {
    const mk = () => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
    this.c = mk();
    this.rim = mk();
    this.w = w;
    this.h = h;
  }
  /** `draw` paints the hero into the given context exactly as it would into `g` (same transform and clip). */
  draw(g: G, k: number, draw: (h: G) => void) {
    const w = g.canvas.width,
      hh = g.canvas.height;
    if (!this.c || this.w !== w || this.h !== hh) this.make(w, hh);
    const h = this.c!.getContext('2d') as G;
    const rg = this.rim!.getContext('2d') as G;
    for (const q of [h, rg]) {
      q.setTransform(1, 0, 0, 1, 0, 0);
      q.globalCompositeOperation = 'source-over';
      q.globalAlpha = 1;
      q.imageSmoothingEnabled = false;
      q.clearRect(0, 0, w, hh);
    }
    h.setTransform(g.getTransform());
    draw(h);
    h.setTransform(1, 0, 0, 1, 0, 0);
    rg.drawImage(this.c as CanvasImageSource, 0, 0);
    rg.globalCompositeOperation = 'source-in';
    rg.fillStyle = '#e8203a';
    rg.fillRect(0, 0, w, hh);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    // the lit hero under the silhouette while it fades in
    if (k < 1) g.drawImage(this.c as CanvasImageSource, 0, 0);
    h.globalCompositeOperation = 'source-in';
    h.fillStyle = '#0a0509';
    h.fillRect(0, 0, w, hh);
    // (fading, the body only darkens: a crimson rim stamped at part alpha washed him pink)
    g.globalAlpha = k;
    if (k >= 0.99)
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, -1],
      ])
        g.drawImage(this.rim as CanvasImageSource, dx, dy);
    g.drawImage(this.c as CanvasImageSource, 0, 0);
    g.restore();
  }
}
