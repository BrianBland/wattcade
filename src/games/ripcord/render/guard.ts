// RIPCORD photosensitivity guard (owner: Rite). The renderer applies it to the finished, presented canvas at the end of
// every frame, at every motion setting, whatever drew the light (spells, finishers, hits, lightning, the deck's tease
// and wash, a district cut): no presented frame may change its mean luma by more than `GUARD.step` from the previous
// presented frame, and no second may hold more than `GUARD.flashes` full-stage flashes (pairs of opposing swings). It
// judges the whole canvas and the world band on their own, so a flash in the world can't hide behind a steady HUD. A
// whiteout or strobe frame is a bug, not juice; effects should stay inside the limits on their own, and the guard is
// the net.
//
// How: the presented canvas is shrunk on the GPU to about the pixel stage's size (kept as "the last presented frame")
// and again to a few hundred samples, read back (one tiny readback a frame), and when a limit would break, the
// previous presented frame is blended over the new one, just enough to land on the limit. Blending is linear in
// pixel values, so the presented luma is known without a second readback. `guardLimit`/`guardCommit` are the pure
// model (unit-tested); `createFlashGuard` is the canvas glue.

export const GUARD = {
  /** Largest change of mean luma from one presented frame to the next, relative to the previous frame's luma. */
  step: 0.25,
  /** What the guard holds to: a little under `step`, less a level of 8-bit rounding (a light blend over a frame moves
   *  each pixel by whole levels, which near black is several percent), so the presented frame really is inside it. */
  aim: 0.23,
  quantum: 1 / 255,
  /** Changes are judged against at least this luma: a near-black stage brightening a few levels is not a flash. */
  floor: 0.08,
  /** A swing that counts toward the flash rate: a move this far (relative to the darker end) from the last extreme. */
  swing: 0.2,
  /** Full-stage flashes (pairs of opposing swings) allowed in any one second. */
  flashes: 3,
} as const;

/** The guard's memory: the luma it presented last, the running extreme since the last swing and that swing's
 *  direction, and when recent swings completed (seconds). */
export type GuardModel = { last: number; ext: number; dir: -1 | 0 | 1; swings: number[]; held: number };
export const guardModel = (): GuardModel => ({ last: NaN, ext: NaN, dir: 0, swings: [], held: 0 });

/** The smallest move that is a swing between luma `a` and `b`. */
const swingOf = (a: number, b: number) => GUARD.swing * Math.max(Math.min(a, b), GUARD.floor);

/**
 * The share of the new frame (luma `raw`) that may be presented at time `now` (s); the rest is the previous presented
 * frame. 1 = present it as it is. Pure: `guardCommit` records what was presented.
 */
export function guardLimit(m: GuardModel, raw: number, now: number): number {
  if (!Number.isFinite(raw) || !Number.isFinite(m.last)) return 1;
  const L0 = m.last;
  const cap = GUARD.aim * Math.max(L0, GUARD.floor) - GUARD.quantum;
  let lo = L0 - cap,
    hi = L0 + cap;
  if (m.swings.filter((t) => now - t < 1).length >= 2 * GUARD.flashes) {
    // The flash budget is spent: no new swing this second. Stay short of a swing from the extreme we are at.
    const s = GUARD.swing * 0.98,
      f = GUARD.floor,
      e = m.ext;
    if (m.dir >= 0) lo = Math.max(lo, e >= f * (1 + s) ? e / (1 + s) : e - s * f);
    if (m.dir <= 0) hi = Math.min(hi, e + s * Math.max(e, f));
  }
  const target = Math.min(hi, Math.max(lo, raw));
  return raw === L0 ? 1 : Math.max(0, Math.min(1, (target - L0) / (raw - L0)));
}

/** Record that the frame with luma `raw` was presented blended at `a` (from `guardLimit`, or less). */
export function guardCommit(m: GuardModel, raw: number, a: number, now: number) {
  if (!Number.isFinite(raw)) return;
  if (!Number.isFinite(m.last)) {
    m.last = m.ext = raw;
    m.dir = 0;
    return;
  }
  const L = m.last + a * (raw - m.last);
  if (a < 1) m.held++;
  while (m.swings.length && now - m.swings[0] >= 1) m.swings.shift();
  track(m, L, now);
  m.last = L;
}

/** One frame through the model: the blend to present, recorded. */
export function guardStep(m: GuardModel, raw: number, now: number): number {
  const a = guardLimit(m, raw, now);
  guardCommit(m, raw, a, now);
  return a;
}

/** Swings: a move of a swing away from the running extreme, against the last swing's direction, completes one. */
function track(m: GuardModel, L: number, now: number) {
  const turn = (dir: -1 | 1) => {
    m.swings.push(now);
    m.dir = dir;
    m.ext = L;
  };
  if (m.dir > 0 && L > m.ext) m.ext = L;
  else if (m.dir < 0 && L < m.ext) m.ext = L;
  else if (m.dir >= 0 && m.ext - L >= swingOf(m.ext, L)) turn(-1);
  else if (m.dir <= 0 && L - m.ext >= swingOf(m.ext, L)) turn(1);
}

/** Mean Rec. 709 luma (0..1) of sRGB-encoded RGBA bytes. */
export function meanLuma(d: ArrayLike<number>): number {
  let s = 0;
  const n = d.length >> 2;
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return n ? s / n / 255 : 0;
}

export interface FlashGuard {
  /** Hold the finished canvas to the limits: call last in the frame, after the HUD. `band` = the world band's rows
   *  in canvas px [top, bottom); `now` = wall-clock seconds. */
  apply(canvas: HTMLCanvasElement, g: CanvasRenderingContext2D, band: [number, number], now: number): void;
  /** Debug: frames judged, frames the guard blended, the last raw and presented luma (whole canvas). */
  stats(): { frames: number; held: number; raw: number; shown: number };
  dispose(): void;
}

/** Halvings from the canvas to the probe that is read back (1/32 of the canvas a side), and the level kept as the
 *  last presented frame (1/4: about the pixel stage's scale at DPR 1.5). Each halving is an exact 2×2 mean, so the
 *  probe's mean is the canvas's mean, not whichever texels a bilinear tap happened to hit in the pixel art. */
const LEVELS = 5,
  KEEP = 2;

/** The last frame any guard judged: the share of it presented (1 = untouched) and its raw lumas (scripts read it to
 *  tell effects that pass by themselves from ones the guard had to hold). */
export const guardLast = { a: 1, raw: 0, band: 0 };

type C2 = CanvasRenderingContext2D;
export function createFlashGuard(): FlashGuard {
  let all = guardModel(),
    band = guardModel();
  /** levels[i] is the canvas halved i + 1 times; `prev` is the kept level of the last presented frame. */
  let levels: HTMLCanvasElement[] = [];
  let prev: HTMLCanvasElement | null = null;
  let size = '';
  let frames = 0,
    raw = 0,
    lastNow = -Infinity;
  const ctx = (c: HTMLCanvasElement) => c.getContext('2d', { alpha: false }) as C2 | null;
  const make = (w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  return {
    apply(canvas, g, [top, bottom], now) {
      const W = canvas.width,
        H = canvas.height;
      if (W < 64 || H < 64) return;
      const key = `${W}x${H}`;
      if (key !== size || !prev || now - lastNow > 0.25 || now < lastNow) {
        // a new size, the first frame or a gap (a pause, a seek): start over from this frame
        size = key;
        for (const c of levels) c.width = c.height = 0;
        levels = [];
        let w = W,
          h = H;
        for (let i = 0; i < LEVELS; i++) levels.push(make((w = Math.max(1, w >> 1)), (h = Math.max(1, h >> 1))));
        if (prev) prev.width = prev.height = 0;
        prev = make(levels[KEEP].width, levels[KEEP].height);
        all = guardModel();
        band = guardModel();
      }
      lastNow = now;
      let src: HTMLCanvasElement = canvas;
      for (const c of levels) {
        const cg = ctx(c);
        if (!cg) return;
        cg.imageSmoothingEnabled = true;
        cg.globalAlpha = 1;
        cg.drawImage(src, 0, 0, c.width * 2, c.height * 2, 0, 0, c.width, c.height);
        src = c;
      }
      const probe = levels[LEVELS - 1];
      const SW = probe.width,
        SH = probe.height;
      const d = ctx(probe)!.getImageData(0, 0, SW, SH).data;
      // (only probe rows wholly inside the band: a HUD row in it would water a world flash down)
      const r0 = Math.max(0, Math.min(SH - 1, Math.ceil((top / H) * SH))),
        r1 = Math.max(r0 + 1, Math.min(SH, Math.floor((bottom / H) * SH)));
      raw = meanLuma(d);
      const rb = meanLuma(d.subarray(r0 * SW * 4, r1 * SW * 4));
      frames++;
      const a = Math.min(guardLimit(all, raw, now), guardLimit(band, rb, now));
      guardCommit(all, raw, a, now);
      guardCommit(band, rb, a, now);
      guardLast.a = a;
      guardLast.raw = raw;
      guardLast.band = rb;
      const keep = levels[KEEP],
        kg = ctx(keep);
      if (!kg) return;
      if (a < 0.999) {
        // present (and keep) the blend with the last presented frame
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1 - a;
        g.imageSmoothingEnabled = true;
        g.drawImage(prev, 0, 0, prev.width, prev.height, 0, 0, W, H);
        g.restore();
        kg.globalAlpha = 1 - a;
        kg.drawImage(prev, 0, 0);
        kg.globalAlpha = 1;
      }
      // the kept level becomes the last presented frame (the old one is drawn over next frame)
      levels[KEEP] = prev;
      prev = keep;
    },
    stats: () => ({ frames, held: all.held, raw, shown: all.last }),
    dispose() {
      for (const c of [...levels, prev]) if (c) c.width = c.height = 0;
      levels = [];
      prev = null;
      size = '';
      all = guardModel();
      band = guardModel();
      lastNow = -Infinity;
    },
  };
}
