import { describe, expect, it } from 'vitest';
import { controlRows } from './controlGlyphs';

describe('control glyphs', () => {
  it('merges identical labels', () => {
    const rows = controlRows([{ button: 'shiftUpL', label: 'Fire' }, { button: 'a', label: 'Build', active: true }, { button: 'shiftUpR', label: 'Fire' }]);
    expect(rows.map((r) => r.label)).toEqual(['Fire', 'Build']);
    expect(rows[0].glyphs.map((g) => g.glyph)).toEqual(['L+', 'R+']);
  });
});
