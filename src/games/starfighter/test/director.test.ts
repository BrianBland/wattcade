import { describe, it, expect } from 'vitest';
import { createDirector, cadenceFor } from '../sim/director';
import { longMusic } from './rig';

describe('music director revisions and rhythm', () => {
  it('keeps announced timing and section, consumes new beats once', () => {
    const tl = longMusic(); tl.sections = [{ t0: 0, t1: 10, kind: 'verse', energy: 0.5 }, { t0: 10, t1: 30, kind: 'drop', energy: 1 }]; tl.beats = [0, 1, 2, 3, 4];
    const d = createDirector(tl); expect(d.step(3).upcoming).toMatchObject({ at: 10, kind: 'drop' });
    tl.sections[1] = { t0: 12, t1: 30, kind: 'break', energy: 0.1 }; tl.revision = 1;
    expect(d.step(4).upcoming).toMatchObject({ at: 10, kind: 'drop' }); expect(d.step(4).beat).toBe(false);
    expect(d.step(10).kind).toBe('drop');
  });
  it('chooses comfortable subdivisions and skips unsuitable tempos', () => {
    expect(cadenceFor(120)).toBe(90); expect(cadenceFor(174)).toBe(87); expect(cadenceFor(30)).toBeNull();
  });
});
