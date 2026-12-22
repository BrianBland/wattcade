// RIPCORD v6 Bestiary: the War Temple's art API (the walking, slamming boss of the finale and the skyline giant). The
// rider's MJ sheet 14 cut into five damage states (`temple-1..5`, bestiary.py): 1–3 standing on two stilt legs as the
// plating cracks and tears, 4 kneeling on a broken leg, 5 its heart bared. Standing states are a jointed puppet cut
// from the one cutout at draw time: the body above the hips and two legs that swing on hip pivots (drawn behind it),
// so it WALKS with its feet planted, REARS and lifts its front leg through a WIND-UP, STAMPS it down in the SLAM (dust,
// a crack racing ahead, a shockwave rolling at the hero), RECOILS when struck back, tears a visible plate off when a
// layer is lost (BREAK, an overlay over any anim), and plays the three endings: FALL (shudders, buckles, topples and
// lies), LIMP (lurching on its cracked front leg) and STRIDE OFF (long strides, its back turned). Kneeling states lurch
// and slam with the whole body. Pure pose maths (`templePose`) is separate from drawing and tested.
//
// Drawn at the origin (its feet's anchor), y down, `u` art px per world unit, the cutout facing +x (`facing` flips it).
import { drawFx } from './fxAtlas';
import { artBit, artSprite, type Sprite } from './foeSprites';
import { bossHitMode, tintFrames } from './foeBoss';
import type { ArtMode } from './foeArt';

type G = CanvasRenderingContext2D;
export type TempleState = 1 | 2 | 3 | 4 | 5;
export type TempleAnim = 'stand' | 'walk' | 'windup' | 'slam' | 'recoil' | 'break' | 'fall' | 'limp' | 'strideOff';
export type TempleLook = {
  /** Layers stripped so far, out of `max` (the stakes' temple): picks the damage-state art. */
  layers: number;
  max: number;
  /** Pin the damage state instead (the archbishop fight's own mapping). */
  state?: TempleState;
  anim: TempleAnim;
  /** Seconds into `anim` (the show clock, so a hitstop holds it). Loops (walk, limp, strideOff, stand) run on. */
  s: number;
  /** +1 faces right (the cutout's own way). */
  facing: 1 | -1;
  /** Show clock (vents, heart beat, breathing). */
  t: number;
  /** Leg cycles for walk / limp / strideOff (feed `bossGait.update(x, …)` so the planted feet never slide); defaults
   *  from `s`. */
  gait?: number;
  /** Seconds since a layer was stripped (undefined or < 0: none): a plate tears off over any anim. */
  lost?: number;
  /** Seconds since a blade blow landed (< 0 none), and real seconds since its first frame (< 0 unknown). */
  hitS?: number;
  flashS?: number;
  /** motionScale (shake, tremble and debris spray scale with it; poses still read at 0). */
  motion?: number;
};

/** Seconds per anim: windup → slam is the blow (the slam stamps at its s = 0); recoil, break and fall play once
 *  (fall then lies still, its dust settling until `fallDust`); the loops' periods. */
export const TEMPLE_ANIM = {
  windup: 0.6,
  slam: 0.55,
  recoil: 0.7,
  break: 0.9,
  fall: 2.6,
  fallDust: 3.6,
  /** fall's beats: shudder until, buckle until, topple until (the impact). */
  fallShudder: 0.5,
  fallBuckle: 1.0,
  fallImpact: 1.9,
  limpStep: 1.4,
  strideHz: 0.85,
  walkHz: 0.7,
} as const;

/** Damage-state art for `layers` stripped of `max`: whole 1, cracking 2–3, kneeling once `crippled` of it is gone, its
 *  heart bared when only the heart is left. */
export function templeStateOf(layers: number, max: number, crippled = 0.6): TempleState {
  if (max <= 0 || layers <= 0) return 1;
  if (layers >= max - 1) return 5;
  const k = layers / max;
  if (k >= crippled) return 4;
  return k >= 0.3 ? 3 : 2;
}
const stateOf = (l: TempleLook): TempleState => l.state ?? templeStateOf(l.layers, l.max);

/** The War Temple's height in world units (state 1; the others keep the art's shared source scale). */
export const TEMPLE_H = 4.2;
/** Its size at `u` (art px), or a nominal size before the art loads. */
export function templeSize(state: TempleState, u: number): { w: number; h: number } {
  const s = artSprite(`temple-${state}`, u);
  if (s) return { w: s.w, h: s.h };
  const H = [1, 1, 0.96, 0.88, 0.71, 0.65][state];
  return { w: Math.round(u * 1.3), h: Math.round(u * TEMPLE_H * H) };
}
/** World units ahead of its feet where the slam lands (its stamping foot) and how far the shockwave rolls past it. */
export function templeSlamReach(state: TempleState): { foot: number; wave: number } {
  return state <= 3 ? { foot: 0.75, wave: 3.4 } : { foot: 0.9, wave: 2.8 };
}

/** The stilt legs per standing state (fractions of the sprite, facing +x): the hip line (y from the top) and the x the
 *  legs part at (the back leg left of it, the front leg right of it). Measured on the shipped cutouts. */
const LEGS: Partial<Record<TempleState, { hip: number; cx: number }>> = {
  1: { hip: 0.56, cx: 0.45 },
  2: { hip: 0.55, cx: 0.5 },
  3: { hip: 0.6, cx: 0.42 },
};
/** Red eye / port glints per state (fractions), the bared heart, and the spire tips that vent steam. */
const EYES: Record<TempleState, ReadonlyArray<readonly [number, number]>> = {
  1: [[0.63, 0.2]],
  2: [[0.36, 0.25], [0.3, 0.25]],
  3: [[0.25, 0.53]],
  4: [[0.24, 0.36]],
  5: [[0.38, 0.29]],
};
const HEART: Partial<Record<TempleState, readonly [number, number]>> = { 5: [0.41, 0.59] };
const VENTS: Record<TempleState, ReadonlyArray<readonly [number, number]>> = {
  1: [[0.25, 0.02], [0.45, 0.04]],
  2: [[0.35, 0.05], [0.5, 0.05]],
  3: [[0.35, 0.03], [0.62, 0.3]],
  4: [[0.35, 0.03], [0.66, 0.2]],
  5: [[0.25, 0.08], [0.38, 0.06]],
};
/** The plate a lost layer tears off (fractions of the art it is torn from: x0, y0, x1, y1), per state. */
const PLATE: Record<TempleState, readonly [number, number, number, number]> = {
  1: [0.5, 0.18, 0.96, 0.44],
  2: [0.52, 0.3, 0.98, 0.52],
  3: [0.55, 0.36, 0.98, 0.6],
  4: [0.5, 0.3, 0.95, 0.55],
  5: [0.45, 0.4, 0.9, 0.62],
};

export type TemplePose = {
  /** Leg angles (radians, canvas: negative swings the foot forward/+x) for the back and the front leg. */
  back: number;
  front: number;
  /** Body: rise (fraction of its height, up), tilt (radians, + leans forward), squash (0..), x shift (units). */
  rise: number;
  tilt: number;
  sq: number;
  dx: number;
  /** Whole-body rotation about its front foot (the fall), and screen shake in art px (× motion). */
  rot: number;
  shake: number;
  /** 0..1 eye/port glow, and 0..1 tremble. */
  glow: number;
  tremble: number;
};

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const stepped = (k: number, n: number) => Math.min(1, Math.floor(clamp01(k) * n + 1e-6) / n);

/** The rig's pose for a look (pure). `standing` states swing their legs; kneeling ones lurch with the whole body. */
export function templePose(l: TempleLook): TemplePose {
  const state = stateOf(l);
  const standing = state <= 3;
  const m = l.motion ?? 1;
  const p: TemplePose = { back: 0, front: 0, rise: 0, tilt: 0, sq: 0, dx: 0, rot: 0, shake: 0, glow: 0.35, tremble: 0 };
  const s = Math.max(0, l.s);
  const A = TEMPLE_ANIM;
  const legSwing = (amp: number, cycles: number) => {
    const ph = cycles * Math.PI * 2;
    p.front = -amp * Math.sin(ph);
    p.back = amp * Math.sin(ph);
    // a planted foot drops the hips as the legs spread; each footfall lands with a jolt
    p.rise = -(1 - Math.cos(amp * Math.abs(Math.sin(ph)))) * 0.5 - 0.006 * Math.max(0, Math.cos(ph * 2));
  };
  switch (l.anim) {
    case 'stand':
      p.rise = 0.004 * Math.sin(l.t * 1.6) * m;
      break;
    case 'walk':
    case 'strideOff': {
      const hz = l.anim === 'walk' ? A.walkHz : A.strideHz;
      const cyc = l.gait ?? s * hz;
      if (standing) legSwing(l.anim === 'walk' ? 0.2 : 0.26, cyc);
      else {
        // kneeling: it hauls itself along, a heave and a drag
        const ph = cyc * Math.PI * 2;
        p.tilt = 0.05 * Math.sin(ph);
        p.rise = 0.025 * Math.max(0, Math.sin(ph));
      }
      break;
    }
    case 'limp': {
      // a step every limpStep: weight onto the cracked front leg dips it and lists it forward; the back leg swings
      const q = (l.gait ?? s / A.limpStep) % 1;
      const dip = q < 0.4 ? Math.sin((q / 0.4) * Math.PI) : 0;
      p.tilt = 0.06 + 0.07 * dip;
      p.rise = -0.035 * dip;
      if (standing) {
        p.front = -0.06 + 0.1 * dip; // stiff, buckling under the weight
        p.back = q < 0.4 ? 0.12 * dip : -0.22 * Math.sin(((q - 0.4) / 0.6) * Math.PI);
      }
      break;
    }
    case 'windup': {
      const k = smooth(stepped(s / A.windup, 4)); // the telegraph in four held steps
      p.tremble = s > A.windup * 0.66 ? 1 : 0;
      p.glow = 0.35 + 0.65 * k;
      p.rise = 0.05 * k;
      p.tilt = -0.08 * k; // rears back
      if (standing) {
        p.front = -0.75 * k; // the front leg lifts high and forward
        p.back = 0.12 * k;
      } else p.rise = 0.07 * k;
      break;
    }
    case 'slam': {
      // two frames of the leg (or the body) coming down, then the squash rings out and the leg settles back
      const drop = s < 0.066 ? 1 - s / 0.066 : 0;
      p.glow = 1 - clamp01(s / A.slam) * 0.65;
      p.rise = 0.05 * drop;
      p.tilt = s < 0.066 ? -0.08 * drop + 0.05 * (1 - drop) : 0.05 * (1 - clamp01((s - 0.2) / 0.35));
      p.sq = s < 0.066 ? 0 : 0.12 * Math.max(0, 1 - (s - 0.066) / 0.28);
      p.shake = s < 0.35 ? Math.round(Math.sin(s * 70) * 3 * (1 - s / 0.35)) : 0;
      if (standing) {
        p.front = s < 0.066 ? -0.75 * drop - 0.22 * (1 - drop) : -0.22 * (1 - clamp01((s - 0.25) / 0.3));
        p.back = 0.12 * drop;
      }
      break;
    }
    case 'recoil': {
      // struck back: it reels away, wobbles and steps to catch itself
      const k = clamp01(s / A.recoil);
      const env = Math.exp(-4 * k);
      p.tilt = -0.14 * env * Math.cos(k * 9);
      p.dx = -0.18 * Math.sin(Math.min(1, k * 2.4) * Math.PI * 0.5);
      p.sq = 0.06 * env;
      p.shake = s < 0.2 ? Math.round(Math.sin(s * 90) * 2 * (1 - s / 0.2)) : 0;
      if (standing) {
        p.back = 0.22 * env;
        p.front = -0.12 * env;
      }
      break;
    }
    case 'break':
      // the body jolts as the plate tears (the plate itself is drawn by the break overlay)
      p.shake = s < 0.3 ? Math.round(Math.sin(s * 80) * 3 * (1 - s / 0.3)) : 0;
      p.sq = s < 0.25 ? 0.05 * (1 - s / 0.25) : 0;
      p.tilt = -0.05 * Math.exp(-6 * s);
      break;
    case 'fall': {
      if (s < A.fallShudder) {
        p.shake = Math.floor(s * 24) % 2 ? 2 : -2;
        p.glow = Math.floor(s * 18) % 3 ? 0.9 : 0.2; // its eyes flicker
      } else if (s < A.fallBuckle) {
        const k = smooth((s - A.fallShudder) / (A.fallBuckle - A.fallShudder));
        if (standing) {
          p.back = 0.34 * k;
          p.front = -0.34 * k;
        }
        p.rise = -0.1 * k;
        p.sq = 0.05 * k;
        p.glow = 0.5 * (1 - k);
      } else {
        const k = clamp01((s - A.fallBuckle) / (A.fallImpact - A.fallBuckle));
        if (standing) {
          p.back = 0.34;
          p.front = -0.34;
        }
        p.rise = -0.1;
        p.sq = 0.05;
        p.glow = 0;
        // topples forward about its front foot, faster and faster, bounces once on the impact and lies
        const lie = 1.48;
        if (s < A.fallImpact) p.rot = lie * k * k;
        else {
          const b = s - A.fallImpact;
          p.rot = lie - (b < 0.35 ? 0.09 * Math.sin((b / 0.35) * Math.PI) : 0);
          p.shake = b < 0.3 ? Math.round(Math.sin(b * 60) * 3 * (1 - b / 0.3)) : 0;
        }
      }
      break;
    }
  }
  // a blade blow staggers it a little (never the full recoil)
  const h = l.hitS ?? -1;
  if (h >= 0 && h < 0.3) {
    p.sq += 0.05 * (1 - h / 0.3);
    p.shake += h < 0.2 ? Math.round(Math.sin(h * 90) * 2 * (1 - h / 0.2)) : 0;
  }
  p.shake *= m;
  p.tremble *= m > 0 ? 1 : 0;
  return p;
}

let motion = 1;
export const setWarTempleMotion = (m: number) => void (motion = m);
const hash = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** Screen px per procedural pixel (stars, cracks, waves): 2 on the fine sprite layer, so details keep their size. */
const pxOf = (u: number) => Math.max(1, Math.round(u / 40));
const qa = (a: number) => Math.round(a / 0.02) * 0.02; // angles in steps (no rotation crawl)

function star(g: G, x: number, y: number, L: number, c: string, q: number, core = '#ffffff') {
  x = Math.round(x);
  y = Math.round(y);
  g.fillStyle = c;
  g.fillRect(x - L * q, y, (L * 2 + 1) * q, q);
  g.fillRect(x, y - L * q, q, (L * 2 + 1) * q);
  g.fillStyle = core;
  g.fillRect(x, y, q, q);
}

const GIBS = ['plate0', 'plate2', 'gear1', 'cable1', 'servo0', 'plate5', 'spring1', 'gear4', 'plate3', 'gear2'];
/** Gibs and stones in an analytic arc (sprite px; s seconds since thrown). */
function gibs(g: G, u: number, ox: number, oy: number, s: number, seed: number, n: number, spread = 2.6, life = 1.2) {
  if (s < 0 || s > life) return;
  for (let i = 0; i < n; i++) {
    const vx = (hash(seed + i) * 2 - 0.3) * spread * u,
      vy = -(1.5 + hash(seed + i * 7) * 2.5) * u,
      gr = 14 * u;
    const x = ox + vx * s,
      y = Math.min(-2, oy + vy * s + 0.5 * gr * s * s);
    const sp = artBit(GIBS[(i + seed) % GIBS.length], u, s * (8 + i * 3));
    if (sp) g.drawImage(sp.c, Math.round(x - sp.ax), Math.round(y - sp.ay));
  }
}

/**
 * Draw the War Temple. Everything it throws (dust, the crack, the shockwave, torn plates, gibs) is drawn here too,
 * in its own frame (+x ahead of it).
 */
export function drawWarTemple(g: G, l: TempleLook, u: number): void {
  const state = stateOf(l);
  const mt = (l.motion ?? motion) * motion;
  const mode: ArtMode = l.hitS !== undefined ? bossHitMode({ hitS: l.hitS, flashS: l.flashS }, mt, tintFrames('temple', l.hitS)) : 'plain';
  const lostFlash = l.lost !== undefined && l.lost >= 0 && l.lost < 0.05 && mt > 0;
  const spr = artSprite(`temple-${state}`, u, lostFlash ? 'tint' : mode) ?? artSprite('temple-1', u, mode);
  if (!spr) return;
  const p = templePose({ ...l, motion: mt });
  const q = pxOf(u);
  const W = spr.w,
    H = spr.h;
  const ox = -spr.ax,
    oy = -spr.ay;
  g.save();
  g.imageSmoothingEnabled = false;
  g.scale(l.facing, 1);
  const shake = p.shake * q + (p.tremble && Math.floor(l.t * 30) % 2 ? q : 0);
  g.translate(Math.round(shake + p.dx * u), 0);
  // the fall: everything turns about its front foot (kneeling, about its belly: the knee ahead of it goes under), and
  // what the turn puts below the floor line is buried
  const pivX = ox + W * (state === 5 ? 0.66 : 0.86);
  if (p.rot) {
    g.beginPath();
    g.rect(-4 * H, -4 * H, 8 * H, 4 * H + q);
    g.clip();
    g.translate(Math.round(pivX), 0);
    g.rotate(qa(p.rot));
    g.translate(-Math.round(pivX), 0);
  }
  const legs = LEGS[state];
  const rise = Math.round(p.rise * H),
    sq = Math.round(p.sq * H * 0.25);
  const by = -rise + sq; // the body's offset (y down)
  if (legs) {
    const hip = Math.round(H * legs.hip),
      cx = Math.round(W * legs.cx);
    const L = H - hip;
    const ov = Math.max(2, Math.round(H * 0.03)); // each leg reaches up under the body, so swinging never opens a seam
    const hipY = oy + hip + by;
    const leg = (x0: number, w: number, a: number) => {
      if (w <= 0) return;
      const jx = ox + x0 + w / 2;
      g.save();
      g.translate(Math.round(jx), hipY);
      g.rotate(qa(a));
      // planted feet: the leg spans hip to floor line whatever the body's rise or squash
      const len = Math.max(4, L - by);
      g.drawImage(spr.c, x0, hip - ov, w, L + ov, -Math.round(w / 2), -ov, w, len + ov);
      g.restore();
    };
    leg(0, cx, p.back);
    leg(cx, W - cx, p.front);
    // the body (tilts about the hips: a shear, so its rows stay whole)
    g.save();
    if (p.tilt) g.transform(1, 0, -p.tilt, 1, p.tilt * hipY, 0);
    g.drawImage(spr.c, 0, 0, W, hip, ox, oy + by, W, hip);
    body(g, l, state, spr, ox, oy + by, u, q, p);
    g.restore();
  } else {
    // kneeling: the whole cutout heaves, rears and slams (a shear about its base)
    g.save();
    if (p.tilt) g.transform(1, 0, -p.tilt, 1, p.tilt * 0, 0);
    g.drawImage(spr.c, 0, 0, W, H, ox, oy + by, W, H - Math.round(sq * 0.5));
    body(g, l, state, spr, ox, oy + by, u, q, p);
    g.restore();
    // its broken leg sparks under it
    if (mt > 0)
      for (let j = 0; j < 2; j++) if ((l.t * 5 + j * 0.37) % 1 < 0.3) star(g, ox + W * (0.3 + j * 0.4), -2 * q - Math.round(H * 0.06 * hash(j * 3.3)), 2, '#ffd27a', q);
  }
  // limping: the cracked front knee sparks on every weighted step
  if (l.anim === 'limp' && mt > 0 && legs && ((l.gait ?? l.s / TEMPLE_ANIM.limpStep) % 1) < 0.3)
    star(g, ox + W * (legs.cx + (1 - legs.cx) * 0.5), -Math.round(H * (1 - legs.hip) * 0.5), 2, '#ffe28a', q);
  // ---- what it throws
  if (l.anim === 'slam') slamFx(g, l.s, ox + W * 0.82, ox + W * 0.2, u, q, state, mt);
  if (l.lost !== undefined && l.lost >= 0 && l.lost < TEMPLE_ANIM.break) torn(g, l, state, ox, oy + by, u, q, mt);
  if (l.hitS !== undefined && l.hitS >= 0) {
    gibs(g, u, ox + W * 0.6, oy + by + H * 0.4, l.hitS, 17, 4);
    if (mt > 0 && l.hitS < 0.14) drawFx(g, 'sparks2', ox + W * 0.6, oy + by + H * 0.42, u, { scale: 0.55, angle: Math.PI + ((l.t * 7) % 1), alpha: 1 - l.hitS / 0.14 });
  }
  g.restore();
  if (l.anim === 'fall') {
    // (in the ground's own frame: the dust lies along the floor, not along the turned body)
    g.save();
    g.scale(l.facing, 1);
    g.translate(Math.round(p.dx * u), 0);
    fallFx(g, l.s, pivX, W, H, u, q, mt);
    g.restore();
  }
}

/** On the body: eye glints, the bared heart, and steam from its burst spire pipes. */
function body(g: G, l: TempleLook, state: TempleState, spr: Sprite, ox: number, oy: number, u: number, q: number, p: TemplePose) {
  const W = spr.w,
    H = spr.h;
  // eyes and ports: a hot core that brightens through the wind-up (stepped, never a ring or a cross)
  const hot = p.glow > 0.85 ? '#fff0e8' : p.glow > 0.55 ? '#ff7a5a' : '#ff3054';
  for (const [fx, fy] of EYES[state]) {
    const x = Math.round(ox + W * fx),
      y = Math.round(oy + H * fy);
    if (p.glow <= 0.05) continue;
    g.fillStyle = '#ff3054';
    g.fillRect(x - q, y, q * 3, q);
    g.fillStyle = hot;
    g.fillRect(x, y, q, q);
    if (p.glow > 0.85) {
      g.fillStyle = '#ff8a6a';
      g.fillRect(x - 2 * q, y, q, q);
      g.fillRect(x + 2 * q, y, q, q);
    }
  }
  // the heart: a lub-dub, racing while it winds up
  const hp = HEART[state];
  if (hp) {
    const hz = l.anim === 'windup' ? 3.4 : 1.9;
    const bp = (l.t * hz) % 1;
    const env = (k: number) => (k >= 0 && k < 0.16 ? 1 - k / 0.16 : 0);
    const pop = Math.max(env(bp), 0.55 * env(bp - 0.24)) * (motion > 0 ? 1 : 0.4);
    const r = Math.max(2, Math.round(u * 0.16 * (1 + pop * 0.25)));
    const x = ox + W * hp[0],
      y = oy + H * hp[1];
    for (let dy = -r; dy <= r; dy += q)
      for (let dx = -r; dx <= r; dx += q) {
        const k = (dx * dx) / (r * r) + (dy * dy) / (r * r * 1.3);
        if (k > 1) continue;
        g.fillStyle = k < 0.12 ? (pop > 0.5 ? '#fff0f0' : '#ffb0b8') : k < 0.45 ? '#ff3054' : k < 0.8 ? '#c0143c' : '#6a0a24';
        g.fillRect(Math.round(x + dx), Math.round(y + dy), q, q);
      }
  }
  // burst pipes steam from its spire tips (dithered puffs that rise, grow and thin), more as it is torn apart
  const vents = VENTS[state];
  const n = Math.min(vents.length, state >= 3 ? 2 : 1);
  for (let i = 0; i < n; i++) {
    const x = ox + W * vents[i][0],
      y = oy + H * vents[i][1];
    for (let k = 0; k < 3; k++) {
      const age = (l.t * 0.7 + k / 3 + i * 0.29) % 1;
      drawFx(g, 'dust1', x + Math.sin(age * 5 + i) * u * 0.08, y - age * u * 0.9, u, { scale: 0.1 + age * 0.26, alpha: 0.7 * (1 - age) });
    }
  }
}

/** The slam lands: dust from both feet, a crack racing along the floor, stones kicked up and a stepped shockwave of
 *  hazard orange rolling ahead (sprite px, forward = +x). */
function slamFx(g: G, s: number, foot: number, back: number, u: number, q: number, state: TempleState, m: number) {
  if (s < 0 || s > TEMPLE_ANIM.slam) return;
  const k = s / TEMPLE_ANIM.slam;
  drawFx(g, 'dust2', foot, -1, u, { scale: 0.9 + k * 1.2, pivot: 'b', alpha: 1 - k });
  drawFx(g, 'dust2', back, -1, u, { scale: 0.6 + k, pivot: 'b', flip: true, alpha: (1 - k) * 0.8 });
  const reach = templeSlamReach(state);
  // the crack: a jagged ink line along the floor, out ahead of the foot
  const len = Math.round(Math.min(1, s / 0.2) * u * reach.wave * 0.8);
  g.fillStyle = '#14081a';
  let y = -q;
  for (let x = 0; x < len; x += q) {
    if (hash(x * 1.7) < 0.2) y = y === -q ? -2 * q : -q;
    g.fillRect(Math.round(foot + x), y, q, q);
  }
  // stones kicked up from the stamp
  if (m > 0) gibs(g, u, foot, -2, s, 41, 4, 1.6, 0.55);
  // the shockwave: two stepped arcs rolling forward along the ground, breaking up as they go
  for (let r = 0; r < 2; r++) {
    const age = s - r * 0.08;
    if (age < 0 || age > 0.4) continue;
    const kk = age / 0.4;
    const cx = foot + u * (0.3 + kk * (reach.wave - 0.3));
    const R = Math.round(u * (0.4 + kk * 0.35));
    g.fillStyle = kk < 0.4 ? '#ffe2a0' : '#ff8a2a';
    const n = Math.max(8, Math.round((R * 1.2) / q));
    const sz = (kk < 0.45 ? 2 : 1) * q;
    for (let i = 0; i <= n; i++) {
      if (kk > 0.6 && i % 2) continue;
      const th = Math.PI + (i / n) * Math.PI * 0.5;
      g.fillRect(Math.round(cx + Math.cos(th + Math.PI / 2) * R * 0.6), Math.round(-q + Math.sin(th) * R), sz, sz);
    }
  }
}

/** The fall: dust bursts all along where it lands, debris flies, and the dust hangs and settles. */
function fallFx(g: G, s: number, foot: number, W: number, H: number, u: number, q: number, m: number) {
  const b = s - TEMPLE_ANIM.fallImpact;
  if (s >= TEMPLE_ANIM.fallBuckle && s < TEMPLE_ANIM.fallImpact && m > 0) {
    // its knees give: sparks at the hips
    if (Math.floor(s * 20) % 3 === 0) star(g, foot - W * 0.36, -Math.round(H * 0.42), 2, '#ffd27a', q);
  }
  if (b < 0 || s > TEMPLE_ANIM.fallDust) return;
  const k = clamp01(b / (TEMPLE_ANIM.fallDust - TEMPLE_ANIM.fallImpact));
  // it lies along +x from its feet: the dust rises along its whole length
  for (let i = 0; i < 5; i++) {
    const x = foot + (H * (i + 0.5)) / 5;
    drawFx(g, 'dust2', x, -1, u, { scale: (0.8 + k * 1.4) * (0.8 + 0.4 * hash(i)), pivot: 'b', flip: i % 2 === 1, alpha: 1 - k });
  }
  gibs(g, u, foot + H * 0.5, -u * 0.4, b, 63, m > 0 ? 9 : 3, 3.4, 1.4);
}

/** A lost layer: one frame white-hot, then its plate tears off in three pieces that tumble away, with sparks and a
 *  coolant spray from the wound (the art has already swapped to the barer state underneath). */
function torn(g: G, l: TempleLook, state: TempleState, ox: number, oy: number, u: number, q: number, m: number) {
  const s = l.lost!;
  const from = (state > 1 ? state - 1 : 1) as TempleState; // the plate comes off the art it was part of
  const old = artSprite(`temple-${from}`, u);
  const cur = artSprite(`temple-${state}`, u);
  if (!old || !cur) return;
  const [fx0, fy0, fx1, fy1] = PLATE[from];
  const sx0 = Math.round(old.w * fx0),
    sy0 = Math.round(old.h * fy0),
    sw = Math.round(old.w * (fx1 - fx0)),
    sh = Math.round(old.h * (fy1 - fy0));
  // the plate's place on the current art (both share its feet anchor and the source scale)
  const dx0 = ox + (sx0 - old.ax) + cur.ax,
    dy0 = oy + (sy0 - old.ay) + cur.ay;
  const pieces = 3;
  for (let i = 0; i < pieces; i++) {
    const ph = Math.round(sh / pieces);
    const py = sy0 + i * ph;
    const vx = (1.6 + hash(i * 3.1) * 1.8) * u,
      vy = -(1.2 + hash(i * 5.7) * 1.6) * u,
      gr = 11 * u;
    const x = dx0 + vx * s,
      y = dy0 + i * ph + vy * s + 0.5 * gr * s * s;
    if (y > 0) continue; // fell below the floor line
    g.save();
    g.translate(Math.round(x + sw / 2), Math.round(y + ph / 2));
    g.rotate(qa(s * (3 + i * 2) * (i % 2 ? -1 : 1)));
    g.drawImage(old.c, sx0, py, sw, ph, -Math.round(sw / 2), -Math.round(ph / 2), sw, ph);
    g.restore();
  }
  if (m <= 0) return;
  // the wound: sparks and a coolant spray, a burst of gibs
  const wx = dx0 + sw * 0.4,
    wy = dy0 + sh * 0.5;
  if (s < 0.2) drawFx(g, 'sparks2', wx, wy, u, { scale: 0.9, angle: 0.4, alpha: 1 - s / 0.2 });
  if (s < 0.6)
    for (let i = 0; i < 18; i++) {
      if (s > 0.35 && i % 2) continue;
      const a = -0.6 + (hash(i * 2.3) - 0.5) * 1.6;
      const sp = (1.5 + hash(i * 4.1) * 2.5) * u;
      const x = wx + Math.cos(a) * sp * s,
        y = wy + Math.sin(a) * sp * s + 6 * u * s * s;
      g.fillStyle = i % 4 === 0 ? '#ffe28a' : i % 2 ? '#7af2b4' : '#c6ffe0';
      g.fillRect(Math.round(x), Math.round(Math.min(-q, y)), 2 * q, 2 * q);
    }
  gibs(g, u, wx, wy, s, 29, 6, 3.2, 0.9);
}
