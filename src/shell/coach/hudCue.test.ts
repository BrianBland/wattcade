import { describe, expect, it } from 'vitest';
import type { CoachCue } from '../../contracts';
import type { CoachShow } from './coach';
import { coachCaption, coachCss, coachTargets } from './hudCue';

const show = (cue: Partial<CoachCue>, caption = false): CoachShow => ({ cue: { id: 'x', kind: 'nudge', priority: 3, ...cue }, key: 'g/x', caption, since: 0 });

describe('Coach HUD cue', () => {
  it('pulses the named control (every key of a group) in the cue tint', () => {
    expect(coachTargets('dpad')).toEqual(['up', 'down', 'left', 'right']);
    expect(coachTargets('shiftersL')).toEqual(['shiftUpL', 'shiftDnL']);
    const css = coachCss(show({ show: { button: 'z', tint: '#cf7dff' } }));
    expect(css).toContain('.ride-hud [data-control="z"]');
    expect(css).toContain('--coach-color:#cf7dff');
    expect(css).not.toContain('.zw-bar');
  });
  it('pulses the zone rail, ignores unsafe tints, and is empty with nothing to show', () => {
    const css = coachCss(show({ show: { zone: true, tint: 'red;}body{display:none' } }));
    expect(css).toContain('.ride-hud .zw-bar');
    expect(css).not.toContain('body');
    expect(coachCss(null)).toBe('');
    expect(coachCss(show({ learned: true }))).toBe('');
  });
  it('captions only when the Coach says the cue has earned words, naming the button by its glyph', () => {
    const cue = { show: { button: 'z' as const, text: 'Purple leads · mount the Railgun' } };
    expect(coachCaption(show(cue))).toBeNull();
    const c = coachCaption(show(cue, true))!;
    expect(c.text).toBe('Purple leads · mount the Railgun');
    expect(c.glyph?.glyph).toBeTruthy();
  });
});
