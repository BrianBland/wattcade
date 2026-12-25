// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultProfile } from '../../progression';
import type { SessionRecord } from '../../contracts';
import { deliverMenuPresses } from '../menuInput';
vi.mock('../components/ui', async original => ({
  ...(await original<typeof import('../components/ui')>()),
  CountUp: ({
    to
  }: {
    to: number;
  }) => <span>{to}</span>
}));
import { Summary } from './Summary';
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); });
afterEach(async () => { await act(() => render(null, host)); host.remove(); vi.useRealTimers(); });
const rec = (gameId = 'warmup'): SessionRecord => ({ id: gameId, profileId: 'rider', gameId, startedAt: 0, durationS: 600, samples: [], events: [],
  stats: { avgPower: 180, maxPower: 300, kj: 100, avgHr: null, zoneSeconds: [0, 0, 0, 0, 0], sprints: 0 }, gameSummary: { score: 10 } });
const award = { xpGained: 10, levelBefore: 1, levelAfter: 1, newAchievements: [], newItems: [], picks: 0 };
const show = (over: Partial<Parameters<typeof Summary>[0]> = {}) =>
  act(() => render(<Summary record={rec()} award={award} xpAfter={10} ftp={200} profile={defaultProfile('Mika')} onDone={() => {}} {...over} />, host));
it('lets a controller scroll long ride details while keeping the rewards continuation action', async () => {
  vi.useFakeTimers();
  const onDone = vi.fn();
  await show({ award: { ...award, picks: 1 }, onDone });
  const scroller = host.querySelector<HTMLElement>('.summary')!,
    scroll = vi.fn();
  scroller.scrollBy = scroll;
  Object.defineProperty(scroller, 'clientHeight', {
    value: 600
  });
  await act(() => deliverMenuPresses(new Set(['down'])));
  expect(scroll).toHaveBeenCalledWith({
    top: 360,
    behavior: 'smooth'
  });
  await act(() => deliverMenuPresses(new Set(['up'])));
  expect(scroll).toHaveBeenCalledWith({
    top: -360,
    behavior: 'smooth'
  });
  const button = host.querySelector<HTMLButtonElement>('.screen-head .primary')!;
  expect(button.textContent).toContain('Choose reward');
  await act(() => button.click());
  expect(onDone).toHaveBeenCalledOnce();
});
it('lists the power bests a ride set', async () => {
  await show({ award: { ...award, powerBests: [{ durationS: 5, w: 912, prevW: 870, allTime: true }, { durationS: 60, w: 420, prevW: 0, allTime: true }] } });
  const text = host.querySelector('.power-bests')!.textContent!;
  expect(text).toContain('5 s'); expect(text).toContain('912 W (+42)'); expect(text).toContain('1 min'); expect(text).toContain('420 W');
});
it("shows the game's detail panel under the stats only for a game that has one", async () => {
  const profile = { ...defaultProfile('Mika'), gameData: { spinfu: { v: 1, bestScore: 10, bestWaves: 3, bestCombo: 1, totalKos: 4, bossesDefeated: 0, actsS2: ['dusters_bunnies'] } } };
  await show({ record: rec('spinfu'), profile });
  const panel = host.querySelector('.game-detail');
  expect(panel?.querySelector('h2')?.textContent).toBe('Studio Wall');
  expect(panel?.querySelector('canvas')?.getAttribute('aria-label')).toContain('Spin-Fu Studio Wall');
  // below the stats, never focusable: Continue keeps the controller focus
  expect(host.querySelector('.summary-grid')!.compareDocumentPosition(panel!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(panel!.querySelector('button, [tabindex]')).toBeNull();
  await act(() => render(null, host));
  await show({ profile });
  expect(host.querySelector('.summary')).not.toBeNull();
  expect(host.querySelector('.game-detail')).toBeNull();
});
