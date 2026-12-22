// RIPCORD v3 Rite: the kill chain, as canon has it: the red chain hooked to the hero's spine, a verlet rope in world
// space trailing behind him (longer as it fills, 1.7 u at a dozen kills: it trails him, it never competes with him),
// swinging with his flips and dragging along the platform when he runs, with small threaded trophies (masks, helms,
// fangs, hubcap halos, wisps: 5–6 art px).
// It hangs from the tip of the rig's own short spine chain, is drawn behind the actors, and never leaves him.
//
// The Rip whips it out: the chain snaps forward over his shoulder and threads a line through the trophies and then
// the foes on screen in the sim's detonation order; each bursts as the chain's front reaches it (RIP_LEAD + order ×
// RIP_STEP after the rip), then the chain cracks back home.
import { drawFx } from '../rig/fxAtlas';
import { blit, bitmap, line, px, type Bitmap } from './pix';
import { S, clamp01, floorAt, hash, type Ctx, type RiteFrame } from './ctx';

/** Trophies drawn on the chain: the newest ones, spaced so each one reads (the sim caps the chain at 24). */
export const CHAIN_SHOWN = 6;
/** The Rip: seconds to the first burst, and between bursts in the sim's order. */
export const RIP_LEAD = 0.12;
export const RIP_STEP = 0.06;
/** Seconds from the rip to the moment its order-th victim bursts. */
export const ripBurstAt = (at: number, order: number) => at + RIP_LEAD + RIP_STEP * order;

export type Trophy = 'mask' | 'helm' | 'fang' | 'halo' | 'wisp' | 'skull';
export const TROPHY_OF: Record<string, Trophy> = { monk: 'mask', knight: 'helm', hound: 'fang', brute: 'halo', wraith: 'wisp' };
const KINDS: Trophy[] = ['mask', 'skull', 'helm', 'fang', 'mask', 'halo'];
/** A deterministic trophy for a slot we never saw threaded (a cold start mid-ride). */
export const trophyFor = (i: number): Trophy => KINDS[Math.floor(hash(i * 3.7 + 1) * KINDS.length)];

export const TROPHIES: Record<Trophy, Bitmap> = {
  mask: bitmap(['.kkkk.', 'kmmmMk', 'kkmkMk', 'kmmmMk', '.kmMk.', '..kk..']),
  skull: bitmap(['.kkk.', 'kwwwk', 'kkwkk', 'kwwbk', '.kbk.']),
  helm: bitmap(['.kkkk.', 'kggggk', 'kkkkkk', 'kgggGk', 'kgGgGk', '.kkkk.']),
  fang: bitmap(['.kkk..', 'kwwwkk', 'kwkwwk', 'kwwkk.', '.kk...']),
  halo: bitmap(['.kggk.', 'kgkkgk', 'gk..kg', 'kgkkgk', '.kggk.']),
  wisp: bitmap(['.kk.', 'kllk', 'klkl', 'kllk', '.kL.']),
};

const N = 18;
const STEP = 1 / 120;
const GRAV = 16;
const DRAG = 1.1;
/** Chain length (u) for a count of threaded kills. */
export const chainLength = (count: number) => (count <= 0 ? 0 : 0.7 + 1.0 * Math.min(1, count / 12));

const RED = '#d62645',
  DARK = '#7a142c',
  HI = '#ff7882',
  INK = '#150c1f',
  HOT = '#ffb0b8';

/** One victim of a Rip: a trophy (kind) or a foe on screen (id), in the sim's order. */
export type RipNode = { order: number; trophy?: Trophy; id?: number; x: number; y: number };
export type Release = { at: number; nodes: RipNode[] };

export class KillChain {
  x = new Float64Array(N);
  y = new Float64Array(N);
  px = new Float64Array(N);
  py = new Float64Array(N);
  len = 0;
  private placed = false;
  private last = -1;
  private acc = 0;
  private ax = 0;
  private ay = 0;

  /** He turned round: it hangs where it hung, seen from the other side. */
  mirror(cx: number) {
    for (let i = 0; i < N; i++) (this.x[i] = 2 * cx - this.x[i]), (this.px[i] = 2 * cx - this.px[i]);
    this.ax = 2 * cx - this.ax;
  }

  reset() {
    this.placed = false;
    this.last = -1;
    this.len = 0;
  }

  /** Lay the chain out trailing behind the anchor (on a fresh start or after a teleport). */
  private place(ax: number, ay: number, frame: RiteFrame) {
    const seg = Math.max(0.01, this.len / (N - 1));
    for (let i = 0; i < N; i++) {
      const x = ax - seg * i * 0.92;
      let y = ay - seg * i * 0.4;
      const fl = floorAt(frame.level, x, ay);
      if (fl && y < fl.top + 0.03) y = fl.top + 0.03;
      this.x[i] = this.px[i] = x;
      this.y[i] = this.py[i] = y;
    }
    this.placed = true;
  }

  /** Advance to time t with the anchor at (ax, ay) (world, y up) and the target length for `count` kills. */
  step(t: number, ax: number, ay: number, count: number, frame: RiteFrame) {
    const want = chainLength(count);
    const dt = this.last < 0 ? 0 : t - this.last;
    const jumped = this.placed && Math.hypot(ax - this.x[0], ay - this.y[0]) > 3;
    if (!this.placed || jumped || dt < -1e-6 || dt > 0.5) {
      this.len = want;
      this.place(ax, ay, frame);
      this.last = t;
      this.ax = ax;
      this.ay = ay;
      return;
    }
    this.last = t;
    // Grow link by link, retract fast after a Rip.
    this.len += (want - this.len) * (1 - Math.exp(-(want < this.len ? 9 : 4) * Math.max(0, dt)));
    if (frame.freeze > 0 || dt <= 0) return;
    const seg = Math.max(0.005, this.len / (N - 1));
    this.acc = Math.min(this.acc + dt, 0.1);
    const ax0 = this.ax,
      ay0 = this.ay;
    let k = 0;
    const steps = Math.floor(this.acc / STEP);
    const damp = Math.exp(-DRAG * STEP);
    // Ground under each node, looked up once per frame (cheap and stable).
    const floors = new Float64Array(N);
    for (let i = 1; i < N; i++) floors[i] = floorAt(frame.level, this.x[i], this.y[i] + 0.2)?.top ?? -Infinity;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      k++;
      const f = k / steps;
      // The anchor moves smoothly through the frame (no snap, no lag).
      const sx = ax0 + (ax - ax0) * f,
        sy = ay0 + (ay - ay0) * f;
      this.x[0] = this.px[0] = sx;
      this.y[0] = this.py[0] = sy;
      for (let i = 1; i < N; i++) {
        const vx = (this.x[i] - this.px[i]) * damp,
          vy = (this.y[i] - this.py[i]) * damp;
        this.px[i] = this.x[i];
        this.py[i] = this.y[i];
        this.x[i] += vx;
        this.y[i] += vy - GRAV * STEP * STEP;
      }
      for (let it = 0; it < 4; it++)
        for (let i = 1; i < N; i++) {
          const dx = this.x[i] - this.x[i - 1],
            dy = this.y[i] - this.y[i - 1];
          const d = Math.hypot(dx, dy) || 1e-6;
          const e = (d - seg) / d;
          if (i === 1) {
            this.x[i] -= dx * e;
            this.y[i] -= dy * e;
          } else {
            this.x[i] -= dx * e * 0.5;
            this.y[i] -= dy * e * 0.5;
            this.x[i - 1] += dx * e * 0.5;
            this.y[i - 1] += dy * e * 0.5;
          }
        }
      // Drag on the platform: links rest on the top and scrape (friction) when the hero runs.
      for (let i = 1; i < N; i++) {
        const top = floors[i] + 0.035;
        if (this.y[i] < top && this.py[i] >= top - 0.25) {
          this.y[i] = top;
          this.px[i] = this.x[i] - (this.x[i] - this.px[i]) * 0.55;
          this.py[i] = top;
        }
      }
    }
    this.ax = ax;
    this.ay = ay;
  }

  /** Stage-pixel polyline of the chain (anchor first). */
  path(c: Ctx): number[] {
    const out: number[] = [];
    for (let i = 0; i < N; i++) {
      const [sx, sy] = S(c.v, this.x[i], this.y[i]);
      out.push(sx, sy);
    }
    return out;
  }

  /** Point at arc fraction q (0 anchor … 1 hook) along the drawn chain. */
  static at(pts: readonly number[], q: number): [number, number] {
    const n = pts.length / 2;
    let total = 0;
    for (let i = 1; i < n; i++) total += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
    let want = total * clamp01(q);
    for (let i = 1; i < n; i++) {
      const L = Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
      if (want <= L || i === n - 1) {
        const k = L ? Math.min(1, want / L) : 0;
        return [Math.round(pts[i * 2 - 2] + (pts[i * 2] - pts[i * 2 - 2]) * k), Math.round(pts[i * 2 - 1] + (pts[i * 2 + 1] - pts[i * 2 - 1]) * k)];
      }
      want -= L;
    }
    return [pts[0], pts[1]];
  }

  /** The resting chain with its trophies (behind the actors). `charged` = a Rip is armed (taut, pulsing). */
  draw(c: Ctx, trophies: readonly Trophy[], charged: boolean) {
    if (this.len < 0.08) return;
    const pts = this.path(c);
    chainPixels(c, pts, Infinity, charged);
    const shown = trophies.slice(-CHAIN_SHOWN);
    const n = shown.length;
    for (let i = 0; i < n; i++) {
      // Oldest nearest the spine, the newest at the hook.
      const q = 0.3 + (0.7 * (i + 1)) / (n + 0.5);
      const [x, y] = KillChain.at(pts, q);
      const bm = TROPHIES[shown[i]];
      const sway = c.m ? Math.round(Math.sin(c.t * 3.1 + i * 1.7) * 0.7) : 0;
      const shake = charged && c.m ? Math.round(Math.sin(c.t * 47 + i * 2.3)) : 0;
      blit(c.g, bm, x - (bm.w >> 1) + sway + shake, y + 1 + (i & 1));
    }
    // The iron hook at the end.
    const ex = pts[pts.length - 2],
      ey = pts[pts.length - 1];
    px(c.g, ex - 1, ey, '#6e6484', 3, 1);
    px(c.g, ex + 1, ey + 1, '#6e6484', 1, 2);
    px(c.g, ex, ey + 2, '#3c344e', 1, 1);
  }

  /**
   * The Rip: the chain whips out from the spine through every node in order. Returns nothing; bursts and the crack
   * home are drawn here too. `anchor` is the spine point this frame (stage px).
   */
  drawRelease(c: Ctx, r: Release, anchor: [number, number]) {
    const { g, v, t } = c;
    const a = t - r.at;
    const last = r.nodes.length ? ripBurstAt(0, r.nodes[r.nodes.length - 1].order) : RIP_LEAD;
    if (a < 0 || a > last + 0.75) return;
    // Path: over the shoulder, then node to node.
    const pts: number[] = [anchor[0], anchor[1]];
    const lift = S(v, c.frame.hero.x + 0.35, c.frame.hero.y + 1.25);
    pts.push(lift[0], lift[1]);
    const times = [0, RIP_LEAD * 0.5];
    for (const nd of r.nodes) {
      const [sx, sy] = S(v, nd.x, nd.y);
      pts.push(sx, sy);
      times.push(ripBurstAt(0, nd.order));
    }
    // The chain's front: where along the path it has reached; after the last burst it cracks home from the far end.
    let front = 0;
    for (let i = 1; i < times.length; i++) {
      if (a >= times[i]) front = i;
      else {
        front = i - 1 + clamp01((a - times[i - 1]) / Math.max(1e-3, times[i] - times[i - 1]));
        break;
      }
    }
    const home = clamp01((a - last - 0.12) / 0.22);
    if (home < 1) {
      const upto = front * (1 - home);
      const sub = sliceTo(pts, upto);
      // Whip tension: a small travelling wave on a fresh crack.
      if (c.m && a < 0.2) for (let i = 2; i < sub.length - 2; i += 2) sub[i + 1] += Math.round(Math.sin(i * 1.3 + a * 60) * 2 * (1 - a / 0.2));
      chainPixels(c, sub, Infinity, true);
      // the hook at the front
      if (sub.length >= 2) px(g, sub[sub.length - 2] - 1, sub[sub.length - 1] - 1, '#fff6dc', 3, 3);
    }
    // Bursts: trophies pop into bone, gold and red bits; foes are split by Bestiary at the same instant.
    for (const nd of r.nodes) {
      const b = a - ripBurstAt(0, nd.order);
      const [sx, sy] = S(v, nd.x, nd.y);
      if (nd.trophy) {
        if (b < 0) {
          const bm = TROPHIES[nd.trophy];
          blit(g, bm, sx - (bm.w >> 1) + (c.m ? Math.round(Math.sin(t * 60 + nd.order)) : 0), sy - (bm.h >> 1));
          continue;
        }
        if (b > 0.6) continue;
        if (b < 0.25) drawFx(g, 'blood1', sx, sy, v.u, { scale: 0.42, alpha: 1 - b / 0.25 });
        if (b < 0.08 && c.m) drawFx(g, 'star', sx, sy, v.u, { scale: 0.35 });
        // the trophy's pieces tumble down
        for (let k = 0; k < 5; k++) {
          const ang = -Math.PI / 2 + (hash(nd.order * 7 + k) - 0.5) * 2.6;
          const sp = v.u * (3 + 3 * hash(k * 3 + nd.order));
          const bx = sx + Math.cos(ang) * sp * b,
            by = sy + Math.sin(ang) * sp * b + 0.5 * 26 * v.u * b * b;
          px(g, bx, by, k === 0 ? '#ffbf61' : k % 2 ? '#f3ead2' : '#ff3054', k === 0 ? 2 : 1, k === 0 ? 2 : 1);
        }
      } else if (b >= 0 && b < 0.1 && c.m) drawFx(g, 'sparks1', sx, sy, v.u, { scale: 0.6 });
    }
  }
}

/** Cut a stage-px polyline at fractional vertex index `upto`. */
function sliceTo(pts: readonly number[], upto: number): number[] {
  const n = pts.length / 2;
  const out: number[] = [pts[0], pts[1]];
  for (let i = 1; i < n; i++) {
    const q = Math.min(1, upto - (i - 1));
    if (q <= 0) break;
    out.push(Math.round(pts[i * 2 - 2] + (pts[i * 2] - pts[i * 2 - 2]) * q), Math.round(pts[i * 2 - 1] + (pts[i * 2 + 1] - pts[i * 2 - 1]) * q));
  }
  return out;
}

/**
 * Pixel chain along a polyline: three art px thick, face links (an open oval: lit top, dark bottom, a hole) and edge
 * links (one bright pixel) alternating every 3 px, an ink line under the face links so it reads on a bright sky.
 * `charged` runs a hot pulse down the chain.
 */
export function chainPixels(c: Ctx, pts: readonly number[], maxLen: number, charged: boolean) {
  const g = c.g;
  let k = 0,
    walked = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const ax = pts[i - 2],
      ay = pts[i - 1],
      bx = pts[i],
      by = pts[i + 1];
    const L = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(L));
    // screen normal pointing up-ish
    let nx = -(by - ay) / (L || 1),
      ny = (bx - ax) / (L || 1);
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const ox = Math.round(nx),
      oy = Math.round(ny) || -1;
    for (let j = 0; j < n; j++, k++) {
      if (walked++ > maxLen) return;
      const x = Math.round(ax + ((bx - ax) * j) / n),
        y = Math.round(ay + ((by - ay) * j) / n);
      const ph = k % 6;
      const hot = charged && c.m > 0 && Math.sin(k * 0.45 - c.t * 22) > 0.55;
      if (ph < 3) {
        // face link: lit top, a hole in the middle, dark bottom, ink under it
        px(g, x + ox, y + oy, hot ? HOT : HI);
        if (ph !== 1) px(g, x, y, hot ? HOT : RED);
        px(g, x - ox, y - oy, DARK);
        px(g, x - 2 * ox, y - 2 * oy, INK);
      } else {
        // edge link: one bright pixel on an ink shadow
        px(g, x, y, hot ? HOT : ph === 4 ? HI : RED);
        px(g, x - ox, y - oy, INK);
      }
    }
  }
  void line;
}
