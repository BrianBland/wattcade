// @vitest-environment jsdom
// Imported songs that no ride needs are not analysed during a ride. The real app, services and song library; the menus, the game and the analysis itself are made up.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { useEffect } from 'preact/hooks';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../contracts';
import { testProfile } from '../core/testProfile';
import { makeScore } from '../media/synth/score';
import { scoreAnalysis } from '../media/synth/truth';

const mocks = vi.hoisted(() => ({ dbs: new Map<string, Map<string, unknown>>(), begun: [] as string[], finish: null as (() => void) | null, game: { id: 'hill', title: 'Hill' } }));
vi.mock('idb-keyval', () => {
  const main = new Map<string, unknown>();
  return { createStore: (db: string) => { const m = new Map<string, unknown>(); mocks.dbs.set(db, m); return m; },
    get: async (k: string, m = main) => m.get(k), set: async (k: string, v: unknown, m = main) => void m.set(k, v), del: async (k: string, m = main) => void m.delete(k),
    keys: async (m = main) => [...m.keys()], values: async (m = main) => [...m.values()], getMany: async (ks: string[], m = main) => ks.map((k) => m.get(k)),
    update: async (k: string, f: (v: unknown) => unknown, m = main) => void m.set(k, f(m.get(k))) };
});
vi.mock('../media', async (real) => ({ ...await real<object>(),
  decodeMono: async (data: ArrayBuffer) => { mocks.begun.push(new TextDecoder().decode(data)); return { pcm: new Float32Array(1) }; },
  analyzeInWorker: () => new Promise((ok) => { mocks.finish = () => { mocks.finish = null; ok(scoreAnalysis(makeScore('edm', 9, { short: true }))); }; }) }));
vi.mock('./services', async (real) => ({ ...await real<object>(), restoreSavedSetup: async () => {}, abandonSession: () => {}, stopLobby: () => null,
  finishSession: async (profile: Profile) => ({ profile, record: { startedAt: 1 }, award: { xpGained: 1, newItems: [] } }) }));
vi.mock('./game/prewarm', async (real) => ({ ...await real<object>(), prewarmGame: async () => null }));
vi.mock('./warmup/WarmupStage', () => ({ WarmupStage: ({ entrance, onEntered }: { entrance: { kind: string } | null; onEntered: () => void }) => { useEffect(() => { if (entrance?.kind === 'enter') onEntered(); }, [entrance]); return null; } }));
vi.mock('./screens/Connect', () => ({ Connect: ({ onDone }: { onDone: () => void }) => <button onClick={onDone}>connected</button> }));
vi.mock('./screens/ProfilePicker', () => ({ ProfilePicker: ({ onPick }: { onPick: (p: Profile) => void }) => <button onClick={() => onPick(testProfile({ id: 'p_1' }))}>rider</button> }));
vi.mock('./screens/ArcadeMenu', () => ({ ArcadeMenu: ({ onPlay }: { onPlay: (g: GameModule) => void }) => <button onClick={() => onPlay(mocks.game as GameModule)}>play</button> }));
vi.mock('./screens/GameHost', () => ({ GameHost: ({ onQuit, onAbandon, onRestart }: { onQuit: () => void; onAbandon: () => void; onRestart: () => void }) => <><button onClick={onQuit}>finish</button><button onClick={onAbandon}>leave</button><button onClick={onRestart}>restart</button></> }));
vi.mock('./screens/Summary', () => ({ Summary: () => <p>summary</p> }));
vi.mock('../debug/DebugOverlay', () => ({ DebugOverlay: () => null }));

let S: typeof import('./services'), App: typeof import('./App').App, host: HTMLElement;
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
const click = async (label: string) => { await act(async () => { const b = [...host.querySelectorAll('button')].find((x) => x.textContent === label); if (!b) throw new Error(`no "${label}": ${host.textContent}`); b.click(); }); await settle(); };
/** The song in work is done; the next one, if one is begun, has begun when this returns. */
const songDone = async () => { mocks.finish!(); await settle(); };
let from = 0;
/** Four new songs; the first is in work. Returns their names. */
const album = async () => { const names = [1, 2, 3, 4].map((i) => `song${from + i}`); from += 4; await S.mediaLibrary().importFiles(names.map((n) => new File([n], `${n}.mp3`))); await settle(); return names; };

beforeAll(async () => { S = await import('./services'); ({ App } = await import('./App')); }, 120_000); // every game comes along
beforeEach(async () => {
  mocks.begun.length = 0; host = document.createElement('div'); document.body.append(host);
  await act(() => render(<App />, host)); await click('connected'); await click('rider');
});
afterEach(async () => { while (mocks.finish) await songDone(); await act(() => render(null, host)); host.remove(); });

it('goes on in the lobby and its menus, lets the song in work finish, and begins no other until the ride is over', async () => {
  const [one, two, three, four] = await album();
  await songDone(); expect(mocks.begun).toEqual([one, two]); // in the menu
  await click('play'); expect(host.textContent).toContain('finish');
  await songDone(); expect((await S.mediaLibrary().localSongs()).filter((m) => m.status === 'ready').map((m) => m.title)).toEqual(expect.arrayContaining([one, two]));
  expect(mocks.begun).toEqual([one, two]);
  await click('restart'); expect(mocks.begun).toEqual([one, two]); // no gap between the two rides
  await click('finish'); expect(host.textContent).not.toContain('finish');
  expect(mocks.begun).toEqual([one, two, three]);
  await songDone(); expect(mocks.begun).toEqual([one, two, three, four]);
});

it('goes on after a ride that was left again, and holds the next one', async () => {
  const [one, two, three] = await album();
  await click('play'); await songDone(); expect(mocks.begun).toEqual([one]);
  await click('leave'); expect(mocks.begun).toEqual([one, two]);
  await click('play'); await songDone(); expect(mocks.begun).toEqual([one, two]);
  await click('leave'); expect(mocks.begun).toEqual([one, two, three]);
});

it('keeps songs that are added or retried during a ride for later, and loses none', async () => {
  await click('play');
  const names = await album(); expect(mocks.begun).toEqual([]);
  S.mediaLibrary().retry((await S.mediaLibrary().localSongs()).find((m) => m.title === names[2])!.id); await settle(); expect(mocks.begun).toEqual([]);
  await click('leave');
  for (let i = 0; i < 3; i++) await songDone();
  expect([...mocks.begun].sort()).toEqual([...names].sort());
  await songDone(); expect((await S.mediaLibrary().localSongs()).filter((m) => m.status !== 'ready')).toEqual([]);
});
