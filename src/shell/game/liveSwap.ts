// A live update's new picture (src/live), built out of sight while the running one keeps drawing the ride. GameHost trades
// the two once the new one can draw. The layer sits outside the game's mount, as a game loaded ahead of time does
// (prewarm.ts), so nothing the old renderer looks up or clears in its own container can touch the new one.
import type { GameRenderer } from '../../contracts';

/**
 * Games whose picture may be in memory twice while a new version is built. Listed only once checked, as src/live/NOTES.md
 * says: what a hidden copy sends and plays, what unmount() touches, and the memory at the peak. Any other game loses the old
 * picture first, as Dynamo's Garage must: a second one takes over 1 GB, and it stops the ride's clock as it mounts.
 */
const ROOM_FOR_TWO: ReadonlySet<string> = new Set(['cadenza', 'cloudcup', 'dungeon', 'fullsend', 'hamster', 'lighthouse', 'penrose', 'ripcord', 'spinfu', 'starfighter', 'watershed']);
export const roomForTwo = (gameId: string): boolean => ROOM_FOR_TWO.has(gameId);

/** Give up on a new version that isn't ready after this long; the rider keeps the picture they have. */
const LIMIT_MS = 180_000;

type MountCtx = Parameters<GameRenderer['mount']>[1];

/** Resolves after the page has drawn a frame (or a moment, when it is hidden). */
const nextFrame = () => new Promise<void>((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 100); });

interface Built {
  /** Move the new picture into the game's mount, in place of the old one (gone by now). Returns its layer. */
  show(mount: HTMLElement): HTMLElement;
  /** Unmount it after all. */
  drop(): void;
}

/**
 * Mount `next` in a hidden layer and get it ready to draw. Resolves with null if `stop` was aborted first; rejects if the
 * new version fails or takes too long. Either way `next` is unmounted and nothing of it is left.
 */
export async function buildBehind(next: GameRenderer, ctx: MountCtx, snapshot: () => unknown, stop: AbortSignal): Promise<Built | null> {
  const layer = document.createElement('div');
  layer.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none;z-index:-1;overflow:hidden';
  layer.setAttribute('aria-hidden', 'true');
  let shown = false, over = false, timer: ReturnType<typeof setTimeout> | undefined;
  const held: unknown[] = []; // what it tells the ride before the rider can see it waits until they can
  const build = async () => {
    await nextFrame(); // each step gets a frame of its own, so the running picture keeps moving
    if (over || stop.aborted) return;
    next.mount(layer, { ...ctx, send: (a) => { if (shown) ctx.send?.(a); else held.push(a); }, ...(ctx.musicFx ? { musicFx: (fx) => { if (shown) ctx.musicFx!(fx); } } : {}) });
    if (ctx.insets) next.setInsets?.(ctx.insets);
    await nextFrame();
    await next.ready?.();
    if (next.prepare && !over) { try { await next.prepare(snapshot()); } catch { /* best effort */ } }
  };
  const drop = () => { over = true; try { next.unmount(); } catch { /* best effort */ } layer.remove(); };
  // first in the page: while both exist, the running picture's own styles still have the last word
  document.body.prepend(layer);
  try {
    await Promise.race([build(), new Promise<void>((done, fail) => {
      stop.addEventListener('abort', () => done(), { once: true });
      timer = setTimeout(() => fail(new Error('it took too long to load')), LIMIT_MS);
    })]);
  } catch (e) { drop(); if (stop.aborted) return null; throw e; } finally { clearTimeout(timer); }
  if (stop.aborted) { drop(); return null; }
  const show = (mount: HTMLElement) => {
    layer.style.cssText = 'position:absolute;inset:0;overflow:hidden'; layer.removeAttribute('aria-hidden');
    mount.appendChild(layer);
    shown = true; for (const a of held.splice(0)) ctx.send?.(a);
    return layer;
  };
  return { show, drop };
}
