import type { G } from './prims';

/** One run of same-coloured cells: grid units (x, y, w, h), where one cell is half a rider unit. */
export type Cells = ReadonlyArray<readonly [x: number, y: number, w: number, h: number, c: string]>;

/**
 * A 0.5-unit pixel grid with a one-cell auto ink outline, for art drawn in the rider's two-sample pixel idiom (flat
 * tones, no curves or alpha). Build once per animation frame, `bake()` into runs, cache them, and `fillCells` every
 * frame: no per-frame allocation.
 */
export class Px {
  private m = new Map<number, string>();
  private fx = new Map<number, string>();
  private key = (x: number, y: number) => ((x + 2048) << 12) | (y + 2048);
  set(x: number, y: number, c: string | null | undefined) { if (c) this.m.set(this.key(x, y), c); }
  has(x: number, y: number) { return this.m.has(this.key(x, y)); }
  /** Unoutlined overlay cells (dust, rays, sparkles): they replace whatever is under them. */
  spark(x: number, y: number, c: string) { this.fx.set(this.key(x, y), c); }
  rect(x: number, y: number, w: number, h: number, c: string) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  /** Cells whose centres fall in the ellipse; `c` may pick a colour from the normalised offset. */
  ell(cx: number, cy: number, rx: number, ry: number, c: string | ((dx: number, dy: number, x: number, y: number) => string | null)) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) this.set(x, y, typeof c === 'string' ? c : c(dx, dy, x, y));
    }
  }
  tri(a: [number, number], b: [number, number], d: [number, number], c: string) {
    const x0 = Math.floor(Math.min(a[0], b[0], d[0])), x1 = Math.ceil(Math.max(a[0], b[0], d[0]));
    const y0 = Math.floor(Math.min(a[1], b[1], d[1])), y1 = Math.ceil(Math.max(a[1], b[1], d[1]));
    const s = (p: [number, number], q: [number, number], x: number, y: number) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, e1 = s(a, b, px, py), e2 = s(b, d, px, py), e3 = s(d, a, px, py);
      if ((e1 >= 0 && e2 >= 0 && e3 >= 0) || (e1 <= 0 && e2 <= 0 && e3 <= 0)) this.set(x, y, c);
    }
  }
  /** A tapered bar from a (width wa) to b (width wb), in cells; `c` may pick a colour from (along 0..1, side -1..1). */
  bar(a: [number, number], b: [number, number], wa: number, wb: number, c: string | ((u: number, side: number) => string)) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1, w = Math.max(wa, wb) / 2 + 1;
    for (let y = Math.floor(Math.min(a[1], b[1]) - w); y <= Math.ceil(Math.max(a[1], b[1]) + w); y++)
      for (let x = Math.floor(Math.min(a[0], b[0]) - w); x <= Math.ceil(Math.max(a[0], b[0]) + w); x++) {
        const px = x + 0.5 - a[0], py = y + 0.5 - a[1], u = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
        const ex = px - u * dx, ey = py - u * dy, half = (wa + (wb - wa) * u) / 2;
        if (ex * ex + ey * ey <= half * half) this.set(x, y, typeof c === 'string' ? c : c(u, (ex * -dy + ey * dx) / Math.sqrt(L2) / Math.max(half, 0.01)));
      }
  }
  /** Ink every empty cell that touches a filled one (4-neighbour), so the silhouette holds on any floor. */
  outline(ink: string) {
    const add: number[] = [];
    for (const k of this.m.keys()) {
      const x = (k >> 12) - 2048, y = (k & 4095) - 2048;
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!this.has(x + i, y + j)) add.push(this.key(x + i, y + j));
    }
    for (const k of add) this.m.set(k, ink);
  }
  /** Final cells (overlay on top) merged into horizontal same-colour runs. */
  bake(): Cells {
    const all = new Map(this.m); for (const [k, c] of this.fx) all.set(k, c);
    const rows = [...all].map(([k, c]) => [(k >> 12) - 2048, (k & 4095) - 2048, c] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const out: Array<[number, number, number, number, string]> = [];
    for (const [x, y, c] of rows) {
      const last = out[out.length - 1];
      if (last && last[1] === y && last[4] === c && last[0] + last[2] === x) last[2]++; else out.push([x, y, 1, 1, c]);
    }
    return out;
  }
}

/** Fill baked cells (half-unit grid) into the current rider-space transform. */
export function fillCells(g: G, cells: Cells) {
  for (const [x, y, w, h, c] of cells) { g.fillStyle = c; g.fillRect(x / 2, y / 2, w / 2, h / 2); }
}
