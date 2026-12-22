// v5 hi-res backdrops (art brief "Hi-res Paint"): the sky, the dead god and the district's MJ city plates are drawn
// on the full-resolution canvas UNDER the pixel stage, smoothly scaled to the device, with no palette snap, no
// ordered dither and no checker fades. The plates arrive graded into their district's key (tools/ripcord-art/
// hires.py), so the runtime only places them: one scaled drawImage per visible copy, plus a few smooth haze strips.
// Coordinates are stage art px (the stage's present() hands us a transform with 1 unit = 1 art px), so parallax
// keeps sub-art-pixel precision. Images load per district (the first in prepare()/ready(), the rest on demand) and
// are released in dispose().
import hi from './art/hi/hi.json';
import type { Stage } from '../run/types';
import type { DistrictKey } from './palette';
import type { PlateSet } from './art';
import type { Scene } from './scenery';
import { gradeOf } from './values';
import { makeCanvas, mix, mod, release, rgb, type Canvas, type G } from './kit';
import { rng } from './kit';

export type HiPlate = { w: number; h: number; god?: [number, number] | null; horizon?: string; keyed?: boolean; top?: number; solid?: number; scale?: number; base?: string; red: number; hero: number; bytes: number };
export const HI = hi as unknown as { h: number; plates: Record<string, HiPlate> };

// URLs only (Vite emits each file); nothing decodes until a district asks for it.
const URLS = import.meta.glob('./art/hi/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const urlOf = (key: string) => URLS[`./art/hi/${key}.webp`];

/** How much bigger the dead god's far plate is at the end of the ride than at its start (continuous: the plate is
 *  scaled at draw time, so he looms a little closer every second instead of in steps). */
export const GOD_GROW = 0.3;
/** Keep at most this many districts' images decoded (the current, the one fading out, one ahead). */
const KEEP = 3;
/** The far plate's veil of air over the horizon (v5: 0.26). */
export const VEIL = 0.07;

type Pair = { far: HTMLImageElement; mid: HTMLImageElement };
const loaded = new Map<string, Pair>();
const pending = new Map<string, Promise<boolean>>();
let gen = 0;

const pairKey = (set: PlateSet, d: DistrictKey) => set + '-' + d;

/** The turning points of a seamless "ping-pong" walk across a plate w px wide: forward to the right edge, back to a
 *  random point, forward again... and finally back to 0, so the strip wraps. Every turn is a mirror axis, so every
 *  join is seamless, while landmarks come round at irregular spacings instead of every 2w (review: the mid plates
 *  repeated every ~782 px). Pure; exported for the test. */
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


function loadImage(url: string | undefined): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => {
      // decode off the main thread before the first draw needs it
      const d = (im as HTMLImageElement & { decode?: () => Promise<void> }).decode;
      if (d) d.call(im).then(() => resolve(im), () => resolve(im));
      else resolve(im);
    };
    im.onerror = () => resolve(null);
    im.src = url;
  });
}

/** Load a district's far and mid plates (resolves true when both are ready, false if they failed or never will). */
export function loadHi(set: PlateSet, d: DistrictKey): Promise<boolean> {
  const k = pairKey(set, d);
  if (loaded.has(k)) return Promise.resolve(true);
  let p = pending.get(k);
  if (p) return p;
  const g = gen;
  p = Promise.all([loadImage(urlOf(`far-${k}`)), loadImage(urlOf(`mid-${k}`))]).then(([far, mid]) => {
    pending.delete(k);
    if (g !== gen || !far || !mid) return false;
    loaded.set(k, { far, mid });
    while (loaded.size > KEEP) {
      const old = loaded.keys().next().value as string;
      const o = loaded.get(old)!;
      o.far.src = o.mid.src = '';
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
  for (const p of loaded.values()) p.far.src = p.mid.src = '';
  loaded.clear();
  pending.clear();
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

/** Each plate pre-scaled once (high quality) to the size it is drawn at on the device, so a frame copies it 1:1 at
 *  whole device pixels with no filtering (crisper, and the cheapest blit there is on a CPU canvas). Rebuilt when the
 *  device scale settles somewhere new (a resize; a zoom punch only draws the cached copy scaled) or the far plate
 *  has grown a step (GROW_STEP of its height) with the ride. */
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
const GROW_STEP = 0.005;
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
  if (!e || (devOff && e.n > 20) || Math.abs(e.h - hArt) > hArt * GROW_STEP || e.tag !== tag || Math.abs(e.at - at) > slack) {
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
    // far + mid + the lower levels' bands (2-3), twice during a crossfade
    while (scaled.size > 10) {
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
export const HORIZON_AT = 0.4;
export const GROUND_AT = 0.71;
export function horizonOf(ph: number, f?: { horizonY?: number; groundY?: number } | null): Horizon {
  const ok = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
  const ground = ok(f?.groundY) ? f!.groundY! : ph * GROUND_AT;
  const horizon = ok(f?.horizonY) ? Math.min(f!.horizonY!, ground) : ph * HORIZON_AT;
  return { horizon, ground };
}

/** Where the far plate sits on a stage (art px): size, top and scroll. Pure; exported for the test. */
export function farPlace(m: HiPlate, s: Stage, ph: number, camX: number, camY: number, parFar: number, progress: number, hz: Horizon = horizonOf(ph)) {
  const grow = m.god ? 1 + GOD_GROW * Math.max(0, Math.min(1, progress)) : 1;
  // a set may draw its far plate smaller (`scale`, hires.py SETS farScale: the Scrapyard's skull fits whole under
  // the top bar and over the junk sea)
  const H = s.h * (m.god ? 0.98 : 1.06) * grow * (m.scale ?? 1);
  const W = (m.w * H) / m.h;
  const [gx, gy] = m.god ?? [0.5, 0.5];
  // the god sits high in the sky band, above the mid skyline; otherwise the plate's foot (its own horizon city)
  // stands a little under the floor line, so its skyline shows over and between the mid city's towers; the plate's
  // horizon colour fills below it
  let y0 = m.god ? ph * 0.27 - gy * H : hz.ground + ph * 0.1 - H;
  y0 += camY * 0.035;
  y0 = Math.min(0, y0);
  return { W, H, y0, x: -camX * parFar - (gx * W - s.w * 0.62) };
}

/** Where the mid plate sits (art px): the district's city whole, roofs to street, in the open part of the screen.
 *  Its foot stands between the horizon and the floor (the play band darkens what is behind the actors) and it is as
 *  tall as the room above that (0.55–0.95 of the play area), riding a little with the camera's height. */
/** The mid plate's foot between the horizon (0) and the floor (1), and its height over the foot's screen y (> 1 lets
 *  the keyed sky over its roofs run off the top). */
export const MID_FOOT = 0.9;
export const MID_TALL = 1.02;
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
export const DEPTH_ROW = 0.42;
export const DEPTH_DARK = [0.42, 0.66, 0.82, 0.92, 0.97];
export const DEPTH_TAIL = 0.34;
export const DEPTH_FADE = 0.2;
export type DepthBand = { y: number; top: number; bottom: number; r1: number; a0: number; a1: number; shift: number };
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
    // y: the band's rect top in the walk (its row 0 lands on `top`)
    out.push({ y: top, top, bottom: top + bh, r1: Math.min(1, (end - top) / bh), a0, a1, shift: 0.37 * (k + 1) });
    top += bh;
  }
  return out;
}

/** The whole full-resolution backdrop of one scene. `sky` is the pixel layer Rite's Afterimage draws between the far
 *  plate and the mid skyline (stage-sized, drawn nearest-neighbour), `band` the play band's mask (stage-sized, drawn
 *  smooth). Returns false when the scene's plates have not decoded (the stage then paints its fallback sky). */
export function drawHi(
  g: G,
  s: Stage,
  ph: number,
  camX: number,
  camY: number,
  scene: Scene,
  progress: number,
  t: number,
  m: number,
  alpha: number,
  sky: Canvas | null,
  hz: Horizon = horizonOf(ph),
  skyBox: { x: number; y: number; w: number; h: number } | null = null,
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

  // --- far: sky, horizon, the dead god ---
  {
    const f = farPlace(fm, s, ph, camX, camY, scene.par.far, progress, hz);
    // a whisper of the district's air over the horizon, baked into the scaled plate (it sits at a fixed height on
    // the stage; the plate drifts only camY * 0.035 under it). v5b: depth comes from value and silhouette (the far
    // plate is lit and detailed, the mid city darker), not fog, so this is 0.07 where it was 0.26
    const fg = gradeOf(scene.district, 'far');
    const veil = fg.map ? mix(fg.air, fg.map[fg.map.length - 2], 0.3) : fg.air;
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

  // Rite's Afterimage sky (pixel art, nearest-neighbour)
  if (sky) {
    g.imageSmoothingEnabled = false;
    // only the box its draws covered (the horizon Temple's silhouette is a small rect), else the whole layer
    if (skyBox && skyBox.w > 0 && skyBox.h > 0) g.drawImage(sky, skyBox.x, skyBox.y, skyBox.w, skyBox.h, skyBox.x, skyBox.y, skyBox.w, skyBox.h);
    else if (!skyBox) g.drawImage(sky, 0, 0);
    g.imageSmoothingEnabled = true;
  }

  // --- mid: the district's city, walked ping-pong across the plate so landmarks come round irregularly ---
  {
    const im = scaledOf('mid-' + k, pair.mid, mp.W, mp.H, dev);
    const sc = mp.H / mm.h;
    const pts = pingPong(mm.w, hashKey(scene.set));
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.abs(pts[i] - pts[i - 1]);
    const P = total * sc;
    // one walk of the plate across the stage: rect top y, rows [r0, r1) of the plate, shifted `shift` periods along
    const walk = (y: number, r0: number, r1: number, shift: number, e: Scaled = im, h = mp.H) => {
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
    walk(mp.y0, (mm.top ?? 0) / mm.h, 1, 0);
    if (mp.bottom < s.h) {
      // the city's lower levels, down into the dark (no flat band under the plate's foot)
      // Each band is baked once, opaque, at its device size (the rows over the plate's base colour, faded toward
      // the district's dark), so a frame only copies it 1:1 like the plates themselves.
      const dark = scene.look.abyss;
      const seam = mp.H * 0.05;
      g.drawImage(strip(dark, 0, DEPTH_DARK[0]), 0, mp.bottom - seam, s.w, seam + 0.5);
      const crop = cropOf(k, pair.mid, DEPTH_ROW);
      const bandH = (1 - DEPTH_ROW) * mp.H;
      const end = depthEnd(s.h, ph, hz);
      for (const d of depthPlan(mp, end)) {
        const be = scaledOf(`depth-${d.a0}-${k}`, crop, mp.W, bandH, dev, d.a0 + '|' + d.a1, (cg) => {
          cg.globalCompositeOperation = 'destination-over';
          cg.fillStyle = mm.base ?? dark;
          cg.fillRect(0, 0, mp.W, bandH);
          cg.globalCompositeOperation = 'source-over';
          cg.imageSmoothingEnabled = true;
          cg.drawImage(strip(dark, d.a0, d.a1), 0, 0, mp.W, bandH);
        });
        walk(d.y, 0, d.r1, d.shift, be, bandH);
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

export function disposeHi() {
  for (const c of strips.values()) release(c);
  strips.clear();
  for (const c of rays.values()) release(c);
  rays.clear();
}
