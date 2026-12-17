import * as THREE from 'three';
import { sampleAt, type Track } from '../sim/track';

export const LW = 3.2;   // lane width (m)
export const EXAG = 3;   // visual height exaggeration

export interface Frame { p: THREE.Vector3; r: THREE.Vector3; u: THREE.Vector3; f: THREE.Vector3; tunnel: number; roll: number }
export const newFrame = (): Frame => ({ p: new THREE.Vector3(), r: new THREE.Vector3(), u: new THREE.Vector3(), f: new THREE.Vector3(), tunnel: 0, roll: 0 });

/**
 * The track centreline in world space with a rolled frame per sample (right/up tilt with the bank).
 * Sample i ↔ program time i / hz; lookups by distance interpolate between samples.
 */
export class Path {
  readonly n: number;
  readonly pos: Float32Array; readonly right: Float32Array; readonly up: Float32Array; readonly fwd: Float32Array;
  readonly halfWidth: number; readonly inner: number;
  constructor(readonly track: Track) {
    const t = track, n = t.dist.length;
    this.n = n;
    this.pos = new Float32Array(n * 3); this.right = new Float32Array(n * 3); this.up = new Float32Array(n * 3); this.fwd = new Float32Array(n * 3);
    let x = 0, z = 0;
    for (let i = 0; i < n; i++) {
      const h = t.curve[i], ds = i ? t.dist[i] - t.dist[i - 1] : 0, rl = t.roll[i] ?? 0;
      x += Math.sin(h) * ds; z -= Math.cos(h) * ds;
      const R = [Math.cos(h), 0, Math.sin(h)], c = Math.cos(rl), s = Math.sin(rl);
      this.pos.set([x, t.height[i] * EXAG, z], i * 3);
      // roll about the forward axis: right' = R cos − U sin, up' = R sin + U cos (U = world up)
      this.right.set([R[0] * c, -s, R[2] * c], i * 3);
      this.up.set([R[0] * s, c, R[2] * s], i * 3);
      this.fwd.set([Math.sin(h), 0, -Math.cos(h)], i * 3);
    }
    this.inner = (t.lanes * LW) / 2;
    this.halfWidth = this.inner + 1.2;
  }
  get length() { return this.track.dist[this.n - 1]; }
  distAt(p: number) { const t = this.track; return sampleAt(t.dist, t.hz, p) + (p > t.durationS ? (p - t.durationS) * t.speed[t.speed.length - 1] : 0); }
  index(d: number): [number, number, number] {
    const dist = this.track.dist; let lo = 0, hi = this.n - 1;
    if (d <= 0) return [0, 0, 0];
    if (d >= dist[hi]) return [hi, hi, 0];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (dist[m] <= d) lo = m; else hi = m; }
    return [lo, hi, (d - dist[lo]) / (dist[hi] - dist[lo] || 1)];
  }
  at(d: number, o: Frame): Frame {
    const [lo, , f] = this.index(d);
    this.frameAt(lo + f, o);
    const end = this.track.dist[this.n - 1];
    if (d > end) o.p.addScaledVector(o.f, d - end);
    return o;
  }
  /**
   * The frame at a fractional sample index. Position, heading and roll are cubic (Catmull-Rom) between samples and the
   * frame is rebuilt from heading + roll, so a launch's 360° roll (~21° per sample) turns smoothly instead of in facets.
   */
  frameAt(fi: number, o: Frame): Frame {
    const t = this.track, last = this.n - 1, i = Math.max(0, Math.min(last, Math.floor(fi))), f = Math.max(0, Math.min(1, fi - i));
    const i0 = Math.max(0, i - 1), i2 = Math.min(last, i + 1), i3 = Math.min(last, i + 2);
    const cr = (a: number, b: number, c: number, d: number) => b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    const P = this.pos;
    o.p.set(cr(P[i0 * 3], P[i * 3], P[i2 * 3], P[i3 * 3]), cr(P[i0 * 3 + 1], P[i * 3 + 1], P[i2 * 3 + 1], P[i3 * 3 + 1]), cr(P[i0 * 3 + 2], P[i * 3 + 2], P[i2 * 3 + 2], P[i3 * 3 + 2]));
    const h = cr(t.curve[i0], t.curve[i], t.curve[i2], t.curve[i3]), rl = cr(t.roll[i0], t.roll[i], t.roll[i2], t.roll[i3]);
    const ch = Math.cos(h), sh = Math.sin(h), c = Math.cos(rl), s = Math.sin(rl);
    o.r.set(ch * c, -s, sh * c); o.u.set(ch * s, c, sh * s); o.f.set(sh, 0, -ch);
    o.tunnel = t.tunnel[i] + (t.tunnel[i2] - t.tunnel[i]) * f;
    o.roll = rl;
    return o;
  }
  /**
   * Fractional sample indices for mesh rows from `first` to `last`: one per sample, plus extra rows wherever the heading
   * or roll turns more than `maxStep` (rad) between samples, so ribbons stay round through rolls and tight turns.
   */
  rows(first: number, last: number, maxStep = 0.05): number[] {
    const t = this.track, out: number[] = [];
    for (let i = first; i < last; i++) {
      const k = Math.max(1, Math.ceil(Math.max(Math.abs(t.roll[i + 1] - t.roll[i]), Math.abs(t.curve[i + 1] - t.curve[i])) / maxStep));
      for (let j = 0; j < k; j++) out.push(i + j / k);
    }
    out.push(last);
    return out;
  }
  /** Linear lookup of a per-sample array at a fractional index. */
  sample(a: ArrayLike<number>, fi: number) {
    const i = Math.max(0, Math.min(this.n - 1, Math.floor(fi))), j = Math.min(this.n - 1, i + 1), f = fi - i;
    return a[i] + (a[j] - a[i]) * f;
  }
  /** World point at distance d, lane offset x (lanes), height h above the surface. */
  point(d: number, lanes: number, h: number, o: Frame, out: THREE.Vector3) {
    this.at(d, o);
    return out.copy(o.p).addScaledVector(o.r, lanes * LW).addScaledVector(o.u, h);
  }
}
