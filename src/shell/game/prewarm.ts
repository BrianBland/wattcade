// Load a game while the rider rides toward its entrance: import the renderer, mount it in a hidden layer, wait for its
// assets, and draw one frame from a throwaway sim so shaders and caches are built. GameHost adopts the mounted renderer
// (the layer moves into its mount), so riding through the portal starts the game with no load at all. A rider who took a
// live update of the game's art or logic gets that version loaded here, not the built-in one.
import type { GameModule, GameRenderer, Insets, MediaTimeline, MusicFx, Profile } from '../../contracts';
import { readHudInsets } from '../hud/insets';
import { createGameSession, NullInput } from '../../core';
import { hasConnectedController, input } from '../services';
import { rememberedInsets } from './gameInsets';
import { barOptional, loadPowerBar } from '../hud/barPref';
import { live, resolveLiveRun, type LiveRun } from '../../live/client';
import { LiveStore } from '../../live/store';

interface WarmGame {
  gameId: string; profileId: string;
  renderer: GameRenderer;
  /** The module the renderer came from: GameHost adopts it only when it is about to use that one. */
  from: GameModule;
  /** The rider's pinned versions, already resolved (null: nothing to resolve, or it took too long). */
  liveRun: LiveRun | null;
  /** Time spent resolving them, which says nothing about how long the game takes to load. */
  resolveMs: number;
  /** The layer the renderer is mounted in (GameHost moves it into its own mount). */
  host: HTMLDivElement;
  /** Connect the renderer's `send` and `musicFx` to the real session and music. Actions the warm-up frame sent (a
   *  level announcing itself, say) are replayed into it: the stand-in sim started from the same seed and state. */
  attach(send: (a: unknown) => void, musicFx?: (fx: MusicFx) => void): void;
}

/** Resolve after the page has drawn a frame (or a moment, when it is hidden). */
const nextFrame = () => new Promise<void>((r) => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 100); });
/** The HUD insets over the overworld right now (the game's HUD sits in the same place). */
function lobbyInsets(): Insets {
  const stage = document.querySelector<HTMLElement>('.game-host.stage');
  return readHudInsets(stage?.querySelector<HTMLElement>('.mount') ?? null, stage?.querySelector<HTMLElement>('.hud-probe') ?? null);
}

let pending: { gameId: string; profileId: string; promise: Promise<WarmGame | null>; cancelled: boolean; stop?: () => void } | null = null;

const HIDDEN = 'position:fixed;inset:0;opacity:0;pointer-events:none;z-index:-1;overflow:hidden';

/** Resolving pinned versions gives up after this long; the built-in game is loaded instead and GameHost tries again. */
const RESOLVE_MS = 8000;
/** The rider took an update of this game's art or logic, so its code has to be resolved before it can load. */
export function hasPinnedCode(gameId: string, profileId: string): boolean {
  if (!live.isEnabled()) return false;
  const { pins } = new LiveStore(profileId).game(gameId);
  return !!(pins.sim || pins.render);
}

/** Start loading `game` in the background (replacing any other); resolves once it is ready to show (null on failure). */
export function prewarmGame(game: GameModule, profile: Profile, media?: { timeline: MediaTimeline }): Promise<WarmGame | null> {
  cancelPrewarm();
  const job: NonNullable<typeof pending> = { gameId: game.id, profileId: profile.id, cancelled: false, promise: null as unknown as Promise<WarmGame | null> };
  job.promise = (async () => {
    let liveRun: LiveRun | null = null, resolveMs = 0;
    if (hasPinnedCode(game.id, profile.id)) { // everyone else starts loading at once
      const t0 = performance.now();
      liveRun = await Promise.race([resolveLiveRun(game, profile).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), RESOLVE_MS))]);
      resolveMs = performance.now() - t0;
      if (job.cancelled) return null;
    }
    const from = liveRun?.render ?? game;
    const host = document.createElement('div');
    host.className = 'prewarm';
    host.style.cssText = HIDDEN;
    host.setAttribute('aria-hidden', 'true');
    document.body.appendChild(host);
    let renderer: GameRenderer | null = null;
    try {
      renderer = await from.loadRenderer();
      if (job.cancelled) throw new Error('cancelled');
      job.stop = () => (renderer as { stopLoading?: () => void }).stopLoading?.();
      let send: ((a: unknown) => void) | null = null, fxOut: ((fx: MusicFx) => void) | undefined;
      const queued: unknown[] = [];
      const attach = (s: (a: unknown) => void, fx?: (fx: MusicFx) => void) => { send = s; fxOut = fx; for (const a of queued.splice(0)) s(a); };
      // each step gets frames of its own, so the overworld keeps moving between them
      await nextFrame();
      // lay it out for the HUD it will have (what it had last time here, else the overworld's), so it needn't redo layout-sized work after the portal
      const noBar = barOptional(game) && !loadPowerBar(game.id);
      const insets = rememberedInsets(game.id, host.clientWidth, host.clientHeight, hasConnectedController(), noBar) ?? (noBar ? { top: 0, right: 0, bottom: 0, left: 0 } : lobbyInsets());
      renderer.mount(host, { profile, send: (a) => { if (send) send(a); else if (queued.length < 200) queued.push(a); }, insets, musicFx: (fx) => fxOut?.(fx), hudControls: true });
      renderer.setInsets?.(insets);
      await nextFrame();
      await renderer.ready?.();
      if (job.cancelled) throw new Error('cancelled');
      try { // one frame from a stand-in sim: builds the scene, compiles shaders and fills caches while the real ride still runs
        // (Seaside opens on a menu that shows nothing of its world: skipMenu draws the saved place behind it instead)
        const s = createGameSession({ game: liveRun?.sim ?? game, profile, input: new NullInput(), fake: {}, ...(game.id === 'seaside' ? { simOpts: { skipMenu: true } } : {}), ...(media ? { media: { timeline: media.timeline } } : {}) });
        if (liveRun?.tuning) s.tuning.applyDefaults(game.id, liveRun.tuning);
        const snap = s.sim.snapshot();
        await nextFrame();
        await renderer.prepare?.(snap);
        if (job.cancelled) throw new Error('cancelled');
        await nextFrame();
        renderer.render(snap, s.ctx.bike(), input.state());
      } catch (e) { if (job.cancelled) throw e; /* best effort: the game still starts warm */ }
      return { gameId: game.id, profileId: profile.id, renderer, from, liveRun, resolveMs, host, attach };
    } catch {
      try { renderer?.unmount(); } catch { /* ignore */ }
      host.remove();
      return null;
    }
  })();
  pending = job;
  return job.promise;
}

/** Drop a background load that won't be used (the rider cancelled). */
export function cancelPrewarm() {
  const job = pending; pending = null;
  if (!job) return;
  job.cancelled = true;
  job.stop?.(); // (a game that knows how to; the others finish the step they are in first)
  void job.promise.then((w) => { if (w) disposeWarm(w); });
}

/** GameHost: the loaded game for this rider, if one is waiting (it is then GameHost's to unmount). */
export function takeWarmGame(gameId: string, profileId: string): Promise<WarmGame | null> | null {
  const job = pending;
  if (!job || job.gameId !== gameId || job.profileId !== profileId) return null;
  pending = null;
  return job.promise;
}

export function disposeWarm(w: WarmGame) {
  try { w.renderer.unmount(); } catch { /* ignore */ }
  w.host.remove();
}

/** Move the warmed layer into GameHost's mount, filling it. */
export function adoptWarm(w: WarmGame, mount: HTMLElement) {
  w.host.style.cssText = 'position:absolute;inset:0;overflow:hidden';
  w.host.removeAttribute('aria-hidden');
  mount.appendChild(w.host);
}
