// Browser side of live updates: poll the feed, fetch version manifests, import a version's game module, and
// resolve which code a game starts with. Off unless the rider turns on Settings → Live updates.
import type { GameModule, GameRenderer, Profile } from '../contracts';
import { findVersion, type Layers } from './feed';
import { LiveStore } from './store';
import type { LiveFeed, LiveManifest, LiveVersion, TuneDefault } from './types';

const FEED_URL: string = import.meta.env?.VITE_LIVE_FEED || 'https://live-wattcade.brian-t-bland.workers.dev/live/feed.json';
/** The commit the running app was built from (deploys set it); null in dev. */
export const BUILD_SHA: string | null = import.meta.env?.VITE_BUILD_SHA || null;
const POLL_MS = 20_000;
/**
 * How long a start waits for the feed, a version's code, its drawing code and its pictures before it goes on without: a
 * server that takes a request and never answers must not hold up a ride. A slow line (750 kbit/s, 300 ms) needs at most
 * 1.4 s and 3.1 s for the first two, and 18 s for the other two together.
 */
const FEED_MS = 4000, CODE_MS = 7500, DRAW_MS = 30_000, ART_MS = 90_000;
class NoAnswer extends Error {}
/** When a request was made. A later start waits only for the rest of its time, and uses an answer that came after all. */
const asked = new WeakMap<Promise<unknown>, number>();
function inTime<T>(p: Promise<T>, ms: number): Promise<T> {
  const now = performance.now(), since = asked.get(p) ?? now, late = () => { asked.set(p, -Infinity); return new NoAnswer('no answer'); };
  asked.set(p, since);
  if (since + ms <= now) return Promise.race([p, Promise.reject(late())]);
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(late()), since + ms - now); })]).finally(() => clearTimeout(timer));
}

/** Versions whose art didn't come in time: starts do without it until it has. */
const lateArt = new WeakSet<GameModule>();
/** `mod`, but with a renderer that fails to load, instead of never being ready, when its server goes silent. */
function artInTime(mod: GameModule): GameModule {
  const wait = <T>(p: Promise<T>, ms: number) => inTime(p, ms).catch((e: unknown) => {
    if (!(e instanceof NoAnswer)) throw e;
    const came = () => { lateArt.delete(mod); };
    lateArt.add(mod); p.then(came, came);
    throw new Error("This version's art didn't load (no answer). Go back and start again to ride with the built-in one.");
  });
  return { ...mod, loadRenderer: async () => {
    const r = await wait(mod.loadRenderer(), DRAW_MS), ready = r.ready?.bind(r), prepare = r.prepare?.bind(r);
    if (ready) r.ready = () => wait(Promise.resolve(ready()), ART_MS);
    if (prepare) r.prepare = (snapshot) => inTime(Promise.resolve(prepare(snapshot)), ART_MS); // a start goes on without it
    return r;
  } };
}

type Listener = () => void;

async function fetchFeed(cache: RequestCache): Promise<string> {
  const r = await fetch(FEED_URL, { cache, signal: AbortSignal.timeout?.(POLL_MS) }); // an answer that never comes must not end the polling
  if (!r.ok) throw new Error(`feed ${r.status}`);
  const text = await r.text();
  if (!text) throw new Error('feed empty');
  return text;
}

class LiveClient {
  feed: LiveFeed | null = null;
  error = '';
  private enabled = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<Listener>();
  private manifests = new Map<string, Promise<LiveManifest>>();
  private modules = new Map<string, Promise<GameModule>>();
  private inflight: Promise<LiveFeed | null> | null = null;
  /** The feed as last received and parsed, to spot an unchanged one. */
  private text = '';
  /** The rider closed the "app update" notice: it stays closed until the page reloads (which takes the update). */
  shellDismissed = false;

  isEnabled() { return this.enabled; }
  /** Follow the profile's setting: start or stop polling. */
  setEnabled(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (on) { void this.poll(); this.timer = setInterval(() => { if (typeof document === 'undefined' || !document.hidden) void this.poll(); }, POLL_MS); }
    this.emit();
  }
  dismissShell() { this.shellDismissed = true; this.emit(); }
  subscribe(cb: Listener): () => void { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  private emit() { this.listeners.forEach((l) => l()); }

  poll(): Promise<LiveFeed | null> {
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      try {
        // Revalidate: an unchanged feed comes back as an empty 304 and the browser hands over its stored copy. Old WebKit
        // could show that as an empty body (bugs.webkit.org/show_bug.cgi?id=216125), so a failure gets one full download.
        const text = await fetchFeed('no-cache').catch(() => fetchFeed('no-store'));
        let changed = false;
        if (text !== this.text) {
          const feed = JSON.parse(text) as LiveFeed;
          changed = JSON.stringify(feed.versions.map((v) => [v.sha, v.checks])) !== JSON.stringify(this.feed?.versions.map((v) => [v.sha, v.checks])); // checks change after CI
          this.feed = feed; this.text = text;
        }
        const failed = this.error; this.error = '';
        if (changed || failed) this.emit();
      } catch (e) { const msg = e instanceof Error ? e.message : String(e); if (msg !== this.error) { this.error = msg; this.emit(); } }
      finally { this.inflight = null; }
      return this.feed;
    })();
    asked.set(this.inflight, performance.now());
    return this.inflight;
  }

  /** The feed, fetching it first if there isn't one yet (gives up `ms` after it was asked for). */
  async ready(ms = FEED_MS): Promise<LiveFeed | null> {
    return this.feed ?? inTime(this.poll(), ms).catch(() => null);
  }

  manifest(v: LiveVersion): Promise<LiveManifest> {
    let p = this.manifests.get(v.sha);
    if (!p) {
      p = fetch(`${v.base}live/manifest.json`).then((r) => { if (!r.ok) throw new Error(`manifest ${r.status}`); return r.json() as Promise<LiveManifest>; });
      p.catch(() => this.manifests.delete(v.sha));
      this.manifests.set(v.sha, p);
    }
    return p;
  }
  async tuning(v: LiveVersion, gameId: string): Promise<Record<string, TuneDefault>> { return (await this.manifest(v)).tuning[gameId] ?? {}; }

  /** A version's copy of a game (its sim and its renderer). */
  module(v: LiveVersion, gameId: string): Promise<GameModule> {
    const key = `${v.sha}:${gameId}`;
    let p = this.modules.get(key);
    if (!p) {
      const entry = v.games[gameId]?.entry;
      if (!entry) return Promise.reject(new Error(`${gameId} isn't in ${v.short}`));
      installWorkerShim();
      requestCorsFrom(v.base);
      p = import(/* @vite-ignore */ `${v.base}${entry}`).then((m: { module?: GameModule }) => {
        if (!m.module || m.module.id !== gameId) throw new Error(`${v.short} has no ${gameId} module`);
        return m.module;
      });
      p.catch(() => this.modules.delete(key));
      this.modules.set(key, p);
    }
    return p;
  }
}

export const live = new LiveClient();

/**
 * Where live.yml published the running build's own copy (alias c-<sha8>, next to the feed's live- alias), or null
 * (dev, or a feed host that isn't a workers.dev alias).
 */
export function buildVersionBase(sha: string | null = BUILD_SHA, feedUrl: string = FEED_URL): string | null {
  if (!sha) return null;
  try {
    const u = new URL(feedUrl);
    if (!u.hostname.startsWith('live-')) return null;
    return `${u.protocol}//c-${sha.slice(0, 8)}-${u.hostname.slice(5)}/`;
  } catch { return null; }
}

/** True for the errors a browser gives when a module script, its chunk or its stylesheet can't be fetched. */
export function isChunkLoadError(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /dynamically imported module|module script|Importing a module|error loading dynamically|Load failed|Failed to fetch|Unable to preload CSS/i.test(m);
}

/** There is no connection right now: worth waiting for. */
export class NoConnection extends Error {}
/** Load a game's renderer. Without a connection, wait for it (`onWait`) and try again, until `gone()`. */
export async function loadWhenOnline(game: GameModule, gone: () => boolean, onWait: () => void): Promise<GameRenderer> {
  for (let ms = 1000; ; ms = Math.min(5000, ms * 2)) {
    try { return await game.loadRenderer(); } catch (e) {
      if (!(e instanceof NoConnection) || gone()) throw e;
      onWait();
      await new Promise((r) => setTimeout(r, ms));
      if (gone()) throw e;
    }
  }
}

/** Does the app's own site answer? (A version that is gone fails like a dead line does: its host answers without CORS headers.) */
const online = () => fetch('/', { method: 'HEAD', cache: 'no-store' }).then(() => true, () => false);

const buildCopies = new Map<string, Promise<GameModule>>();
/** This build's own copy of a game, from its version URL (which no later deploy replaces). */
function buildCopy(gameId: string, base: string): Promise<GameModule> {
  let p = buildCopies.get(gameId);
  if (!p) {
    const manifest = () => fetch(`${base}live/manifest.json`);
    p = manifest().catch(async () => {
      if (!await online()) throw new NoConnection();
      return manifest().catch(() => { throw new Error('manifest out of reach'); });
    })
      .then((r) => { if (!r.ok) throw new Error(`manifest ${r.status}`); return r.json() as Promise<LiveManifest>; })
      .then((v) => live.module(v, gameId));
    p.catch(() => buildCopies.delete(gameId));
    buildCopies.set(gameId, p);
  }
  return p;
}

/**
 * A deploy replaces the site's hashed chunks, so an app opened before it can't import a game's renderer any more. And a
 * browser never asks again for a module it failed to get once, nor does Vite for a stylesheet. So after one failure, load
 * the same build's copy from its version URL instead; if that fails too, say a reload is needed, or (NoConnection) that
 * it can be tried again.
 */
export function keepRenderersLoadable(games: GameModule[], base: string | null = buildVersionBase()) {
  if (!base) return;
  for (const g of games) {
    const own = g.loadRenderer.bind(g);
    let broken: unknown;
    g.loadRenderer = () => (broken ? Promise.reject(broken) : own()).catch(async (e: unknown) => {
      if (!isChunkLoadError(e)) throw e;
      broken = e;
      try { return await (await buildCopy(g.id, base)).loadRenderer(); } catch (e2) {
        if (e2 instanceof NoConnection) throw new NoConnection(`${g.title} couldn't load: no connection.`);
        console.warn(`[live] ${g.id}: built-in renderer and this build's published copy both failed`, e, e2);
        throw new Error(`${g.title} couldn't load: ${isChunkLoadError(e2) ? 'the connection dropped' : 'the app was updated since this page opened'}. Reload to play it.`);
      }
    });
  }
}

export interface LiveRun {
  /** Layers the game starts with (missing versions fall back to built-in). */
  layers: Layers;
  sim: GameModule; render: GameModule;
  tuning: Record<string, TuneDefault> | null;
  notes: string[];
}

/** Resolve the code a game starts with from its pins (null when live updates are off or nothing is pinned). */
export async function resolveLiveRun(game: GameModule, profile: Profile): Promise<LiveRun | null> {
  const pins = new LiveStore(profile.id).game(game.id).pins;
  if (!pins.sim && !pins.render && !pins.tuning) return null;
  const feed = await live.ready();
  const notes: string[] = [];
  const layers: Layers = { sim: null, render: null, tuning: null };
  // each layer can come from another version: all are asked for at once, so that the waits below run side by side
  const code = (v: LiveVersion) => inTime(live.module(v, game.id), CODE_MS), tuned = (v: LiveVersion) => inTime(live.manifest(v), CODE_MS);
  const [sv, rv, tv] = [pins.sim, pins.render, pins.tuning].map((sha) => findVersion(feed, sha));
  for (const p of [sv && code(sv), rv && code(rv), tv && tuned(tv)]) p?.catch(() => { /* handled below */ });
  const load = async (sha: string | null, what: string): Promise<GameModule | null> => {
    if (!sha) return null;
    const v = findVersion(feed, sha);
    if (!v) { notes.push(`${what} ${sha.slice(0, 7)} ${feed ? "isn't in the feed any more" : "didn't load (no list of versions)"}: using the built-in one`); return null; }
    try {
      const m = await code(v);
      if (what === 'Art' && lateArt.has(m)) throw new NoAnswer('no answer');
      return m;
    } catch (e) { notes.push(`${what} ${v.short} didn't load (${e instanceof Error ? e.message : e}): using the built-in one`); return null; }
  };
  let simMod = await load(pins.sim, 'Logic');
  if (simMod) layers.sim = pins.sim;
  let renderMod = await load(pins.render, 'Art');
  if (renderMod) layers.render = pins.render;
  const fmt = (m: GameModule) => m.snapshotFormat ?? 1;
  if (simMod && lateArt.has(simMod) && fmt(renderMod ?? game) !== fmt(simMod)) {
    notes.push('The art that matches the logic is still missing: using the built-in game');
    simMod = renderMod = null; layers.sim = layers.render = null;
  }
  if (fmt(renderMod ?? game) !== fmt(simMod ?? game)) {
    notes.push('Art and logic versions draw different snapshots: using the art that matches the logic');
    renderMod = simMod; layers.render = layers.sim;
  }
  let tuning: Record<string, TuneDefault> | null = null;
  if (tv) { try { await tuned(tv); tuning = await live.tuning(tv, game.id); layers.tuning = tv.sha; } catch { notes.push(`Tuning ${tv.short} didn't load: using built-in values`); } }
  const sim = simMod ? { ...game, createSim: simMod.createSim.bind(simMod) } : game;
  const render = renderMod ? artInTime(renderMod) : game;
  return { layers, sim, render, tuning, notes };
}

let shimmed = false;
/** Module workers must be same-origin; a version's renderer that starts one gets a same-origin blob that imports it. */
function installWorkerShim() {
  if (shimmed || typeof window === 'undefined' || typeof Worker === 'undefined') return;
  shimmed = true;
  const Native = window.Worker;
  class LiveWorker extends Native {
    constructor(url: string | URL, opts?: WorkerOptions) {
      const abs = new URL(String(url), location.href);
      if (abs.origin === location.origin || abs.protocol === 'blob:' || abs.protocol === 'data:') { super(url, opts); return; }
      const src = opts?.type === 'module' ? `import ${JSON.stringify(abs.href)};` : `importScripts(${JSON.stringify(abs.href)});`;
      super(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), opts);
    }
  }
  window.Worker = LiveWorker as typeof Worker;
}

const corsOrigins = new Set<string>();
let imagesShimmed = false;
/**
 * A version's renderer loads its art from the version's own origin. A cross-origin image without `crossOrigin` taints
 * any canvas it's drawn on, and the renderer's next getImageData throws a SecurityError ("The operation is insecure"
 * in Safari). So images and media from version origins are requested with CORS (every version serves ACAO *).
 * Other origins are left alone: the shell's own cross-origin images may not send CORS headers.
 */
export function requestCorsFrom(base: string) {
  try { corsOrigins.add(new URL(base).origin); } catch { return; }
  if (imagesShimmed || typeof window === 'undefined') return;
  imagesShimmed = true;
  for (const proto of [window.HTMLImageElement?.prototype, window.HTMLMediaElement?.prototype]) {
    const d = proto && Object.getOwnPropertyDescriptor(proto, 'src');
    if (!proto || !d?.set || !d.get) continue;
    const set = d.set;
    Object.defineProperty(proto, 'src', {
      ...d,
      set(this: HTMLImageElement | HTMLMediaElement, v: string) {
        if (this.crossOrigin === null) { try { if (corsOrigins.has(new URL(String(v), location.href).origin)) this.crossOrigin = 'anonymous'; } catch { /* not a URL */ } }
        set.call(this, v);
      },
    });
  }
}
