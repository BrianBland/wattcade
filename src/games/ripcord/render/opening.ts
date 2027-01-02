// The first frame of a ride needs its rooms, lights, fog and city plates all at once: up
// to a second of standing still on an iPad. Every ride opens on the same shot, so the renderer makes them piece by piece
// while the rider stands in the lobby. It only fills caches; what isn't done when the ride starts is made then.
import type { Work } from '../../kit/sliced';
import type { State } from '../sim/game';
import type { Painter } from './paint';
import type { PixelStage } from './paint/stage';
import type { CamView } from './run/camera';
import { createDirector } from './run/director';

/** What the painter and the director read of a ride's first moment (sim/course.ts: every length starts in the yard). */
export const OPENING = {
  t: 0,
  travel: 0,
  velocity: 0,
  enemies: [],
  fx: [],
  stage: { index: 0, theme: 'bellyard', districtName: 'Bell yard' },
  cue: { kind: 'warm', on: true, moving: true },
} as unknown as State;

/** Milliseconds of this per lobby frame (at least one piece). */
const BUDGET_MS = 4;

export function* paintOpening(st: PixelStage, painter: Painter, view: CamView, dpr: number, motion: number): Work {
  if (st.resize(view.w, view.h, view.px, view.h - view.bottom)) painter.resize(st.stage);
  const director = createDirector();
  yield;
  const frame = director.frame(OPENING, 0, { dt: 0, motion, view });
  yield;
  yield* painter.ahead(frame, OPENING, st.view(frame.camera).toScreen, dpr * view.px);
}

/** Runs a `work` a little per frame, and starts it over when what it is for (`key`: the screen's size) changes. */
export class Ahead {
  private key = '';
  private work: Work | null = null;
  /** All of it is made. */
  done = false;
  step(key: string, start: () => Work) {
    if (key !== this.key) {
      this.stop();
      this.key = key;
      this.done = false;
      this.work = start();
    }
    if (!this.work) return;
    const end = performance.now() + BUDGET_MS;
    do {
      if (this.work.next().done) {
        this.work = null;
        this.done = true;
      }
    } while (this.work && performance.now() < end);
  }
  /** The ride starts, or the rider leaves: whatever is left is not made ahead. */
  stop() {
    this.work?.return();
    this.work = null;
  }
}
