// RIPCORD v3 Bestiary: a tiny pure pixel rasteriser for procedural pixel-art sprites (no DOM, unit-tested).
// Pose painters author shapes in WORLD units (1 u = hero height) around the feet; the buffer rasterises them at the
// stage's native `u` art px per unit with centre sampling (no anti-aliasing), then `finish()` shades every part with a
// 5-tone material ramp (outline · shadow · base · light · highlight) lit from the upper front, ordered dither between
// tones, 1-px darker seams where a later part overlaps an earlier one, a 1-px material-dark outline and a rim light
// on the back edge. Authored facing +x; the draw call flips for facing -1.

/** 0 outline · 1 shadow · 2 base · 3 light · 4 highlight. */
export type Ramp = readonly [string, string, string, string, string];

/** Material ids (index into RAMPS). 0 is empty. */
export const M = {
  porc: 1,
  cream: 2,
  robe: 3,
  hood: 4,
  gold: 5,
  bronze: 6,
  iron: 7,
  red: 8,
  blood: 9,
  fur: 10,
  mane: 11,
  hide: 12,
  stone: 13,
  lilac: 14,
  eye: 15,
  cyan: 16,
  ink: 17,
  glassC: 18,
  glassR: 19,
  glassA: 20,
  glassV: 21,
  glassG: 22,
  lead: 23,
  mirror: 24,
  wood: 25,
  fire: 26,
  bone: 27,
  gown: 28,
  magenta: 29,
  rope: 30,
  steel: 31,
  oil: 32,
  flash: 33,
} as const;
export type Mat = (typeof M)[keyof typeof M];

export const RAMPS: readonly Ramp[] = [
  ['#000000', '#000000', '#000000', '#000000', '#000000'], // empty
  ['#2a1830', '#a493a6', '#e4d9cb', '#fbf3e6', '#ffffff'], // porc
  ['#2b1a1c', '#9a8063', '#d6bf97', '#efdfbb', '#fff6dc'], // cream
  ['#120a1f', '#2c1849', '#472a72', '#6a45a0', '#9472cc'], // robe
  ['#0b0614', '#1a0e2c', '#2b1846', '#41276a', '#5c3c8c'], // hood
  ['#2a1406', '#70401a', '#b9832f', '#ebb853', '#fff1a6'], // gold
  ['#1e1008', '#55321a', '#86592a', '#b37f3a', '#dcae62'], // bronze
  ['#0d0b15', '#252435', '#403f56', '#68668a', '#a6a4c6'], // iron
  ['#1e0610', '#5c0e25', '#a1203b', '#d6405a', '#ff8494'], // red
  ['#2a0410', '#8a0a2a', '#d41a40', '#ff3054', '#ff9aac'], // blood
  ['#1e1109', '#573819', '#896131', '#b88a46', '#e2bb79'], // fur
  ['#22060a', '#78141a', '#c22a30', '#ee4c44', '#ff9a86'], // mane
  ['#1f120c', '#5e3d26', '#94694a', '#c19570', '#e8c49e'], // hide
  ['#120e1a', '#3c344e', '#5c5272', '#887d98', '#b8aec6'], // stone
  ['#2a1a40', '#7656a6', '#ad88de', '#d6bbff', '#f4e9ff'], // lilac
  ['#2a0008', '#a8001e', '#ff2a40', '#ff8a80', '#ffffff'], // eye
  ['#062a30', '#1a8a9a', '#3fd2e0', '#8af8fb', '#ecffff'], // cyan
  ['#07040c', '#0e0818', '#150c22', '#1e1230', '#2a1a40'], // ink
  ['#06202a', '#14707e', '#2fb2c6', '#76e6f0', '#d8ffff'], // glass cyan
  ['#2a0618', '#8a1e50', '#d84c88', '#ff8cbc', '#ffe0ee'], // glass rose
  ['#2a1a04', '#8a5a12', '#e0a830', '#ffd86a', '#fff6c8'], // glass amber
  ['#14082a', '#40258a', '#6e4ed8', '#a68cff', '#e6dcff'], // glass violet
  ['#04200e', '#147a3e', '#34c46a', '#86f0a6', '#e0ffe8'], // glass green
  ['#050308', '#0c0812', '#17101f', '#241a2e', '#33283f'], // lead
  ['#141224', '#4c5378', '#8a96c4', '#c4d0f0', '#f4f8ff'], // mirror
  ['#170c06', '#3e2412', '#64401f', '#8c5f31', '#b8884e'], // wood
  ['#2a0800', '#a83000', '#ff7a10', '#ffc040', '#fff6b0'], // fire
  ['#2a2018', '#9a8a70', '#d4c6a6', '#eee2c4', '#fffaea'], // bone
  ['#22040a', '#6a0c18', '#a81a28', '#d83a40', '#ff7a70'], // gown
  ['#200614', '#6a1446', '#a8287a', '#d850a8', '#ff9ad8'], // magenta
  ['#1e1208', '#5a3e1e', '#8c6a3a', '#b89660', '#e0c490'], // rope
  ['#101018', '#3a3c50', '#6a6e88', '#a4a8c0', '#e6e8f6'], // steel
  ['#05040a', '#100c1a', '#1c1628', '#2c2440', '#5a5078'], // oil
  ['#3a2a3a', '#fff6e6', '#fff6e6', '#fff6e6', '#ffffff'], // flash
];

/** Rim light tint (stained-glass rose from behind). */
export const RIM = '#ff9ccf';

export type Shade = 'round' | 'flat' | 'glow';
export type PartOpts = { shade?: Shade; rim?: boolean; grain?: number; outline?: boolean; lift?: number };

const hexRgb = (h: string): [number, number, number] => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
/** RGBA per (material, tone 0..4) plus a rim colour per material at index 5. */
const LUT: Uint8Array = (() => {
  const out = new Uint8Array(RAMPS.length * 6 * 3);
  const rim = hexRgb(RIM);
  RAMPS.forEach((r, m) => {
    for (let t = 0; t < 5; t++) out.set(hexRgb(r[t]), (m * 6 + t) * 3);
    const l = hexRgb(r[3]);
    out.set([0, 1, 2].map((i) => Math.round(l[i] * 0.45 + rim[i] * 0.55)), (m * 6 + 5) * 3);
  });
  return out;
})();

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const hash2 = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/**
 * A sprite buffer `w × h` art px with the feet anchor at (ax, ay). Shapes take unit coordinates (x forward, y DOWN,
 * feet at 0) scaled by `s` art px per unit; detail strokes (`line`, `dot`) are 1 art px wide.
 */
export class Pix {
  readonly mat: Uint8Array;
  readonly part: Uint8Array;
  readonly tone: Int8Array;
  parts: PartOpts[] = [{}];
  private cur = 0;
  constructor(
    readonly w: number,
    readonly h: number,
    readonly ax: number,
    readonly ay: number,
    readonly s: number,
  ) {
    this.mat = new Uint8Array(w * h);
    this.part = new Uint8Array(w * h);
    this.tone = new Int8Array(w * h).fill(-1);
  }
  /** Start a new shaded part (each part shades on its own and gets a seam where it overlaps earlier parts). */
  next(o: PartOpts = {}): this {
    if (this.parts.length < 255) this.parts.push(o);
    this.cur = this.parts.length - 1;
    return this;
  }
  private set(i: number, m: number) {
    this.mat[i] = m;
    this.part[i] = this.cur;
    this.tone[i] = -1;
  }
  private bx(x: number) {
    return this.ax + x * this.s;
  }
  private by(y: number) {
    return this.ay + y * this.s;
  }
  /** Filled polygon from unit coords [x0, y0, x1, y1, …]. */
  poly(m: number, ...xy: number[]): this {
    const n = xy.length >> 1;
    if (n < 3) return this;
    const X = new Float64Array(n),
      Y = new Float64Array(n);
    let y0 = 1e9,
      y1 = -1e9;
    for (let i = 0; i < n; i++) {
      X[i] = this.bx(xy[i * 2]);
      Y[i] = this.by(xy[i * 2 + 1]);
      y0 = Math.min(y0, Y[i]);
      y1 = Math.max(y1, Y[i]);
    }
    const r0 = Math.max(0, Math.floor(y0)),
      r1 = Math.min(this.h - 1, Math.ceil(y1));
    const xs: number[] = [];
    for (let r = r0; r <= r1; r++) {
      const cy = r + 0.5;
      xs.length = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        if (Y[i] > cy !== Y[j] > cy) xs.push(X[i] + ((cy - Y[i]) / (Y[j] - Y[i])) * (X[j] - X[i]));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil(xs[k] - 0.5)),
          c1 = Math.min(this.w - 1, Math.floor(xs[k + 1] - 0.5));
        for (let c = c0; c <= c1; c++) this.set(r * this.w + c, m);
      }
    }
    return this;
  }
  /** Filled ellipse (rotation optional). */
  oval(m: number, cx: number, cy: number, rx: number, ry: number, rot = 0): this {
    const X = this.bx(cx),
      Y = this.by(cy),
      RX = Math.max(0.5, rx * this.s),
      RY = Math.max(0.5, ry * this.s);
    const R = Math.max(RX, RY) + 1,
      co = Math.cos(rot),
      si = Math.sin(rot);
    const r0 = Math.max(0, Math.floor(Y - R)),
      r1 = Math.min(this.h - 1, Math.ceil(Y + R));
    const c0 = Math.max(0, Math.floor(X - R)),
      c1 = Math.min(this.w - 1, Math.ceil(X + R));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const dx = c + 0.5 - X,
          dy = r + 0.5 - Y;
        const u = (dx * co + dy * si) / RX,
          v = (-dx * si + dy * co) / RY;
        if (u * u + v * v <= 1) this.set(r * this.w + c, m);
      }
    return this;
  }
  /** Tapered capsule (limbs, tails, chains): radius r0 at (x0,y0) to r1 at (x1,y1). */
  limb(m: number, x0: number, y0: number, x1: number, y1: number, r0: number, r1 = r0): this {
    const X0 = this.bx(x0),
      Y0 = this.by(y0),
      X1 = this.bx(x1),
      Y1 = this.by(y1);
    const R0 = Math.max(0.5, r0 * this.s),
      R1 = Math.max(0.5, r1 * this.s),
      R = Math.max(R0, R1) + 1;
    const dx = X1 - X0,
      dy = Y1 - Y0,
      L2 = dx * dx + dy * dy || 1e-6;
    const ra = Math.max(0, Math.floor(Math.min(Y0, Y1) - R)),
      rb = Math.min(this.h - 1, Math.ceil(Math.max(Y0, Y1) + R));
    const ca = Math.max(0, Math.floor(Math.min(X0, X1) - R)),
      cb = Math.min(this.w - 1, Math.ceil(Math.max(X0, X1) + R));
    for (let r = ra; r <= rb; r++)
      for (let c = ca; c <= cb; c++) {
        const px = c + 0.5 - X0,
          py = r + 0.5 - Y0;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
        const ex = px - t * dx,
          ey = py - t * dy,
          rr = R0 + (R1 - R0) * t;
        if (ex * ex + ey * ey <= rr * rr) this.set(r * this.w + c, m);
      }
    return this;
  }
  rect(m: number, x: number, y: number, w: number, h: number): this {
    return this.poly(m, x, y, x + w, y, x + w, y + h, x, y + h);
  }
  /** 1-px detail stroke with a fixed tone; `onlyFilled` keeps it inside existing pixels (cracks, folds, seams). */
  line(m: number, tone: number, x0: number, y0: number, x1: number, y1: number, onlyFilled = true): this {
    let ax = Math.floor(this.bx(x0)),
      ay = Math.floor(this.by(y0));
    const bx = Math.floor(this.bx(x1)),
      by = Math.floor(this.by(y1));
    const dx = Math.abs(bx - ax),
      dy = -Math.abs(by - ay),
      sx = ax < bx ? 1 : -1,
      sy = ay < by ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 4096; guard++) {
      this.px(ax, ay, m, tone, onlyFilled);
      if (ax === bx && ay === by) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        ax += sx;
      }
      if (e2 <= dx) {
        err += dx;
        ay += sy;
      }
    }
    return this;
  }
  /** Polyline of 1-px strokes. */
  lines(m: number, tone: number, ...xy: number[]): this {
    for (let i = 0; i + 3 < xy.length; i += 2) this.line(m, tone, xy[i], xy[i + 1], xy[i + 2], xy[i + 3]);
    return this;
  }
  /** One art pixel at unit coords with a fixed tone. */
  dot(m: number, tone: number, x: number, y: number, onlyFilled = false): this {
    return this.px(Math.floor(this.bx(x)), Math.floor(this.by(y)), m, tone, onlyFilled);
  }
  /** One art pixel at buffer px coords. */
  px(c: number, r: number, m: number, tone: number, onlyFilled = false): this {
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return this;
    const i = r * this.w + c;
    if (onlyFilled && !this.mat[i]) return this;
    if (!this.mat[i]) this.part[i] = this.cur;
    this.mat[i] = m;
    this.tone[i] = tone;
    return this;
  }
  /** Clear a polygon (holes: eye sockets, cage gaps). */
  cut(...xy: number[]): this {
    const keep = this.cur;
    this.cur = 0;
    this.poly(0, ...xy);
    this.cur = keep;
    return this;
  }
  /**
   * Stained glass: every pixel of the current part becomes a pane colour from `mats`, cut by a skewed diamond grid
   * of `cell` units with 1-px lead lines between panes.
   */
  stain(mats: readonly number[], cell: number, seed = 0): this {
    const { w, h } = this;
    const k = Math.max(2, cell * this.s);
    const id = new Int32Array(w * h).fill(-1);
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        if (!this.mat[i] || this.part[i] !== this.cur) continue;
        const a = Math.floor((c + r * 0.55) / k),
          b = Math.floor((r - c * 0.35) / (k * 1.3));
        id[i] = (a * 73 + b * 151 + seed) & 0xffff;
      }
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        if (id[i] < 0) continue;
        const edge = (c < w - 1 && id[i + 1] >= 0 && id[i + 1] !== id[i]) || (r < h - 1 && id[i + w] >= 0 && id[i + w] !== id[i]);
        if (edge) {
          this.mat[i] = M.lead;
          this.tone[i] = 2;
        } else this.mat[i] = mats[Math.floor(hash2(id[i], seed + 7) * mats.length)];
      }
    return this;
  }
  /**
   * One side of a straight cut through buffer point (cx, cy) with normal (nx, ny) (buffer px, y down): pixels on the
   * far side are cleared and a 2-px cut face is painted in gore (blood with gold gear/spring flecks). Returns the new
   * buffer and the half's pixel centroid (its spin pivot).
   */
  split(nx: number, ny: number, cx: number, cy: number, side: 1 | -1, face: number = M.blood): { pix: Pix; px: number; py: number; n: number } {
    const q = new Pix(this.w, this.h, this.ax, this.ay, this.s);
    q.parts = this.parts.slice();
    q.parts.push({ shade: 'flat', rim: false });
    const gore = q.parts.length - 1;
    let sx = 0,
      sy = 0,
      n = 0;
    for (let r = 0; r < this.h; r++)
      for (let c = 0; c < this.w; c++) {
        const i = r * this.w + c;
        if (!this.mat[i]) continue;
        const d = ((c + 0.5 - cx) * nx + (r + 0.5 - cy) * ny) * side;
        if (d < 0) continue;
        q.mat[i] = this.mat[i];
        q.part[i] = this.part[i];
        q.tone[i] = this.tone[i];
        if (d < 2.2) {
          const h = hash2(c, r);
          q.mat[i] = h < 0.14 ? M.gold : face;
          q.part[i] = gore;
          q.tone[i] = h < 0.14 ? 4 : d < 1 ? 3 : 2;
        }
        sx += c + 0.5;
        sy += r + 0.5;
        n++;
      }
    return { pix: q, px: n ? sx / n : cx, py: n ? sy / n : cy, n };
  }
  /** Count of filled pixels (tests). */
  filled(): number {
    let n = 0;
    for (let i = 0; i < this.mat.length; i++) if (this.mat[i]) n++;
    return n;
  }

  /** Shade, seam, outline and rim into RGBA (length w*h*4). `flash` paints the body white for the hit frame. */
  finish(flash = false, remap?: (m: number) => number): Uint8ClampedArray {
    const { w, h, part, tone } = this;
    const mat = remap ? this.mat.map(remap) : this.mat;
    const N = w * h;
    const out = new Uint8ClampedArray(N * 4);
    // run lengths inside each part: left/right/up/down distance to the part's edge
    const dl = new Uint16Array(N),
      dr = new Uint16Array(N),
      du = new Uint16Array(N),
      dd = new Uint16Array(N);
    for (let r = 0; r < h; r++) {
      let run = 0;
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        run = mat[i] && c > 0 && mat[i - 1] && part[i - 1] === part[i] ? run + 1 : 0;
        dl[i] = run;
      }
      run = 0;
      for (let c = w - 1; c >= 0; c--) {
        const i = r * w + c;
        run = mat[i] && c < w - 1 && mat[i + 1] && part[i + 1] === part[i] ? run + 1 : 0;
        dr[i] = run;
      }
    }
    for (let c = 0; c < w; c++) {
      let run = 0;
      for (let r = 0; r < h; r++) {
        const i = r * w + c;
        run = mat[i] && r > 0 && mat[i - w] && part[i - w] === part[i] ? run + 1 : 0;
        du[i] = run;
      }
      run = 0;
      for (let r = h - 1; r >= 0; r--) {
        const i = r * w + c;
        run = mat[i] && r < h - 1 && mat[i + w] && part[i + w] === part[i] ? run + 1 : 0;
        dd[i] = run;
      }
    }
    const put = (i: number, m: number, t: number) => {
      const k = (m * 6 + t) * 3,
        o = i * 4;
      out[o] = LUT[k];
      out[o + 1] = LUT[k + 1];
      out[o + 2] = LUT[k + 2];
      out[o + 3] = 255;
    };
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        const m = mat[i];
        if (!m) continue;
        const po = this.parts[part[i]] ?? {};
        let t: number;
        if (tone[i] >= 0) t = tone[i];
        else if (po.shade === 'glow') t = du[i] < 1 || dl[i] < 1 || dr[i] < 1 ? 3 : 4;
        else {
          // cylinder + dome lighting from the upper front (+x is front), quantised with a 4x4 ordered dither
          const L = dl[i] + dr[i] + 1,
            V = du[i] + dd[i] + 1;
          const nx = (dl[i] - dr[i]) / L; // -1 back edge … +1 front edge
          const ny = (du[i] - dd[i]) / V; // -1 top … +1 bottom
          let lit =
            po.shade === 'flat'
              ? 0.5 - ny * 0.18
              : 0.52 + nx * 0.22 - ny * 0.3 - Math.abs(nx) * Math.abs(nx) * 0.18 + (po.lift ?? 0);
          if (du[i] === 0) lit += 0.25; // top edge catches the light
          if (dd[i] === 0) lit -= 0.18;
          if (po.grain) lit -= hash2(c, r) < po.grain ? 0.28 : 0;
          const q = lit * 3.2 + 0.2 + (BAYER[(r & 3) * 4 + (c & 3)] - 0.5) * 0.9;
          t = q < 1 ? 1 : q < 2 ? 2 : q < 3.05 ? 3 : 4;
          // seam: this pixel sits under a later part
          const pi = part[i];
          if (
            (c > 0 && mat[i - 1] && part[i - 1] > pi) ||
            (c < w - 1 && mat[i + 1] && part[i + 1] > pi) ||
            (r > 0 && mat[i - w] && part[i - w] > pi) ||
            (r < h - 1 && mat[i + w] && part[i + w] > pi)
          )
            t = Math.max(1, Math.min(t, 2) - 1);
        }
        let back = false;
        if (po.rim !== false && tone[i] < 0 && po.shade !== 'glow' && (c === 0 || !mat[i - 1]) && dd[i] > 0) back = true;
        if (flash) put(i, M.flash, back ? 4 : 2);
        else if (back) put(i, m, 5);
        else put(i, m, t);
      }
    // outline: empty pixels touching a filled one take that material's darkest tone
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) {
        const i = r * w + c;
        if (mat[i]) continue;
        let m = 0;
        if (c > 0 && mat[i - 1] && this.parts[part[i - 1]]?.outline !== false) m = mat[i - 1];
        else if (c < w - 1 && mat[i + 1] && this.parts[part[i + 1]]?.outline !== false) m = mat[i + 1];
        else if (r > 0 && mat[i - w] && this.parts[part[i - w]]?.outline !== false) m = mat[i - w];
        else if (r < h - 1 && mat[i + w] && this.parts[part[i + w]]?.outline !== false) m = mat[i + w];
        if (m) put(i, flash ? M.flash : m, 0);
      }
    return out;
  }
}
