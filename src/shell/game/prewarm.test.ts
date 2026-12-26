// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameContext, GameModule, Profile } from '../../contracts';
import { defaultProfile } from '../../progression';

vi.mock('../services', () => ({ hasConnectedController: () => false, input: { state: () => ({ held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0 }) } }));
vi.mock('../../live/client', async (load) => ({ ...(await load<typeof import('../../live/client')>()), resolveLiveRun: vi.fn() }));
import { live, resolveLiveRun, type LiveRun } from '../../live/client';
import { LiveStore } from '../../live/store';
import { adoptWarm, cancelPrewarm, prewarmGame, takeWarmGame } from './prewarm';

function fakeGame(id = 'fake') {
  const log: string[] = [];
  let send: ((a: unknown) => void) | undefined;
  const game = {
    id, title: 'Fake', blurb: '', tags: [], createSim: () => ({ step() {}, snapshot: () => ({ n: 1 }), isOver: () => false, summary: () => ({}) }),
    loadRenderer: async () => ({
      mount: (_el: HTMLElement, ctx: { send?: (a: unknown) => void }) => { log.push('mount'); send = ctx.send; },
      ready: async () => { log.push('ready'); },
      render: () => { log.push('render'); send?.({ type: 'hello' }); },
      unmount: () => { log.push('unmount'); },
    }),
  } as unknown as GameModule;
  return { game, log };
}
const profile: Profile = { ...defaultProfile('R'), id: 'p1' };

describe('prewarmGame', () => {
  it('mounts hidden, waits for ready, draws one frame, and hands it to GameHost once', async () => {
    const { game, log } = fakeGame();
    const w = await prewarmGame(game, profile);
    expect(log).toEqual(['mount', 'ready', 'render']);
    expect(w?.host.isConnected).toBe(true);
    expect(w?.host.style.opacity).toBe('0');
    expect(takeWarmGame('other', 'p1')).toBeNull();
    expect(await takeWarmGame('fake', 'p1')).toBe(w);
    expect(takeWarmGame('fake', 'p1')).toBeNull();
    const mount = document.createElement('div'); adoptWarm(w!, mount);
    expect(w!.host.parentElement).toBe(mount);
    expect(w!.host.style.opacity).toBe('');
  });
  it('replays what the warm-up frame sent once the real session attaches', async () => {
    const { game } = fakeGame();
    const w = await prewarmGame(game, profile);
    const got: unknown[] = [];
    w!.attach((a) => got.push(a));
    expect(got).toEqual([{ type: 'hello' }]);
  });
  it('a cancelled load is unmounted and removed', async () => {
    const { game, log } = fakeGame();
    const w = await prewarmGame(game, profile);
    cancelPrewarm(); await Promise.resolve(); await Promise.resolve();
    expect(log).toContain('unmount');
    expect(w!.host.isConnected).toBe(false);
    expect(takeWarmGame('fake', 'p1')).toBeNull();
  });
});

describe('prewarmGame with a live update taken', () => {
  const resolve = vi.mocked(resolveLiveRun);
  const pin = (pins: Partial<LiveRun['layers']>) => new LiveStore('p1').setPins('fake', { sim: null, render: null, tuning: null, ...pins });
  const run = (render: GameModule, over: Partial<LiveRun> = {}): LiveRun => ({ layers: { sim: null, render: 'v2', tuning: null }, sim: render, render, tuning: null, notes: [], ...over });
  let enabled = true;
  beforeEach(() => { localStorage.clear(); resolve.mockReset(); enabled = true; vi.spyOn(live, 'isEnabled').mockImplementation(() => enabled); });
  afterEach(() => { cancelPrewarm(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it('loads only the version the rider took, drawing its own sim with its own tuning', async () => {
    const builtIn = fakeGame(), v2 = fakeGame(), drawn: unknown[] = [];
    const createSim = vi.fn((ctx: GameContext) => { const speed = ctx.tuning.num('speed', 1, 0, 9); return { step() {}, snapshot: () => ({ speed: speed() }), isOver: () => false, summary: () => ({}) }; });
    const { loadRenderer } = v2.game;
    v2.game.loadRenderer = async () => ({ ...(await loadRenderer()), render: (snap: unknown) => { drawn.push(snap); } });
    const got = run(v2.game, { sim: { ...builtIn.game, createSim } as unknown as GameModule, tuning: { speed: { d: 5 } } });
    pin({ render: 'v2' }); resolve.mockResolvedValue(got);
    const w = await prewarmGame(builtIn.game, profile);
    expect(builtIn.log).toEqual([]);
    expect(v2.log).toEqual(['mount', 'ready']);
    expect(w?.from).toBe(v2.game);
    expect(w?.liveRun).toBe(got);
    expect(createSim).toHaveBeenCalledOnce();
    expect(drawn).toEqual([{ speed: 5 }]);
  });
  it.each([
    ['live updates are off', false, { sim: 'v2', render: 'v2' }], ['nothing is pinned', true, {}], ['only tuning is pinned', true, { tuning: 'v2' }],
  ])('starts loading the built-in game at once when %s', async (_when, on, pins) => {
    enabled = on; pin(pins); resolve.mockReturnValue(new Promise(() => {})); // no answer
    const { game } = fakeGame(), load = vi.spyOn(game, 'loadRenderer');
    const job = prewarmGame(game, profile);
    expect(load).toHaveBeenCalledOnce(); // in the same tick
    expect(await job).toMatchObject({ from: game, liveRun: null, resolveMs: 0 });
    expect(resolve).toHaveBeenCalledTimes(on && 'tuning' in pins ? 1 : 0); // numbers are asked for on the way, and not waited for
  });
  it('cancelled while resolving: nothing is loaded or left behind', async () => {
    const builtIn = fakeGame(), v2 = fakeGame();
    let done!: (r: LiveRun) => void;
    pin({ sim: 'v2' }); resolve.mockReturnValue(new Promise((r) => { done = r; }));
    const load = [vi.spyOn(builtIn.game, 'loadRenderer'), vi.spyOn(v2.game, 'loadRenderer')];
    const layers = document.querySelectorAll('.prewarm').length;
    const job = prewarmGame(builtIn.game, profile);
    expect(resolve).toHaveBeenCalledOnce();
    cancelPrewarm(); done(run(v2.game));
    expect(await job).toBeNull();
    load.forEach((l) => expect(l).not.toHaveBeenCalled());
    expect(document.querySelectorAll('.prewarm').length).toBe(layers);
  });
  it('gives up resolving after 8 s, loads the built-in game, and reports the wait apart from the load', async () => {
    vi.useFakeTimers();
    const { game, log } = fakeGame();
    pin({ render: 'v2' }); resolve.mockReturnValue(new Promise(() => {}));
    const job = prewarmGame(game, profile);
    await vi.advanceTimersByTimeAsync(7900);
    expect(log).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    const w = await job;
    expect(log).toEqual(['mount', 'ready', 'render']);
    expect(w).toMatchObject({ from: game, liveRun: null });
    expect(w!.resolveMs).toBeCloseTo(8000, -1);
  });
});
