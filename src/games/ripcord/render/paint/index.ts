// RIPCORD v3 world painter seam (owner: the Paint workstream): parallax plates, level tiles, props, lighting and
// atmosphere, drawn into the low-resolution pixel stage. Stub until the painter lands.
import type { State } from '../../sim/game';
import type { RunFrame, Stage } from '../run/types';

type G = CanvasRenderingContext2D;

export interface Painter {
  /** Load/decode assets; resolves when the painter can draw its full look (the renderer's ready()). */
  ready(): Promise<void>;
  resize(stage: Stage): void;
  /** Everything behind the actors (sky, plates, level solids, back props). */
  back(g: G, frame: RunFrame, s: State, toScreen: (x: number, y: number) => [number, number]): void;
  /** Everything in front of the actors (foreground props, fog, lighting, colour grade). */
  front(g: G, frame: RunFrame, s: State, toScreen: (x: number, y: number) => [number, number]): void;
  dispose(): void;
}

export function createPainter(): Painter {
  let stage: Stage | null = null;
  return {
    ready: async () => {},
    resize: (s) => void (stage = s),
    back(g, frame, _s, toScreen) {
      if (!stage) return;
      g.fillStyle = '#2a1840';
      g.fillRect(0, 0, stage.w, stage.h);
      g.fillStyle = '#170f24';
      for (const c of frame.level.span(frame.camera.x - 40, frame.camera.x + 40))
        for (const b of c.solids) {
          const [x0, y0] = toScreen(b.x0, b.top);
          const [x1, y1] = toScreen(b.x1, b.bottom);
          g.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
    },
    front() {},
    dispose() {},
  };
}
