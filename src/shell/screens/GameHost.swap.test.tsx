// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameModule, GameRenderer, Profile } from '../../contracts';
import type { LiveHost } from '../../live/host';
import type { LiveVersion } from '../../live/types';
/** A ride in the shell that takes live updates: what each version's renderer is told, in order, and what the rider sees. */
const m = vi.hoisted(() => ({
  log: [] as string[], host: null as unknown, raf: null as null | FrameRequestCallback, system: null as null | ((a: string) => void), over: false, received: [] as unknown[], resized: null as null | (() => void), live: 0,
}));
const session = { frame: vi.fn(), idle: () => new Set(), pause: vi.fn(), resume: vi.fn(), ctx: { bike: () => ({}), clock: { now: () => 0 } }, sim: { snapshot: () => ({ n: 1 }), isOver: () => m.over, receive: (a: unknown) => { m.received.push(a); } } };
vi.mock('../services', () => ({ startSession: () => session, previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, mediaEngine: vi.fn(), hasConnectedController: () => false, onSystem: (fn: (a: string) => void) => { m.system = fn; return () => {}; }, debugActions: { panic: vi.fn() }, input: { attachKeyboard: () => () => {}, attachGamepad: () => () => {}, attachTouch: () => () => {}, state: () => ({}) } }));
vi.mock('../fakeKeysDom', () => ({ attachFakeKeys: () => () => {} }));
vi.mock('../hud/HudLayer', () => ({ HudLayer: () => null, PauseHistory: () => null }));
vi.mock('./PauseMenu', () => ({ pauseTailStart: () => 5, PauseMenu: () => null }));
vi.mock('../game/controlsSeen', () => ({ controlsSignature: () => 's', needsControls: () => false, playControls: () => [] }));
vi.mock('../components/Toasts', () => ({ toast: vi.fn(), achievementToast: vi.fn() }));
vi.mock('../../audio/sfx', () => ({ duckAmbient: vi.fn(), play: vi.fn(), unlockAudio: vi.fn() }));
vi.mock('../../live/ui', () => ({ LiveChip: ({ host }: { host: unknown }) => { m.host = host; return null; }, LiveVersions: () => null }));
import { live } from '../../live/client';
import { GameHost } from './GameHost';

const surface = () => container.querySelector<HTMLElement>('.mount')!;
/** The old picture, held up while the next renderer is built. */
const held = () => surface().querySelector<HTMLElement>('[inert]')?.textContent ?? null;
/** A version's renderer: logs what happens to it, holds up `ready` until told, and can break. */
function picture(name: string, breaks?: 'load' | 'mount' | 'ready') {
  let done!: () => void; const wait = new Promise<void>((r) => { done = r; });
  let own: HTMLElement;
  const p = {
    done, size: null as unknown,
    game: { id: name, loadRenderer: async () => { if (breaks === 'load') throw new Error('no chunk'); return p.renderer; } } as unknown as GameModule,
    renderer: {
      mount: (el, ctx) => {
        m.log.push(`${name} mount`); own = document.createElement('div'); own.className = 'art'; own.innerHTML = '<p></p><canvas></canvas>'; el.appendChild(own); m.live++;
        if (breaks === 'mount') throw new Error('no graphics');
        ctx.send?.({ hello: name });
      },
      ready: async () => { if (name !== 'old') await wait; if (breaks === 'ready') throw new Error('no art'); m.log.push(`${name} ready`); },
      resize: (w, h) => { p.size = [w, h]; }, setInsets: () => {},
      render: () => { own.firstElementChild!.textContent = `${name} drawn`; m.log.push(`${name} draws`); },
      unmount: () => { m.log.push(`${name} unmount`); own.remove(); m.live--; },
    } as GameRenderer,
  };
  return p;
}
let container: HTMLDivElement, pics: Record<string, ReturnType<typeof picture>>, now = 0;
const version = (short: string): LiveVersion => ({ sha: short, short, message: '', time: 0, base: '', shell: '', games: { [gameId]: { entry: 'e', sim: 's', render: short, tuning: 't', snapshot: 1 } } });
let gameId = 'spinfu';
/** The shell's loop runs `n` pictures; whose they are, without repeats. */
async function drawn(n = 3) {
  const from = m.log.length;
  await act(async () => { for (let i = 0; i < n; i++) { now += 16; m.raf!(now); } });
  return [...new Set(m.log.slice(from).filter((x) => x.includes('draws')))];
}
const settle = () => act(async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); });
/** Tap Apply on a version; resolves (when it is done) with the line the rider reads. */
const apply = (short: string) => (m.host as LiveHost).apply(live.feed!.versions.find((v) => v.short === short)!, true);
async function start(id: string, versions: Record<string, ReturnType<typeof picture>>) {
  gameId = id; pics = { old: picture('old'), ...versions }; const game = pics.old.game; game.id = id; game.title = 'Game';
  live.feed = { versions: Object.keys(versions).map(version) };
  vi.spyOn(live, 'isEnabled').mockReturnValue(true); vi.spyOn(live, 'tuning').mockResolvedValue({});
  vi.spyOn(live, 'module').mockImplementation(async (v) => pics[v.short].game);
  await act(async () => { render(<GameHost game={game} profile={{ id: 'p', level: 1, settings: {}, gameData: {} } as unknown as Profile} onQuit={() => {}} onAbandon={() => {}} onRestart={() => {}} onSave={() => {}} />, container); });
  await settle(); now = performance.now(); expect(await drawn()).toEqual(['old draws']); m.log.length = 0; m.received.length = 0;
}
beforeEach(() => {
  localStorage.clear(); Object.assign(m, { host: null, raf: null, over: false, live: 0 }); m.log.length = 0;
  // the shell's own loop runs by hand (drawn); anyone else's frames come by themselves
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { if (cb.length) m.raf = cb; else setTimeout(cb, 0); return 1; }); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => type === '2d' ? { drawImage: () => {} } : null) as never);
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { m.resized = cb; } observe() {} disconnect() {} });
  container = document.createElement('div'); document.body.appendChild(container);
});
afterEach(async () => { await act(async () => render(null, container)); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); live.feed = null; expect(m.live).toBe(0); });

const steps = () => m.log.filter((x) => !x.includes('draws'));
describe('a live art update', () => {
  it.each(['spinfu', 'towerdefense'])('holds the old picture up while the new renderer is built, one renderer at a time (%s)', async (id) => {
    const v1 = picture('v1'); await start(id, { v1 }); const canvas = surface().querySelector('canvas')!, widthAt: number[] = [];
    const { mount } = v1.renderer; v1.renderer.mount = (el, ctx) => { widthAt.push(canvas.width); mount(el, ctx); };
    const told = apply('v1'); await settle();
    expect(m.log).toEqual(['old draws', 'old unmount', 'v1 mount']); // drawn once more to be copied, then gone before the next one comes
    expect(m.live).toBe(1); expect(held()).toBe('old drawn'); expect(await drawn()).toEqual([]);
    expect(widthAt).toEqual([1]); expect(surface().querySelector<HTMLCanvasElement>('[inert] canvas')!.width).toBe(300); // the old canvas is empty by then, its copy is not
    v1.done(); await settle();
    expect(await told).toContain('art now on v1'); expect(held()).toBeNull(); expect(surface().style.isolation).toBe('');
    expect(await drawn()).toEqual(['v1 draws']); expect(surface().textContent).toBe('v1 drawn');
  });
  it('keeps drawing the old one when the new version does not even load', async () => {
    await start('spinfu', { v1: picture('v1', 'load') });
    expect(await apply('v1')).toContain("Couldn't apply v1: no chunk"); await settle();
    expect(m.log).toEqual([]); expect(held()).toBeNull(); expect(await drawn()).toEqual(['old draws']);
  });
  it.each(['mount', 'ready'] as const)('goes back to the built-in one when the new version breaks (%s), and takes a later one', async (breaks) => {
    await start('spinfu', { v1: picture('v1', breaks), v2: picture('v2') });
    const told = apply('v1'); await settle(); if (breaks === 'ready') expect(held()).toBe('old drawn');
    pics.v1.done(); await settle();
    expect(await told).toMatch(/Couldn't apply v1: no /);
    expect(steps()).toEqual(['old unmount', 'v1 mount', 'v1 unmount', 'old mount', 'old ready']); expect(surface().querySelectorAll('.art')).toHaveLength(1);
    expect(held()).toBeNull(); expect(await drawn()).toEqual(['old draws']);
    const next = apply('v2'); pics.v2.done(); await settle(); await next;
    expect(await drawn()).toEqual(['v2 draws']);
  });
  it('goes back to the built-in one when the new version never gets ready, and says so', async () => {
    await start('spinfu', { v1: picture('v1') });
    const timeout = vi.spyOn(globalThis, 'setTimeout'), told = apply('v1'); await settle();
    const limit = timeout.mock.calls.find(([, ms]) => (ms ?? 0) >= 60_000)!; expect(limit).toBeDefined();
    (limit[0] as () => void)(); await settle();
    expect(await told).toContain("Couldn't apply v1"); expect(held()).toBeNull(); expect(await drawn()).toEqual(['old draws']);
    expect(timeout.mock.calls.filter(([, ms]) => (ms ?? 0) >= 60_000)).toHaveLength(1); // the built-in one is the last there is: it gets all the time it needs
    pics.v1.done(); await settle(); expect(await drawn()).toEqual(['old draws']); expect(m.live).toBe(1); // too late now
  });
  it('lets go of the picture when the built-in one breaks as well', async () => {
    await start('spinfu', { v1: picture('v1', 'ready') });
    const told = apply('v1'); await settle(); expect(held()).toBe('old drawn');
    pics.old.game.loadRenderer = async () => { throw new Error('gone too'); }; pics.v1.done(); await settle();
    expect(await told).toContain('no art'); expect(held()).toBeNull(); expect(m.live).toBe(0);
  });
  it('takes two updates in a row, one after the other', async () => {
    await start('spinfu', { v1: picture('v1'), v2: picture('v2') });
    const first = apply('v1'); await settle(); expect(await apply('v2')).toBe(''); // a tap while one is being built does nothing
    pics.v1.done(); await settle(); await first; expect(await drawn()).toEqual(['v1 draws']);
    const second = apply('v2'); await settle(); expect(held()).toBe('v1 drawn');
    pics.v2.done(); await settle(); await second; expect(await drawn()).toEqual(['v2 draws']);
    expect(steps().filter((x) => /mount/.test(x))).toEqual(['old unmount', 'v1 mount', 'v1 unmount', 'v2 mount']);
    expect(surface().children).toHaveLength(1);
  });
  it('drops one still being built when a newer change overtakes it', async () => { // Dynamo's logic arriving at its checkpoint
    await start('spinfu', { v1: picture('v1'), v2: picture('v2') });
    const first = apply('v1'); await settle(); (m.host as LiveHost).busy = false; const second = apply('v2'); await settle();
    expect(m.live).toBe(1); expect(held()).toBe('old drawn');
    pics.v1.done(); await settle(); await first; expect(held()).toBe('old drawn'); expect(await drawn()).toEqual([]); // the first one no longer counts
    pics.v2.done(); await settle(); await second; expect(await drawn()).toEqual(['v2 draws']); expect(held()).toBeNull();
  });
  it('leaves no renderer behind when the rider goes while one is being built', async () => {
    await start('spinfu', { v1: picture('v1') });
    void apply('v1'); await settle(); expect(m.live).toBe(1); const canvas = surface().querySelector<HTMLCanvasElement>(':scope > :not([inert]) canvas')!;
    await act(async () => render(null, container)); await settle(); expect(canvas.width).toBe(1); // and what it had loaded so far is given back
    expect(steps()).toEqual(['old unmount', 'v1 mount', 'v1 unmount']);
    pics.v1.done(); await settle(); expect(m.log.filter((x) => x === 'v1 unmount')).toHaveLength(1);
  });
  it('works while paused, and gives the new renderer the size the screen has by then', async () => {
    await start('spinfu', { v1: picture('v1') });
    await act(async () => m.system!('pause')); const told = apply('v1'); await settle(); expect(held()).toBe('old drawn');
    Object.defineProperties(surface(), { clientWidth: { value: 820 }, clientHeight: { value: 1180 } }); m.resized!();
    pics.v1.done(); await settle(); await told;
    expect(pics.v1.size).toEqual([820, 1180]); expect(await drawn()).toEqual(['v1 draws']);
  });
});
