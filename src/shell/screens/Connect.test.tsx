// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({
  retry: vi.fn(), sides: [] as { side?: string; battery?: number }[], canRetry: false,
  select: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), activate: (_: number) => {},
  status: { trainer: { connected: false }, controller: { connected: false, error: undefined as string | undefined }, hr: { connected: false, busy: false, detail: '', error: undefined as string | undefined } },
}));
vi.mock('../services', () => ({
  input: { raw: () => ({ paddleL: -72, paddleR: 0 }) },
  downloadBluetoothLog: vi.fn(), retryControllers: m.retry, connectDevice: m.connect, disconnectDevice: m.disconnect,
  hasConnectedController: () => false, controllerSetup: () => ({ sides: m.sides, canRetry: m.canRetry }), controllerInfo: {}, getDeviceStatus: () => m.status, getFake: () => false,
  liveDevices: () => ({ raw: { power: 0, cadence: 0 } }), setFake: vi.fn(), subscribeDevices: () => () => {},
  savedHrWatches: () => [{ id: 'watch-1', name: 'Garmin', selected: false }], selectSavedHrWatch: m.select,
}));
vi.mock('../useMenuNav', () => ({ useMenuNav: (_count: number, _layout: unknown, activate: (i: number) => void) => { m.activate = activate; return [4, vi.fn()]; } }));
vi.mock('../../audio/sfx', () => ({ play: vi.fn() }));
import { Connect } from './Connect';
let host: HTMLDivElement;
afterEach(async () => { if (host) { await act(() => render(null, host)); host.remove(); } vi.clearAllMocks(); });
async function mount() {
  host = document.createElement('div'); document.body.append(host);
  await act(() => render(<Connect onDone={() => {}} />, host));
}
it('a saved-watch click invokes the switch once without bubbling to the device card', async () => {
  m.status.hr.busy = false; await mount();
  const button = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Use Garmin'))!;
  await act(() => button.click());
  expect(m.select).toHaveBeenCalledExactlyOnceWith('watch-1');
  expect(m.connect).not.toHaveBeenCalled(); expect(m.disconnect).not.toHaveBeenCalled();
});
it('explains that a saved-watch button is disabled while connecting', async () => {
  m.status.hr.busy = true; m.status.hr.detail = 'Garmin: connecting GATT'; await mount();
  const button = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Wait for connection:'))!;
  expect(button.disabled).toBe(true); expect(host.textContent).toContain('Garmin: connecting GATT');
});

it('shows retry feedback while disconnected and offers explicit picker selection', async () => {
  m.status.hr.busy = false; m.status.hr.detail = 'Saved watch retry #2 failed'; m.status.hr.error = 'rejected with 2';
  await mount();
  expect(host.textContent).toContain('Saved watch retry #2 failed');
  const button = [...host.querySelectorAll('button')].find(b => b.textContent === 'Select watch again')!;
  await act(() => button.click());
  expect(m.connect).toHaveBeenCalledExactlyOnceWith('hr');
  expect(m.disconnect).not.toHaveBeenCalled();
});
it('cancels the busy watch without bubbling to the device-card action', async () => {
  m.status.hr.busy = true; await mount();
  const button = host.querySelector<HTMLButtonElement>('[aria-label="Cancel Heart rate"]')!;
  await act(() => button.click());
  expect(m.disconnect).toHaveBeenCalledExactlyOnceWith('hr'); expect(m.connect).not.toHaveBeenCalled();
});

it('controller selection expands and collapses optional media setup', async () => {
  await mount();
  const panel = host.querySelector<HTMLDetailsElement>('.media-server-connection')!;
  expect(panel.open).toBe(false);
  await act(() => m.activate(3)); expect(panel.open).toBe(true);
  await act(() => m.activate(3)); expect(panel.open).toBe(false);
});

it('names absent optional peripherals explicitly and distinguishes an active connection', async () => {
  m.status.hr.busy = false; m.status.hr.error = undefined; m.status.hr.connected = false;
  m.status.trainer.connected = true;
  try {
    await mount();
    const absent = host.querySelector('[data-connection="disconnected"]')!;
    expect(absent.querySelector('.device-state')?.textContent).toContain('Not connected');
    expect(absent.querySelector('.device-status')?.textContent).toBe('Connect');
    expect(host.querySelector('[data-connection="connected"] .device-state')?.textContent).toContain('Connected');
  } finally { m.status.trainer.connected = false; }
});

it('makes retrying the missing side the primary action on touch and controller', async () => {
  m.status.controller = { connected: true, error: 'Timed out' };
  m.sides = [{ side: 'right', battery: 68 }]; m.canRetry = true;
  try {
    await mount();
    const card = host.querySelector('[data-connection="partial"]')!;
    expect(card.textContent).toContain('Right connected · 68%');
    expect(card.textContent).toContain('Left missing');
    expect(card.textContent).not.toContain('Connection failed');
    await act(() => card.querySelector<HTMLButtonElement>('[aria-label="Retry left Controller"]')!.click());
    await act(() => m.activate(1));
    expect(m.retry).toHaveBeenCalledTimes(2);
    expect(m.disconnect).not.toHaveBeenCalled(); expect(m.connect).not.toHaveBeenCalled();
    const picker = [...card.querySelectorAll('button')].find(b => b.textContent === 'Choose controller')!;
    await act(() => picker.click());
    expect(m.connect).toHaveBeenCalledExactlyOnceWith('controller');
  } finally { m.status.controller = { connected: false, error: undefined }; m.sides = []; m.canRetry = false; }
});

it('shows live pull strength and asks for distinct buttons when two devices claim the right side', async () => {
  m.status.controller.connected = true; m.sides = [{ side: 'right' }, { side: 'right' }];
  try {
    await mount();
    const card = host.querySelector('[data-connection="connected"]')!;
    expect(card.textContent).toContain('Two controllers connected');
    expect(card.textContent).toContain('D-pad, then Y');
    expect(card.textContent).toContain('Raw pull · L 72 · R 0');
    expect(card.textContent).not.toContain('Left missing');
  } finally { m.status.controller.connected = false; m.sides = []; }
});

it('prompts for a keypad press instead of guessing an unknown side', async () => {
  m.status.controller.connected = true; m.sides = [{}];
  try {
    await mount();
    const card = host.querySelector('[data-connection="partial"]')!;
    expect(card.textContent).toContain('D-pad, then Y');
    expect(card.textContent).not.toMatch(/Left connected|Right connected/);
    await act(() => card.querySelector<HTMLButtonElement>('.device-connect')!.click());
    expect(m.connect).toHaveBeenCalledExactlyOnceWith('controller');
    expect(m.disconnect).not.toHaveBeenCalled();
  } finally { m.status.controller.connected = false; m.sides = []; }
});

it('distinguishes queued roles from active setup and blocks other pickers', async () => {
  m.status.hr.busy = true;
  Object.assign(m.status.trainer, { busy: true, queued: true, detail: 'Queued for setup' });
  try {
    await mount();
    expect(host.querySelectorAll('[data-connection="busy"]')).toHaveLength(1);
    const queued = host.querySelector<HTMLButtonElement>('[data-connection="queued"] button')!;
    expect(queued.textContent).toContain('Skip');
    expect(host.querySelector<HTMLButtonElement>('[aria-label="Connect Controller"]')!.disabled).toBe(true);
    await act(() => queued.click());
    expect(m.disconnect).toHaveBeenCalledExactlyOnceWith('trainer');
    expect(m.connect).not.toHaveBeenCalled();
  } finally { m.status.trainer = { connected: false }; m.status.hr.busy = false; }
});
