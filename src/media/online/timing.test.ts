import { expect, it, vi } from 'vitest';
import { createMediaTimings, measureMedia, measureMediaSync } from './timing';
it('does not allocate collectors or read the clock unless the player explicitly opts in', async () => {
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => { throw new Error('disabled clock'); });
  try {
    expect(createMediaTimings({})).toBeUndefined();
    const off = createMediaTimings({ debugStats: false });
    expect(await measureMedia(off, 'fetch', async () => 7)).toBe(7);
    expect(measureMediaSync(off, 'commit', () => 8)).toBe(8);
    expect(clock).not.toHaveBeenCalled();
  } finally { clock.mockRestore(); }
});
