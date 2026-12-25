import { afterEach, expect, it, vi } from 'vitest';
import { withTimeout } from './steps';
afterEach(() => vi.useRealTimers());

it('withTimeout rejects naming the step', async () => {
  vi.useFakeTimers();
  const p = withTimeout(new Promise(() => {}), 8000, 'finding HR service');
  const assertion = expect(p).rejects.toThrow(/finding HR service/);
  await vi.advanceTimersByTimeAsync(8000);
  await assertion;
});
