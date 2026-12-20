// Crash-through (owner: Run): no curtains between stages. Where the next district's first room begins, a barrier
// stands across the route (a masonry wall, a stained-glass window, or iron doors) and the hero bursts through it
// into the new district: the world holds a beat, the camera kicks, and bricks, shards or the torn-off doors tumble
// ahead of him. The broken frame stays behind as he runs on. Pure pixel fills at whole art pixels; the debris is
// closed-form ballistics from the smash time, so it freezes with hitstop (show clock) and replays deterministically.
// Reduced motion keeps the broken frame, drops the flying debris, the hold and the kick.
import type { SetPieceId } from '../../sim/types';
import { CHUNK, floorY, seamY, type RunLevel } from './level';
import { drawGateDress, type GateDress } from '../paint/gate';

export type CrashKind = 'wall' | 'glass' | 'doors' | 'gate';
/** What the director hands the renderer: the barrier (world u), and when it broke (show clock, -1 = intact). */
export type CrashView = {
  kind: CrashKind;
  x: number;
  y0: number;
  y1: number;
  at: number;
  hitY: number;
  seed: number;
  /** A district's blind gate (v4): `toll` 0..1 dealt so far (dents and torn slats), and how it resolved (cleared: he
   *  crashes through; failed: it holds a beat, then its shutter lifts into the lintel and he runs on under it).
   *  Undefined for a plain district barrier. */
  blind?: 'open' | 'cleared' | 'failed';
  toll?: number;
  /** v5b: show-clock time a failed gate's shutter started to lift (absent: down). */
  liftAt?: number;
  /** The blind's toll counter and ward (Paint's dressing, drawn on the intact gate). */
  dress?: GateDress;
};

/** World hold (s) and camera kick (CSS px) at the smash, at full motion. */
export const CRASH_HOLD = 0.09;
export const CRASH_KICK = 7;
/** Seconds the debris flies. */
export const CRASH_S = 1.3;
const THICK = 1.0;
/** A blind gate's width (u), and how far its gallows arm reaches back over the route (u) for the noose. */
const GATE_W = 1.5;
export const GATE_ARM = 1.1;
const DEBRIS_G = 26;
/** Seconds a failed gate's shutter takes to roll up into its lintel (in 4 steps). */
export const GATE_LIFT_S = 0.5;
/** How far a failed gate's shutter has rolled up (0 down … 1 open) at show time `show`. */
export const liftOf = (v: Pick<CrashView, 'liftAt'> | null | undefined, show: number) =>
  v?.liftAt === undefined ? 0 : Math.min(1, Math.max(0, Math.ceil(((show - v.liftAt) / GATE_LIFT_S) * 4) / 4));
/** The gate still bars the way: open (the toll is still being paid) or failed and not yet rolled up past his head. */
export const gateShut = (v: CrashView | null | undefined, show: number) =>
  !!v && v.kind === 'gate' && v.at < 0 && (v.blind === 'open' || (v.blind === 'failed' && liftOf(v, show) < 0.75));

export function crashKind(theme: SetPieceId): CrashKind {
  if (theme === 'counterweight' || theme === 'elite' || theme === 'kennel') return 'doors';
  if (theme === 'mirror' || theme === 'choir' || theme === 'organ' || theme === 'nave' || theme === 'archbishop' || theme === 'procession')
    return 'glass';
  return 'wall';
}

const fr = (n: number) => n - Math.floor(n);
const hash = (i: number, k = 0) => fr(Math.sin(i * 127.1 + k * 311.7 + 0.37) * 43758.5453);

/** The barrier at the first room of stage `index` ahead of x (null if that room is not in reach yet). */
export function barrierFor(level: RunLevel, seed: number, index: number, theme: SetPieceId, fromX: number): CrashView | null {
  const i0 = Math.floor(fromX / CHUNK) + 1;
  for (let i = i0; i < i0 + 6; i++) {
    if (level.stageAt(i * CHUNK + 0.5).index !== index) continue;
    const x = i * CHUNK;
    const top = seamY(seed, i);
    const floor = Math.min(floorY(seed, i - 1), floorY(seed, i));
    // Tall enough to cover the hero on any ledge he could cross it from.
    let high = top;
    for (const q of level.solids(x - 3, x + 1)) high = Math.max(high, q.top, q.topR ?? q.top);
    return { kind: crashKind(theme), x, y0: Math.min(floor, top) - 0.4, y1: Math.max(top + 3.6, high + 3.0), at: -1, hitY: top + 0.5, seed: i };
  }
  return null;
}

/** A district's blind gate standing across the route at x (where the run reaches it as the blind resolves). */
/** A blind gate at x, standing on `on` (the top of the hero's tier there; default the level's ground at x). */
export function gateAt(level: RunLevel, x: number, toll: number, seed: number, on?: number): CrashView {
  const ground = on ?? level.groundAt(x);
  const base = Number.isFinite(ground) ? ground : 0;
  let high = base;
  for (const q of level.solids(x - 3, x + 1)) high = Math.max(high, Math.min(q.top, base + 1.5));
  // (on his tier it stays 2.7 u, its lintel and toll in the shot; a leap into it rebounds off the shutter)
  return { kind: 'gate', x, y0: base - 0.4, y1: on !== undefined ? base + 2.7 : Math.max(base + 2.7, high + 2.2), at: -1, hitY: base + 0.6, seed: Math.floor(x), blind: 'open', toll };
}

/** Tracks the armed barrier; `step` breaks it when the hero reaches it and returns the hold to add (s). */
export function createCrash() {
  let view: CrashView | null = null;
  return {
    get view() {
      return view;
    },
    arm(v: CrashView | null) {
      view = v;
    },
    /** Update a standing blind gate's toll and outcome. */
    blind(state: CrashView['blind'], toll: number, dress?: GateDress) {
      if (view?.kind === 'gate' && view.at < 0) view = { ...view, blind: state, toll, dress };
    },
    /** A failed gate's shutter rolls up into its lintel (the Temple kept its layer; the run goes on). */
    lift(show: number) {
      if (view?.kind === 'gate' && view.at < 0 && view.blind === 'failed' && view.liftAt === undefined) view = { ...view, liftAt: show };
    },
    clear() {
      view = null;
    },
    step(hero: { x: number; y: number }, show: number, motion: number): number {
      if (!view) return 0;
      if (view.at < 0 && view.blind !== 'failed' && view.blind !== 'open' && hero.x + 0.35 >= view.x - (view.kind === 'gate' ? 0.75 : 0)) {
        const y1 = Math.max(view.y1, hero.y + 1.7);
        view = { ...view, y1, at: show, hitY: Math.max(view.y0 + 0.4, Math.min(y1 - 0.4, hero.y + 0.55)) };
        return CRASH_HOLD * Math.max(0, Math.min(1, motion));
      }
      // Gone once it is well behind the hero.
      if ((view.at >= 0 || view.blind === 'failed') && hero.x - view.x > 14) view = null;
      return 0;
    },
  };
}

/**
 * What the toll does to the shutter, in steel (not glowing paint): `toll` 0..1 dents the slats (a dark recess with a
 * lit lower lip), splits them along 1-px fracture lines with bright torn edges, and past 60 % tears whole slats open
 * (a black gap with bent, ragged ends and a hot ember at the deepest tear). Everything is 1 art px wide and seeded.
 */
function steelDamage(g: CanvasRenderingContext2D, L: number, R: number, y0: number, y1: number, T: number, B: number, toll: number, seed: number, u: number, slat: number, p: Pal) {
  const W = R - L,
    H = B - T;
  if (W < 6 || toll <= 0) return;
  const inside = (x: number, y: number) => x >= L && x < R && y >= y0 && y < y1;
  const dot = (x: number, y: number, c: string) => {
    if (!inside(x, y)) return;
    g.fillStyle = c;
    g.fillRect(x, y, 1, 1);
  };
  // dents: a recess the width of a fist, darker steel with a lit lower lip
  const dents = Math.round(toll * 5);
  for (let i = 0; i < dents; i++) {
    const w = Math.max(3, Math.round(u * (0.16 + 0.12 * hash(i, seed + 21)))),
      h = Math.max(2, Math.round(w * 0.55));
    const x = Math.round(L + 1 + hash(i, seed + 22) * Math.max(1, W - w - 2)),
      y = Math.round(T + (0.1 + 0.75 * hash(i, seed + 23)) * H);
    if (y + h >= y1 || y < y0) continue;
    g.fillStyle = p.accent[3];
    g.fillRect(x + 1, y, w - 2, h);
    g.fillRect(x, y + 1, w, h - 2);
    g.fillStyle = p.dark;
    g.fillRect(x + 1, y, w - 2, 1);
    g.fillStyle = p.lite;
    g.fillRect(x + 1, y + h - 1, w - 2, 1);
  }
  // fractures: 1-px dark lines wandering down the slats, the torn edge lit on their right
  const cracks = Math.round(toll * 4);
  for (let c = 0; c < cracks; c++) {
    let x = Math.round(L + 2 + hash(c, seed + 31) * Math.max(1, W - 4)),
      y = Math.round(T + (0.1 + 0.6 * hash(c, seed + 32)) * H);
    const len = Math.round(u * (0.35 + 0.35 * hash(c, seed + 33)));
    for (let j = 0; j < len; j++) {
      dot(x, y, p.dark);
      if (j % 2 === 0) dot(x + 1, y, p.lite);
      // a short branch off the main split now and then
      if (j % 5 === 4) dot(x + (hash(c * 5 + j, seed) < 0.5 ? -1 : 1), y + 1, p.dark);
      y += 1;
      const r = hash(c * 17 + j, seed + 34);
      x += r < 0.3 ? -1 : r > 0.7 ? 1 : 0;
    }
  }
  // torn slats: a black gap across the slat with bent, ragged ends; the deepest one keeps an ember at its core
  const tears = toll >= 0.6 ? 1 + Math.floor((toll - 0.6) * 5) : 0;
  for (let i = 0; i < tears; i++) {
    const row = Math.floor(hash(i, seed + 41) * Math.max(1, Math.floor(H / slat) - 1));
    const y = T + row * slat + Math.round(slat * 0.35);
    const gw = Math.max(4, Math.round(W * (0.3 + 0.25 * hash(i, seed + 42)))),
      gx = Math.round(L + hash(i, seed + 43) * Math.max(1, W - gw));
    const gh = Math.max(1, Math.round(slat * 0.3));
    if (y + gh >= y1) continue;
    for (let x = gx; x < gx + gw; x++) {
      // ragged: the gap's height wobbles, thinner at its ends
      const edge = Math.min(x - gx, gx + gw - 1 - x);
      const hh = edge < 2 ? Math.max(1, gh - 1) : gh + (hash(x, seed + 44) < 0.3 ? 1 : 0);
      g.fillStyle = '#05070a';
      g.fillRect(x, y, 1, hh);
      dot(x, y - 1, p.lite); // the bent upper lip catches the light
      if (hash(x, seed + 45) < 0.4) dot(x, y + hh, p.accent[3]);
    }
    if (i === 0 && toll >= 0.8) {
      const ex = gx + Math.round(gw * (0.4 + 0.2 * hash(i, seed + 46)));
      dot(ex, y, p.accent[0]);
      dot(ex + 1, y, p.accent[2]);
    }
  }
}

/** Camera kick (CSS px, × motion) this long after the smash. */
export function crashKick(v: CrashView | null | undefined, show: number, motion: number): number {
  if (!v || v.at < 0 || motion <= 0) return 0;
  const k = show - v.at;
  if (k < 0 || k > 0.3) return 0;
  return CRASH_KICK * motion * (1 - k / 0.3) * (Math.floor(k * 40) % 2 ? -1 : 1);
}

type Pal = { body: string; dark: string; lite: string; accent: string[] };
const PAL: Record<CrashKind, Pal> = {
  wall: { body: '#3b3040', dark: '#17111c', lite: '#6e5c6c', accent: ['#47394b', '#2b2231'] },
  glass: { body: '#4a3f52', dark: '#120d17', lite: '#efe0b0', accent: ['#93304e', '#2f5794', '#b98c36', '#3f7f55', '#683c94', '#93304e'] },
  doors: { body: '#2f2a36', dark: '#16131b', lite: '#c9a24a', accent: ['#3d3746', '#8a7f6a'] },
  // a district's blind gate: a gunmetal blast shutter between hazard-striped pylons (the toll dents and tears it)
  gate: { body: '#3a4049', dark: '#0f1216', lite: '#8d98a6', accent: ['#ff8a1c', '#1c1f25', '#ffd08a', '#262b33'] },
};

/**
 * Draw the barrier (intact, or its broken frame and flying debris) into the pixel stage. `show` is the director's
 * show clock (hitstop removed), `m` the motion scale.
 */
export function drawCrash(g: CanvasRenderingContext2D, v: CrashView, show: number, u: number, toScreen: (x: number, y: number) => [number, number], m: number) {
  const p = PAL[v.kind];
  const px = Math.max(1, Math.round(u / 11));
  const thick = v.kind === 'gate' ? GATE_W : THICK;
  const [xl, yt] = toScreen(v.x - thick / 2, v.y1);
  const [xr, yb] = toScreen(v.x + thick / 2, v.y0);
  const L = Math.round(xl),
    R = Math.round(xr),
    T = Math.round(yt),
    B = Math.round(yb);
  const W = R - L,
    H = B - T;
  if (R < -u * 4 || L > g.canvas.width + u * 4) return;
  const k = v.at < 0 ? -1 : show - v.at;
  const [, hy] = toScreen(v.x, v.hitY);
  const hitY = Math.round(hy);
  const hole = Math.round(u * 0.95);
  // The frame: intact, or broken around the hero's hole (a lintel above, a stub below).
  const panel = (y0: number, y1: number) => {
    if (y1 <= y0) return;
    g.fillStyle = p.dark;
    g.fillRect(L - px, y0, W + 2 * px, y1 - y0);
    g.fillStyle = p.body;
    g.fillRect(L, y0, W, y1 - y0);
    if (v.kind === 'wall') {
      const bh = Math.max(2, Math.round(u * 0.18)),
        bw = Math.max(3, Math.round(u * 0.34));
      for (let y = y0, row = 0; y < y1; y += bh, row++) {
        g.fillStyle = p.dark;
        g.fillRect(L, y, W, px);
        for (let x = L + ((row % 2) * bw) / 2; x < R; x += bw) {
          g.fillRect(Math.round(x), y, px, Math.min(bh, y1 - y));
          g.fillStyle = hash(row, x) < 0.35 ? p.accent[0] : p.body;
          g.fillRect(Math.round(x) + px, y + px, Math.max(1, Math.min(bw - px, R - x - px)), Math.max(1, Math.min(bh - px, y1 - y - px)));
          g.fillStyle = p.dark;
        }
      }
      g.fillStyle = p.lite;
      g.fillRect(L, y0, px, y1 - y0);
    } else if (v.kind === 'glass') {
      // a tall church window: stone mullions, lead cames around big jewel panes lit from behind, a pointed head
      const cw = Math.max(4, Math.round(u * 0.36)),
        ch = Math.max(5, Math.round(u * 0.5));
      g.fillStyle = p.dark;
      g.fillRect(L, y0, W, y1 - y0);
      const mid = L + Math.round(W / 2);
      for (let y = y0, row = 0; y < y1; y += ch, row++) {
        // the pointed head: panes step in toward the middle near the window's top (only on the intact top piece)
        const fromTop = y - T;
        const inset = fromTop < W ? Math.round(((W - fromTop) / W) * (W / 2 - px)) : 0;
        for (let x = L + 2 * px, col = 0; x < R - 2 * px; x += cw, col++) {
          const x1 = Math.min(x + cw - px, R - 2 * px);
          if (x1 <= L + inset + px || x >= R - inset - px) continue;
          const xa = Math.max(x, L + inset + px),
            xb = Math.min(x1, R - inset - px);
          g.fillStyle = p.accent[Math.floor(hash(row + v.seed * 3, col) * p.accent.length)];
          g.fillRect(xa, y + px, xb - xa, Math.max(1, Math.min(ch - px, y1 - y - px)));
          // the glow behind the glass: a lighter core in each pane
          g.fillStyle = 'rgba(255,240,200,0.18)';
          g.fillRect(xa + px, y + 2 * px, Math.max(1, xb - xa - 2 * px), Math.max(1, Math.min(ch - 3 * px, y1 - y - 3 * px)));
        }
      }
      g.fillStyle = p.body;
      g.fillRect(L, y0, 2 * px, y1 - y0);
      g.fillRect(R - 2 * px, y0, 2 * px, y1 - y0);
      g.fillRect(mid - Math.floor(px / 2), y0, px, y1 - y0);
    } else if (v.kind === 'gate') {
      // a gunmetal blast shutter: dark slat seams, a centre seam with bolts, hazard pylons (diagonal stripes) and
      // the toll's cracks glowing sodium orange in the steel
      const pyl = Math.max(2 * px, Math.round(u * 0.14));
      const slat = Math.max(3, Math.round(u * 0.34));
      g.fillStyle = p.dark;
      for (let y = y0 + slat; y < y1; y += slat) g.fillRect(L + pyl, y, W - 2 * pyl, px);
      g.fillStyle = p.lite;
      g.fillRect(L + pyl, y0, W - 2 * pyl, px);
      const mid = L + Math.round(W / 2);
      g.fillStyle = p.dark;
      g.fillRect(mid - px, y0, 2 * px, y1 - y0);
      g.fillStyle = p.lite;
      for (let y = y0 + Math.round(slat / 2); y < y1; y += slat) {
        g.fillRect(mid - 3 * px, y, px, px);
        g.fillRect(mid + 2 * px, y, px, px);
      }
      const step = Math.max(3, Math.round(u * 0.3));
      for (const x0 of [L, R - pyl]) {
        g.fillStyle = p.accent[1];
        g.fillRect(x0, y0, pyl, y1 - y0);
        g.fillStyle = p.accent[0];
        for (let y = y0; y < y1; y += px)
          for (let x = x0; x < x0 + pyl; x += px) if (Math.floor((y - T + x - x0) / step) % 2 === 0) g.fillRect(x, y, px, px);
      }
      steelDamage(g, L + pyl, R - pyl, y0, y1, T, B, Math.min(1, v.toll ?? 0), v.seed, u, slat, p);
    } else {
      // riveted iron with a gold seam
      g.fillStyle = p.accent[0];
      g.fillRect(L + px, y0, Math.max(1, Math.round(W / 2) - 2 * px), y1 - y0);
      g.fillStyle = p.lite;
      g.fillRect(L + Math.round(W / 2), y0, px, y1 - y0);
      g.fillStyle = p.accent[1];
      for (let y = y0 + 2 * px; y < y1; y += Math.round(u * 0.4)) {
        g.fillRect(L + 2 * px, y, px, px);
        g.fillRect(R - 3 * px, y, px, px);
      }
    }
  };
  if (v.kind === 'gate') {
    // the lintel beam over it and a warning lamp: amber while the toll is
    // open, red when it failed (a slow 1.5 Hz blink), dark once it is cleared
    const lt = Math.max(2 * px, Math.round(u * 0.28));
    const arm = Math.round(GATE_ARM * u);
    g.fillStyle = p.dark;
    g.fillRect(L - arm - px, T - lt, W + arm + 4 * px, lt);
    g.fillStyle = p.body;
    g.fillRect(L - arm, T - lt + px, W + arm + 2 * px, lt - 2 * px);
    // a brace under the arm and the hook at its end
    g.fillStyle = p.dark;
    for (let i = 0; i < Math.round(arm * 0.5); i++) g.fillRect(L - i - px, T + i, 2 * px, px);
    g.fillRect(L - arm + px, T, px, 2 * px);
    const lamp = v.blind === 'failed' ? (Math.floor(show * 3) % 2 ? '#ff2a3a' : '#5a0d16') : v.blind === 'open' ? '#ffb02a' : '#2a2f36';
    g.fillStyle = lamp;
    g.fillRect(L + Math.round(W / 2) - px, T - lt + px, 2 * px, Math.max(px, lt - 2 * px));
  }
  if (k < 0) {
    // a failed gate rolls its shutter up into the lintel, a slat-step at a time, and he runs on under it
    const up = v.kind === 'gate' ? liftOf(v, show) : 0;
    if (up >= 1) return;
    panel(T, B - Math.round(up * (B - T)));
    if (up > 0) return;
    if (v.kind === 'gate' && v.dress) {
      const lt = Math.max(2 * px, Math.round(u * 0.28));
      drawGateDress(g, { L, R, T, B, lintel: lt, pylon: Math.max(2 * px, Math.round(u * 0.14)) }, v.dress, show, m);
    }
    return;
  }
  // Broken: a jagged lintel above the hole and a stub below it.
  const jag = (y: number, dir: 1 | -1) => {
    g.fillStyle = p.body;
    for (let x = L; x < R; x += px) {
      const d = Math.round(hash(x - L, v.seed) * u * 0.35);
      if (dir > 0) g.fillRect(x, y, px, d);
      else g.fillRect(x, y - d, px, d);
    }
  };
  const top = hitY - hole,
    bot = hitY + Math.round(hole * 0.55);
  panel(T, top);
  jag(top, 1);
  panel(bot, B);
  jag(bot, -1);
  if (!m || k > CRASH_S) return;
  // Debris thrown forward from the hole, under gravity.
  const n = v.kind === 'glass' ? 28 : v.kind === 'wall' || v.kind === 'gate' ? 26 : 2;
  const fade = k > CRASH_S - 0.3 ? (CRASH_S - k) / 0.3 : 1;
  for (let i = 0; i < n; i++) {
    let x: number, y: number, w: number, h: number;
    if (v.kind === 'doors') {
      // the two door leaves, torn off and flung, tumbling (their width swings with the spin)
      const vx = 7 + i * 3,
        vy = 3.5 - i * 1.5;
      const wx = v.x + vx * k,
        wy = (i ? v.y0 + 0.2 : v.hitY - 0.2) + vy * k - 0.5 * DEBRIS_G * k * k;
      const spin = Math.abs(Math.cos(k * (7 + i * 3)));
      w = Math.max(px, Math.round((THICK * 0.45 + spin * 1.0) * u));
      h = Math.round(1.6 * u);
      [x, y] = toScreen(wx, wy);
      x = Math.round(x - w / 2);
      y = Math.round(y - h);
      g.fillStyle = p.dark;
      g.fillRect(x - px, y - px, w + 2 * px, h + 2 * px);
      g.fillStyle = p.accent[0];
      g.fillRect(x, y, w, h);
      g.fillStyle = p.lite;
      g.fillRect(x, y, w, px);
      continue;
    }
    const a = hash(i, 1 + v.seed),
      b = hash(i, 2 + v.seed),
      c = hash(i, 3 + v.seed);
    const vx = 3 + a * 9,
      vy = -1.5 + b * 6.5;
    const y0 = v.hitY + (c - 0.5) * 1.6;
    const wx = v.x + 0.2 + vx * k,
      wy = y0 + vy * k - 0.5 * DEBRIS_G * k * k;
    if (wy < v.y0 - 3) continue;
    [x, y] = toScreen(wx, wy);
    const s = v.kind === 'wall' || v.kind === 'gate' ? 0.1 + hash(i, 4) * 0.2 : 0.06 + hash(i, 4) * 0.12;
    // tumbling: chunks alternate between lying and standing every few frames
    const flip = Math.floor(k * (10 + i)) % 2;
    w = Math.max(px, Math.round(s * u * (flip ? 0.6 : 1.2)));
    h = Math.max(px, Math.round(s * u * (flip ? 1.2 : 0.6)));
    if (fade < 1 && hash(i, 9) > fade) continue;
    x = Math.round(x);
    y = Math.round(y);
    if (v.kind === 'wall' || v.kind === 'gate') {
      g.fillStyle = p.dark;
      g.fillRect(x - px, y - px, w + 2 * px, h + 2 * px);
      g.fillStyle = v.kind === 'gate' && i % 4 === 0 ? p.accent[0] : i % 3 ? p.body : p.accent[1];
      g.fillRect(x, y, w, h);
      g.fillStyle = p.lite;
      g.fillRect(x, y, w, px);
    } else {
      g.fillStyle = Math.floor(k * 20 + i) % 3 ? p.accent[i % p.accent.length] : p.lite;
      g.fillRect(x, y, w, h);
    }
  }
  // dust (wall) or a glitter burst (glass) at the hole for the first moments
  if (k < 0.35 && v.kind !== 'doors') {
    const r = Math.round(u * (0.3 + k * 2.2));
    g.fillStyle = v.kind === 'wall' ? p.lite : v.kind === 'gate' ? p.accent[2] : '#fff6d8';
    for (let j = 0; j < 10; j++) {
      const ang = hash(j, 7 + v.seed) * Math.PI * 2;
      const d = r * (0.5 + 0.5 * hash(j, 8));
      g.fillRect(Math.round(R + Math.cos(ang) * d), Math.round(hitY + Math.sin(ang) * d * 0.7), px, px);
    }
  }
}
