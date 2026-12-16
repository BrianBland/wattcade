// Spread a renderer's heavy setup (building a world, meshing, painting textures) over frames, so loading a game while
// the overworld still runs never drops a frame. Renderer-only: sims must NEVER import src/games/kit/*.
//
// Write the setup as a generator that `yield`s between pieces small enough for one frame (a few ms on an iPad), and
// nest pieces with `yield*` (a piece can `return` what it built). Keep the generator on the renderer, then:
//   - `prepare()` awaits `sliced(work)`: runs pieces until the frame's budget is spent, waits a frame, and so on;
//   - `render()` (and anything else that needs the world) calls `finish(work)` first, so a renderer that is drawn
//     before its prepare is done (or without one) still works: it just builds the rest at once, as it used to.
// Both may run the same generator: a finished generator stays finished, and each piece runs exactly once.

export interface SliceOpts {
  /** Milliseconds of work per frame before yielding to the page (default 6; at least one piece per frame). */
  budgetMs?: number;
  /** Stop early (the renderer was unmounted). */
  cancelled?: () => boolean;
  /** Wait for the next frame (default: requestAnimationFrame, or 50 ms when the page is hidden). */
  nextFrame?: () => Promise<void>;
  now?: () => number;
}

/** Setup split into pieces: each `yield` is a point where the page may draw a frame. */
export type Work<T = void> = Generator<void, T, void>;

/** Resolves after the page's next frame (or 50 ms, when the page is hidden and frames stop). */
export const nextFrame = () => new Promise<void>((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; resolve(); } };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(go, 0));
  setTimeout(go, 50);
});

/** Run whatever is left of `work` now (no-op once it's done). Returns its result. */
export function finish<T>(work: Work<T>): T {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

/** Run `work` a slice per frame. Resolves true when it's done (by this or by `finish`), false if cancelled first. */
export async function sliced(work: Work<unknown>, opts: SliceOpts = {}): Promise<boolean> {
  const budget = opts.budgetMs ?? 6;
  const now = opts.now ?? (() => performance.now());
  const wait = opts.nextFrame ?? nextFrame;
  const cancelled = opts.cancelled ?? (() => false);
  let start = now();
  for (;;) {
    if (cancelled()) return false;
    if (work.next().done) return true;
    if (now() - start >= budget) { await wait(); start = now(); }
  }
}

/** A piece per item: `yield`s after each call to `fn`, so a long list of builds spreads over frames. */
export function* each<T>(items: Iterable<T>, fn: (item: T, i: number) => void): Work {
  let i = 0;
  for (const it of items) { fn(it, i++); yield; }
}
