// RIPCORD v4 Rite: the soul strikes cast off the blade (render/rite/spells.ts): the jaw's snap, the arc's ends and a
// compound casting both its parents.
import { describe, expect, it } from 'vitest';
import { BloodSpell, GAPE, MawSpell, RESNAP, SNAP, SirenSpell, VoltSpell, arcPath, jawOpen, makeSpells } from '../render/rite/spells';

describe('RIPCORD spells', () => {
  it('the jaws gape wide, are shut on the contact, and a power-3 bite snaps twice', () => {
    expect(jawOpen(-GAPE, 1)).toBeGreaterThan(0.5);
    expect(jawOpen(-SNAP - 0.001, 1)).toBeGreaterThan(0.95);
    expect(jawOpen(0, 1)).toBe(0);
    expect(jawOpen(0.05, 1)).toBe(0);
    // the second snap re-opens between the two and is shut again on its own contact
    expect(jawOpen(RESNAP - SNAP - 0.01, 2)).toBeGreaterThan(0.3);
    expect(jawOpen(RESNAP, 2)).toBe(0);
    expect(jawOpen(RESNAP - SNAP - 0.01, 1)).toBe(0);
  });
  it('an arc starts and ends exactly on its two points and stays near the line', () => {
    const pts = arcPath(10, 50, 120, 20, 7, 30);
    expect(pts.slice(0, 2)).toEqual([10, 50]);
    expect(pts.slice(-2)).toEqual([120, 20]);
    for (let i = 0; i < pts.length; i += 2) expect(Math.abs(pts[i + 1] - (50 - (30 * (pts[i] - 10)) / 110))).toBeLessThan(40);
  });
  it('a compound form casts both parents; a plain cast its own soul', () => {
    const one = makeSpells({ id: 1, at: 2, soul: 'Maw', power: 2 });
    expect(one.map((s) => s.constructor)).toEqual([MawSpell]);
    const grinder = makeSpells({ id: 1, at: 2, soul: 'Maw', power: 2, rune: 'Grinder' });
    expect(grinder.map((s) => s.constructor)).toEqual([MawSpell, VoltSpell]);
    expect(grinder.every((s) => s.f.lead === 'Maw')).toBe(true);
    expect(makeSpells({ id: 1, at: 2, soul: 'Blood', power: 2, rune: 'Banshee' }).map((s) => s.constructor)).toEqual([BloodSpell, SirenSpell]);
  });
});
