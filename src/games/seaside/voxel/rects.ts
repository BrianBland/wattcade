// A greedy mesh before its vertices are written out: 10 bytes per rectangle instead of the 184 its four vertices take.
// Streamed tiles are held like this; `writeOut` makes the vertices when tiles are merged for the screen.
import type { MeshData } from './mesh';

/** What each rectangle is made of (see RectBuf.push), and what turns it into metres and light. */
export interface Rects {
  data: Int16Array;
  size: number; origin: readonly [number, number, number];
  /** Linear RGB of the colours used, 3 per colour. */ colors: Float32Array;
  ao: readonly number[];
  /** Carries baked sun visibility. */ sun: boolean;
}
const STRIDE = 5;

/** Collects rectangles. Voxel coordinates fit 16 bits: a grid spans ±512 chunks of 32. */
export class RectBuf {
  private a = new Int16Array(STRIDE * 256); private n = 0;
  private slots = new Int16Array(256).fill(-1); private colors: number[] = [];

  /** `face`: index into FACES. `color`: palette index. `occ`: occluders at the four corners, 2 bits each. `sun`: 0..3 thirds.
   *  The rectangle lies in the plane `d` of the face's axis, from (u, w), W × H voxels (1..32). */
  push(face: number, palette: Float32Array, color: number, occ: number, sun: number, d: number, u: number, w: number, W: number, H: number) {
    if (this.n + STRIDE > this.a.length) { const b = new Int16Array(this.a.length * 2); b.set(this.a); this.a = b; }
    let slot = this.slots[color];
    if (slot < 0) { slot = this.slots[color] = this.colors.length / 3; this.colors.push(palette[color * 3], palette[color * 3 + 1], palette[color * 3 + 2]); }
    const a = this.a;
    a[this.n++] = face | (sun << 3) | ((W - 1) << 5) | ((H - 1) << 10);
    a[this.n++] = slot | (occ << 8);
    a[this.n++] = d; a[this.n++] = u; a[this.n++] = w;
  }

  done(size: number, origin: Rects['origin'], ao: Rects['ao'], sun: boolean): Rects {
    return { data: this.a.slice(0, this.n), size, origin, colors: Float32Array.from(this.colors), ao, sun };
  }
}

const rectCount = (r: Rects) => r.data.length / STRIDE;
const NONE = { positions: new Float32Array(0), normals: new Float32Array(0), colors: new Float32Array(0), indices: new Uint32Array(0) };

/** A mesh whose vertices are still to be written out. */
export const rectMesh = (rects: Rects): MeshData => ({ ...NONE, faces: rectCount(rects), rects });

// The two triangles of a rectangle: [+ face, + face with the other diagonal, − face, − face with the other diagonal]
const TRIS = [[0, 1, 2, 0, 2, 3], [1, 2, 3, 1, 3, 0], [0, 2, 1, 0, 3, 2], [1, 3, 2, 1, 0, 3]];

/** The vertices of all `parts` as one mesh. `small` stores normals (always −1, 0 or 1) as normalized bytes, four per
 *  vertex, and 16-bit indices where they fit: the same picture for 11 bytes a vertex less. */
export function writeOut(parts: readonly Rects[], small = false): MeshData {
  const faces = parts.reduce((n, p) => n + rectCount(p), 0), nV = faces * 4;
  const positions = new Float32Array(nV * 3), colors = new Float32Array(nV * 3);
  const N = small ? 4 : 3, one = small ? 127 : 1, normals = small ? new Int8Array(nV * 4) : new Float32Array(nV * 3);
  const sunVis = parts.every((p) => p.sun) ? new Float32Array(nV) : undefined;
  const indices = small && nV <= 65535 ? new Uint16Array(faces * 6) : new Uint32Array(faces * 6); // 65535 itself would restart the strip
  let v = 0, p = 0, i = 0;
  for (const { data, size: s, origin: o, colors: pal, ao } of parts) for (let r = 0; r < data.length; r += STRIDE) {
    const head = data[r], look = data[r + 1], neg = head & 1, a = (head & 7) >> 1, u = a === 2 ? 0 : a + 1, w = a === 0 ? 2 : a - 1;
    // corners: (u0, w0) (u1, w0) (u1, w1) (u0, w1)
    const at = o[a] + data[r + 2] * s, u0 = data[r + 3], w0 = data[r + 4], n = neg ? -one : one;
    const uLo = o[u] + u0 * s, uHi = o[u] + (u0 + ((head >> 5) & 31) + 1) * s, wLo = o[w] + w0 * s, wHi = o[w] + (w0 + ((head >> 10) & 31) + 1) * s;
    positions[p + a] = at; positions[p + u] = uLo; positions[p + w] = wLo; positions[p + 3 + a] = at; positions[p + 3 + u] = uHi; positions[p + 3 + w] = wLo;
    positions[p + 6 + a] = at; positions[p + 6 + u] = uHi; positions[p + 6 + w] = wHi; positions[p + 9 + a] = at; positions[p + 9 + u] = uLo; positions[p + 9 + w] = wHi;
    const at0 = v * N + a; normals[at0] = n; normals[at0 + N] = n; normals[at0 + 2 * N] = n; normals[at0 + 3 * N] = n;
    const c = (look & 255) * 3, R = pal[c], G = pal[c + 1], B = pal[c + 2], c0 = (look >> 8) & 3, c1 = (look >> 10) & 3, c2 = (look >> 12) & 3, c3 = (look >> 14) & 3;
    const l0 = ao[3 - c0], l1 = ao[3 - c1], l2 = ao[3 - c2], l3 = ao[3 - c3];
    colors[p] = R * l0; colors[p + 1] = G * l0; colors[p + 2] = B * l0; colors[p + 3] = R * l1; colors[p + 4] = G * l1; colors[p + 5] = B * l1;
    colors[p + 6] = R * l2; colors[p + 7] = G * l2; colors[p + 8] = B * l2; colors[p + 9] = R * l3; colors[p + 10] = G * l3; colors[p + 11] = B * l3;
    if (sunVis) { const sun = ((head >> 3) & 3) / 3; sunVis[v] = sun; sunVis[v + 1] = sun; sunVis[v + 2] = sun; sunVis[v + 3] = sun; }
    const t = TRIS[neg * 2 + (c0 + c2 > c1 + c3 ? 1 : 0)]; // split along the brighter pair
    indices[i] = v + t[0]; indices[i + 1] = v + t[1]; indices[i + 2] = v + t[2]; indices[i + 3] = v + t[3]; indices[i + 4] = v + t[4]; indices[i + 5] = v + t[5];
    v += 4; p += 12; i += 6;
  }
  return { positions, normals, colors, indices, faces, ...(sunVis ? { sunVis } : {}) };
}
