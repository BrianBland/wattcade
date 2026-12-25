// Route streaming, pure (no three.js): which tiles the camera needs now, which it will need soon, and which to forget.
//   - terrain: a quadtree of square tiles; every leaf is `res` voxels across, so voxel size doubles per ring. Detail
//     follows max(route distance, camera distance / routeAlpha) — anchored to the route, so terrain beside the path
//     does not re-quantize as the rider passes — with hysteresis on merges.
//   - road: corridor segments by route distance, fine voxels near the camera, coarse beyond `near`.
//   - props: scatter segments within `propRange`.
// Positions ahead on the route (speed × lookahead seconds, plus fixed distances) are queued at lower priority, and
// tiles nobody has wanted for `keepS` seconds are evicted (so tiles behind the rider go once they fall out of range).
import { lodOf, type Region, type WorldDef } from './def';
import type { TileJob } from './tileBuild';

export interface Vec3 { x: number; y: number; z: number }
export interface Leaf { key: string; job: TileJob; d: number }
type Tile = Omit<Leaf, 'd'>;
// Made once, when first met: nothing in them depends on the camera.
/** A square of land, how far it lies from the route, and its quarters once it has split. */
interface Square extends Tile { job: Extract<TileJob, { kind: 'tile' }>; routeD: number; quarters?: Square[] }
/** A stretch of the route: its box (m) and its tile seen from near and from far. */
interface Stretch { box: Region; near: Tile; far: Tile }
interface Entry<D> { key: string; job: TileJob; data?: D; building: boolean; seen: number }

// prefetch this far ahead (seconds of travel, and fixed metres), forget tiles unwanted for KEEP_S, cap the cache, prop segments (m)
const LOOKAHEAD_S = [1.5, 3, 6], LOOKAHEAD_M = [40, 120], KEEP_S = 8, MAX_TILES = 1600, PROP_SEG = 64, PROP_RANGE = 260;
const PREFETCH = 1e6;
// the first land's big tiles: none under this many times the smallest, detail this share as far out; picked anew after this
// far (m), and a camera cut from this far on (m)
const BIG_TILE = 4, BIG_DETAIL = 0.5, BIG_STEP = 20, CUT = 100;
// LodDef.firstPath: beside the path is within this far of it (m), and gets tiles of at most this many times the smallest;
// measured from this far ahead of the rider (m), who rides on up to BIG_STEP before it is picked anew
const PATH = 4, PATH_TILE = 2, PATH_AHEAD = 12;

export class TileStreamer<D> {
  readonly tiles = new Map<string, Entry<D>>();
  /** The display set for the latest update. */ wanted: Leaf[] = [];
  stats = { evicted: 0 };
  /** Everything the latest camera should see, built or not: the display set, unless that is still the first land. */
  private full: Leaf[] = [];
  /** The first land (see refine): the whole view in big tiles, and where they were picked. */
  private big: Leaf[] = []; private bigAt: Vec3 = { x: Infinity, y: 0, z: 0 };
  private refined = false;
  private queue = new Map<string, number>();
  private split = new Set<Square>();
  private readonly roots: Square[];
  private readonly road: Stretch[] = [];
  private readonly props: Stretch[] = [];
  private time = 0;
  private readonly lod;

  /** `first`: nothing is on screen yet. Until the full set has been built once, the display set is the best land there is:
   *  big tiles (asked for before all others), then whatever `refine` has put in their place. */
  constructor(readonly world: WorldDef, public first = false) {
    this.lod = lodOf(world);
    const b = world.bounds, c = world.corridor, corners: Array<[number, number]> = [];
    let R = this.lod.minTile; while (R < 2048) R *= 2;
    // roots aligned to multiples of R, so every tile's origin is a multiple of its voxel size (keeps shader noise on-grid)
    for (let x = Math.floor(b.x0 / R) * R; x < b.x1; x += R) for (let z = Math.floor(b.z0 / R) * R; z < b.z1; z += R) corners.push([x, z]);
    this.roots = this.squares(corners, R);
    if (c) {
      const len = c.seg ?? 32, tile = (i: number, voxel: number): Tile => ({ key: `road:${i}:${voxel}`, job: { kind: 'road', s0: i * len, len, voxel } });
      this.road = this.stretches(len, c.half, (i) => ({ near: tile(i, c.voxel ?? 0.125), far: tile(i, c.farVoxel ?? 0.5) }));
    }
    if (world.scatter?.length) this.props = this.stretches(PROP_SEG, 60, (i) => {
      const tile: Tile = { key: `props:${i}`, job: { kind: 'props', s0: i * PROP_SEG, len: PROP_SEG } };
      return { near: tile, far: tile };
    });
  }

  /** The squares of side S with these corners, less those outside the world. */
  private squares(corners: Array<[number, number]>, S: number): Square[] {
    const { bounds: b, route } = this.world;
    return corners.filter(([x0, z0]) => !(x0 >= b.x1 || z0 >= b.z1 || x0 + S <= b.x0 || z0 + S <= b.z0))
      .map(([x0, z0]) => ({ key: `${x0},${z0},${S}`, job: { kind: 'tile', x0, z0, S }, routeD: route.distToRect(x0, z0, S) }));
  }

  /** The route cut into pieces `seg` long, with boxes `pad` wider than the line. */
  private stretches(seg: number, pad: number, tiles: (i: number) => Omit<Stretch, 'box'>): Stretch[] {
    const { route } = this.world, out: Stretch[] = [];
    for (let i = 0; i * seg < route.length; i++) {
      const r = route.bbox(i * seg, (i + 1) * seg);
      out.push({ box: { x0: r.x0 - pad, x1: r.x1 + pad, z0: r.z0 - pad, z1: r.z1 + pad }, ...tiles(i) });
    }
    return out;
  }

  /** Pick the display set for a camera, queue what's missing, prefetch ahead on the route, evict stale tiles. */
  update(cam: Vec3, time: number, at?: { routeS: number; speed: number }): void {
    this.time = time;
    // Recompute queued priorities for this frame: old display jobs must not outrank the new camera.
    for (const k of this.queue.keys()) this.queue.set(k, Infinity);
    const sel = this.full = this.select(cam, true);
    if (!this.first) this.wanted = sel;
    else {
      const moved = Math.hypot(cam.x - this.bigAt.x, cam.z - this.bigAt.z);
      if (moved > CUT) this.refined = false; // another place: its first land, and what is on screen stays until that is there
      // (a first land that has been built is shown, not picked again)
      if (moved > CUT || (moved > BIG_STEP && (this.refined || !this.ready()))) { this.bigAt = { ...cam }; this.big = this.select(cam, false, at ? this.world.route.at(Math.min(this.world.route.length, at.routeS + PATH_AHEAD)) : cam); }
      if (!this.refined) this.wanted = this.big;
      for (const l of this.big) this.want(l, l.d - PREFETCH);
    }
    for (const l of sel) this.want(l, l.d);
    const ahead: Vec3[] = [];
    if (at) {
      const r = this.world.route, eye = this.world.eye;
      const ds = [...LOOKAHEAD_S.map((t) => at.speed * t), ...LOOKAHEAD_M].filter((d) => d > 1);
      for (const d of ds) { const p = r.at(Math.min(r.length, at.routeS + d)); ahead.push({ x: p.x, y: p.y + eye, z: p.z }); }
    }
    for (const p of ahead) for (const l of this.select(p, false)) this.want(l, PREFETCH + l.d);
    for (const [k, priority] of this.queue) if (priority === Infinity) this.queue.delete(k);
    this.evict();
  }

  /**
   * The first land is on screen: put what has been built since in its place. Each square changes in one go, and only to a
   * set of tiles that covers it exactly and is all there, so there is never a hole, never two tiles on one spot, and never
   * a bigger tile again for want of a smaller one. The first land is over once the full set is built.
   */
  refine(): void {
    if (this.full.every(this.built)) { this.settle(); return; }
    const byKey = (ls: Leaf[]) => new Map(ls.map((l) => [l.key, l])), out: Leaf[] = [];
    const shown = byKey(this.wanted), full = byKey(this.full), big = byKey(this.big);
    const within = (q: Square, set: Map<string, Leaf>): Leaf[] => { const l = set.get(q.key); return l ? [l] : (q.quarters ?? []).flatMap((c) => within(c, set)); };
    const visit = (q: Square) => { // down to the larger of the tile shown and the tile wanted here
      if (!shown.has(q.key) && !full.has(q.key)) { q.quarters!.forEach(visit); return; }
      const next = [within(q, full), shown.has(q.key) ? within(q, big) : []].find((ls) => ls.length && ls.every(this.built));
      out.push(...(next ?? within(q, shown)));
    };
    this.roots.forEach(visit);
    for (const s of [...this.road, ...this.props]) {
      const l = full.get(s.near.key) ?? full.get(s.far.key);
      const next = l && [l, shown.get(s.near.key), shown.get(s.far.key), big.get(s.far.key)].find((x) => x && this.built(x));
      if (next) out.push(next);
    }
    this.wanted = out; this.refined = true;
  }

  /** The full set and nothing less from here on. */
  settle(): void { this.first = false; this.wanted = this.full; this.big = []; }

  private built = (l: Leaf): boolean => this.tiles.get(l.key)?.data !== undefined;

  /** True when every tile of the display set has data. */
  ready(): boolean { return this.wanted.every(this.built); }

  /** Highest-priority queued job (marked as building), or null. */
  next(): { key: string; job: TileJob } | null {
    let best: string | null = null, bp = Infinity;
    for (const [k, p] of this.queue) if (p < bp) { bp = p; best = k; }
    if (best === null) return null;
    this.queue.delete(best);
    const e = this.tiles.get(best)!;
    e.building = true;
    return { key: best, job: e.job };
  }

  /** Is there a queued job at display (not prefetch) priority? */
  urgent(): boolean { for (const p of this.queue.values()) if (p < PREFETCH) return true; return false; }
  pending(): number { return this.queue.size; }

  /** A job finished. Returns false if the tile was evicted meanwhile (the data is dropped). */
  done(key: string, data: D): boolean {
    const e = this.tiles.get(key);
    if (!e) return false;
    e.data = data; e.building = false;
    return true;
  }

  get(key: string): D | undefined { return this.tiles.get(key)?.data; }

  private want(l: Leaf, prio: number) {
    let e = this.tiles.get(l.key);
    if (!e) { e = { key: l.key, job: l.job, building: false, seen: this.time }; this.tiles.set(l.key, e); }
    e.seen = this.time;
    if (e.data !== undefined || e.building) return;
    if (prio < (this.queue.get(l.key) ?? Infinity)) this.queue.set(l.key, prio);
  }

  private evict() {
    const shown = new Set(this.wanted.map((l) => l.key));
    const stale = (e: Entry<D>) => !shown.has(e.key) && !e.building && this.time - e.seen > KEEP_S;
    for (const [k, e] of this.tiles) if (stale(e)) { this.tiles.delete(k); this.queue.delete(k); this.stats.evicted++; }
    if (this.tiles.size > MAX_TILES) {
      const old = [...this.tiles.values()].filter((e) => !shown.has(e.key) && !e.building).sort((a, b) => a.seen - b.seen);
      for (const e of old.slice(0, this.tiles.size - MAX_TILES)) { this.tiles.delete(e.key); this.queue.delete(e.key); this.stats.evicted++; }
    }
  }

  /** Leaves for a camera position (display = true updates the hysteresis state). `big`: the same view in the
   *  first land's tiles, with the path fine enough around there (LodDef.firstPath). */
  select(cam: Vec3, display: boolean, big?: { x: number; z: number }): Leaf[] {
    const L = this.lod, c = this.world.corridor, out: Leaf[] = [], nextSplit = new Set<Square>();
    const add = (t: Tile, d: number) => out.push({ key: t.key, job: t.job, d });
    const boxD = (b: Region, p: { x: number; z: number } = cam) => Math.hypot(Math.max(0, b.x0 - p.x, p.x - b.x1), Math.max(0, b.z0 - p.z, p.z - b.z1));
    const visit = (q: Square) => {
      const { x0, z0, S } = q.job;
      const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + S)), dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + S));
      const dc = Math.hypot(dx, dz, Math.max(0, Math.abs(cam.y) - 30) * 0.5);
      const d = Math.max(Math.min(q.routeD, dc), dc / L.routeAlpha);
      const path = big && q.routeD < PATH && boxD({ x0, x1: x0 + S, z0, z1: z0 + S }, big) < L.firstPath;
      const thr = L.splitK * S * (display && this.split.has(q) ? L.hysteresis : 1) * (big ? BIG_DETAIL : 1);
      if (path ? S > L.minTile * PATH_TILE : S > L.minTile * (big ? BIG_TILE : 1) && d < thr) {
        if (display) nextSplit.add(q);
        const h = S / 2;
        q.quarters ??= this.squares([[x0, z0], [x0 + h, z0], [x0, z0 + h], [x0 + h, z0 + h]], h);
        q.quarters.forEach(visit);
      } else add(q, d);
    };
    this.roots.forEach(visit);
    for (const s of this.road) { const d = boxD(s.box); if (d < (c?.range ?? 1500)) add((big ? boxD(s.box, big) < L.firstPath : d < (c?.near ?? 200)) ? s.near : s.far, d); }
    if (!big) for (const s of this.props) { const d = boxD(s.box); if (d < PROP_RANGE) add(s.near, d); }
    if (display) this.split = nextSplit;
    return out;
  }
}
