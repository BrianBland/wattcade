// three.js for the code-built models, with a detail dial: the curved primitives take their segment counts through
// `seg`, so a model built inside `withDetail(0.35, ...)` is the same shape with a fraction of the triangles. The hero
// models on the test page build at full detail; a crowd (the full-wave scene) builds at game-zoom detail, where a
// Warrior covers ~50 px and 145k triangles would be wasted. Everything else is three itself.
import * as T from 'three';
import { RoundedBoxGeometry as RB } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
export * from 'three';

let DETAIL = 1;
/** a segment count at the current detail (never below `min`, so round things stay round) */
export const seg = (n: number, min = 3) => (DETAIL >= 1 ? n : Math.max(min, Math.round(n * DETAIL)));
export const detail = () => DETAIL;
/** build with `k` (0-1) of the usual segment counts */
export function withDetail<R>(k: number, build: () => R): R { const was = DETAIL; DETAIL = k; try { return build(); } finally { DETAIL = was; } }

export class SphereGeometry extends T.SphereGeometry {
  constructor(r?: number, w = 32, h = 16, ...rest: number[]) { super(r, seg(w, 6), seg(h, 4), ...rest); }
}
export class CylinderGeometry extends T.CylinderGeometry {
  constructor(rt?: number, rb?: number, h?: number, radial = 32, hs = 1, open?: boolean, ts?: number, tl?: number) { super(rt, rb, h, seg(radial, 6), hs, open, ts, tl); }
}
export class ConeGeometry extends T.ConeGeometry {
  constructor(r?: number, h?: number, radial = 32, hs = 1, open?: boolean, ts?: number, tl?: number) { super(r, h, seg(radial, 5), hs, open, ts, tl); }
}
export class TorusGeometry extends T.TorusGeometry {
  constructor(r?: number, tube?: number, radial = 12, tubular = 48, arc?: number) { super(r, tube, seg(radial, 4), seg(tubular, 6), arc); }
}
export class TubeGeometry extends T.TubeGeometry {
  constructor(path?: T.Curve<T.Vector3>, tubular = 64, radius?: number, radial = 8, closed?: boolean) { super(path, seg(tubular, 4), radius, seg(radial, 4), closed); }
}
export class LatheGeometry extends T.LatheGeometry {
  constructor(points?: T.Vector2[], segments = 12, ps?: number, pl?: number) { super(points, seg(segments, 6), ps, pl); }
}
export class CapsuleGeometry extends T.CapsuleGeometry {
  constructor(r?: number, h?: number, cap = 4, radial = 8, hs = 1) { super(r, h, seg(cap, 2), seg(radial, 5), hs); }
}
export class CircleGeometry extends T.CircleGeometry {
  constructor(r?: number, segments = 32, ts?: number, tl?: number) { super(r, seg(segments, 6), ts, tl); }
}
export class RingGeometry extends T.RingGeometry {
  constructor(ir?: number, or?: number, ts = 32, ps = 1, a?: number, b?: number) { super(ir, or, seg(ts, 6), ps, a, b); }
}
export class RoundedBoxGeometry extends RB {
  constructor(w?: number, h?: number, d?: number, segments = 2, radius?: number) { super(w, h, d, seg(segments, 1), radius); }
}
