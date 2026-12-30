import { describe, expect, it } from 'vitest';
import { ProgramSync } from '../clock';

/** The shell's loop at `fps`, whose picture freezes for `stallS` while the music plays on; frames of up to 0.25 s are played out. */
function afterStall(fps: number, stallS: number) {
  const sync = new ProgramSync(), rows: { t: number; behindS: number; trim: number }[] = []; let audio = 10, sim = 10;
  for (let f = 0; f < 10 * fps; f++) { audio += 1 / fps; sim += sync.update(audio, sim, true, 1 / fps) / fps; } // in step
  let dt = stallS;
  for (let t = 0; t < 30; t += dt) { audio += dt; const frameS = Math.min(0.25, dt), trim = sync.update(audio, sim, true, frameS); sim += trim * frameS; dt = 1 / fps; rows.push({ t, behindS: audio - sim, trim }); }
  return rows;
}

describe('catching up after a stall', () => {
  for (const fps of [120, 60, 30, 12, 8]) it(`is level with the music at once and stays so, at ${fps} frames a second`, () => {
    for (const stallS of [1.5, 3, 8]) {
      const rows = afterStall(fps, stallS), left = stallS / 3 + 1 / fps; // 4x speed wins 3 s a second
      expect(rows[0].behindS).toBeGreaterThan(0.3); // it did fall behind
      for (const r of rows.filter((x) => x.t > left)) expect(Math.abs(r.behindS)).toBeLessThan(0.06);
      // one run at speed: no swinging between fast and slow, and never far past the music
      expect(rows.filter((r, i) => i > 0 && r.trim >= 1.5 && rows[i - 1].trim < 1.5)).toHaveLength(0);
      expect(Math.min(...rows.map((r) => r.behindS))).toBeGreaterThan(-0.06);
      expect(Math.max(...rows.map((r) => r.trim))).toBe(4);
    }
  });

  it('leaves small differences to the gentle nudge, and holds a picture that is far ahead', () => {
    const sync = new ProgramSync();
    for (const behindS of [0.49, 0.3, 0.06, 0, -0.06, -0.24]) expect(Math.abs(sync.update(10, 10 - behindS, true) - 1)).toBeLessThanOrEqual(0.02 + 1e-9);
    expect(sync.update(10.02, 9.5, true)).toBe(4); expect(sync.update(10.04, 9.9, true)).toBe(4);
    expect(sync.update(10.06, 10.4, true)).toBe(0); // ahead again: catching up is over
    expect(sync.update(10.4, 10.1, true)).toBeCloseTo(1.02);
  });
});
