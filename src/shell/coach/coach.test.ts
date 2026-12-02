import { describe, expect, it } from 'vitest';
import type { CoachCue } from '../../contracts';
import { Coach, DEFAULT_BUDGET, coachKey, rememberCoach, type CoachTick } from './coach';

const nudge: CoachCue = { id: 'td.weapon-match', kind: 'nudge', priority: 3, show: { button: 'z', tint: '#cf7dff', text: 'Purple leads · mount the Railgun' } };
const teach: CoachCue = { id: 'td.tier', kind: 'teach', priority: 1, show: { button: 'shiftersR' } };
const tick = (t: number, cues: CoachCue[], o: Partial<CoachTick> = {}): CoachTick => ({ t, now: 1000 + t, cues, hard: false, tips: undefined, worldDraws: true, ...o });
const KEY = coachKey('towerdefense', nudge.id);

describe('Coach budget', () => {
  it('shows a priority-3 cue at once, records it, and drops it when the condition clears', () => {
    const c = new Coach('towerdefense', undefined);
    const r = c.tick(tick(1, [nudge]));
    expect(r.active?.cue.id).toBe(nudge.id);
    expect(r.active?.caption).toBe(false); // the first showing is wordless: the key glows, the world shows the rest
    expect(r.events).toEqual([{ type: 'shown', key: KEY, record: { shown: 1, learned: 0, last: 1001 } }]);
    expect(c.tick(tick(2, [nudge])).events).toEqual([]); // still the same showing
    expect(c.tick(tick(3, [])).active).toBeNull();
  });
  it('holds lower priorities through the start grace, one cue at a time, then the gap between cues', () => {
    const c = new Coach('g', undefined);
    expect(c.tick(tick(5, [teach])).active).toBeNull();
    expect(c.tick(tick(DEFAULT_BUDGET.graceS, [teach, nudge])).active?.cue.id).toBe(nudge.id); // highest priority first
    expect(c.tick(tick(21, [teach, nudge])).active?.cue.id).toBe(nudge.id);
    c.tick(tick(22, [teach])); // nudge cleared
    expect(c.tick(tick(22 + DEFAULT_BUDGET.gapS - 1, [teach])).active).toBeNull();
    expect(c.tick(tick(22 + DEFAULT_BUDGET.gapS, [teach])).active?.cue.id).toBe(teach.id);
  });
  it('comes down after maxShowS, then repeats on an escalating cooldown, with words from the second showing', () => {
    const c = new Coach('g', undefined), gap = DEFAULT_BUDGET.gapS;
    c.tick(tick(1, [nudge]));
    expect(c.tick(tick(1 + DEFAULT_BUDGET.maxShowS, [nudge])).active).toBeNull(); // ignored: comes down
    const end1 = 1 + DEFAULT_BUDGET.maxShowS;
    expect(c.tick(tick(end1 + gap, [nudge])).active).toBeNull(); // 1 min after the first showing
    const second = c.tick(tick(end1 + DEFAULT_BUDGET.repeatS[0], [nudge])).active;
    expect(second?.caption).toBe(true); // ignored once: now it gets its words
    const end2 = end1 + DEFAULT_BUDGET.repeatS[0];
    c.tick(tick(end2, []));
    expect(c.tick(tick(end2 + DEFAULT_BUDGET.repeatS[0], [nudge])).active).toBeNull(); // 3 min after the second
    expect(c.tick(tick(end2 + DEFAULT_BUDGET.repeatS[1], [nudge])).active).not.toBeNull();
    c.tick(tick(end2 + 200, []));
    expect(c.tick(tick(end2 + 200 + 3600, [nudge])).active).toBeNull(); // shown 3 times unlearned: quiet this ride
  });
  it('counts each learned edge once, fades the cue at once, and retires a mastered cue for good', () => {
    const c = new Coach('towerdefense', { [KEY]: { shown: 4, learned: 2, last: 5 } });
    c.tick(tick(1, [nudge]));
    const learned = { ...nudge, show: undefined, learned: true };
    const r = c.tick(tick(2, [learned]));
    expect(r.active).toBeNull();
    expect(r.events).toEqual([{ type: 'learned', key: KEY, record: { shown: 5, learned: 3, last: 1002 } }]);
    expect(c.tick(tick(2.1, [learned])).events).toEqual([]); // the same edge
    expect(c.tick(tick(9999, [nudge])).active).toBeNull(); // mastered
    expect(new Coach('towerdefense', { [KEY]: { shown: 9, learned: 3, last: 0 } }).tick(tick(1, [nudge])).active).toBeNull();
  });
  it('learns unseen: a rider who already does it right never sees the cue', () => {
    const c = new Coach('g', undefined), learned = { ...nudge, learned: true };
    for (let i = 0; i < 3; i++) { c.tick(tick(i * 2, [learned])); c.tick(tick(i * 2 + 1, [])); }
    expect(c.record(nudge.id)?.learned).toBe(3);
    expect(c.tick(tick(100, [nudge])).active).toBeNull();
  });
  it('stays quiet in hard efforts and with Tips off; Tips fewer keeps only priority 3', () => {
    expect(new Coach('g', undefined).tick(tick(1, [nudge], { hard: true })).active).toBeNull();
    expect(new Coach('g', undefined).tick(tick(1, [nudge], { tips: 'off' })).active).toBeNull();
    expect(new Coach('g', undefined).tick(tick(60, [teach], { tips: 'fewer' })).active).toBeNull();
    expect(new Coach('g', undefined).tick(tick(60, [nudge], { tips: 'fewer' })).active).not.toBeNull();
    const c = new Coach('g', undefined); c.tick(tick(1, [nudge]));
    expect(c.tick(tick(2, [nudge], { tips: 'off' })).active).toBeNull(); // switching tips off clears a cue on screen
  });
  it('captions a words-only cue the first time', () => {
    const words: CoachCue = { id: 'g.words', kind: 'nudge', priority: 3, show: { text: 'Pedal to light the lamp' } };
    expect(new Coach('g', undefined).tick(tick(1, [words], { worldDraws: false })).active?.caption).toBe(true);
  });
  it('rememberCoach replaces one record in the profile settings', () => {
    const p = { settings: { coach: { a: { shown: 1, learned: 0, last: 1 } } } };
    expect(rememberCoach(p, 'b', { shown: 1, learned: 1, last: 2 }).settings.coach).toEqual({ a: { shown: 1, learned: 0, last: 1 }, b: { shown: 1, learned: 1, last: 2 } });
  });
});
