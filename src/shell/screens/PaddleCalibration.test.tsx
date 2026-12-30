// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it, vi } from 'vitest';
import { PaddleCalibration } from './PaddleCalibration';

const m = vi.hoisted(() => ({
  sample: (_left: number, _right: number) => {}, off: vi.fn(), save: vi.fn(),
  raw: { paddleL: 0, paddleR: 0 },
}));
vi.mock('../services', () => ({
  input: { raw: () => m.raw }, paddleRange: () => ({ left: 100, right: 100 }),
  measurePaddles: (cb: typeof m.sample) => { m.sample = cb; return m.off; },
  setPaddleRange: m.save,
}));
vi.mock('../useMenuNav', () => ({ useMenuNav: () => [0] }));
vi.mock('../../audio/sfx', () => ({ play: vi.fn() }));

it('requires two usable peaks and release, and saves only on confirmation', async () => {
  const host = document.createElement('div'), close = vi.fn();
  const draw = () => render(<PaddleCalibration close={close} />, host);
  const pull = async (left: number, right: number) => act(() => {
    m.raw = { paddleL: -left, paddleR: right };
    m.sample(left, right); draw();
  });
  try {
    await act(draw);
    const [save, reset, cancel] = host.querySelectorAll('button');
    await pull(1, 100); await pull(0, 0);
    expect(save.disabled).toBe(true);
    await pull(10, 0);
    expect(save.disabled).toBe(true);
    await pull(0, 0);
    expect(save.disabled).toBe(false);
    await act(() => cancel.click());
    expect(close).toHaveBeenCalledOnce(); expect(m.save).not.toHaveBeenCalled();
    await act(() => save.click());
    expect(m.save).toHaveBeenCalledWith({ left: 10, right: 100 });
    await act(() => reset.click());
    expect(m.save).toHaveBeenLastCalledWith({ left: 100, right: 100 });
  } finally { await act(() => render(null, host)); }
  expect(m.off).toHaveBeenCalledOnce();
});
