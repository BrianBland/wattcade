import type { BikeState, GameRenderer, InputState } from '../../contracts';

/** Longest wait between two pictures. Never none at all: games schedule their music from render(), a little ahead. */
const MAX_GAP_MS = 100;
/** Pictures drawn at every refresh after the last change of a paused game, so what a game eases from one picture to
 *  the next (a health bar, a fading sound) has come to rest before it slows down. */
const SETTLE_DRAWS = 180;
/** Page events that can change a picture while no sim step runs: touches and keys, size, coming back from hidden, a graphics context coming back. */
const WAKES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'wheel', 'keydown', 'keyup', 'resize', 'visibilitychange', 'webglcontextrestored', 'contextrestored'];

/** Which screen refreshes get a new picture (`GameRenderer.still`). A game that doesn't set it gets every one. */
export class StillFrames {
  private woken = true; private settle = SETTLE_DRAWS; private seenAt = 0; private drawnAt = 0;
  private t = -1; private by: GameRenderer | null = null; private paused = false; private devices = '';

  /** The picture may have changed without a sim step: draw at the next refresh. */
  wake = (): void => { this.woken = true; this.settle = SETTLE_DRAWS; };

  /** Wake on everything the page itself reports; returns the detach. */
  attach(target: EventTarget): () => void {
    const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    for (const e of WAKES) target.addEventListener(e, this.wake, { capture: true }); // context events don't bubble
    motion?.addEventListener?.('change', this.wake);
    return () => { for (const e of WAKES) target.removeEventListener(e, this.wake, { capture: true }); motion?.removeEventListener?.('change', this.wake); };
  }

  /** Asked once per refresh; true = draw now. `ride` is null in the game's own menu and its ending: always drawn. */
  due(now: number, renderer: GameRenderer, ride: 'riding' | 'paused' | null, bike: Readonly<BikeState>, input: Readonly<InputState>): boolean {
    const next = now + (now - this.seenAt); this.seenAt = now; // when the refresh after this one should come
    const still = renderer.still, paused = ride === 'paused';
    if (!ride || !still) { this.wake(); return true; }
    const c = bike.connected, devices = `${c.trainer} ${c.hr} ${c.controller}`;
    if (paused !== this.paused || renderer !== this.by || devices !== this.devices
      || (paused && (input.held.size > 0 || input.paddleL !== 0 || input.paddleR !== 0))) this.wake();
    this.paused = paused; this.by = renderer; this.devices = devices;
    const same = bike.t === this.t && !this.woken && (paused ? this.settle <= 0 : still === 'steps');
    if (same && next - this.drawnAt <= MAX_GAP_MS + 1) return false; // +1: refresh times jitter
    this.woken = false; this.settle--; this.drawnAt = now; this.t = bike.t;
    return true;
  }
}
