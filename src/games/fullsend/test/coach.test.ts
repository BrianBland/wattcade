import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import type { CoachCue } from '../../../contracts';
import { module } from '../index';
import { FS_TIP_IDS, FsCoach, LEARNED_HOLD_S, fsCueId, fsTipOf, type FsCoachView } from '../sim/coach';
import { plateAlpha, tipPlate } from '../render/tips';

const T = { gear: () => 8, badLandings: () => 3, lift: () => 0.25 };
const base: FsCoachView = {
  t: 0, phase: 'recovery', mode: 'road', hopAge: 0, tier: 'ground', toTier: null, plunging: false, gliding: false, tierT: 10, lift: 0,
  lean: 0, perfects: 0, bads: 0, jet: null, wind: 0, gear: 6, gearsWork: true, forkOpen: false, forkPicked: false,
};
const cue = (cues: CoachCue[], tip: string) => cues.find((c) => c.id === `fs.${tip}`);
/** Feed views in order; returns the coach and the cues after the last one. */
function run(views: Array<Partial<FsCoachView>>) {
  const c = new FsCoach(T);
  let cues: CoachCue[] = [];
  for (const v of views) { const full = { ...base, ...v }; c.update(full); cues = c.cues(full); }
  return { c, cues };
}

describe('Full Send tips as Coach cues', () => {
  it('gears: low gear on the approach pulses gear-up, shifting up is learned once per approach', () => {
    expect(cue(run([{ phase: 'approach', t: 1 }]).cues, 'gears')?.show?.button).toBe('shiftUpL');
    const shifted = run([{ phase: 'approach', t: 1 }, { phase: 'approach', t: 2, gear: 9 }]).cues;
    expect(cue(shifted, 'gears')).toMatchObject({ learned: true, priority: 3 });
    // later in the same approach (dropping back down and up again) it counts once; after the hold it's gone
    const r = run([{ phase: 'approach', t: 1, gear: 9 }, { phase: 'approach', t: 2, gear: 6 }, { phase: 'approach', t: 3, gear: 9 }]);
    expect(cue(r.cues, 'gears')?.learned).toBeUndefined();
    expect(cue(run([{ phase: 'approach', t: 1, gear: 9 }, { phase: 'approach', t: 1 + LEARNED_HOLD_S + 0.1, gear: 9 }]).cues, 'gears')).toBeUndefined();
  });

  it('gears: never asks when shifting does nothing (ERG-only trainer)', () => {
    expect(cue(run([{ phase: 'approach', t: 1, gearsWork: true }]).cues, 'gears')).toBeDefined(); // baseline
    expect(cue(run([{ phase: 'approach', t: 1, gearsWork: false }]).cues, 'gears')).toBeUndefined();
    expect(cue(run([{ phase: 'approach', t: 1, gearsWork: false, gear: 11 }]).cues, 'gears')).toBeUndefined();
  });

  it('erg: at GO an ERG-only trainer explains it sets the load; riding the sprint out is learned', () => {
    expect(cue(run([{ phase: 'effort', t: 1, gearsWork: false }]).cues, 'erg')).toMatchObject({ show: {}, priority: 2 });
    expect(cue(run([{ phase: 'effort', t: 1, gearsWork: true }]).cues, 'erg')).toBeUndefined(); // sim mode: gears do it
    expect(cue(run([{ phase: 'approach', t: 1, gearsWork: false }]).cues, 'erg')).toBeUndefined(); // not before GO
    const done = run([{ phase: 'effort', t: 1, gearsWork: false }, { phase: 'recovery', t: 2, gearsWork: false }]).cues;
    expect(cue(done, 'erg')?.learned).toBe(true);
    expect(tipPlate('erg', { jetRpm: 100, moonRings: 4 })).toContain('trainer sets the load');
  });

  it('lean: shows in a hop until the rider leans, learned once per hop', () => {
    expect(cue(run([{ mode: 'hop', hopAge: 0.6, t: 1 }]).cues, 'lean')?.show).toEqual({ button: 'dpad' });
    expect(cue(run([{ mode: 'hop', hopAge: 0.2, t: 1 }]).cues, 'lean')).toBeUndefined(); // not yet: the hop just started
    const r = run([{ mode: 'hop', hopAge: 0.6, t: 1 }, { mode: 'hop', hopAge: 0.7, t: 1.1, lean: -1 }]);
    expect(cue(r.cues, 'lean')?.learned).toBe(true);
    // still leaning later in the same hop: no second learn, and no cue after the hold
    const after = run([{ mode: 'hop', hopAge: 0.6, t: 1, lean: -1 }, { mode: 'hop', hopAge: 0.6 + LEARNED_HOLD_S, t: 1 + LEARNED_HOLD_S + 0.1, lean: -1 }]);
    expect(cue(after.cues, 'lean')).toBeUndefined();
  });

  it('landing: three bad landings since the last perfect bring the nudge back; a perfect landing is learned and resets it', () => {
    const hop = { mode: 'hop', hopAge: 0.5 } as const;
    expect(cue(run([{ bads: 2, t: 1 }, { bads: 2, t: 2, ...hop }]).cues, 'landing')).toBeUndefined();
    const nag = run([{ t: 0 }, { bads: 3, t: 1 }, { bads: 3, t: 2, ...hop }]).cues;
    expect(cue(nag, 'landing')?.show).toBeDefined();
    const fixed = run([{ t: 0 }, { bads: 3, t: 1 }, { bads: 3, perfects: 1, t: 2 }]).cues;
    expect(cue(fixed, 'landing')?.learned).toBe(true);
    expect(cue(run([{ t: 0 }, { bads: 3, t: 1 }, { bads: 3, perfects: 1, t: 2 }, { bads: 3, perfects: 1, t: 5, ...hop }]).cues, 'landing')).toBeUndefined();
  });

  it('world tips are learned by riding them out, shown or not', () => {
    expect(cue(run([{ tier: 'moon', t: 1 }]).cues, 'moon')?.show).toEqual({});
    expect(cue(run([{ tier: 'moon', t: 1 }, { tier: 'moon', toTier: 'sea', plunging: true, t: 2 }]).cues, 'moon')?.learned).toBe(true);
    expect(cue(run([{ tier: 'sea', t: 1 }, { tier: 'ground', t: 2 }]).cues, 'sea')?.learned).toBe(true);
    expect(cue(run([{ wind: -0.5, t: 1 }]).cues, 'wind')?.show).toBeDefined();
    expect(cue(run([{ wind: -0.5, t: 1 }, { wind: 0, t: 2 }]).cues, 'wind')?.learned).toBe(true);
    expect(cue(run([{ lift: 0.5, t: 1 }, { lift: 0.5, toTier: 'sky', t: 2 }]).cues, 'lift')?.learned).toBe(true);
    expect(cue(run([{ tier: 'sky', t: 1, jet: 'weak' }]).cues, 'sky')?.show?.button).toBe('b');
    expect(cue(run([{ tier: 'sky', t: 1, jet: 'weak' }, { tier: 'sky', t: 2, jet: 'on' }]).cues, 'sky')?.learned).toBe(true);
    expect(cue(run([{ plunging: true, tierT: 0.5, t: 1 }]).cues, 'glide')).toMatchObject({ priority: 3, show: { button: 'left' } });
    expect(cue(run([{ plunging: true, tierT: 0.5, t: 1 }, { plunging: true, gliding: true, tierT: 0.6, t: 2 }]).cues, 'glide')?.learned).toBe(true);
  });

  it('fork: only on the road while the route is open, learned on a pick', () => {
    expect(cue(run([{ forkOpen: true, t: 1 }]).cues, 'fork')).toBeDefined();
    expect(cue(run([{ forkOpen: true, mode: 'hop', hopAge: 0.1, t: 1 }]).cues, 'fork')).toBeUndefined();
    expect(cue(run([{ forkOpen: true, t: 1 }, { forkOpen: true, forkPicked: true, t: 2 }]).cues, 'fork')?.learned).toBe(true);
  });

  it('cue ids round-trip, every tip has plate words, and plates fade in and out', () => {
    for (const tip of FS_TIP_IDS) {
      expect(fsTipOf(fsCueId(tip))).toBe(tip);
      expect(tipPlate(tip, { jetRpm: 100, moonRings: 4 }).length).toBeGreaterThan(10);
    }
    expect(fsTipOf('td.weapon-match')).toBeNull();
    expect(tipPlate('sky', { jetRpm: 104.6, moonRings: 4 })).toContain('105 rpm');
    expect(plateAlpha(0, null)).toBe(0);
    expect(plateAlpha(1, null)).toBe(1);
    expect(plateAlpha(1, 0.1)).toBeCloseTo(0.7);
    expect(plateAlpha(1, 1)).toBe(0);
  });
});

describe('Full Send sim publishes tips through hud().cues', () => {
  it('a long ride lists cues the Coach can show, and no tip is pushed on its own', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, simOpts: { tour: 'quick' }, seed: 3 });
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 60 * 6; i++) {
      s.step(1);
      for (const c of s.sim.hud?.()?.cues ?? []) { expect(c.id.startsWith('fs.')).toBe(true); expect(c.show?.text).toBeUndefined(); seen.add(c.id); }
    }
    expect(seen.size).toBeGreaterThan(0);
    expect((s.sim.snapshot() as Record<string, unknown>).tip).toBeUndefined();
  });
});
