// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { GameModule, GameRenderer, Profile } from '../../contracts';
const mocks = vi.hoisted(() => ({
  session: { frame: vi.fn(), idle: vi.fn(() => new Set()), pause: vi.fn(), resume: vi.fn(), ctx: { bike: vi.fn((): { activeSeconds?: number } => ({})) }, sim: { snapshot: () => ({}), isOver: () => false, inMenu: vi.fn(() => false), menuActions: vi.fn((): import('../../contracts').GameMenuAction[] => []), receive: vi.fn() } },
  raf: vi.fn((_cb: FrameRequestCallback) => 1), panic: vi.fn(), system: null as null | ((action: string) => void), quit: vi.fn(), abandon: vi.fn(),
}));
vi.mock('../services', () => ({ startSession: () => mocks.session, previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, mediaEngine: vi.fn(), hasConnectedController: () => false, onSystem: (fn: (action: string) => void) => { mocks.system = fn; return () => {}; }, debugActions: { panic: mocks.panic }, input: { attachKeyboard: () => () => {}, attachGamepad: () => () => {}, attachTouch: () => () => {}, state: () => ({}) } }));
vi.mock('../fakeKeysDom', () => ({ attachFakeKeys: () => () => {} }));
vi.mock('../hud/HudLayer', () => ({ HudLayer: () => null }));
vi.mock('./PauseMenu', () => ({ pauseTailStart: (tips: boolean) => (tips ? 6 : 5), PauseMenu: ({ onQuit, quitLabel = 'Finish ride', extensions, onExtension }: { onQuit: () => void; quitLabel?: string; extensions: import('../../contracts').GameMenuAction[]; onExtension: (action: unknown) => void }) => h('div', {}, extensions.map(entry => h('button', { onClick: () => onExtension(entry.action) }, entry.label)), h('button', { onClick: onQuit }, quitLabel)) }));
vi.mock('../game/GameIntro', () => ({ GameIntro: ({onStart,count}: {onStart:()=>void;count:number|null}) => count != null ? h('div',{'data-count':count},count) : h('button',{onClick:onStart},'Start game'), IntroHelp: () => null }));
vi.mock('../components/Toasts', () => ({ toast: vi.fn(), achievementToast: vi.fn() }));
vi.mock('../../debug/flag', () => ({ loadFlag: () => false, saveFlag: vi.fn() }));
vi.mock('../../audio/sfx', () => ({ duckAmbient: vi.fn(), play: vi.fn(), unlockAudio: vi.fn() }));
vi.mock('../../live/client', async (load) => { const m = await load<typeof import('../../live/client')>(); return { ...m, resolveLiveRun: vi.fn(m.resolveLiveRun) }; });
import { GameHost } from './GameHost';
import { live, resolveLiveRun } from '../../live/client';
import { LiveStore } from '../../live/store';
import type { LiveVersion } from '../../live/types';
import { cancelPrewarm, prewarmGame } from '../game/prewarm';
import { MediaTimings } from '../../media/online/timing';
import type { MediaRun } from '../types';
import { HUD_LAYOUT_EVENT } from '../hud/insets';
let container: HTMLDivElement;
let resolveReady: () => void, rejectReady: (error: Error) => void;
let renderer: GameRenderer;
async function mount(id = 'towerdefense', diagnostics?: { debugStats: boolean; timings: MediaTimings }, over: Partial<Parameters<typeof GameHost>[0]> = {}) {
  const ready = new Promise<void>((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
  renderer = {mount:vi.fn(),setInsets:vi.fn(),render:vi.fn(),unmount:vi.fn(),ready:()=>ready};
  const game = {id,title:'Dynamo Defense',loadRenderer:async()=>renderer} as unknown as GameModule;
  await act(async()=>{render(<GameHost game={game} profile={{level:1,settings:{debugStats:diagnostics?.debugStats}} as Profile} media={diagnostics ? {timings:diagnostics.timings} as MediaRun : undefined} onQuit={mocks.quit} onAbandon={mocks.abandon} onRestart={()=>{}} onSave={()=>{}} {...over} />,container);});
}
beforeEach(()=>{
  vi.clearAllMocks(); mocks.session.ctx.bike.mockReturnValue({}); mocks.session.sim.inMenu.mockReturnValue(false); mocks.session.sim.menuActions.mockReturnValue([]);
  vi.stubGlobal('requestAnimationFrame',mocks.raf); vi.stubGlobal('cancelAnimationFrame',vi.fn());
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}});
  container=document.createElement('div');document.body.appendChild(container);
});
afterEach(async()=>{await act(async()=>render(null,container));container.remove();vi.unstubAllGlobals();});
it('keeps opt-in media timings available outside buffering without a false busy state', async () => {
  const timings = new MediaTimings();
  await mount('towerdefense', { debugStats: true, timings });
  await act(async () => resolveReady());
  const stats = container.querySelector<HTMLDetailsElement>('.game-message .ui-panel .media-timing-stats');
  expect(stats).not.toBeNull();
  expect(stats!.open).toBe(false);
  expect(container.querySelector('.game-message [aria-busy="true"]')).toBeNull();
  expect(container.querySelector('.game-message .music-buffer-progress')).toBeNull();
  await mount('towerdefense', { debugStats: false, timings });
  expect(container.querySelector('.game-message')).toBeNull();
});

describe('renderer loading gate',()=>{
  it('keeps the guide visible beyond the old automatic-start deadline',async()=>{
    await mount();await act(async()=>resolveReady());
    const loop=mocks.raf.mock.calls.at(-1)![0] as unknown as FrameRequestCallback;
    const start=performance.now();
    for(let i=1;i<=44;i++)await act(async()=>loop(start+i*250));
    expect(container.textContent).toContain('Start game');expect(container.querySelector('[data-count]')).toBeNull();
    expect(mocks.session.frame).not.toHaveBeenCalled();
  });
  it('teaches gameplay controls before a built-in loadout, then says GO when the loadout closes',async()=>{
    mocks.session.sim.inMenu.mockReturnValue(true);await mount();await act(async()=>resolveReady());
    expect(container.textContent).toContain('Start game');
    const loop=mocks.raf.mock.calls.at(-1)![0] as unknown as FrameRequestCallback;
    const start=performance.now();
    mocks.session.idle.mockReturnValueOnce(new Set(['a']));
    await act(async()=>loop(start+100)); // A on the card opens the game's menu, not GO
    expect(container.textContent).not.toContain('Start game');expect(container.querySelector('[data-count]')).toBeNull();
    expect(mocks.panic).not.toHaveBeenCalledWith(false);
    await act(async()=>loop(start+200));
    expect(mocks.session.frame).toHaveBeenCalled(); // the menu runs, trainer still neutral
    mocks.session.sim.inMenu.mockReturnValue(false);
    await act(async()=>loop(start+300));
    expect(container.textContent).not.toContain('Start game'); expect(container.querySelector('[data-count]')).toBeNull(); // GO: no 3-2-1, no splash
    expect(mocks.panic).toHaveBeenLastCalledWith(false);
  });
  it('skips the controls card once the rider has seen these controls',async()=>{
    const seen = vi.fn();
    const { controlsSignature } = await import('../game/controlsSeen');
    const profile = {level:1,settings:{controlsSeen:{starfighter:controlsSignature([],'touch')}}} as unknown as Profile;
    await mount('starfighter', undefined, { profile, onControlsSeen: seen });
    await act(async()=>resolveReady());
    expect(container.textContent).not.toContain('Start game');
    expect(container.querySelector('[data-count]')).toBeNull();
    expect(mocks.panic).toHaveBeenLastCalledWith(false); expect(seen).not.toHaveBeenCalled();
  });
  it('remembers the controls when the rider starts from the card',async()=>{
    const seen = vi.fn();
    await mount('starfighter', undefined, { onControlsSeen: seen });
    await act(async()=>resolveReady());
    await act(async()=>container.querySelector<HTMLButtonElement>('button')!.click());
    expect(seen).toHaveBeenCalledOnce(); expect(container.querySelector('[data-count]')).toBeNull(); expect(mocks.panic).toHaveBeenLastCalledWith(false);
  });
  it('updates actual HUD shape when content or legend changes inside the same reserved band',async()=>{
    await mount();
    const surface = container.querySelector<HTMLElement>('.mount')!, probe = container.querySelector<HTMLElement>('.hud-probe')!;
    const hud = document.createElement('div'); hud.className='ride-hud';
    const panel = document.createElement('div'); panel.className='hud'; panel.dataset.hudOcclusion=''; hud.append(panel); container.append(hud);
    Object.defineProperty(probe,'offsetHeight',{value:188});
    const rect = (y:number,h:number) => ({x:0,y,left:0,top:y,right:820,bottom:y+h,width:820,height:h,toJSON(){}});
    vi.spyOn(surface,'getBoundingClientRect').mockReturnValue(rect(0,1180));
    const panelBounds = vi.spyOn(panel,'getBoundingClientRect').mockReturnValue(rect(1075,101));
    window.dispatchEvent(new Event(HUD_LAYOUT_EVENT));
    expect(renderer.setInsets).toHaveBeenLastCalledWith({top:0,right:0,left:0,bottom:188,occlusions:[{x:0,y:1075,w:820,h:101}]});
    panelBounds.mockReturnValue(rect(992,184)); window.dispatchEvent(new Event(HUD_LAYOUT_EVENT));
    expect(renderer.setInsets).toHaveBeenLastCalledWith({top:0,right:0,left:0,bottom:188,occlusions:[{x:0,y:992,w:820,h:184}]});
  });
  for(const menu of [false,true])it(`holds the controls card${menu?' and the game menu':''} until renderer readiness`,async()=>{
    mocks.session.sim.inMenu.mockReturnValue(menu); await mount();
    expect(container.textContent).toContain('Preparing Dynamo Defense');
    expect(container.textContent).not.toContain('Start game');
    expect(mocks.session.frame).not.toHaveBeenCalled(); expect(mocks.session.idle).not.toHaveBeenCalled();
    expect(mocks.raf).not.toHaveBeenCalled(); expect(mocks.panic).toHaveBeenCalledWith(true);
    await act(async()=>resolveReady());
    expect(container.querySelector('.game-loading')).toBeNull();
    expect(renderer.render).toHaveBeenCalledOnce(); expect(mocks.raf).toHaveBeenCalledOnce();
    expect(mocks.session.idle).toHaveBeenCalledWith(0); // discard presses accumulated on the loading screen
    expect(container.textContent).toContain('Start game'); // first play: the card comes first, menu or not
  });
  it('shows a recoverable error without starting the simulation when assets fail',async()=>{
    await mount(); await act(async()=>rejectReady(new Error('Texture unavailable')));
    expect(container.textContent).toContain('Texture unavailable');expect(container.textContent).toContain('Back');
    expect(container.textContent).not.toContain('Start game');expect(mocks.raf).not.toHaveBeenCalled();expect(mocks.session.frame).not.toHaveBeenCalled();
  });
  it('does not start a loop or render after leaving during loading',async()=>{
    await mount(); await act(async()=>render(null,container));await act(async()=>resolveReady());
    expect(renderer.unmount).toHaveBeenCalledOnce();expect(renderer.render).not.toHaveBeenCalled();expect(mocks.raf).not.toHaveBeenCalled();
  });
});


describe('pause menu exit', () => {
  async function readyToPlay(id: string) {
    await mount(id);
    await act(async () => resolveReady());
    await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
    let now = performance.now();
    for (let i = 0; i < 12; i++) {
      now += 250;
      await act(async () => {
        const calls = mocks.raf.mock.calls as unknown as [(time: number) => void][];
        calls[calls.length - 1][0](now);
      });
    }
  }
  it('finishes an ordinary game instead of sending a garage action', async () => {
    await readyToPlay('starfighter');
    await act(async () => mocks.system?.('pause'));
    expect(container.textContent).toContain('Finish ride');
    expect(container.textContent).not.toContain('Return to Garage');
    await act(async () => container.querySelector<HTMLButtonElement>('button:last-child')!.click());
    expect(mocks.panic).toHaveBeenLastCalledWith(true);
    expect(container.textContent).not.toContain('Finish ride');
  });
  it('adds game-supplied actions without replacing Finish ride, regardless of game ID', async () => {
    mocks.session.sim.menuActions.mockReturnValue([{ id: 'custom', label: 'Custom game action', action: { type: 'custom' } }]);
    await readyToPlay('starfighter');
    await act(async () => mocks.system?.('pause'));
    expect(container.textContent).toContain('Finish ride');
    const button = [...container.querySelectorAll('button')].find(button => button.textContent === 'Custom game action')!;
    expect(button).toBeDefined();
    await act(async () => button.click());
    expect(mocks.session.sim.receive).toHaveBeenCalledWith({ type: 'custom' });
    expect(mocks.session.resume).toHaveBeenCalled();
    expect(mocks.quit).not.toHaveBeenCalled();
    expect(mocks.abandon).not.toHaveBeenCalled();
  });
  it('exits from the garage after returning during play', async () => {
    await readyToPlay('towerdefense');
    mocks.session.sim.inMenu.mockReturnValue(true);
    await act(async () => mocks.system?.('pause'));
    expect(container.textContent).toContain('Exit game');
    await act(async () => container.querySelector<HTMLButtonElement>('button:last-child')!.click());
    expect(mocks.abandon).toHaveBeenCalledOnce();
  });
  it('finishes the ride instead of abandoning when in an in-ride hub after active pedalling', async () => {
    await readyToPlay('dungeon');
    mocks.session.sim.inMenu.mockReturnValue(true);
    mocks.session.ctx.bike.mockReturnValue({ activeSeconds: 600 });
    await act(async () => mocks.system?.('pause'));
    expect(container.textContent).toContain('Finish ride');
    expect(container.textContent).not.toContain('Exit game');
    await act(async () => container.querySelector<HTMLButtonElement>('button:last-child')!.click());
    expect(mocks.abandon).not.toHaveBeenCalled();
    expect(mocks.panic).toHaveBeenLastCalledWith(true);
    expect(container.textContent).not.toContain('Finish ride');
  });
});

describe('starting a game loaded on the way to its portal', () => {
  const profile = { id: 'p1', level: 1, settings: {}, gameData: {} } as unknown as Profile;
  /** A module that logs what is done with its renderer. */
  const module = () => {
    const log: string[] = [], note = (what: string) => () => { log.push(what); };
    return { log, game: { id: 'fake', title: 'Fake', loadRenderer: async () => { log.push('load'); return { mount: note('mount'), render: () => {}, unmount: note('unmount') }; } } as unknown as GameModule };
  };
  let builtIn: ReturnType<typeof module>, v2: ReturnType<typeof module>;
  const takeUpdate = () => new LiveStore('p1').setPins('fake', { sim: null, render: 'v2', tuning: null });
  const start = () => mount('fake', undefined, { game: builtIn.game, profile });
  const started = () => vi.waitFor(() => { expect(container.textContent).toContain('Start game'); });
  const leave = () => act(async () => render(null, container));
  beforeEach(() => {
    localStorage.clear(); builtIn = module(); v2 = module();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { if (document.querySelector('body > .prewarm')) setTimeout(() => cb(0), 0); return 1; }); // frames for the warm-up only, not the ride's loop
    vi.spyOn(live, 'isEnabled').mockReturnValue(true);
    vi.spyOn(live, 'module').mockImplementation(async () => v2.game);
    live.feed = { versions: [{ sha: 'v2', short: 'v2', message: '', time: 0, base: 'https://v2.test/', shell: '', games: {} } as LiveVersion] };
  });
  afterEach(() => { cancelPrewarm(); live.feed = null; vi.restoreAllMocks(); });

  it('a pinned version is loaded, mounted and resolved once, before the portal', async () => {
    takeUpdate(); await prewarmGame(builtIn.game, profile);
    expect(v2.log).toEqual(['load', 'mount']);
    await start(); await started();
    expect(v2.log).toEqual(['load', 'mount']); expect(builtIn.log).toEqual([]);
    expect(resolveLiveRun).toHaveBeenCalledOnce();
    expect(container.querySelector('.mount > .prewarm')).not.toBeNull();
    expect(new LiveStore('p1').lastStartedSim('fake')).toBeNull(); // the built-in logic, noted as before
    await leave();
    expect(v2.log).toEqual(['load', 'mount', 'unmount']);
  });
  it('with nothing pinned the built-in game is adopted', async () => {
    await prewarmGame(builtIn.game, profile);
    expect(resolveLiveRun).not.toHaveBeenCalled();
    await start(); await started();
    expect(builtIn.log).toEqual(['load', 'mount']); expect(live.module).not.toHaveBeenCalled();
    expect(container.querySelector('.mount > .prewarm')).not.toBeNull();
  });
  it('a warm renderer from another version is disposed and the right one loaded', async () => {
    await prewarmGame(builtIn.game, profile); takeUpdate(); // as when resolving gave up before the portal
    await start(); await started();
    expect(builtIn.log).toEqual(['load', 'mount', 'unmount']); expect(v2.log).toEqual(['load', 'mount']);
    expect(document.querySelector('.prewarm')).toBeNull();
    await leave();
    expect(builtIn.log).toEqual(['load', 'mount', 'unmount']); expect(v2.log).toEqual(['load', 'mount', 'unmount']); // each once
  });
  it('leaving while the pinned version resolves disposes the warm game', async () => {
    await prewarmGame(builtIn.game, profile); takeUpdate();
    vi.mocked(resolveLiveRun).mockReturnValueOnce(new Promise(() => {}));
    await start();
    expect(builtIn.log).toEqual(['load', 'mount']);
    await leave();
    expect(builtIn.log).toEqual(['load', 'mount', 'unmount']);
    expect(document.querySelector('.prewarm')).toBeNull();
  });
});
