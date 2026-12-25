// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameModule, GameRenderer, Profile } from '../../contracts';
import type { LiveHost } from '../../live/host';
import type { LiveVersion } from '../../live/types';
/** A ride in the shell that takes live updates: what each version's picture is told, in order, and whose picture the rider sees. */
const m = vi.hoisted(() => ({
  log: [] as string[], host: null as unknown, raf: null as null | FrameRequestCallback, system: null as null | ((a: string) => void), over: false, received: [] as unknown[], resized: null as null | (() => void),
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
/** A version's picture: logs what happens to it, holds up `ready` until told, and can break. It looks around its container on
 *  the way out, as Squadron does. */
function picture(name: string, breaks?: 'load' | 'mount' | 'ready') {
  let done!: () => void; const wait = new Promise<void>((r) => { done = r; });
  let box: HTMLElement, own: HTMLElement;
  const p = {
    done, size: null as unknown,
    game: { id: name, loadRenderer: async () => { if (breaks === 'load') throw new Error('no chunk'); return p.renderer; } } as unknown as GameModule,
    seen: () => own.isConnected && surface().contains(own) && box.style.opacity !== '0',
    renderer: {
      mount: (el, ctx) => {
        m.log.push(`${name} mount`); box = el; own = document.createElement('div'); own.className = 'art'; el.appendChild(own);
        if (breaks === 'mount') throw new Error('no graphics');
        ctx.send?.({ hello: name });
      },
      ready: async () => { if (name !== 'old') await wait; if (breaks === 'ready') throw new Error('no art'); m.log.push(`${name} ready`); },
      resize: (w, h) => { p.size = [w, h]; }, setInsets: () => {},
      render: () => { m.log.push(`${name} draws${p.seen() ? '' : ' unseen'}`); },
      ending: () => { m.log.push(`${name} ends`); return 5; },
      unmount: () => { m.log.push(`${name} unmount`); box?.querySelector('.art')?.remove(); },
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
  localStorage.clear(); Object.assign(m, { host: null, raf: null, over: false }); m.log.length = 0;
  // the shell's own loop runs by hand (drawn); anyone else's frames come by themselves
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { if (cb.length) m.raf = cb; else setTimeout(cb, 0); return 1; }); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { m.resized = cb; } observe() {} disconnect() {} });
  container = document.createElement('div'); document.body.appendChild(container);
});
afterEach(async () => { await act(async () => render(null, container)); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); live.feed = null; expect(document.querySelectorAll('.art')).toHaveLength(0); });

describe('a live art update', () => {
  it('keeps the old picture until the new one can draw, then trades them between two frames', async () => {
    const v1 = picture('v1'); await start('spinfu', { v1 });
    const told = apply('v1'); await settle();
    expect(m.log).toEqual(['v1 mount']); expect(v1.seen()).toBe(false); expect(m.received).toEqual([]); // nothing it says reaches the ride yet
    expect(await drawn()).toEqual(['old draws']);
    v1.done(); await settle();
    expect(m.log.filter((x) => !x.includes('draws'))).toEqual(['v1 mount', 'v1 ready', 'old unmount']);
    expect(await drawn()).toEqual(['v1 draws']); expect(m.received).toEqual([{ hello: 'v1' }]);
    expect(await told).toContain('art now on v1');
  });
  it.each(['load', 'mount', 'ready'] as const)('keeps the old picture when the new version breaks (%s), and takes a later one', async (breaks) => {
    await start('spinfu', { v1: picture('v1', breaks), v2: picture('v2') });
    const told = apply('v1'); pics.v1.done(); await settle();
    expect(await told).toMatch(/Couldn't apply v1: no /);
    expect(m.log).not.toContain('old unmount'); expect(document.querySelectorAll('.art')).toHaveLength(1);
    expect(await drawn()).toEqual(['old draws']);
    const next = apply('v2'); pics.v2.done(); await settle(); await next;
    expect(await drawn()).toEqual(['v2 draws']);
  });
  it('keeps the old picture when the new version never gets ready, and says so', async () => {
    await start('spinfu', { v1: picture('v1') });
    const timeout = vi.spyOn(globalThis, 'setTimeout'), told = apply('v1'); await settle();
    const limit = timeout.mock.calls.find(([, ms]) => (ms ?? 0) >= 60_000)!; expect(limit).toBeDefined();
    (limit[0] as () => void)(); await settle();
    expect(await told).toContain("Couldn't apply v1"); expect(m.log).toEqual(['v1 mount', 'v1 unmount']);
    pics.v1.done(); await settle(); expect(await drawn()).toEqual(['old draws']); // too late now
  });
  it('takes two updates in a row, one after the other', async () => {
    await start('spinfu', { v1: picture('v1'), v2: picture('v2') });
    const first = apply('v1'); await settle(); expect(await apply('v2')).toBe(''); // a tap while one is being built does nothing
    pics.v1.done(); await settle(); await first; expect(await drawn()).toEqual(['v1 draws']);
    const second = apply('v2'); await settle(); expect(await drawn()).toEqual(['v1 draws']);
    pics.v2.done(); await settle(); await second; expect(await drawn()).toEqual(['v2 draws']);
    expect(m.log.filter((x) => /mount/.test(x))).toEqual(['v1 mount', 'old unmount', 'v2 mount', 'v1 unmount']);
    expect(surface().children).toHaveLength(1);
  });
  it('drops the new one at once when the rider leaves while it is being built', async () => {
    await start('spinfu', { v1: picture('v1') });
    void apply('v1'); await settle();
    await act(async () => render(null, container)); await settle();
    expect(m.log).toEqual(['v1 mount', 'old unmount', 'v1 unmount']); expect(document.querySelectorAll('.art')).toHaveLength(0);
    pics.v1.done(); await settle(); expect(m.log.filter((x) => x === 'v1 unmount')).toHaveLength(1);
  });
  it('leaves the ending to the picture that is playing it', async () => {
    await start('spinfu', { v1: picture('v1') });
    void apply('v1'); await settle(); m.over = true; await drawn(1); expect(m.log).toContain('old ends');
    pics.v1.done(); await settle();
    expect(m.log).toContain('v1 unmount'); expect(m.log).not.toContain('old unmount'); expect(await drawn()).toEqual(['old draws']);
  });
  it('works while paused, and gives the new picture the size the screen has by then', async () => {
    await start('spinfu', { v1: picture('v1') });
    await act(async () => m.system!('pause')); const told = apply('v1'); await settle();
    Object.defineProperties(surface(), { clientWidth: { value: 820 }, clientHeight: { value: 1180 } }); m.resized!(); expect(pics.old.size).toEqual([820, 1180]);
    pics.v1.done(); await settle(); await told;
    expect(pics.v1.size).toEqual([820, 1180]); expect(await drawn()).toEqual(['v1 draws']);
  });
  it('removes the old picture first in a game too big to be in memory twice', async () => {
    await start('towerdefense', { v1: picture('v1') });
    const told = apply('v1'); await settle();
    expect(m.log).toEqual(['old unmount', 'v1 mount']); expect(await drawn()).toEqual([]);
    pics.v1.done(); await settle(); await told; expect(await drawn()).toEqual(['v1 draws']);
  });
});
