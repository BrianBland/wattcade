// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { live } from './client';
import type { LiveHost } from './host';
import { LiveChip } from './ui';

let root: HTMLDivElement | undefined;
afterEach(() => { if (root) { act(() => render(null, root!)); root.remove(); root = undefined; } live.setEnabled(false); live.shellDismissed = false; vi.unstubAllGlobals(); });

it('dismisses the app update notice, and still shows later game updates', () => {
  vi.stubGlobal('fetch', () => new Promise(() => {})); // enabling starts a feed poll
  live.setEnabled(true);
  let pending: unknown[] = [];
  const host = {
    game: { title: 'Test' }, busy: false,
    pending: () => pending, shellPending: () => [{ short: 'abc1234' }], preview: () => null,
    subscribe: (cb: () => void) => live.subscribe(cb),
  } as unknown as LiveHost;
  root = document.createElement('div'); document.body.appendChild(root);
  const draw = () => act(() => render(<LiveChip host={host} />, root!));

  draw();
  expect(root.querySelector('.live-chip')?.textContent).toContain('app update');
  act(() => root!.querySelector<HTMLButtonElement>('.live-dismiss')!.click());
  expect(root.querySelector('.live-chip')).toBeNull();

  pending = [{ v: { sha: 'def', short: 'def', message: 'm', time: 0 }, kinds: new Set(['art']) }];
  act(() => render(null, root!)); draw();
  expect(root.querySelector('.live-chip')?.textContent).toContain('update');
  expect(root.querySelector('.live-dismiss')).toBeNull();
});
