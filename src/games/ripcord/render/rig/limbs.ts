// RIPCORD Bestiary: a giant hung together from its limbs. tools/ripcord-art/limbs.py cuts a boss's paintings into limbs
// (one sheet each, `market-saint/claw` in foeArt.ts) and says where each one's joint is; a rig here says what hangs from
// what, and its motion turns every limb about its own joint, so arms swing, knees bend and feet stay where they are put.
// Pure joint maths first (px of the art, y down, facing +x, angles clockwise from how a limb was painted), then the
// drawing: the line round the whole body first, then its limbs over it, so no line runs across a joint.
import { relit, resample, rawArt, LINE, type ArtMode } from './foeArt';

type G = CanvasRenderingContext2D;
export type P2 = readonly [x: number, y: number];
/** A limb's joint on its parent, off the parent's own joint as painted. */
export type Hang<L extends string> = readonly [from: L, x: number, y: number];
/** Where a limb is: its joint and how far it is turned; how far it is drawn out along its bone (a telescoping stilt: by,
 *  the bone's painted angle), a sideways bend of its loose end (cloth, px) and its width (a coin on edge; 0: not there).
 *  `art`: it wears another limb's art now; `rope`: it is not one piece but its art laid along this line, end to end. */
export type Placed = { x: number; y: number; a: number; long?: readonly [by: number, along: number]; bend?: number; wide?: number; art?: string; rope?: readonly P2[] };

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Where a point painted at `x, y` off a limb's joint is now. */
export function pointOf(p: Placed, x: number, y: number): P2 {
  const c = Math.cos(p.a),
    s = Math.sin(p.a);
  return [p.x + x * c - y * s, p.y + x * s + y * c];
}

/** A leg from hip to ankle: the thigh's and the shin's angles and how far the shin is drawn out (it never falls short).
 *  `thigh`, `shin`: each bone as painted (joint to joint), the shin drawn out `out` of that when it has no need to
 *  stretch. `knee`: +1 the knee goes ahead, -1 behind. */
export function legTo(hip: P2, ankle: P2, thigh: P2, shin: P2, knee: 1 | -1, out = 1): { thigh: number; shin: number; long: number } {
  const A = Math.hypot(...thigh),
    painted = Math.hypot(...shin),
    B = painted * out,
    dx = ankle[0] - hip[0],
    dy = ankle[1] - hip[1],
    d = Math.max(1, Math.hypot(dx, dy));
  // (a leg asked to fold past its bones folds as far as they go)
  const D = clamp(d, Math.abs(A - B) + 1, A + B - 0.01);
  const bow = Math.acos(clamp((A * A + D * D - B * B) / (2 * A * D), -1, 1));
  const a = Math.atan2(dy, dx) - knee * bow;
  const kx = hip[0] + A * Math.cos(a),
    ky = hip[1] + A * Math.sin(a);
  return { thigh: a - Math.atan2(thigh[1], thigh[0]), shin: Math.atan2(ankle[1] - ky, ankle[0] - kx) - Math.atan2(shin[1], shin[0]), long: Math.hypot(ankle[0] - kx, ankle[1] - ky) / painted };
}

/** A pose as numbers (angles, points), and a blow as a row of them: [seconds, the pose, how it gets there]. */
export type Keys<C extends string> = Record<C, number>;
export type Beat<C extends string> = readonly [at: number, pose: Partial<Keys<C>>, how?: 'snap' | 'spring'];
/** The pose `s` seconds into a row of beats, from `rest`; `lag`: how long after the body each part follows it. */
export function playBeats<C extends string>(rest: Keys<C>, beats: ReadonlyArray<Beat<C>>, s: number, lag: Partial<Keys<C>>): Keys<C> {
  const out = { ...rest };
  for (const c in rest) {
    const t = s - (lag[c] ?? 0);
    let from = rest[c],
      at = 0;
    for (const [end, pose, how] of beats) {
      const to = pose[c] ?? rest[c];
      if (t < end) {
        const k = clamp((t - at) / Math.max(1e-3, end - at));
        from = mix(from, to, how === 'snap' ? k * k : ease(k));
        at = Infinity;
        break;
      }
      // (it lands past its mark and settles back onto it)
      from = to + (how === 'spring' ? (to - from) * 0.16 * Math.exp(-(t - end) / 0.12) * Math.cos((t - end) * 24) : 0);
      at = end;
    }
    out[c] = from;
  }
  return out;
}

/** Feet that stay where they are put: ankle `phase` cycles into a walk (falling when it backs away), off its rest place
 *  along the floor and up. A cycle covers 4 `step`. */
export function footfall(phase: number, step: number, lift: number): P2 {
  const p = phase - Math.floor(phase);
  if (p < 0.5) return [step * (1 - 4 * p), 0];
  const k = (p - 0.5) * 2;
  return [step * (2 * ease(k) - 1), -lift * Math.sin(Math.PI * k)];
}

/** How far under its joint a limb reaches, turned by `a` (`rim`: its outermost points off the joint). */
const under = (rim: readonly number[], a: number) => {
  let y = 0;
  for (let i = 0; i < rim.length; i += 2) y = Math.max(y, rim[i] * Math.sin(a) + rim[i + 1] * Math.cos(a));
  return y;
};
/** A limb coming loose: `t` seconds after it lets go, from where it hung. It falls to the floor (y 0), bounces once and
 *  lies there; one that lands on its end topples over by `topple`. */
export function loose(from: Placed, t: number, vx: number, vy: number, spin: number, rim: readonly number[], topple = 0): Placed {
  if (t <= 0) return from;
  const g = 1500;
  // (when it lands depends on how it lies then: a few goes find it)
  let hit = 0;
  for (let i = 0; i < 5; i++) hit = (-vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, -under(rim, from.a + spin * hit) - from.y))) / g;
  if (t < hit) return { ...from, x: from.x + vx * t, y: from.y + vy * t + (g / 2) * t * t, a: from.a + spin * t };
  const v = (vy + g * hit) * 0.28,
    b = Math.min(t - hit, (2 * v) / g),
    slide = 1 - Math.exp(-5 * (t - hit)),
    a = from.a + spin * (hit + 0.12 * slide) + topple * (1 - Math.cos((clamp((t - hit) / 0.45) * Math.PI) / 2));
  return { ...from, x: from.x + vx * (hit + 0.1 * slide), y: -under(rim, a) - v * b + (g / 2) * b * b, a };
}

// ---------- drawing ----------
type Cut = { body: HTMLCanvasElement; line: HTMLCanvasElement; ax: number; ay: number; w: number; h: number };
const cuts = new Map<string, Cut>();
const LINES: Partial<Record<ArtMode, readonly number[]>> = { ...LINE, tint: [255, 248, 236], edge: [255, 226, 210], plain: [14, 8, 24] };
const canvasOf = (data: Uint8ClampedArray, w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  return c;
};
/** The line round a giant is this much wider than a foe's (px). */
const WIDER = 1;
/** One limb at stage scale `u` in the line it wears: its body, and its shape a little wider in the line's colour (its
 *  canvas is `WIDER` bigger every way). */
export function limbCut(name: string, u: number, mode: ArtMode): Cut | null {
  const key = `${Math.round(u)}|${name}|${mode}`;
  const hit = cuts.get(key);
  if (hit) return hit;
  const raw = rawArt(name);
  if (!raw) return null;
  if (cuts.size > 700) cuts.clear();
  // (the lines share one body: only a hit repaints it)
  const own = mode === 'tint' ? null : cuts.get(`${Math.round(u)}|${name}|plain`);
  let made: Cut;
  if (own && mode !== 'plain') made = { ...own, line: recolour(own.line, LINES[mode]!) };
  else {
    const r = resample(raw, u / raw.ref, 'plain', true, name),
      { data } = mode === 'tint' ? relit(r, 'tint') : r;
    const body = data.slice(),
      line = new Uint8ClampedArray(data.length),
      c = LINES[mode] ?? LINES.plain!;
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      line.set([c[0], c[1], c[2], 255], i);
      if (data[i + 3] === 254) body.fill(0, i, i + 4);
    }
    // (its exact joint, in its own px: a rounded one would shake as the limb turns)
    made = { body: canvasOf(body, r.w, r.h), line: widened(canvasOf(line, r.w, r.h)), ax: 1 + (raw.ax * (r.w - 2)) / raw.w, ay: 1 + (raw.ay * (r.h - 2)) / raw.h, w: r.w, h: r.h };
    if (mode !== 'plain' && mode !== 'tint') {
      cuts.set(`${Math.round(u)}|${name}|plain`, { ...made, line: recolour(made.line, LINES.plain!) });
    }
  }
  cuts.set(key, made);
  return made;
}
function widened(c: HTMLCanvasElement): HTMLCanvasElement {
  const o = document.createElement('canvas');
  o.width = c.width + 2 * WIDER;
  o.height = c.height + 2 * WIDER;
  const g = o.getContext('2d')!;
  for (const [x, y] of [[0, 1], [2, 1], [1, 0], [1, 2]]) g.drawImage(c, x * WIDER, y * WIDER);
  return o;
}
function recolour(c: HTMLCanvasElement, to: readonly number[]): HTMLCanvasElement {
  const o = document.createElement('canvas');
  o.width = c.width;
  o.height = c.height;
  const g = o.getContext('2d')!;
  g.drawImage(c, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = `rgb(${to[0]},${to[1]},${to[2]})`;
  g.fillRect(0, 0, o.width, o.height);
  return o;
}
export const releaseLimbs = () => cuts.clear();

/** Strips a bent cloth is drawn in. */
const STRIPS = 14;
/** A boss's limbs: its sheet and that art's px per unit, the order they are drawn in (back to front), and the limbs that
 *  share another's art. */
export type Rig<L extends string> = { sheet: string; ref: number; order: readonly L[]; art?: Partial<Record<L, string>> };
export const limbArt = <L extends string>(rig: Rig<L>, n: L) => `${rig.sheet}/${rig.art?.[n] ?? n}`;
/** Draw the limbs at the origin, `u` px per unit. `over`: what is painted on a limb (in px, about its joint). False while
 *  a limb has no art. */
export function drawLimbs<L extends string>(g: G, rig: Rig<L>, at: Readonly<Record<L, Placed>>, u: number, mode: ArtMode, over?: Partial<Record<L, (g: G) => void>>): boolean {
  const { order } = rig,
    k = u / rig.ref;
  const all = order.map((n) => limbCut(at[n].art ? `${rig.sheet}/${at[n].art}` : limbArt(rig, n), u, mode));
  if (all.some((c) => !c)) return false;
  g.save();
  g.imageSmoothingEnabled = true;
  for (const layer of ['line', 'body'] as const)
    order.forEach((n, i) => {
      const c = all[i]!,
        p = at[n],
        img = c[layer],
        // (a line's canvas is that much bigger all round)
        o = layer === 'line' ? WIDER : 0;
      if (p.wide === 0) return;
      if (p.rope) return along(g, c, img, o, p.rope, k);
      g.save();
      g.translate(p.x * k, p.y * k);
      g.rotate(p.a);
      if (p.wide !== undefined) g.scale(p.wide, 1);
      if (p.long && Math.abs(p.long[0] - 1) > 0.004) {
        g.rotate(p.long[1]);
        g.scale(p.long[0], 1);
        g.rotate(-p.long[1]);
      }
      const W = c.w + 2 * o,
        top = c.ay + o;
      if (p.bend) {
        const h = c.h + 2 * o - top;
        g.drawImage(img, 0, 0, W, top, -c.ax - o, -top, W, top);
        for (let j = 0; j < STRIPS; j++) {
          const q = (j + 0.5) / STRIPS,
            y = (h * j) / STRIPS;
          g.drawImage(img, 0, top + y, W, h / STRIPS, -c.ax - o + p.bend * k * q * q, y - 0.25, W, h / STRIPS + 0.5);
        }
      } else g.drawImage(img, -c.ax - o, -top);
      if (layer === 'body') over?.[n]?.(g);
      g.restore();
    });
  g.restore();
  return true;
}
/** A limb's art laid along a line, over and over, a stretch to each part of it (a whip). */
function along(g: G, c: Cut, img: HTMLCanvasElement, o: number, line: readonly P2[], k: number) {
  const W = c.w - 4,
    H = c.h + 2 * o;
  let from = 0;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1],
      [x1, y1] = line[i],
      d = Math.hypot(x1 - x0, y1 - y0) * k;
    if (d < 0.05) continue;
    if (from + d > W) from = 0;
    g.save();
    g.translate(x0 * k, y0 * k);
    g.rotate(Math.atan2(y1 - y0, x1 - x0));
    // (a hair longer than its part, so no gap opens where it bends)
    const w = Math.min(W, d + 1.2);
    g.drawImage(img, 2 + o + from, 0, w, H, 0, -c.ay - o, Math.max(d + 1.2, w), H);
    g.restore();
    from += d;
  }
}
