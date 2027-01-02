// RIPCORD world painter (owner: the Paint workstream): parallax plates, level tiles, props, lighting and
// atmosphere. The level and its light draw into the low-resolution pixel stage (stage.ts): Run calls back(),
// then front(), with the stage context at identity and a toScreen from the stage's view
// (stage.ts viewOf). The sky, the dead god and the far and mid plates draw at full resolution under the stage
// (hires.ts): the stage's present() calls under() before it blits the (transparent-skied) stage.
import type { State } from '../../sim/game';
import type { Work } from '../../../kit/sliced';
import type { LevelChunk, RunFrame, Stage } from '../run/types';
import { loadArt } from './art';
import { Backdrop, type PlateHook } from './back';
import { drawFaces, drawHi, drawNear, hiOf, horizonOf, loadHi, openFace, prefetchAll, releaseHi, warmFace, type Face, type Horizon } from './hires';
import { Atmosphere, GRADE_K } from './front';
import { PlayBand } from './band';
import { clearFades } from './light';
import { ctx2d, makeCanvas, release } from './kit';
import { LOOKS } from './palette';
import { sceneOf, type Scene } from './scenery';
import { bakeSteps, drawAnims, type ChunkArt } from './solids';
import { playH, pullAt, viewFrom, type View } from './stage';
import { clearTiles } from './tiles';

export { createPixelStage, type PixelStage } from './stage';

type G = CanvasRenderingContext2D;

export interface Painter {
  /** Load/decode assets; resolves when the painter can draw its full look (the renderer's ready()). */
  ready(): Promise<void>;
  /** Load what the first frame of this snapshot shows (its district's full-resolution plates). */
  prepare?(s: State): Promise<void>;
  /** Makes what a ride opening on `frame` takes from the painter's caches, a piece per `yield` (nothing else changes).
   *  `dev`: device px per art px. */
  ahead(frame: RunFrame, s: State, toScreen: (x: number, y: number) => [number, number], dev: number): Work;
  /** The full-resolution backdrop of the last back() (sky, god, far and mid plates, haze), into a
   *  context whose transform maps 1 unit to 1 stage art px (PixelStage.present's `under`). */
  under?(g: G): void;
  /** The painted walls under the floors and roofs in view: over `under`, under the stage (open where they are), in the
   *  world's own transform (they zoom with it). Same units. */
  walls?(g: G): void;
  resize(stage: Stage): void;
  /** Everything behind the actors (sky, plates, level solids, back props). */
  back(g: G, frame: RunFrame, s: State, toScreen: (x: number, y: number) => [number, number], plate?: PlateHook): void;
  /** Everything over the level (foreground props, fog, lighting, colour grade); the actors draw after it. */
  front(g: G, frame: RunFrame, s: State, toScreen: (x: number, y: number) => [number, number]): void;
  /** Debug counters: chunk bakes, the slowest bake and cached chunks. */
  stats?(): { bakes: number; bakeMaxMs: number; bakeMeanMs: number; chunks: number; stepMaxMs?: number };
  dispose(): void;
}

type PainterOptions = { motion?: number };

/** Evidence probe (off unless a capture script sets `globalThis.__ripcordProbe = []`): each painted frame appends
 *  [painter clock, shakeX, shakeY, zoom] and `__ripcordStage` holds the unshaken pixel stage, so frame
 *  diffs can be told apart from the present-time camera shake. */
function probe(g: G, frame: RunFrame, clock: number) {
  const w = globalThis as { __ripcordProbe?: number[][]; __ripcordStage?: unknown };
  if (!w.__ripcordProbe) return;
  const c = frame.camera;
  w.__ripcordProbe.push([clock, c.shakeX, c.shakeY, c.zoom]);
  w.__ripcordStage = g.canvas;
  (w as Record<string, unknown>).__ripcordFrame = frame; // the RunFrame itself (level solids, foes) for diagnosis
}

/** Contrast probe (same opt-in): copies of the stage after back() (`__ripcordBack`) and before front()
 *  (`__ripcordActors`), and the hero's body box in stage px (`__ripcordHeroBox` = [x0, y0, x1, y1], sword excluded),
 *  so a capture can mask the hero (actors minus back) and measure him against what the painter put behind him. */
function snap(g: G, name: '__ripcordBack' | '__ripcordActors', frame?: RunFrame, toScreen?: (x: number, y: number) => [number, number]) {
  const w = globalThis as Record<string, unknown>;
  if (!w.__ripcordProbe) return;
  let c = w[name] as HTMLCanvasElement | undefined;
  if (!c || c.width !== g.canvas.width || c.height !== g.canvas.height) {
    c = document.createElement('canvas');
    c.width = g.canvas.width;
    c.height = g.canvas.height;
    w[name] = c;
  }
  const cg = c.getContext('2d')!;
  cg.clearRect(0, 0, c.width, c.height);
  cg.drawImage(g.canvas as HTMLCanvasElement, 0, 0);
  if (frame && toScreen) {
    const [x0, y0] = toScreen(frame.hero.x - 0.45, frame.hero.y + 1.08);
    const [x1, y1] = toScreen(frame.hero.x + 0.45, frame.hero.y - 0.02);
    w.__ripcordHeroBox = [x0, y0, x1, y1].map(Math.round);
  }
}

/** Rooms within this many view widths ahead of the camera are baked in the background. */
const AHEAD = 2.5;
/** Art-pixel bake work allowed per frame for rooms not yet on screen (ms). */
const BAKE_BUDGET_MS = 1.5;
/** A room by its place in the level and whether it went up as a tower (after a restart the same place may not be one). */
export const roomId = (c: Pick<LevelChunk, 'seed' | 'x0' | 'tower'>) => c.seed + '|' + c.x0 + (c.tower ? 'T' : '');

/** On a zoom step the old bake stands in (scaled) while the new one bakes at this budget instead of all at once. */
const SWAP_BUDGET_MS = 3;
const MAX_CHUNKS = 10;
/** Plates made ahead (hires.ts drawHi): far, god, skyline, city and its first lower levels. */
const PLATES = 7;
const FADE_S = 0.9;
/** Longest a district change waits for its plates before it crossfades to the look's flat sky instead. */
const WAIT_S = 2.5;

type SkyBox = { x: number; y: number; w: number; h: number };
/** The stage box a sky-layer draw covers: drawImage and fillRect through the current transform; anything else
 *  (paths, text, pixels) the whole layer. Whole art px, a pixel of margin, clamped to the stage. */
function growBox(b: SkyBox | null, g: G, k: string, a: unknown[], s: Stage): SkyBox {
  const full = { x: 0, y: 0, w: s.w, h: s.h };
  let r: [number, number, number, number] | null = null;
  if (k === 'fillRect') r = a.slice(0, 4) as [number, number, number, number];
  else if (k === 'drawImage') {
    const img = a[0] as { width: number; height: number };
    if (a.length === 3) r = [a[1] as number, a[2] as number, img.width, img.height];
    else if (a.length === 5) r = a.slice(1, 5) as [number, number, number, number];
    else if (a.length === 9) r = a.slice(5, 9) as [number, number, number, number];
  }
  if (!r || (b && b.w >= s.w && b.h >= s.h)) return full;
  const m = g.getTransform();
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [px, py] of [
    [r[0], r[1]],
    [r[0] + r[2], r[1]],
    [r[0], r[1] + r[3]],
    [r[0] + r[2], r[1] + r[3]],
  ]) {
    const x = m.a * px + m.c * py + m.e,
      y = m.b * px + m.d * py + m.f;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  if (!Number.isFinite(x0 + y0 + x1 + y1)) return full;
  if (b) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  const X0 = Math.max(0, Math.floor(x0) - 1),
    Y0 = Math.max(0, Math.floor(y0) - 1),
    X1 = Math.min(s.w, Math.ceil(x1) + 1),
    Y1 = Math.min(s.h, Math.ceil(y1) + 1);
  return { x: X0, y: Y0, w: Math.max(0, X1 - X0), h: Math.max(0, Y1 - Y0) };
}

export function createPainter(opts: PainterOptions = {}): Painter {
  let stage: Stage | null = null;
  let m = opts.motion ?? 1;
  const backdrop = new Backdrop();
  const prevBackdrop = new Backdrop();
  const atmos = new Atmosphere();
  const band = new PlayBand();
  const chunks = new Map<string, ChunkArt>();
  let fade: HTMLCanvasElement | null = null;
  let scene: Scene | null = null;
  let prev: Scene | null = null;
  let fadeAt = -1;
  /** A district change waits (up to WAIT_S) for the new district's plates to decode before it crossfades. */
  let want: Scene | null = null,
    wantSince = 0;
  /** What under() draws: the last back()'s scenes, crossfade and camera. */
  let hiFrame: { camX: number; camY: number; k: number; hz: Horizon } | null = null;
  /** The camera's x (art px) where each district on screen began: its god drifts by the way made since. */
  const began = new Map<string, number>();
  const gone = (sc: Scene, camX: number) => camX - (began.get(sc.key) ?? camX);
  /** Rite's Afterimage sky (pixels) belongs between the far plate and the mid skyline, so the hi-res pass draws it
   *  from a stage-sized layer, handed to Rite through a proxy that notes whether anything was drawn (an idle hook
   *  costs no clear and no blit) and the box it covered (`skyBox`: only that is cleared and blitted). `gradeC` holds the stage's alpha for its colour grade. */
  let gradeC: HTMLCanvasElement | null = null;
  let skyC: HTMLCanvasElement | null = null,
    skyProxy: G | null = null,
    skyDrew = false,
    skyDirty = false;
  /** Stage px the sky layer's draws covered this frame (`skyAt`) and last frame (`skyWas`: what to clear). */
  let skyAt: SkyBox | null = null,
    skyWas: SkyBox | null = null;
  const layer = (c: HTMLCanvasElement | null, s: Stage) => {
    if (c && c.width === s.w && c.height === s.h) return c;
    release(c);
    const n = document.createElement('canvas');
    n.width = s.w;
    n.height = s.h;
    return n;
  };
  const DRAWS = new Set(['drawImage', 'fill', 'fillRect', 'stroke', 'strokeRect', 'fillText', 'strokeText', 'putImageData']);
  const skyLayer = (s: Stage): G => {
    if (!skyC || skyC.width !== s.w || skyC.height !== s.h || !skyProxy) {
      skyC = layer(skyC, s);
      const sg = skyC.getContext('2d')!;
      sg.imageSmoothingEnabled = false;
      skyProxy = new Proxy(sg, {
        get(o, k) {
          const v = (o as unknown as Record<string | symbol, unknown>)[k];
          if (typeof v !== 'function') return v;
          if (DRAWS.has(k as string)) {
            skyDrew = true;
            return (...a: unknown[]) => {
              skyAt = growBox(skyAt, o, k as string, a, s);
              return (v as (...a: unknown[]) => unknown).apply(o, a);
            };
          }
          return (v as (...a: unknown[]) => unknown).bind(o);
        },
        set(o, k, v) {
          (o as unknown as Record<string | symbol, unknown>)[k] = v;
          return true;
        },
      });
      skyDirty = false;
    }
    if (skyDirty && skyWas) skyC.getContext('2d')!.clearRect(skyWas.x, skyWas.y, skyWas.w, skyWas.h);
    skyDrew = false;
    skyAt = null;
    return skyProxy;
  };
  let visible: ChunkArt[] = [];
  let artGen = 0;
  let clock = 0,
    lastT = 0;
  const shownSince = (at: number) => lastT - at;
  let disposed = false;
  /** The walls in view this frame (stage art px) and the world's scale: what walls() paints. */
  let faces: Face[] = [];
  let faceU = 1;
  let bakes = 0,
    bakeSum = 0,
    bakeMax = 0;

  /** Stage index → the sim's district name, learned as the ride passes through them: a room wears the district of
   *  the stage that built it (Run's level knows that stage), not its grammar, so a district keeps one look across
   *  its themed stages. Rooms of a stage not seen yet (ahead of a seek) take the newest district known. */
  const names = new Map<number, string>();
  let newest = { index: -1, name: '' };
  let levelRef: RunFrame['level'] | null = null;
  const learn = (s: State, level: RunFrame['level']) => {
    levelRef = level;
    const st = s?.stage as { index?: number; districtName?: string } | undefined;
    if (!st || st.index === undefined || !st.districtName) return;
    names.set(st.index, st.districtName);
    if (st.index >= newest.index) newest = { index: st.index, name: st.districtName };
  };
  const sceneFor = (c: LevelChunk | undefined, s: State) => {
    const stageAt = (levelRef as { stageAt?: (x: number) => { index: number } | undefined } | null)?.stageAt;
    const at = c && stageAt ? stageAt(c.x0 + 0.5) : undefined;
    const name = (at && names.get(at.index)) || (at && at.index > newest.index ? newest.name : '') || s?.stage?.districtName;
    return sceneOf(name || c?.district, c?.district ?? (s?.stage as { theme?: string } | undefined)?.theme);
  };

  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  type Job = { it: Generator<void, ChunkArt>; ms: number };
  const jobs = new Map<string, Job>();
  let frameBakeMs = 0,
    stepMax = 0;
  /** The newest finished bake of each room at any zoom (stands in while a zoom step re-bakes it). */
  const latest = new Map<string, ChunkArt>();
  /** Which room it is, in which look. */
  const roomKey = (c: LevelChunk, s: State) => roomId(c) + '|' + sceneFor(c, s).key + '|' + artGen;
  const standIn = (c: LevelChunk, s: State) => {
    const a = latest.get(roomKey(c, s));
    return a && a.canvas.width > 0 ? a : undefined;
  };

  function keep(key: string, a: ChunkArt, ms: number) {
    bakes++;
    bakeSum += ms;
    chunks.set(key, a);
    while (chunks.size > MAX_CHUNKS) {
      const k = chunks.keys().next().value as string;
      const old = chunks.get(k)!;
      for (const [b, v] of latest) if (v === old) latest.delete(b);
      release(old.canvas);
      chunks.delete(k);
    }
  }

  /** Run a chunk's bake: to completion (`budget` Infinity: it is on screen now) or until the frame's budget is
   *  spent. Returns the art once finished. */
  function chunkArt(c: LevelChunk, s: State, uc: number, budget: number): ChunkArt | null {
    const sc = sceneFor(c, s);
    const base = roomKey(c, s);
    // (a room cut open for a fight bakes again; its old art stands in meanwhile, like a zoom step)
    const key = base + '|' + uc + (c.rev ? '|' + c.rev : '');
    const hit = chunks.get(key);
    if (hit) {
      chunks.delete(key);
      chunks.set(key, hit);
      return hit;
    }
    if (budget <= 0) return null;
    let job = jobs.get(key);
    if (!job) {
      job = { it: bakeSteps(c, sc.look, uc, sc.look.outdoor), ms: 0 };
      jobs.set(key, job);
      // stale jobs (a zoom step, new art) are dropped rather than finished
      while (jobs.size > 4) jobs.delete(jobs.keys().next().value as string);
    }
    const t0 = now();
    for (;;) {
      const ts = now();
      const r = job.it.next();
      stepMax = Math.max(stepMax, now() - ts);
      if (r.done) {
        const ms = job.ms + now() - t0;
        frameBakeMs += now() - t0;
        jobs.delete(key);
        keep(key, r.value, ms);
        latest.set(base, r.value);
        return r.value;
      }
      if (now() - t0 >= budget) break;
    }
    job.ms += now() - t0;
    frameBakeMs += now() - t0;
    return null;
  }

  /** Solids around the hero (for the light pool under his feet). */
  function solidsNear(frame: RunFrame) {
    const out: LevelChunk['solids'] = [];
    for (const c of frame.level.span(frame.hero.x - 1, frame.hero.x + 1)) for (const b of c.solids) out.push(b);
    return out;
  }

  /** The level: bake what is on screen (and ahead), then `behind` (the play band, which must sit
   *  under the solids), then blit the solids and their animated props. */
  function drawLevel(g: G, v: View, frame: RunFrame, s: State, behind: (solids: LevelChunk['solids']) => void) {
    if (!stage) return;
    const uc = Math.max(4, Math.round(v.u));
    const k = v.u / uc;
    const span = frame.level.span(v.x0 - 1, v.x1 + 1);
    visible = [];
    faces = [];
    faceU = v.u;
    frameBakeMs = 0;
    const placed: Array<[ChunkArt, LevelChunk]> = [];
    const solids: LevelChunk['solids'] = [];
    for (const c of span) {
      for (const b of c.solids) solids.push(b);
      const old = standIn(c, s);
      let a = chunkArt(c, s, uc, old ? SWAP_BUDGET_MS : Infinity);
      if (!a) a = old ?? null;
      if (!a) continue;
      visible.push(a);
      placed.push([a, c]);
    }
    behind(solids);
    // the walls are painted under the stage: nothing behind them may stay on it
    for (const [a, c] of placed) {
      const ka = a.uc === uc ? k : v.u / a.uc;
      const sx = Math.round(v.ox + a.x * v.u),
        sy = Math.round(v.oy - a.y * v.u);
      const sc = sceneFor(c, s);
      for (const f of a.faces) {
        const x = Math.round(sx + f.x * ka),
          y = Math.round(sy + f.y * ka);
        const face: Face = { x, y, w: Math.round(sx + (f.x + f.w) * ka) - x, h: Math.round(sy + (f.y + f.h) * ka) - y, open: f.open, set: sc.set, district: sc.district, seed: f.seed };
        if (x > stage.w || x + face.w < 0 || y > stage.h || (!f.open && y + face.h < 0)) continue;
        if (f.poly) face.poly = f.poly.map((p, i) => (i & 1 ? (f.open && p >= f.y + f.h ? stage!.h : sy + p * ka) : sx + p * ka));
        openFace(g, face, stage.h);
        faces.push(face);
      }
      if (!hiOf(sc.set, sc.district)) void loadHi(sc.set, sc.district);
    }
    for (const [a, c] of placed) {
      const ka = a.uc === uc ? k : v.u / a.uc;
      const sx = v.ox + a.x * v.u,
        sy = v.oy - a.y * v.u;
      if (ka === 1) g.drawImage(a.canvas, Math.round(sx), Math.round(sy));
      else g.drawImage(a.canvas, Math.round(sx), Math.round(sy), Math.round(a.canvas.width * ka), Math.round(a.canvas.height * ka));
      // solids that keep going down past the bake fall into flat dark
      const look = sceneFor(c, s).look;
      g.fillStyle = look.abyss;
      for (const [x0, x1, yb] of a.deep) {
        const X0 = Math.round(v.ox + x0 * v.u),
          X1 = Math.round(v.ox + x1 * v.u),
          Y = Math.round(v.oy - yb * v.u) - 1;
        if (Y < stage.h && X1 > 0 && X0 < stage.w) g.fillRect(X0, Y, X1 - X0, stage.h - Y);
      }
    }
    // bake the rooms ahead a few steps per frame under a budget, well before they scroll in, so arrival never
    // hitches (a whole chunk is 2-7 ms; a step is one solid or window)
    const ahead = frame.level.span(v.x1 + 0.5, v.x1 + (v.x1 - v.x0) * AHEAD);
    for (const c of ahead) {
      const left = BAKE_BUDGET_MS - frameBakeMs;
      if (left <= 0) break;
      if (!chunkArt(c, s, uc, left)) break;
    }
    bakeMax = Math.max(bakeMax, frameBakeMs);
    for (const a of visible) {
      const look = LOOKS[a.lookKey];
      drawAnims(g, a.anims, look, v.toScreen, v.u, clock, m, frame.hero, stage.w, stage.h);
    }
  }

  /** The backdrop's own view: it scrolls at the road's zoom whatever the shot's is, so a change of zoom (a boss room)
   *  never makes the city jump. */
  const farView = (frame: RunFrame, v: View): View => {
    const u = frame.framing?.u ?? v.u;
    return { ...v, ox: Math.round(v.cx - frame.camera.x * u), oy: Math.round(v.cy + frame.camera.y * u) };
  };
  /** Draw a backdrop layer at its own size while the final blit magnifies the world (`RunFrame.pull`). */
  const steady = (g: G, frame: RunFrame, v: View, draw: () => void) => {
    const pull = frame.pull ?? 1;
    if (pull === 1) return draw();
    const [x, y] = pullAt(frame, v.toScreen);
    g.save();
    g.translate(x, y);
    g.scale(1 / pull, 1 / pull);
    g.translate(-x, -y);
    draw();
    g.restore();
  };

  return {
    async ready() {
      // the ride starts on the Antenna Roofs; prepare() loads a later district when the ride starts elsewhere
      await Promise.all([loadArt(), loadHi('roofs', 'bellyard')]);
      if (disposed) return;
      prefetchAll();
      // anything baked from fallbacks before the sheets decoded is stale
      artGen++;
      clearTiles();
    },
    async prepare(s) {
      const sc = sceneFor(undefined, s);
      await loadHi(sc.set, sc.district);
      if (!disposed) prefetchAll();
    },
    *ahead(frame, s, toScreen, dev) {
      if (!stage) return;
      const at = stage,
        ph = playH(at),
        v = viewFrom(at, toScreen),
        far = farView(frame, v),
        hz = horizonOf(ph, frame.framing),
        sc = sceneFor(undefined, s),
        scratch = makeCanvas(at.w, at.h),
        g = ctx2d(scratch);
      try {
        backdrop.draw(g, at, far, sc, 0, m, undefined, true, hz);
        yield;
        for (const c of frame.level.span(v.x0 - 1, v.x1 + 1)) {
          let room: ChunkArt | null;
          while (!(room = chunkArt(c, s, Math.max(4, Math.round(v.u)), BAKE_BUDGET_MS))) yield;
          yield;
          atmos.lights(g, at, v, [room], 0, m, () => 1);
          yield;
        }
        atmos.draw(g, at, far, sc, frame, 0, m, false);
        yield;
        g.setTransform(dev, 0, 0, dev, 0, 0);
        for (let n = 1; n <= PLATES; n++) {
          drawHi(g, at, ph, far.cx - far.ox, far.oy - far.cy, sc, 0, 1, null, hz, null, n);
          yield;
        }
        drawNear(g, at, ph, far.cx - far.ox, far.oy - far.cy, sc, 1, hz);
        yield;
        warmFace(g, sc.set, sc.district, v.u);
        yield;
      } finally {
        release(scratch);
      }
    },
    resize(s) {
      stage = s;
    },
    under(g) {
      const f = hiFrame;
      if (!stage || !scene || !f) return;
      const ph = playH(stage);
      if (prev && f.k < 1) {
        drawHi(g, stage, ph, f.camX, f.camY, prev, gone(prev, f.camX), 1, null, f.hz);
        drawNear(g, stage, ph, f.camX, f.camY, prev, 1 - f.k, f.hz);
      }
      const sky = skyDirty ? skyC : null;
      drawHi(g, stage, ph, f.camX, f.camY, scene, gone(scene, f.camX), prev ? f.k : 1, sky, f.hz, skyWas);
      drawNear(g, stage, ph, f.camX, f.camY, scene, prev ? f.k : 1, f.hz);
    },
    walls(g) {
      if (stage) drawFaces(g, stage, faceU, faces);
    },
    stats: () => ({ bakes, bakeMaxMs: bakeMax, bakeMeanMs: bakes ? bakeSum / bakes : 0, chunks: chunks.size, stepMaxMs: stepMax }),
    back(g, frame, s, toScreen, plate) {
      if (!stage) return;
      const v = viewFrom(stage, toScreen);
      learn(s, frame.level);
      const here = frame.level.span(frame.camera.x, frame.camera.x)[0];
      const next = sceneFor(here, s);
      // (the painter's own clock never runs backwards or leaps on a seek)
      const dt = frame.t - lastT;
      lastT = frame.t;
      if (dt > 0) clock += Math.min(dt, 0.1);
      probe(g, frame, clock);
      const t = clock;
      if (!scene) scene = next;
      if (next.key !== scene.key) {
        // a district change waits for its full-resolution plates (they decode in the background, usually from the
        // HTTP cache prefetchAll() filled), then crossfades; it gives up after WAIT_S and fades to the flat sky
        const ready = !!hiOf(next.set, next.district) || !hiOf(scene.set, scene.district);
        if (!ready && want?.key !== next.key) {
          want = next;
          wantSince = t;
          void loadHi(next.set, next.district);
        }
        if (ready || t - wantSince > WAIT_S) {
          prev = scene;
          scene = next;
          fadeAt = t;
          want = null;
        }
      } else want = null;
      if (!hiOf(scene.set, scene.district)) void loadHi(scene.set, scene.district);
      const hi = !!hiOf(scene.set, scene.district);
      const k = prev && fadeAt >= 0 ? Math.min(1, (t - fadeAt) / FADE_S) : 1;
      if (prev && (k >= 1 || !m)) {
        prev = null;
        prevBackdrop.dispose();
      }
      g.clearRect(0, 0, stage.w, stage.h);
      // Rite's Afterimage sky goes on its own layer, between the far plate and the mid skyline of the hi-res pass
      let hook = plate;
      if (plate && hi) {
        const openSky = scene.look.outdoor;
        if (openSky) {
          plate(skyLayer(stage), 'sky', true);
          skyDirty = skyDrew;
          skyWas = skyDrew ? skyAt : null;
        } else skyDirty = false;
        hook = (pg, depth, open) => {
          if (depth === 'wall') plate(pg, depth, open);
        };
      } else skyDirty = false;
      // Camera's framing seam (RunFrame.framing): where the city band's foot and the floor line sit this frame
      const horizon = horizonOf(playH(stage), frame.framing);
      const fv = farView(frame, v);
      hiFrame = { camX: fv.cx - fv.ox, camY: fv.oy - fv.cy, k, hz: horizon };
      if (!began.has(scene.key)) {
        for (const key of began.keys()) if (key !== prev?.key) began.delete(key);
        began.set(scene.key, hiFrame.camX);
      }
      if (prev) {
        // the stage's part of the two backdrops (near silhouettes, or the flat sky while plates decode) crossfades
        fade = layer(fade, stage);
        const fg = fade.getContext('2d')!;
        fg.imageSmoothingEnabled = false;
        fg.clearRect(0, 0, stage.w, stage.h);
        prevBackdrop.draw(fg, stage, fv, prev, t, m, undefined, !!hiOf(prev.set, prev.district), horizon);
        g.globalAlpha = 1 - k;
        steady(g, frame, v, () => g.drawImage(fade!, 0, 0));
        fg.clearRect(0, 0, stage.w, stage.h);
        backdrop.draw(fg, stage, fv, scene, t, m, hook, hi, horizon);
        g.globalAlpha = k;
        steady(g, frame, v, () => g.drawImage(fade!, 0, 0));
        g.globalAlpha = 1;
      } else steady(g, frame, v, () => backdrop.draw(g, stage!, fv, scene!, t, m, hook, hi, horizon));
      drawLevel(g, v, frame, s, (solids) => {
        // over the hi-res plates the band's fade is smooth (a dithered one would read as a checker)
        band.draw(g, stage!, scene!.district, scene!.look.abyss, solids, v.toScreen, v.u, hi);
      });
      const dim = (x: number, y: number) => band.dim(x, y);
      atmos.lights(g, stage, v, visible, t, m, dim);
      atmos.focal(g, stage, v, scene, frame, solidsNear(frame), shownSince, t, m, dim);
      snap(g, '__ripcordBack');
    },
    front(g, frame, _s, toScreen) {
      if (!stage || !scene) return;
      snap(g, '__ripcordActors', frame, toScreen);
      const v = viewFrom(stage, toScreen);
      const hi = !!hiOf(scene.set, scene.district);
      steady(g, frame, v, () => atmos.draw(g, stage!, farView(frame, v), scene!, frame, clock, m, !hi));
      if (hi) {
        // the colour grade on the stage's own pixels only (its soft-light would wash the transparent sky; the hi-res
        // plates are graded offline): grade, then cut back to the alpha the stage had
        gradeC = layer(gradeC, stage);
        const gc = gradeC.getContext('2d')!;
        gc.clearRect(0, 0, stage.w, stage.h);
        gc.drawImage(g.canvas, 0, 0);
        g.globalCompositeOperation = 'soft-light';
        g.globalAlpha = GRADE_K;
        g.fillStyle = scene.look.grade;
        g.fillRect(0, 0, stage.w, stage.h);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(gradeC, 0, 0);
        g.globalCompositeOperation = 'source-over';
      }
    },
    dispose() {
      disposed = true;
      releaseHi();
      release(skyC);
      release(gradeC);
      skyC = gradeC = null;
      skyProxy = null;
      hiFrame = null;
      backdrop.dispose();
      prevBackdrop.dispose();
      atmos.dispose();
      band.dispose();
      clearFades();
      for (const a of chunks.values()) release(a.canvas);
      chunks.clear();
      jobs.clear();
      latest.clear();
      release(fade);
      fade = null;
      visible = [];
    },
  };
}
