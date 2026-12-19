// RIPCORD v3 world painter (owner: the Paint workstream): parallax plates, level tiles, props, lighting and
// atmosphere, drawn into the low-resolution pixel stage (stage.ts). Run calls back() before the actors and front()
// after them, with the stage context at identity and a toScreen from the stage's view (stage.ts viewOf).
import type { State } from '../../sim/game';
import type { LevelChunk, RunFrame, Stage } from '../run/types';
import { rideProgress } from '../scene';
import { loadArt, releasePlates, warmPlates } from './art';
import { Backdrop } from './back';
import { Atmosphere } from './front';
import { release } from './kit';
import { LOOKS } from './palette';
import { sceneOf, type Scene } from './scenery';
import { DEPTH, bakeChunk, drawAnims, type ChunkArt } from './solids';
import { playH, viewFrom, type View } from './stage';
import { clearTiles } from './tiles';

export { createPixelStage, stageSize, viewOf, playH, type PixelStage, type View } from './stage';

type G = CanvasRenderingContext2D;

export interface Painter {
  /** Load/decode assets; resolves when the painter can draw its full look (the renderer's ready()). */
  ready(): Promise<void>;
  resize(stage: Stage): void;
  /** Everything behind the actors (sky, plates, level solids, back props). */
  back(g: G, frame: RunFrame, s: State, toScreen: (x: number, y: number) => [number, number]): void;
  /** Everything in front of the actors (foreground props, fog, lighting, colour grade). */
  front(g: G, frame: RunFrame, s: State, toScreen: (x: number, y: number) => [number, number]): void;
  /** motionScale(profile): 0 stills flicker, drift and sways. */
  setMotion?(m: number): void;
  /** Debug counters: chunk bakes, the slowest bake and cached chunks. */
  stats?(): { bakes: number; bakeMaxMs: number; bakeMeanMs: number; chunks: number };
  dispose(): void;
}

export type PainterOptions = { motion?: number };

/** Chunks baked ahead of the camera, at most this many new ones per frame unless one is already on screen. */
const AHEAD = 1.2;
const MAX_CHUNKS = 10;
const FADE_S = 0.9;

export function createPainter(opts: PainterOptions = {}): Painter {
  let stage: Stage | null = null;
  let m = opts.motion ?? 1;
  const backdrop = new Backdrop();
  const prevBackdrop = new Backdrop();
  const atmos = new Atmosphere();
  const chunks = new Map<string, ChunkArt>();
  let fade: HTMLCanvasElement | null = null;
  let scene: Scene | null = null;
  let prev: Scene | null = null;
  let fadeAt = -1;
  let visible: ChunkArt[] = [];
  let artGen = 0;
  let clock = 0,
    lastT = 0;
  let disposed = false;
  let bakes = 0,
    bakeSum = 0,
    bakeMax = 0;

  const sceneFor = (c: LevelChunk | undefined, s: State) =>
    sceneOf(c?.district ?? s?.stage?.districtName, (s?.stage as { theme?: string } | undefined)?.theme);

  function chunkArt(c: LevelChunk, s: State, uc: number, mustNow: boolean): ChunkArt | null {
    const sc = sceneFor(c, s);
    const key = c.seed + '|' + c.x0 + '|' + uc + '|' + sc.key + '|' + artGen;
    const hit = chunks.get(key);
    if (hit) {
      chunks.delete(key);
      chunks.set(key, hit);
      return hit;
    }
    if (!mustNow) return null;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const a = bakeChunk(c, sc.look, uc, sc.look.outdoor);
    const ms = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    bakes++;
    bakeSum += ms;
    bakeMax = Math.max(bakeMax, ms);
    chunks.set(key, a);
    while (chunks.size > MAX_CHUNKS) {
      const k = chunks.keys().next().value as string;
      release(chunks.get(k)!.canvas);
      chunks.delete(k);
    }
    return a;
  }

  /** Solids around the hero (for the light pool under his feet). */
  function solidsNear(frame: RunFrame) {
    const out: LevelChunk['solids'] = [];
    for (const c of frame.level.span(frame.hero.x - 1, frame.hero.x + 1)) for (const b of c.solids) out.push(b);
    return out;
  }

  function drawLevel(g: G, v: View, frame: RunFrame, s: State) {
    if (!stage) return;
    const uc = Math.max(4, Math.round(v.u));
    const k = v.u / uc;
    const span = frame.level.span(v.x0 - 1, v.x1 + 1);
    visible = [];
    for (const c of span) {
      const a = chunkArt(c, s, uc, true);
      if (!a) continue;
      visible.push(a);
      const sx = v.ox + a.x * v.u,
        sy = v.oy - a.y * v.u;
      if (k === 1) g.drawImage(a.canvas, Math.round(sx), Math.round(sy));
      else g.drawImage(a.canvas, Math.round(sx), Math.round(sy), Math.round(a.canvas.width * k), Math.round(a.canvas.height * k));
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
    // bake one chunk ahead per frame so new rooms never hitch on arrival
    const ahead = frame.level.span(v.x1 + 1, v.x1 + (v.x1 - v.x0) * AHEAD);
    for (const c of ahead) if (!chunkArt(c, s, uc, false)) {
      chunkArt(c, s, uc, true);
      break;
    }
    for (const a of visible) {
      const look = LOOKS[a.lookKey];
      drawAnims(g, a.anims, look, v.toScreen, v.u, clock, m, frame.hero, stage.w, stage.h);
    }
  }

  return {
    async ready() {
      await loadArt();
      if (disposed) return;
      warmPlates();
      // anything baked from fallbacks before the sheets decoded is stale
      artGen++;
      clearTiles();
    },
    resize(s) {
      stage = s;
    },
    setMotion(v) {
      m = v;
    },
    stats: () => ({ bakes, bakeMaxMs: bakeMax, bakeMeanMs: bakes ? bakeSum / bakes : 0, chunks: chunks.size }),
    back(g, frame, s, toScreen) {
      if (!stage) return;
      const v = viewFrom(stage, toScreen);
      const here = frame.level.span(frame.camera.x, frame.camera.x)[0];
      const next = sceneFor(here, s);
      // the painter's own clock stops during hitstop (Run freezes the camera; flames, sways, weather and drifting
      // light freeze with it), and never runs backwards or leaps on a seek
      const dt = frame.t - lastT;
      lastT = frame.t;
      if (frame.freeze <= 0 && dt > 0) clock += Math.min(dt, 0.1);
      const t = clock;
      if (!scene) scene = next;
      if (next.key !== scene.key) {
        prev = scene;
        scene = next;
        fadeAt = t;
      }
      const progress = s?.stage ? rideProgress(s as { stage: { index: number; count?: number } }) : 0;
      const k = prev && fadeAt >= 0 ? Math.min(1, (t - fadeAt) / FADE_S) : 1;
      if (prev && k < 1 && m) {
        prevBackdrop.draw(g, stage, v, prev, progress, t, m);
        if (!fade || fade.width !== stage.w || fade.height !== stage.h) {
          release(fade);
          fade = document.createElement('canvas');
          fade.width = stage.w;
          fade.height = stage.h;
        }
        const fg = fade.getContext('2d')!;
        fg.imageSmoothingEnabled = false;
        backdrop.draw(fg, stage, v, scene, progress, t, m);
        g.globalAlpha = k;
        g.drawImage(fade, 0, 0);
        g.globalAlpha = 1;
      } else {
        if (prev) {
          prev = null;
          prevBackdrop.dispose();
        }
        backdrop.draw(g, stage, v, scene, progress, t, m);
      }
      drawLevel(g, v, frame, s);
      atmos.focal(g, stage, v, scene, frame, solidsNear(frame), frame.t, m);
      void DEPTH;
      void playH;
    },
    front(g, frame, _s, toScreen) {
      if (!stage || !scene) return;
      const v = viewFrom(stage, toScreen);
      atmos.draw(g, stage, v, scene, frame, visible, clock, m);
    },
    dispose() {
      disposed = true;
      releasePlates();
      backdrop.dispose();
      prevBackdrop.dispose();
      atmos.dispose();
      for (const a of chunks.values()) release(a.canvas);
      chunks.clear();
      release(fade);
      fade = null;
      visible = [];
    },
  };
}
