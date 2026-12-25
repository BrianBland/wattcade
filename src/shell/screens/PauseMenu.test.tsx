// @vitest-environment jsdom
import {render} from 'preact';
import {act} from 'preact/test-utils';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {deliverMenuPresses} from '../menuInput';
import {PauseMenu} from './PauseMenu';
import { TuningRegistry } from '../../core/tuning';
import type { Button } from '../../contracts';

let el: HTMLDivElement;
beforeEach(() => { el = document.createElement('div'); document.body.append(el); });
afterEach(async () => { await act(async () => render(null, el)); el.remove(); });
const props = { layout: 'auto' as const, onLayout() {}, onResume() {}, onQuit() {}, onHelp() {}, onRestart() {}, onExtension() {} };
const press = async (button: Button) => { await act(async () => deliverMenuPresses(new Set([button]))); };

it('reaches History with the controller and keeps fake bike instructions in pause only when applicable', () => {
 const onHistory=vi.fn();
 const show=(fake:boolean)=>act(()=>render(<PauseMenu {...props} fake={fake} onHistory={onHistory}/>,el));
  show(true);expect(el.querySelector('.fake-bike-help')?.textContent).toContain('W / S');
  for(let i=0;i<5;i++)act(()=>deliverMenuPresses(new Set(['down'])));
  act(()=>deliverMenuPresses(new Set(['a'])));
  expect(onHistory).toHaveBeenCalledOnce();
  show(false);expect(el.querySelector('.fake-bike-help')).toBeNull();
});

it('puts End ride beside Resume and keeps game actions reachable below settings', async () => {
  const onQuit = vi.fn(), onExtension = vi.fn();
  await act(async () => render(<PauseMenu {...props} onQuit={onQuit} extensions={[{ id: 'custom', label: 'Game action', action: { type: 'custom' } }]} onExtension={onExtension} />, el));
  const rideActions = [...el.querySelectorAll('.pause-ride-actions button')];
  expect(rideActions.map(button => button.textContent)).toEqual(['Resume ride →', 'End ride']);
  expect(el.querySelector('.focused')?.textContent).toBe('Resume ride →');
  await act(async () => deliverMenuPresses(new Set(['right'])));
  await act(async () => deliverMenuPresses(new Set(['a'])));
  expect(onQuit).toHaveBeenCalledOnce();
  // Difficulty, layout, sound, utility actions, then the game action.
  for (let i = 0; i < 6; i++) await act(async () => deliverMenuPresses(new Set(['down'])));
  await act(async () => deliverMenuPresses(new Set(['a'])));
  expect(onExtension).toHaveBeenCalledWith({ type: 'custom' });
  expect(onQuit).toHaveBeenCalledOnce();
  const button = [...el.querySelectorAll('button')].find(button => button.textContent === 'Game action')!;
  onExtension.mockClear();
  await act(async () => button.click());
  expect(onExtension).toHaveBeenCalledWith({ type: 'custom' });
});

it('keeps Exit game as the top-level action in a game lobby and B resumes', () => {
  const onQuit = vi.fn(), onResume = vi.fn();
  act(() => render(<PauseMenu {...props} quitLabel="Exit game" onResume={onResume} onQuit={onQuit} />, el));
  const exit = el.querySelectorAll<HTMLButtonElement>('.pause-ride-actions button')[1];
  expect(exit.textContent).toBe('Exit game');
  act(() => exit.click());
  expect(onQuit).toHaveBeenCalledOnce();
  act(() => deliverMenuPresses(new Set(['right'])));
  act(() => deliverMenuPresses(new Set(['b'])));
  expect(onResume).toHaveBeenCalledOnce();
  expect(onQuit).toHaveBeenCalledOnce();
});

function paddleTuning() {
  const tuning = new TuningRegistry({ storage: null }), t = tuning.scoped('cadenza');
  t.choice('paddleMode', 'continuous', ['stepped', 'continuous']);
  t.choice('paddleCurve', 'linear', ['linear', 'quadratic']);
  t.num('paddleDeadzone', 15, 0, 60, 1);
  t.num('paddleSwitchThreshold', 30, 5, 90, 1);
  return tuning;
}

it('adjusts saved paddle settings by controller without resuming, and returns to the selected pause action', async () => {
  const tuning = paddleTuning(), onResume = vi.fn();
  await act(async () => render(<PauseMenu {...props} initial={7} onResume={onResume} tuning={tuning} />, el));
  await press('a'); expect(el.querySelector('h2')?.textContent).toBe('Paddle steering');
  await press('right'); expect(tuning.get('cadenza.paddleMode')).toBe('stepped');
  await press('down'); await press('a'); expect(tuning.get('cadenza.paddleCurve')).toBe('quadratic');
  await press('down'); await press('left'); expect(tuning.get('cadenza.paddleDeadzone')).toBe(14);
  await press('down'); await press('right'); expect(tuning.get('cadenza.paddleSwitchThreshold')).toBe(31);
  expect(onResume).not.toHaveBeenCalled();
  await press('b'); expect(el.querySelector('h2')?.textContent).toBe('Paused.');
  expect(el.querySelector('button.focused')?.textContent).toBe('Paddle steering');
  await press('a'); expect(el.querySelector<HTMLInputElement>('input[aria-label="Paddle deadzone"]')?.value).toBe('14');
  await press('down'); await press('down'); await press('down'); await press('down'); await press('down'); await press('a');
  expect(onResume).toHaveBeenCalledOnce();
});

it('offers touch changes, clamps numeric settings and keeps stepped threshold available in continuous mode', async () => {
  const tuning = paddleTuning();
  const click = async (label: string) => { const b = [...el.querySelectorAll('button')].find(b => b.textContent === label)!; await act(async () => b.click()); };
  await act(async () => render(<PauseMenu {...props} tuning={tuning} />, el));
  await click('Paddle steering');
  expect(el.textContent).toContain('Applies only in stepped mode');
  await click('Continuous'); await click('Linear');
  expect(tuning.get('cadenza.paddleMode')).toBe('stepped'); expect(tuning.get('cadenza.paddleCurve')).toBe('quadratic');
  const input = el.querySelector<HTMLInputElement>('input[aria-label="Paddle deadzone"]')!;
  await act(async () => { input.value = '99'; input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(tuning.get('cadenza.paddleDeadzone')).toBe(60);
  const threshold = el.querySelector<HTMLInputElement>('input[aria-label="Lane switch threshold"]')!;
  await act(async () => { threshold.value = '-1'; threshold.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(tuning.get('cadenza.paddleSwitchThreshold')).toBe(5);
  await click('Back'); await click('Paddle steering');
  expect(el.querySelector<HTMLInputElement>('input[aria-label="Paddle deadzone"]')!.value).toBe('60');
});

it('shows Tips under Sound when the host passes onTips, cycles it by controller and click, and keeps the utility buttons reachable', async () => {
  const onTips = vi.fn(), onHistory = vi.fn();
  const show = (tips: 'on' | 'fewer' | 'off') => act(async () => render(<PauseMenu {...props} onHistory={onHistory} tips={tips} onTips={(v) => { onTips(v); void show(v); }} />, el));
  await show('on');
  expect(el.textContent).toContain('Tips');
  for (let i = 0; i < 4; i++) await press('down'); // Difficulty, layout, Sound, Tips
  await press('right'); expect(onTips).toHaveBeenLastCalledWith('fewer');
  await press('right'); expect(onTips).toHaveBeenLastCalledWith('off');
  await press('left'); expect(onTips).toHaveBeenLastCalledWith('fewer');
  await press('a'); expect(onTips).toHaveBeenLastCalledWith('off');
  const tipsChoice = [...el.querySelectorAll('.ui-choice')].at(-1)!; // after the layout choice
  expect(tipsChoice.querySelector('b')?.textContent).toBe('Off');
  const next = tipsChoice.querySelector<HTMLButtonElement>('[aria-label="Next option"]')!;
  await act(async () => next.click()); expect(onTips).toHaveBeenLastCalledWith('on');
  await press('down'); await press('down'); await press('a'); // Controls, then History
  expect(onHistory).toHaveBeenCalledOnce();
});

it('leaves Tips out when the host gives no onTips', () => {
  act(() => render(<PauseMenu {...props} />, el));
  expect(el.textContent).not.toContain('Tips');
});

it('offers the power bar only to games that can run without it, by controller and click, and shows the ride time', async () => {
  const onBar = vi.fn(), onHelp = vi.fn();
  const show = (bar: boolean, optional = true) => act(async () => render(<PauseMenu {...props} onHelp={onHelp} onTips={() => {}} rideS={754} bar={bar} onBar={optional ? (v) => { onBar(v); void show(v); } : undefined} />, el));
  await show(false, false); expect(el.textContent).not.toContain('Power bar');
  expect(el.querySelector('.pause-caption')!.textContent).toBe('Your ride will be here. 12:34 ridden so far.');
  await show(false); expect(el.textContent).toContain('Power bar');
  for (let i = 0; i < 5; i++) await press('down'); // Difficulty, layout, Sound, Tips, Power bar
  await press('a'); expect(onBar).toHaveBeenLastCalledWith(true);
  await press('left'); expect(onBar).toHaveBeenLastCalledWith(false);
  await press('down'); await press('a'); expect(onHelp).toHaveBeenCalledOnce();
});
