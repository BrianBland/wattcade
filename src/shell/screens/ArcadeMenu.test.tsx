// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { ArcadeMenu } from './ArcadeMenu';
import { games, isWip, pickerGames, wipGames } from '../../games/registry';
import { defaultProfile } from '../../progression';

let host: HTMLDivElement, play: import('vitest').MockInstance<HTMLMediaElement['play']>;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  host = document.createElement('div'); document.body.appendChild(host);
});
afterEach(() => {
  act(() => render(null, host)); host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

it('pauses the selected clip when asleep or hidden and resumes the same clip on wake', async () => {
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const profile = defaultProfile('Test');
  const show = (visible: boolean) => act(() => render(<ArcadeMenu games={games} profile={profile} visible={visible} onPlay={() => {}} onNav={() => {}} onEndRide={() => {}} />, host));
  await show(true);
  const video = host.querySelector('video');
  expect(video).not.toBeNull(); expect(play).toHaveBeenCalled();
  await show(false);
  expect(pause).toHaveBeenCalled(); expect(host.querySelector('video')).toBe(video);
  play.mockClear(); await show(true); expect(play).toHaveBeenCalled();
  pause.mockClear();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(pause).toHaveBeenCalled();
  play.mockClear();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  await act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(play).toHaveBeenCalled(); expect(host.querySelector('video')).toBe(video);
});

it('has one End ride action that confirms before ending', async () => {
  const onEndRide = vi.fn();
  await act(() => render(<ArcadeMenu games={games} profile={defaultProfile('Test')} onPlay={() => {}} onNav={() => {}} onEndRide={onEndRide} endRideStatus={() => ({ kind: 'save', activeS: 300 })} />, host));
  const labels = [...host.querySelectorAll('.topbar button')].map((b) => b.textContent ?? '');
  expect(labels.filter((l) => /End ride/.test(l))).toHaveLength(1);
  expect(labels.some((l) => /Switch rider/.test(l))).toBe(false);
  const end = [...host.querySelectorAll<HTMLButtonElement>('.topbar button')].find((b) => /End ride/.test(b.textContent ?? ''))!;
  await act(() => end.click());
  expect(onEndRide).not.toHaveBeenCalled();
  const confirm = [...host.querySelectorAll<HTMLButtonElement>('.end-ride-confirm button')].find((b) => /End & save/.test(b.textContent ?? ''))!;
  await act(() => confirm.click());
  expect(onEndRide).toHaveBeenCalledTimes(1);
  expect(host.querySelector('.end-ride-confirm')).toBeNull();
});

it('lists games under construction with caution tape and keeps them playable', async () => {
  expect(wipGames.length).toBeGreaterThan(0);
  expect(pickerGames).toEqual([...games, ...wipGames]);
  expect(games.some((g) => isWip(g.id))).toBe(false);
  const wip = wipGames[0]!, onPlay = vi.fn();
  await act(() => render(<ArcadeMenu games={pickerGames} profile={defaultProfile('Test')} onPlay={onPlay} onNav={() => {}} onEndRide={() => {}} />, host));
  const cards = [...host.querySelectorAll<HTMLElement>('.gc')];
  const taped = cards.filter((c) => c.querySelector('.gc-tape')).map((c) => c.getAttribute('aria-label') ?? '');
  expect(taped).toHaveLength(wipGames.length);
  expect(taped.every((l) => /under construction/.test(l))).toBe(true);
  const card = cards.find((c) => (c.getAttribute('aria-label') ?? '').includes(wip.title))!;
  await act(() => card.click()); // select
  const active = host.querySelector<HTMLElement>('.gc.active')!;
  expect(active.querySelector('.wip-chip')).not.toBeNull();
  await act(() => active.click()); // play
  expect(onPlay).toHaveBeenCalledWith(wip);
});

it('asks for a poster and clip of a finished game but never of one under construction', async () => {
  await act(() => render(<ArcadeMenu games={pickerGames} profile={defaultProfile('Test')} onPlay={() => {}} onNav={() => {}} onEndRide={() => {}} />, host));
  const card = (title: string) => [...host.querySelectorAll<HTMLElement>('.gc')].find((c) => c.getAttribute('aria-label')!.includes(title))!;
  const asked = (title: string) => [...card(title).querySelectorAll('img, video')].flatMap((m) => [m.getAttribute('src'), m.getAttribute('poster')]).filter(Boolean);
  const [first, second] = games;
  expect(asked(first.title)).toEqual([`/cards/${first.id}.mp4`, `/cards/${first.id}.webp`]); // selected
  expect(asked(second.title)).toEqual([`/cards/${second.id}.webp`]);
  for (const g of wipGames) {
    expect(asked(g.title), g.id).toEqual([]);
    await act(() => card(g.title).click()); // select
    expect(card(g.title).classList.contains('active')).toBe(true);
    expect(asked(g.title), `${g.id} selected`).toEqual([]);
    expect(card(g.title).querySelector('.card-plain'), g.id).not.toBeNull();
  }
});

it('falls back to the plain banner when a finished game has no clip yet', async () => {
  await act(() => render(<ArcadeMenu games={games} profile={defaultProfile('Test')} onPlay={() => {}} onNav={() => {}} onEndRide={() => {}} />, host));
  await act(() => { host.querySelector('.gc:not(.active) img')!.dispatchEvent(new Event('error')); });
  await act(() => { host.querySelector('.gc.active video')!.dispatchEvent(new Event('error')); });
  expect(host.querySelectorAll('.card-plain')).toHaveLength(2);
  expect(host.querySelector('.gc.active .card-plain')).not.toBeNull();
});
