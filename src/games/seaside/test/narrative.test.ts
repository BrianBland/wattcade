import { describe, expect, it } from 'vitest';
import { ESCAPE_LINES } from '../sim/catalogue';
import { STORY } from '../sim/story';

const LIFE_S = 4 + 1; // seaside.monologueS + monologueGapS defaults
const lines = STORY.flatMap((s) => s.monologue.map((l) => ({ scene: s.id, text: l.text })));
const all = [...lines.map((l) => l.text), ...Object.values(ESCAPE_LINES).flat()];
const words = (t: string) => t.split(/\s+/).filter((w) => /\w/.test(w)).length;

describe('narrative pass (#196)', () => {
  it('keeps every line short and never names Lou', () => {
    for (const t of all) {
      expect(words(t), t).toBeLessThanOrEqual(8);
      expect(t, t).not.toMatch(/\blou\b/i);
    }
  });

  it('times no line to land in (or just before) a planned sprint', () => {
    for (const s of STORY) for (const l of s.monologue) for (const p of s.pulls) {
      const t = l.at * s.planS;
      expect(t + LIFE_S <= p.atS || t >= p.atS + p.planS, `${s.id}: "${l.text}" at ${t.toFixed(0)} s`).toBe(true);
    }
  });
});
