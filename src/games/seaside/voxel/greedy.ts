// Greedy voxel mesher: merges coplanar faces of the same palette colour into rectangles.
// Exact with baked AO: faces merge only in directions along which their corner AO is constant — uniform faces merge in
// both directions, faces with a gradient across one axis merge into strips along the other — so the interpolated shading
// matches meshChunk exactly. Per-voxel brightness jitter is NOT
// baked here (it would stop every merge) — use voxelMaterial() to apply it in the fragment shader instead.
import { CHUNK, VoxelGrid } from './grid';
import { DEFAULT_AO, FACES, type MeshData, type MeshOpts } from './mesh';
import { RectBuf, writeOut, type Rects } from './rects';

/** One chunk as vertices. */
export const meshChunkGreedy = (grid: VoxelGrid, chunkKey: number, opts: MeshOpts): MeshData => writeOut([greedyRects(grid, [chunkKey], opts)]);

/** The rectangles of these chunks, in order. */
export function greedyRects(grid: VoxelGrid, chunkKeys: Iterable<number>, opts: MeshOpts): Rects {
  const out = new RectBuf();
  for (const k of chunkKeys) sweepChunk(grid, k, opts, out);
  return out.done(grid.size, grid.origin, opts.ao ?? DEFAULT_AO, !!opts.sunVis);
}

function sweepChunk(grid: VoxelGrid, chunkKey: number, opts: MeshOpts, out: RectBuf): void {
  const data = grid.chunks.get(chunkKey);
  if (!data) return;
  const [cx, cy, cz] = VoxelGrid.unkey(chunkKey);
  const base = [cx * CHUNK, cy * CHUNK, cz * CHUNK];
  // Limit all six sweeps to occupied bounds (props and shallow terrain often use very little of a chunk).
  const lo = [CHUNK, CHUNK, CHUNK], hi = [-1, -1, -1];
  for (let x = 0; x < CHUNK; x++) for (let y = 0; y < CHUNK; y++) for (let z = 0; z < CHUNK; z++) {
    if (!data[(x * CHUNK + y) * CHUNK + z]) continue;
    if (x < lo[0]) lo[0] = x; if (x > hi[0]) hi[0] = x;
    if (y < lo[1]) lo[1] = y; if (y > hi[1]) hi[1] = y;
    if (z < lo[2]) lo[2] = z; if (z > hi[2]) hi[2] = z;
  }
  if (hi[0] < 0) return;
  const s = grid.size, o = grid.origin;
  // mask[i + j*CHUNK]: 0 = no face; otherwise (v) | (occ0<<8) | (occ1<<10) | (occ2<<12) | (occ3<<14) | (canMergeU<<16) | (canMergeW<<17) | (sun<<18)
  const mask = new Int32Array(CHUNK * CHUNK);
  // Most neighbours are in this chunk. Only boundary AO/culling samples need a map lookup.
  const solid = (x: number, y: number, z: number) => {
    if (x >= 0 && x < CHUNK && y >= 0 && y < CHUNK && z >= 0 && z < CHUNK)
      return data[(x * CHUNK + y) * CHUNK + z] ? 1 : 0;
    return grid.get(base[0] + x, base[1] + y, base[2] + z) ? 1 : 0;
  };
  const c = [0, 0, 0], q = [0, 0, 0];
  for (let face = 0; face < FACES.length; face++) {
    const [a, sg] = FACES[face];
    const u = ((a + 1) % 3) as 0 | 1 | 2, w = ((a + 2) % 3) as 0 | 1 | 2;
    for (let d = lo[a]; d <= hi[a]; d++) {
      // build the mask for this slice
      let any = false;
      for (let j = lo[w]; j <= hi[w]; j++) for (let i = lo[u]; i <= hi[u]; i++) {
        c[a] = d; c[u] = i; c[w] = j;
        const raw = data[(c[0] * CHUNK + c[1]) * CHUNK + c[2]];
        mask[i + j * CHUNK] = 0;
        if (!raw || (opts.include && !opts.include(raw))) continue;
        const v = opts.remap ? opts.remap[raw] : raw;
        const gx = base[0] + c[0], gy = base[1] + c[1], gz = base[2] + c[2];
        q[0] = c[0]; q[1] = c[1]; q[2] = c[2]; q[a] += sg;
        if (solid(q[0], q[1], q[2])) continue;
        const p0 = q[0], p1 = q[1], p2 = q[2];
        let key = v;
        const occs = [0, 0, 0, 0];
        if (!opts.flatAO) for (let k = 0; k < 4; k++) {
          const du = k === 1 || k === 2 ? 1 : -1, dw = k >= 2 ? 1 : -1;
          q[0] = p0; q[1] = p1; q[2] = p2; q[u] += du; const s1 = solid(q[0], q[1], q[2]);
          q[u] -= du; q[w] += dw; const s2 = solid(q[0], q[1], q[2]);
          q[u] += du; const sc = solid(q[0], q[1], q[2]);
          const occ = s1 && s2 ? 3 : s1 + s2 + sc;
          key |= occ << (8 + k * 2); occs[k] = occ;
        }
        // corners: 0 (u0,w0) 1 (u1,w0) 2 (u1,w1) 3 (u0,w1)
        const alongU = occs[0] === occs[1] && occs[3] === occs[2], alongW = occs[0] === occs[3] && occs[1] === occs[2];
        let sq = 3;
        if (opts.sunVis) {
          const fc = [gx + 0.5, gy + 0.5, gz + 0.5]; fc[a] = (sg > 0 ? (a === 0 ? gx : a === 1 ? gy : gz) + 1 : a === 0 ? gx : a === 1 ? gy : gz);
          sq = Math.round(opts.sunVis(o[0] + fc[0] * s, o[1] + fc[1] * s, o[2] + fc[2] * s) * 3);
        }
        mask[i + j * CHUNK] = key | ((alongU ? 1 : 0) << 16) | ((alongW ? 1 : 0) << 17) | (sq << 18);
        any = true;
      }
      if (!any) continue;
      // greedy rectangles; bits 16 / 17 of the key say whether it may grow along u / w (uneven AO limits it to strips)
      for (let j = lo[w]; j <= hi[w]; j++) for (let i = lo[u]; i <= hi[u]; ) {
        const key = mask[i + j * CHUNK];
        if (!key) { i++; continue; }
        let W = 1, H = 1;
        if (key & (1 << 16)) while (i + W <= hi[u] && mask[i + W + j * CHUNK] === key) W++;
        if (key & (1 << 17)) {
          grow: while (j + H <= hi[w]) {
            for (let k = 0; k < W; k++) if (mask[i + k + (j + H) * CHUNK] !== key) break grow;
            H++;
          }
        }
        for (let h = 0; h < H; h++) for (let k = 0; k < W; k++) mask[i + k + (j + h) * CHUNK] = 0;
        out.push(face, opts.palette, key & 255, (key >> 8) & 255, (key >> 18) & 3, base[a] + d + (sg > 0 ? 1 : 0), base[u] + i, base[w] + j, W, H);
        i += W;
      }
    }
  }
}
