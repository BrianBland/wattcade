// The full-resolution backdrop, drawn on the canvas under the pixel stage. Back to front, each layer moving faster than
// the one behind it: the far plate (sky and horizon), the district's dead god (one, whole, crossing the sky once), a
// distant skyline over his feet, the district's city, and its lower levels going down into the dark. The art arrives graded, hazed and softened (tools/ripcord-art/hires.py, gods.py and lines.py), so this only places it: one drawImage
// per visible copy, plus a few smooth haze strips.
// Coordinates are stage art px (the stage's present() hands us a transform with 1 unit = 1 art px), so parallax
// keeps sub-art-pixel precision. Images load per district (the first in prepare()/ready(), the rest on demand) and
// are released in dispose().
// Two painted layers of the level's own tier live here too (tools/ripcord-art/fronts.py): the structures that pass
// between him and the city (`drawNear`), and the walls under every floor and roof (`drawFaces`), which scroll and zoom
// with the world.
import hi from './art/hi/hi.json';
import type { Stage } from '../run/types';
import type { DistrictKey } from './palette';
import type { PlateSet } from './art';
import type { Scene } from './scenery';
import { AIR } from './values';
import { loadImage, makeCanvas, mod, release, rgb, rng, type Canvas, type G } from './kit';

type HiPlate = { w: number; h: number; horizon?: string; keyed?: boolean; top?: number; solid?: number; scale?: number; base?: string; red: number; hero: number; bytes: number };
/** A dead god (gods.py): `tall`, his height as a share of the play area; `foot`, the share of it sunk behind the skyline
 *  (under 0 he hangs above it). */
type God = { w: number; h: number; tall: number; foot: number; bytes: number };
/** A distant skyline (lines.py): its topmost roof and the row where its foot is gone in the mist. */
type Line = { w: number; h: number; top: number; foot: number; bytes: number };
/** A district's wall, seen square on: the colour that goes on below it. */
type Front = { w: number; h: number; base: string; red: number; hero: number; bytes: number };
/** Separate structures on one plate: [x0, x1, top] of each. */
export type Near = { w: number; h: number; at: Array<[number, number, number]>; red: number; hero: number; bytes: number };
export const HI = hi as unknown as {
  h: number;
  plates: Record<string, HiPlate>;
  gods: Record<string, God>;
  lines: Record<string, Line>;
  fronts: Record<string, Front>;
  nears: Record<string, Near>;
};

// URLs only (Vite emits each file); nothing decodes until a district asks for it.
const URLS = import.meta.glob('./art/hi/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const urlOf = (key: string) => URLS[`./art/hi/${key}.webp`];

/** Keep at most this many districts' images decoded (the current, the one fading out, one ahead). */
const KEEP = 3;
/** The far plate's veil of air over the horizon. */
export const VEIL = 0.07;

type Img = HTMLImageElement | null;
type Pair = { far: HTMLImageElement; mid: HTMLImageElement; god: Img; line: Img; front: Img; near: Img };
const loaded = new Map<string, Pair>();
const pending = new Map<string, Promise<boolean>>();
let gen = 0;

const drop = (p: Pair) => {
  for (const im of Object.values(p)) if (im) im.src = '';
};
export const pairKey = (set: PlateSet, d: DistrictKey) => set + '-' + d;

/** The turning points of a seamless "ping-pong" walk across a plate w px wide: forward to the right edge, back to a
 *  random point, forward again... and finally back to 0, so the strip wraps. Every turn is a mirror axis, so every
 *  join is seamless, while landmarks come round at irregular spacings instead of every 2w. Pure; exported for the test. */
export function pingPong(w: number, seed: number, turns = 6): number[] {
  const r = rng(seed);
  const pts = [0, w];
  let at = w;
  for (let i = 0; i < turns; i++) {
    // alternate: back to a point in the left 15-60 %, forward to the right 55-100 % (segments >= 25 % of w)
    const back = i % 2 === 0;
    const next = back ? Math.round(w * (0.12 + r() * 0.45)) : Math.round(w * (0.62 + r() * 0.38));
    if (Math.abs(next - at) < w * 0.25) continue;
    pts.push(next);
    at = next;
  }
  // end walking backward into 0: either a turn or a continuation, and the wrap (forward out of 0) is a mirror axis
  pts.push(0);
  return pts;
}

export function hashKey(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Load a district's plates and its god (resolves true when the plates are ready, false if they failed or never will). */
export function loadHi(set: PlateSet, d: DistrictKey): Promise<boolean> {
  const k = pairKey(set, d);
  if (loaded.has(k)) return Promise.resolve(true);
  let p = pending.get(k);
  if (p) return p;
  const g = gen;
  const maybe = (has: unknown, key: string) => (has ? loadImage(urlOf(key)) : null);
  p = Promise.all([
    loadImage(urlOf(`far-${k}`)),
    loadImage(urlOf(`mid-${k}`)),
    maybe(HI.gods[d], `god-${d}`),
    maybe(HI.lines[k], `line-${k}`),
    maybe(HI.fronts[k], `front-${k}`),
    maybe(HI.nears[k], `near-${k}`),
  ]).then(([far, mid, god, line, front, near]) => {
    pending.delete(k);
    if (g !== gen || !far || !mid) return false;
    loaded.set(k, { far, mid, god, line, front, near });
    while (loaded.size > KEEP) {
      const old = loaded.keys().next().value as string;
      const o = loaded.get(old)!;
      drop(o);
      loaded.delete(old);
    }
    return true;
  });
  pending.set(k, p);
  return p;
}

/** The district's images when both have decoded (marks them recently used). */
export function hiOf(set: PlateSet, d: DistrictKey): Pair | undefined {
  const k = pairKey(set, d);
  const p = loaded.get(k);
  if (p) {
    loaded.delete(k);
    loaded.set(k, p);
  }
  return p;
}

let warmed = false;
/** Pull every plate's bytes into the HTTP cache, one at a time, after the first district is up (≈1.6 MB), so a
 *  district change decodes from cache instead of waiting on the network. */
export function prefetchAll() {
  if (warmed || typeof fetch === 'undefined') return;
  warmed = true;
  const urls = Object.values(URLS);
  const next = (i: number) => {
    if (i >= urls.length) return;
    fetch(urls[i]).then((r) => r.blob()).catch(() => undefined).then(() => next(i + 1));
  };
  next(0);
}

export function releaseHi() {
  gen++;
  for (const c of crops.values()) release(c);
  crops.clear();
  for (const e of scaled.values()) release(e.c);
  scaled.clear();
  for (const p of loaded.values()) drop(p);
  loaded.clear();
  pending.clear();
  for (const c of strips.values()) release(c);
  strips.clear();
  for (const c of rays.values()) release(c);
  rays.clear();
}

/** A smooth vertical alpha strip of colour c from a0 (top) to a1 (bottom): 1 x 64 px, stretched with smoothing to any
 *  rect in one drawImage. Built once per (colour, a0, a1). */
const strips = new Map<string, Canvas>();
export function strip(c: string, a0: number, a1: number): Canvas {
  const key = c + a0.toFixed(3) + a1.toFixed(3);
  let s = strips.get(key);
  if (s) return s;
  const N = 64;
  s = makeCanvas(1, N);
  const g = s.getContext('2d')!;
  const id = g.createImageData(1, N);
  const [r, gg, b] = rgb(c);
  for (let y = 0; y < N; y++) {
    const t = y / (N - 1);
    const k = t * t * (3 - 2 * t); // eased, so the fade has no visible start line
    id.data.set([r, gg, b, Math.round(255 * (a0 + (a1 - a0) * k))], y * 4);
  }
  g.putImageData(id, 0, 0);
  strips.set(key, s);
  while (strips.size > 48) {
    const old = strips.keys().next().value as string;
    release(strips.get(old)!);
    strips.delete(old);
  }
  return s;
}

const rays = new Map<string, Canvas>();
/** A god ray at stage-pixel resolution with a continuous falloff (soft sides, leaning left as it falls, fading
 *  down): no dithered steps, so it never reads as a checker over the hi-res plates. */
export function ray(w: number, h: number): Canvas {
  const key = w + 'x' + h;
  let c = rays.get(key);
  if (c) return c;
  const lean = 0.42,
    ox = Math.ceil(h * lean);
  const W = w + ox + 1;
  c = makeCanvas(W, h);
  const g = c.getContext('2d')!;
  const id = g.createImageData(W, h);
  for (let y = 0; y < h; y++) {
    const fall = y / h < 0.55 ? 1 - (0.6 * y) / h / 0.55 : 0.4 * (1 - (y / h - 0.55) / 0.45);
    for (let x = 0; x < W; x++) {
      const px = x - ox + y * lean;
      if (px < 0 || px >= w) continue;
      const a = Math.sin((Math.PI * (px + 0.5)) / w) * fall;
      id.data.set([255, 235, 205, Math.round(255 * 0.55 * a)], (y * W + x) * 4);
    }
  }
  g.putImageData(id, 0, 0);
  rays.set(key, c);
  return c;
}

/** The mid plate's lower rows (DEPTH_ROW..1) at source resolution, cut once per plate for the lower levels. */
const crops = new Map<string, Canvas>();
function cropOf(key: string, im: HTMLImageElement, r0: number): Canvas {
  let c = crops.get(key);
  if (c) return c;
  const w = im.naturalWidth || im.width,
    h = im.naturalHeight || im.height,
    y0 = Math.round(h * r0);
  c = makeCanvas(w, Math.max(1, h - y0));
  c.getContext('2d')!.drawImage(im, 0, y0, w, h - y0, 0, 0, w, h - y0);
  crops.set(key, c);
  while (crops.size > 2) {
    const old = crops.keys().next().value as string;
    release(crops.get(old)!);
    crops.delete(old);
  }
  return c;
}

type Scaled = { c: Canvas; dev: number; h: number; pend: number; n: number; tag: string; at: number };
const scaled = new Map<string, Scaled>();
const RESIZED = 0.005;
/** Each plate pre-scaled once (high quality) to the size it is drawn at on the device, so a frame copies it 1:1 at
 *  whole device pixels with no filtering (crisper, and the cheapest blit there is on a CPU canvas). Rebuilt when the
 *  device scale settles somewhere new (a resize; a zoom punch only draws the cached copy scaled). */
function scaledOf(key: string, im: CanvasImageSource, wArt: number, hArt: number, dev: number, tag = '', post?: (g: G, k: number) => void, at = 0, slack = Infinity): Scaled {
  let e = scaled.get(key);
  const devOff = !e || Math.abs(e.dev - dev) > dev * 0.01;
  if (e && devOff) {
    // a new device scale must hold for a few frames (not a zoom punch) before the plate is rebuilt for it
    if (Math.abs(e.pend - dev) < dev * 0.01) e.n++;
    else {
      e.pend = dev;
      e.n = 0;
    }
  }
  if (!e || (devOff && e.n > 20) || Math.abs(e.h - hArt) > hArt * RESIZED || e.tag !== tag || Math.abs(e.at - at) > slack) {
    const d = !e || devOff ? dev : e.dev;
    const W = Math.max(1, Math.round(wArt * d)),
      H = Math.max(1, Math.round(hArt * d));
    const c = e && e.c.width === W && e.c.height === H ? e.c : makeCanvas(W, H);
    if (e && e.c !== c) release(e.c);
    const cg = c.getContext('2d')!;
    cg.clearRect(0, 0, W, H);
    cg.imageSmoothingEnabled = true;
    cg.imageSmoothingQuality = 'high';
    cg.drawImage(im, 0, 0, W, H);
    if (post) {
      cg.save();
      cg.scale(W / wArt, H / hArt);
      post(cg, d);
      cg.restore();
    }
    e = { c, dev: d, h: hArt, pend: d, n: 0, tag, at };
    scaled.delete(key);
    scaled.set(key, e);
    // far, god, skyline, mid, the lower levels' bands (2-3), structures and walls, twice during a crossfade
    while (scaled.size > 18) {
      const old = scaled.keys().next().value as string;
      release(scaled.get(old)!.c);
      scaled.delete(old);
    }
  } else {
    scaled.delete(key);
    scaled.set(key, e);
  }
  return e;
}

/** Draw source columns [sx, sx + sw) (plate px, of a plate `pw` wide) of a scaled plate at art rect (x, y, w, h),
 *  mirrored when `flip`. With a plain scale-and-translate transform at the plate's device scale it is a 1:1 copy at
 *  whole device px (transform reset); otherwise (a zoom punch, a roll) the cached copy is drawn scaled, smoothly. */
function blit(g: G, e: Scaled, pw: number, sx: number, sw: number, x: number, y: number, w: number, h: number, flip: boolean, r0 = 0, r1 = 1) {
  const k = e.c.width / pw;
  const SX = Math.max(0, Math.round(sx * k)),
    SW = Math.min(e.c.width - SX, Math.round(sw * k));
  // only rows [r0, r1) of the plate (fractions of its height): what nothing opaque covers
  const SY = Math.max(0, Math.round(r0 * e.c.height)),
    SH = Math.min(e.c.height, Math.round(r1 * e.c.height)) - SY;
  if (SW <= 0 || SH <= 0) return;
  const t = g.getTransform();
  if (t.b === 0 && t.c === 0 && t.a > 0 && Math.abs(t.d - t.a) < 1e-6 && Math.abs(t.a - e.dev) < e.dev * 0.01) {
    const X0 = Math.round(t.a * x + t.e),
      X1 = Math.round(t.a * (x + w) + t.e),
      Y0 = Math.round(t.d * y + t.f) + SY;
    g.save();
    g.imageSmoothingEnabled = false;
    if (!flip) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(e.c, SX, SY, SW, SH, X0, Y0, X1 - X0, SH);
    } else {
      g.setTransform(-1, 0, 0, 1, X1, 0);
      g.drawImage(e.c, SX, SY, SW, SH, 0, Y0, X1 - X0, SH);
    }
    g.restore();
    return;
  }
  const yy = y + (SY / e.c.height) * h,
    hh = (SH / e.c.height) * h;
  if (!flip) g.drawImage(e.c, SX, SY, SW, SH, x, yy, w, hh);
  else {
    g.save();
    g.translate(x + w, yy);
    g.scale(-1, 1);
    g.drawImage(e.c, SX, SY, SW, SH, 0, 0, w, hh);
    g.restore();
  }
}

/** The device px per art px of the context (its transform's scale). */
const devOf = (g: G) => {
  const t = g.getTransform();
  return Math.hypot(t.a, t.b) || 1;
};

/** Run's camera framing as the plates use it (stage art px from the top): `horizon`, where the city band's foot
 *  stands (Camera's `Framing.horizonY`, HORIZON_RISE above the floor, so the city shows above the play band instead
 *  of behind the level strip), and `ground`, the settled floor line (`Framing.groundY`). Without a framing (the
 *  world harness, tests) they sit at the wide camera's usual fractions of the play area. */
export type Horizon = { horizon: number; ground: number };
const HORIZON_AT = 0.4;
const GROUND_AT = 0.71;
export function horizonOf(ph: number, f?: { horizonY?: number; groundY?: number } | null): Horizon {
  const ok = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
  const ground = ok(f?.groundY) ? f!.groundY! : ph * GROUND_AT;
  const horizon = ok(f?.horizonY) ? Math.min(f!.horizonY!, ground) : ph * HORIZON_AT;
  return { horizon, ground };
}

/** Where the far plate sits on a stage (art px): size, top and scroll. Its foot (its own horizon city) stands a little
 *  under the floor line; the plate's horizon colour fills below it. Pure; exported for the test. */
export function farPlace(m: HiPlate, s: Stage, ph: number, camX: number, camY: number, parFar: number, hz: Horizon = horizonOf(ph)) {
  // a set may draw its far plate smaller (`scale`, hires.py SETS farScale: the Scrapyard's skull fits whole under
  // the top bar and over the junk sea)
  const H = s.h * 1.06 * (m.scale ?? 1);
  const W = (m.w * H) / m.h;
  const y0 = Math.min(0, hz.ground + ph * 0.1 - H + camY * 0.035);
  return { W, H, y0, x: -camX * parFar - (0.5 * W - s.w * 0.62) };
}

/** Where the district's dead god lies (art px). He is in view whole from the district's first step to its last: he comes
 *  in at the right third and drifts left as the rider travels (`gone`, art px since the district began), slower and
 *  slower, and never leaves or comes round again. Pure; exported for the test. */
export function godPlace(m: God, s: Stage, ph: number, gone: number, camY: number, hz: Horizon = horizonOf(ph)) {
  const H = Math.min(ph * m.tall, (s.w * GOD_WIDE * m.h) / m.w);
  const W = (m.w * H) / m.h;
  const at = GOD_FROM - (GOD_FROM - GOD_TO) * (1 - Math.exp(-Math.max(0, gone) / GOD_REACH));
  // he stands well over the city's roofs
  const y0 = Math.max(ph * 0.02, hz.horizon - ph * 0.04 - H * (1 - m.foot)) + camY * 0.05;
  return { W, H, x: s.w * at - W / 2, y0 };
}
const GOD_FROM = 0.68,
  GOD_TO = 0.32,
  GOD_REACH = 30000,
  /** At most this much of the screen's width (portrait: his tail or his nose may be out of it). */
  GOD_WIDE = 1.25;

/** Where the distant skyline stands (art px), given the city's place: behind it, smaller, its mist on the horizon. Pure. */
export function linePlace(m: Line, mp: { H: number }, ph: number, camY: number, hz: Horizon = horizonOf(ph)) {
  const H = mp.H * LINE_SIZE;
  return { W: (m.w * H) / m.h, H, y0: hz.horizon + (hz.ground - hz.horizon) * 0.62 - (H * m.foot) / m.h + camY * 0.1 };
}
const LINE_SIZE = 0.5;

/** The mid plate's foot between the horizon (0) and the floor (1), and its height over the foot's screen y (> 1 lets
 *  the keyed sky over its roofs run off the top). */
const MID_FOOT = 0.9;
const MID_TALL = 1.02;
/** Where the mid plate sits (art px): the district's city whole, roofs to street, in the open part of the screen.
 *  Its foot stands between the horizon and the floor (the play band darkens what is behind the actors) and it is as
 *  tall as the room above that (0.55–0.95 of the play area), riding a little with the camera's height. */
export function midPlace(m: HiPlate, ph: number, camY: number, hz: Horizon = horizonOf(ph)) {
  const foot = hz.horizon + (hz.ground - hz.horizon) * MID_FOOT;
  // a set may draw its city smaller (`scale`, hires.py SETS midScale: the Scrapyard's junk band stays under the skull)
  const H = Math.max(ph * 0.55, Math.min(ph * 0.95, foot * MID_TALL)) * (m.scale ?? 1);
  const bottom = foot + camY * 0.26;
  return { W: (m.w * H) / m.h, H, y0: bottom - H, bottom };
}

/** Under the mid plate's foot the city goes on down into the dark (v6, "backgrounds cut off with a blank space under
 *  them", worst in portrait where the play area is tall): instead of a flat fill of the plate's base colour, the
 *  plate's lower part (rows DEPTH_ROW..1: facades and street, not the keyed sky) is drawn again under it, a step
 *  darker each band (DEPTH_DARK, baked into each band's copy) and shifted along so it reads as the megacity's lower
 *  levels, not a repeat. It runs to `end`, DEPTH_TAIL of the play area under the floor line (the stage's own drop
 *  into the dark covers what is deeper), then fades over DEPTH_FADE into flat dark. Each band draws its rows down
 *  to `r1` (a fraction of the band). Pure; exported for the test. */
const DEPTH_ROW = 0.42;
export const DEPTH_DARK = [0.42, 0.66, 0.82, 0.92, 0.97];
const DEPTH_TAIL = 0.34;
const DEPTH_FADE = 0.2;
type DepthBand = { top: number; bottom: number; r1: number; a0: number; a1: number; shift: number };
export function depthEnd(sh: number, ph: number, hz: Horizon) {
  return Math.min(sh, hz.ground + DEPTH_TAIL * ph);
}
export function depthPlan(mp: { H: number; bottom: number }, end: number): DepthBand[] {
  const out: DepthBand[] = [];
  const bh = (1 - DEPTH_ROW) * mp.H;
  if (bh <= 1) return out;
  let top = mp.bottom;
  for (let k = 0; top < end && k < 12; k++) {
    const a0 = DEPTH_DARK[Math.min(k, DEPTH_DARK.length - 1)],
      a1 = DEPTH_DARK[Math.min(k + 1, DEPTH_DARK.length - 1)];
    out.push({ top, bottom: top + bh, r1: Math.min(1, (end - top) / bh), a0, a1, shift: 0.37 * (k + 1) });
    top += bh;
  }
  return out;
}

/** The whole full-resolution backdrop of one scene. `sky` is the pixel layer Rite's Afterimage draws between the far
 *  plate and the mid skyline (stage-sized, drawn nearest-neighbour). Returns false when the scene's plates have not
 *  decoded (the stage then paints its fallback sky). `gone`: art px travelled since the district began. `layers`: only
 *  that many of the plates, back to front (far, god, skyline, city, then each lower level), so they can be scaled ahead
 *  one at a time. */
export function drawHi(
  g: G,
  s: Stage,
  ph: number,
  camX: number,
  camY: number,
  scene: Scene,
  gone: number,
  alpha: number,
  sky: Canvas | null,
  hz: Horizon = horizonOf(ph),
  skyBox: { x: number; y: number; w: number; h: number } | null = null,
  layers = Infinity,
): boolean {
  const pair = hiOf(scene.set, scene.district);
  const k = pairKey(scene.set, scene.district);
  const fm = HI.plates['far-' + k],
    mm = HI.plates['mid-' + k];
  if (!pair || !fm || !mm) return false;
  const dev = devOf(g);
  g.save();
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'low';
  g.globalAlpha = alpha;

  const mp = midPlace(mm, ph, camY, hz);
  // the mid plate's solid base and the base fill under it hide everything of the far plate below their top (stage
  // art px): the far copy stops there (about half its rows), unless the mid is fading in (alpha < 1)
  const hidden = alpha >= 1 && mm.solid !== undefined ? mp.y0 + (mm.solid / mm.h) * mp.H : Infinity;

  // --- far: sky and horizon ---
  {
    const f = farPlace(fm, s, ph, camX, camY, scene.par.far, hz);
    // a whisper of the district's air over the horizon, baked into the scaled plate (it sits at a fixed height on
    // the stage; the plate drifts only camY * 0.035 under it). Depth comes from value and silhouette (the far
    // plate is lit and detailed, the mid city darker), not fog, so it stays light
    const veil = AIR[scene.district].far;
    const vy = hz.horizon - ph * 0.2 - f.y0;
    const im = scaledOf('far-' + k, pair.far, f.W, f.H, dev, veil, (cg) => {
      cg.imageSmoothingEnabled = true;
      cg.drawImage(strip(veil, 0, VEIL), 0, vy, f.W, ph * 0.7);
      if (vy + ph * 0.7 < f.H) {
        cg.globalAlpha = VEIL;
        cg.fillStyle = veil;
        cg.fillRect(0, vy + ph * 0.7, f.W, f.H - vy - ph * 0.7);
      }
      // rebuilt only once the plate has drifted 24 art px under the veil (a long climb), never for a camera bob
    }, vy, 24);
    const P = f.W * 2;
    const start = mod(f.x, P) - P;
    // mirrored copies end to end (seamless; whole device px, so the joins abut exactly)
    for (let i = 0; start + i * f.W < s.w; i++) {
      const x = start + i * f.W;
      if (x + f.W < 0) continue;
      const odd = i % 2 === 1;
      blit(g, im, fm.w, 0, fm.w, x, f.y0, f.W, f.H, odd, 0, (hidden + 1 - f.y0) / f.H);
    }
    const yb = f.y0 + f.H;
    if (yb < s.h && yb < hidden && fm.horizon) {
      g.fillStyle = fm.horizon;
      g.fillRect(0, yb - 0.5, s.w, Math.min(s.h, hidden + 1) - yb + 0.5);
    }
  }

  // --- the dead god, once ---
  const gm = HI.gods[scene.district];
  if (layers > 1 && gm && pair.god) {
    const p = godPlace(gm, s, ph, gone, camY, hz);
    if (p.x < s.w && p.x + p.W > 0) blit(g, scaledOf('god-' + scene.district, pair.god, p.W, p.H, dev), gm.w, 0, gm.w, p.x, p.y0, p.W, p.H, false, 0, Math.min(1, (hidden + 1 - p.y0) / p.H));
  }

  if (layers < 3) {
    g.restore();
    return true;
  }

  // Rite's Afterimage sky (pixel art, nearest-neighbour)
  if (sky) {
    g.imageSmoothingEnabled = false;
    // only the box its draws covered, else the whole layer
    if (skyBox && skyBox.w > 0 && skyBox.h > 0) g.drawImage(sky, skyBox.x, skyBox.y, skyBox.w, skyBox.h, skyBox.x, skyBox.y, skyBox.w, skyBox.h);
    else if (!skyBox) g.drawImage(sky, 0, 0);
    g.imageSmoothingEnabled = true;
  }

  // --- the distant skyline, end to end and mirrored like the far plate ---
  const lm = HI.lines[k];
  if (lm && pair.line) {
    const p = linePlace(lm, mp, ph, camY, hz);
    const le = scaledOf('line-' + k, pair.line, p.W, p.H, dev);
    const start = mod(-camX * scene.par.line, p.W * 2) - p.W * 2;
    const r1 = Math.min(lm.foot / lm.h, (hidden + 1 - p.y0) / p.H);
    for (let i = 0; start + i * p.W < s.w; i++) {
      const x = start + i * p.W;
      if (x + p.W > 0) blit(g, le, lm.w, 0, lm.w, x, p.y0, p.W, p.H, i % 2 === 1, lm.top / lm.h, r1);
    }
  }
  if (layers < 4) {
    g.restore();
    return true;
  }

  // --- mid: the district's city, walked ping-pong across the plate so landmarks come round irregularly ---
  {
    const pts = pingPong(mm.w, hashKey(scene.set));
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.abs(pts[i] - pts[i - 1]);
    // one walk of the plate across the stage: rect top y, rows [r0, r1) of the plate, shifted `shift` periods along
    const sc = mp.H / mm.h;
    const P = total * sc;
    const walk = (y: number, r0: number, r1: number, shift: number, e: Scaled, h: number) => {
      const start = mod(-camX * scene.par.mid + shift * P, P) - P;
      for (let x0 = start; x0 < s.w; x0 += P) {
        if (x0 + P < 0) continue;
        let x = x0;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1],
            b = pts[i],
            n = Math.abs(b - a),
            w = n * sc;
          if (x + w > 0 && x < s.w) {
            // overlap the next segment by ~1 source px (every join is a mirror axis, so the overlap is invisible)
            const fwd = b > a;
            const extra = Math.min(1, fwd ? mm.w - b : b);
            blit(g, e, mm.w, fwd ? a : b - extra, n + extra, x, y, w + extra * sc, h, !fwd, r0, r1);
          }
          x += w;
        }
      }
    };
    walk(mp.y0, (mm.top ?? 0) / mm.h, 1, 0, scaledOf('mid-' + k, pair.mid, mp.W, mp.H, dev), mp.H);
    if (mp.bottom < s.h && layers > 4) {
      // the city's lower levels, down into the dark (no flat band under the plate's foot)
      // Each band is baked once, opaque, at its device size (the rows over the plate's base colour, faded toward
      // the district's dark), so a frame only copies it 1:1 like the plates themselves.
      const dark = scene.look.abyss;
      const seam = mp.H * 0.05;
      g.drawImage(strip(dark, 0, DEPTH_DARK[0]), 0, mp.bottom - seam, s.w, seam + 0.5);
      const crop = cropOf(k, pair.mid, DEPTH_ROW);
      const bandH = (1 - DEPTH_ROW) * mp.H;
      const end = depthEnd(s.h, ph, hz);
      for (const d of depthPlan(mp, end).slice(0, layers - 4)) {
        const be = scaledOf(`depth-${d.a0}-${k}`, crop, mp.W, bandH, dev, d.a0 + '|' + d.a1, (cg) => {
          cg.globalCompositeOperation = 'destination-over';
          cg.fillStyle = mm.base ?? dark;
          cg.fillRect(0, 0, mp.W, bandH);
          cg.globalCompositeOperation = 'source-over';
          cg.imageSmoothingEnabled = true;
          cg.drawImage(strip(dark, d.a0, d.a1), 0, 0, mp.W, bandH);
        });
        walk(d.top, 0, d.r1, d.shift, be, bandH);
      }
      // ...and on down into the dark
      const fy = Math.max(mp.bottom, end - DEPTH_FADE * ph),
        fe = Math.max(mp.bottom, end);
      if (fe > fy) g.drawImage(strip(dark, 0, 1), 0, fy, s.w, fe - fy);
      if (fe < s.h) {
        g.fillStyle = dark;
        g.fillRect(0, fe - 0.5, s.w, s.h - fe + 0.5);
      }
    }
  }
  g.restore();
  return true;
}

/** The structure plate's height, of the play area. */
const NEAR_TALL = 1.02;
/** Open air between one structure and the next, of the plate's height: [least, most]. */
const NEAR_GAP = [0.45, 1.25] as const;
/** Times each structure stands before the order comes round again. */
const NEAR_ROUNDS = 4;
export type NearSlot = { i: number; x: number; flip: boolean };
/** Which structure stands where along one period, in plate px: dealt from a shuffled bag, never the same one twice
 *  running, the open air between them uneven. Pure; exported for the test. */
export function nearPlan(m: Near, seed: number): { slots: NearSlot[]; period: number } {
  const r = rng(seed);
  const order: number[] = [];
  for (let n = 0; n < NEAR_ROUNDS; n++) {
    const bag = m.at.map((_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // (the last of one bag, or the first of all where the order wraps)
    if (bag[0] === order[order.length - 1]) bag.push(bag.shift()!);
    if (n === NEAR_ROUNDS - 1 && bag[bag.length - 1] === order[0]) bag.splice(1, 0, bag.pop()!);
    order.push(...bag);
  }
  const slots: NearSlot[] = [];
  let x = 0;
  for (const i of order) {
    slots.push({ i, x, flip: r() < 0.5 });
    x += m.at[i][1] - m.at[i][0] + m.h * (NEAR_GAP[0] + (NEAR_GAP[1] - NEAR_GAP[0]) * r());
  }
  return { slots, period: x };
}
const plans = new Map<string, ReturnType<typeof nearPlan>>();

/** How far under the floor line the structures' plate ends (of the play area); their shafts go on down from there. */
const NEAR_FOOT = 0.14;
/** The rows of a shaft that repeat under the plate. */
const NEAR_SHAFT = 0.84;

/** The dark structures between the rider and the city (masts, tanks, chimneys), one at a time with the city open between
 *  them. They rise past the floor line and sink as the camera climbs. */
export function drawNear(g: G, s: Stage, ph: number, camX: number, camY: number, scene: Scene, alpha: number, hz: Horizon = horizonOf(ph)) {
  const k = pairKey(scene.set, scene.district);
  const m = HI.nears[k],
    im = hiOf(scene.set, scene.district)?.near;
  if (!m || !im) return;
  const plan = plans.get(k) ?? plans.set(k, nearPlan(m, hashKey(k))).get(k)!;
  const H = ph * NEAR_TALL,
    W = (m.w * H) / m.h,
    sc = H / m.h;
  const foot = hz.ground + ph * NEAR_FOOT + camY * 0.34,
    y = foot - H,
    shaft = (1 - NEAR_SHAFT) * H;
  const P = plan.period * sc;
  g.save();
  g.globalAlpha = alpha;
  g.imageSmoothingEnabled = true;
  const e = scaledOf('near-' + k, im, W, H, devOf(g));
  for (let at = mod(-camX * scene.par.near, P) - P; at < s.w; at += P)
    for (const q of plan.slots) {
      const [x0, x1, top] = m.at[q.i];
      const x = at + q.x * sc,
        w = (x1 - x0) * sc;
      if (x >= s.w || x + w <= 0) continue;
      blit(g, e, m.w, x0, x1 - x0, x, y, w, H, q.flip, top / m.h, Math.min(1, (s.h - y) / H));
      for (let d = 0; foot + d < s.h && d < H; d += shaft) blit(g, e, m.w, x0, x1 - x0, x, y + shaft + d, w, H, q.flip, NEAR_SHAFT, 1);
    }
  g.restore();
}

/** Plate px of a wall per world unit: a door on it is a little taller than he is. */
const FRONT_PX = 79;
/** The steel column down each end of a wall plate (px): every building has one at its corners. */
const CORNER = 36;
/** A piece of wall to paint this frame, in stage art px. `open`: it goes on down off the screen. `poly`: its outline,
 *  when it is not a plain box (stairs, a pitched roof). `seed` picks the part of the plate. */
export type Face = { x: number; y: number; w: number; h: number; open: boolean; set: PlateSet; district: DistrictKey; seed: number; poly?: number[] };
/** Under this width (units) it is a post: one steel column, no wall. */
const POST = 0.75;

function outline(g: G, p: readonly number[]) {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.closePath();
}

/** The walls of everything he runs on, painted, at full resolution: the stage is transparent over them. `u`: art px per
 *  world unit. */
export function drawFaces(g: G, s: Stage, u: number, faces: readonly Face[]) {
  const dev = devOf(g);
  for (const f of faces) {
    const bottom = f.open ? s.h : Math.min(s.h, f.y + f.h);
    if (f.x > s.w || f.x + f.w < 0 || f.y > s.h || bottom <= 0) continue;
    const k = pairKey(f.set, f.district);
    const m = HI.fronts[k],
      im = hiOf(f.set, f.district)?.front;
    g.save();
    if (f.poly) {
      outline(g, f.poly);
      g.clip();
    }
    if (!m || !im) {
      // (its plate is still decoding)
      g.fillStyle = m?.base ?? '#07080b';
      g.fillRect(f.x, f.y, f.w, bottom - f.y);
      g.restore();
      continue;
    }
    // in world units from here, so a zoom keeps the scaled copy until it settles
    g.scale(u, u);
    const W = m.w / FRONT_PX,
      H = m.h / FRONT_PX;
    const e = scaledOf('front-' + k, im, W, H, dev * u);
    const y = f.y / u,
      r0 = Math.max(0, -y / H),
      r1 = Math.min(1, (bottom / u - y) / H);
    const x0 = f.x / u,
      w = f.w / u;
    const c = CORNER / FRONT_PX;
    if (w < POST) {
      if (r1 > r0) blit(g, e, m.w, 0, CORNER, x0, y, w, H, false, r0, r1);
      g.restore();
      continue;
    }
    const r = rng(f.seed);
    const flip = r() < 0.5;
    let px = Math.floor(CORNER + r() * (m.w - CORNER * 2));
    if (r1 > r0)
      for (let done = 0; done < w - 1e-3; ) {
        // on along the plate, round its end
        const left = flip ? px : m.w - px,
          n = Math.min(left, (w - done) * FRONT_PX);
        if ((x0 + done) * u < s.w && (x0 + done + n / FRONT_PX) * u > 0) blit(g, e, m.w, flip ? px - n : px, n, x0 + done, y, n / FRONT_PX, H, flip, r0, r1);
        done += n / FRONT_PX;
        px = flip ? m.w : 0;
      }
    const end = (y + H) * u;
    if (bottom > end) {
      g.fillStyle = m.base;
      g.fillRect(x0, y + H - 0.02, w, (bottom - end) / u + 0.02);
    }
    // the corner columns
    if (w > c * 2.5 && r1 > r0) {
      blit(g, e, m.w, 0, CORNER, x0, y, c, H, false, r0, r1);
      blit(g, e, m.w, m.w - CORNER, CORNER, x0 + w - c, y, c, H, false, r0, r1);
    }
    g.restore();
  }
}
/** Scale a district's wall ahead of its first frame. */
export function warmFace(g: G, set: PlateSet, d: DistrictKey, u: number) {
  const k = pairKey(set, d),
    m = HI.fronts[k],
    im = hiOf(set, d)?.front;
  if (m && im) scaledOf('front-' + k, im, m.w / FRONT_PX, m.h / FRONT_PX, devOf(g) * u);
}

/** Cut the stage open where a wall shows through it. */
export function openFace(g: G, f: Face, bottom: number) {
  if (!f.poly) return g.clearRect(f.x, f.y, f.w, (f.open ? bottom : f.y + f.h) - f.y);
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  outline(g, f.poly);
  g.fill();
  g.globalCompositeOperation = 'source-over';
}
