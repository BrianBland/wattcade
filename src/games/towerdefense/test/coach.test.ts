import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import type { Button, CoachCue, InputState } from '../../../contracts';
import { module } from '../index';
import { LEVEL_0 } from '../sim/level';
import { MATCHUP, WEAPON_ELEMENT, type Element, type Weapon } from '../sim/defs';
import { BROOD_TINT, LEARNED_HOLD_S, WEAPON_BUTTON, WEAPON_MATCH_CUE, WeaponCoach, type WeaponCoachView } from '../sim/coach';
import { armsHtml, coachBrood, coachCopy, radarHtml } from '../render/panels';
import type { TdSnapshot } from '../sim/types';

const strongVs = (el: Element): Weapon => (Object.keys(MATCHUP) as Weapon[]).reduce((a, b) => MATCHUP[b][el] > MATCHUP[a][el] ? b : a);
const tuning = { windowHits: () => 20, minHits: () => 12, resistedShare: () => 0.6, learnS: () => 10 };
const view = (o: Partial<WeaponCoachView> = {}): WeaponCoachView => ({ t: 100, target: 'purple', weapon: 'gatling', quiet: false, strongVs, mult: (w, el) => MATCHUP[w][el], ...o });

describe('WeaponCoach (the wrong-weapon trigger)', () => {
  it('lists the nudge once enough turret hits on the leading brood were resisted, pointing at its counter in its colour', () => {
    const c = new WeaponCoach(tuning);
    for (let i = 0; i < 11; i++) c.hit('purple', true);
    expect(c.cues(view())).toEqual([]); // 11 < 12 hits: not yet
    c.hit('purple', true);
    const [cue] = c.cues(view());
    expect(cue).toMatchObject({ id: WEAPON_MATCH_CUE, kind: 'nudge', priority: 3, show: { button: WEAPON_BUTTON.rail, tint: BROOD_TINT.purple } });
    expect(cue.show!.text!.split(/\s+/).length).toBeLessThanOrEqual(8);
    expect(cue.show!.text).toBe('Magenta leads · mount the Railgun');
  });
  it('stays quiet for a neutral or strong weapon, a mount in progress, menus and bots, and when the share is low', () => {
    const c = new WeaponCoach(tuning);
    for (let i = 0; i < 20; i++) c.hit('red', true);
    expect(c.cues(view({ target: 'red', weapon: 'gatling' }))).toEqual([]); // Gatling is neutral on red
    expect(c.cues(view({ target: 'red', weapon: 'flame' }))).toEqual([]);
    for (let i = 0; i < 20; i++) c.hit('purple', true);
    expect(c.cues(view({ quiet: true }))).toEqual([]);
    expect(c.cues(view({ target: null }))).toEqual([]);
    for (let i = 0; i < 12; i++) c.hit('purple', false); // a prism mix: 8 of 20 resisted
    expect(c.cues(view())).toEqual([]);
  });
  it('mounting the counter during the mistake, or soon after the lead changes, counts as learned for a moment', () => {
    const c = new WeaponCoach(tuning);
    for (let i = 0; i < 12; i++) c.hit('purple', true);
    c.mounted('rail', view({ t: 50 }));
    expect(c.cues(view({ t: 50, weapon: 'rail' }))).toEqual([{ id: WEAPON_MATCH_CUE, kind: 'nudge', priority: 3, learned: true }]);
    expect(c.cues(view({ t: 50 + LEARNED_HOLD_S + 0.01, weapon: 'rail' }))).toEqual([]);
    // a fresh lead: the right mount within learnS counts even before any hit; later it doesn't
    c.observe(200, 'red');
    c.mounted('flame', view({ t: 205, target: 'red', weapon: 'rail' }));
    expect(c.cues(view({ t: 205.5, target: 'red', weapon: 'flame' }))[0]?.learned).toBe(true);
    c.observe(300, 'blue');
    c.mounted('gatling', view({ t: 330, target: 'blue', weapon: 'flame' }));
    expect(c.cues(view({ t: 330.5, target: 'blue', weapon: 'gatling' }))).toEqual([]);
    // the wrong mount is never learning, and a mount clears the evidence
    for (let i = 0; i < 12; i++) c.hit('purple', true);
    c.mounted('flame', view({ t: 400 }));
    expect(c.cues(view({ t: 400.5 }))).toEqual([]);
  });
  it('counts turret hits and resisted ones for the summary', () => {
    const c = new WeaponCoach(tuning);
    c.hit('blue', false); c.hit('purple', true);
    expect([c.turretHits, c.resistedHits]).toEqual([2, 1]);
  });
});

class Pad {
  held = new Set<Button>(); private pressed = new Set<Button>();
  private st: InputState = { held: this.held, pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 99, source: 'script' };
  tap(b: Button) { this.pressed.add(b); }
  beginTick() { this.st = { ...this.st, pressed: this.pressed }; this.pressed = new Set(); }
  state() { return this.st; }
}
describe('Dynamo Defense publishes the nudge through hud().cues', () => {
  it('a rider on the wrong weapon gets the cue; mounting its counter reports it learned', () => {
    const pad = new Pad(), s = createGameSession({ game: module, profile: testProfile(), input: pad, fake: { script: 'z2' }, seed: 1,
      simOpts: { stars: 99, skipGarage: true, level: LEVEL_0 } });
    s.tuning.set('towerdefense.baseHp', 5000); s.tuning.set('towerdefense.commitGuardS', 0);
    const cueOf = (): CoachCue | undefined => s.sim.hud!().cues?.find((c) => c.id === WEAPON_MATCH_CUE);
    let cue: CoachCue | undefined;
    for (let i = 0; i < 30 * 900 && !cue?.show; i++) { s.step(1); cue = cueOf(); }
    expect(cue?.show?.button).toBeDefined(); // the Gatling meets a brood that resists it
    const snap = s.sim.snapshot() as TdSnapshot, counter = (Object.keys(WEAPON_BUTTON) as Weapon[]).find((w) => WEAPON_BUTTON[w] === cue!.show!.button)!;
    expect(snap.weapon).toBe('gatling');
    expect(WEAPON_ELEMENT[counter]).toBe(coachBrood(snap));
    // the radar names the counter while the Coach shows it
    expect(radarHtml(snap, 'h', undefined, counter)).toContain(coachCopy(coachBrood(snap)!, counter));
    // and lights the counter's weapon button (touch riders mount it there)
    expect(armsHtml(snap, counter)).toMatch(new RegExp(`class="td-arm coach"[^>]*data-weapon="${counter}"`));
    expect(armsHtml(snap)).not.toContain(' coach');
    pad.tap(cue!.show!.button as Button); s.step(1);
    expect(cueOf()).toMatchObject({ learned: true });
    expect(cueOf()?.show).toBeUndefined();
    s.step(30 * 2);
    expect(cueOf()).toBeUndefined(); // mounting, then the counter is on: nothing to nudge
    expect(Number(s.sim.summary().resistedHits)).toBeGreaterThan(0);
  });
});
