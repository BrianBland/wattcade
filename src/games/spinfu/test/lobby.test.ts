// Backstage lobby (PROMOTION.md §7 item 7): the show opens on the Studio Wall and starts when the rider pedals.
import { describe, expect, it } from 'vitest';
import type { Profile, TrainerCommand } from '../../../contracts';
import { createGameSession, testProfile } from '../../../core';
import { InputHub, ScriptedInput } from '../../../input';
import { module as spinfu } from '../index';
import type { SpinFuCheckpoint, SpinFuSave, SpinFuSnapshot } from '../sim/types';

const snap = (s: { sim: { snapshot(): unknown } }) => s.sim.snapshot() as SpinFuSnapshot;
const veteran: SpinFuSave = {
  v: 1, bestScore: 9000, bestWaves: 12, bestCombo: 8, totalKos: 400, bossesDefeated: 1,
  pairingsCleared: ['dusters_bunnies', 'mallet_vending'], actsS: ['dusters_bunnies'], caughtSpecies: ['giant_boot'],
};
function profileWith(save?: SpinFuSave): Profile {
  const p = testProfile();
  return save ? { ...p, gameData: { ...p.gameData, spinfu: save } } : p;
}
function session(script: string | null, opts: { profile?: Profile; input?: InputHub; simOpts?: Record<string, unknown>; seed?: number } = {}) {
  return createGameSession({
    game: spinfu, profile: opts.profile ?? profileWith(veteran), input: opts.input ?? new InputHub(),
    fake: script ? { script } : {}, seed: opts.seed ?? 5, simOpts: opts.simOpts,
  });
}
// The mixer's neutral fallback is a flat road (sim 0 %); the game's own channel sends resistance (or ERG).
const spinfuCommands = (cmds: readonly TrainerCommand[]) => cmds.filter((c) => c.mode === 'resistance' || c.mode === 'erg');

describe('Spin-Fu backstage lobby', () => {
  it('opens backstage: inMenu, a Start show button, the wall in the snapshot and no resistance', () => {
    const s = session('idle');
    expect(s.sim.inMenu?.()).toBe(true);
    const hud = s.sim.hud?.();
    expect(hud?.controls?.map((c) => c.button)).toEqual(['a']);
    expect(hud?.touchControls).toEqual(['a']);
    expect(hud?.playControls).toEqual([]); // the show has no buttons: the controls card doesn't change
    s.step(30 * 60);
    const v = snap(s);
    expect(v.phase).toBe('lobby');
    expect(v.lobby?.first).toBe(false);
    expect(v.lobby?.fill).toBe(0);
    expect(v.lobby?.wall.actsS).toEqual(['dusters_bunnies']);
    expect(v.lobby?.wall.caughtSpecies).toEqual(['giant_boot']);
    expect(v.cue?.active).toBe(false);
    expect(s.sim.summary().waves).toBe(0);
    expect(spinfuCommands(s.commands)).toEqual([]);
    expect(s.sim.checkpoint?.()).toBeNull();
  });

  it('starts the show after sustained pedalling, then inMenu stays false for the whole show', () => {
    const s = session('z2');
    let startedAt = -1;
    for (let i = 0; i < 30 * 13; i++) {
      s.step(1);
      if (startedAt < 0 && !s.sim.inMenu?.()) startedAt = i / 30;
      if (startedAt < 0) expect(snap(s).phase).toBe('lobby');
    }
    expect(startedAt).toBeGreaterThan(9.5); // the meter takes ~10 s of pedalling (riders arrive already spinning)
    expect(startedAt).toBeLessThan(11.5);
    expect(snap(s).lobby).toBeUndefined();
    expect(spinfuCommands(s.commands).length).toBeGreaterThan(0); // resistance only once the show starts
    for (let sec = 0; sec < 180; sec++) {
      s.step(30);
      expect(s.sim.inMenu?.(), `inMenu at ${sec} s`).toBe(false);
      expect(snap(s).phase).not.toBe('lobby');
    }
    expect(Number(s.sim.summary().waves)).toBeGreaterThan(1);
  });

  it('fills while pedalling and drains when the rider stops', () => {
    const s = session(null);
    s.fakeBike!.manual.cadence = 80;
    s.step(30 * 4);
    const partial = snap(s).lobby!.fill;
    expect(partial).toBeGreaterThan(0.2);
    expect(partial).toBeLessThan(1);
    s.fakeBike!.manual.cadence = 0;
    s.step(60);
    expect(snap(s).lobby!.fill).toBeLessThan(partial);
    expect(snap(s).phase).toBe('lobby');
    s.fakeBike!.manual.cadence = 30; // under the start cadence: never starts
    s.step(30 * 10);
    expect(snap(s).phase).toBe('lobby');
  });

  it('A starts the show at once (the touch / controller Start show button)', () => {
    const input = new InputHub();
    const s = session('idle', { input });
    s.step(30);
    expect(s.sim.inMenu?.()).toBe(true);
    input.setScript(new ScriptedInput([{ t: 0, press: 'a' }, { t: 0.2, release: 'a' }]));
    s.step(3);
    expect(s.sim.inMenu?.()).toBe(false);
    expect(snap(s).phase).toBe('intro');
  });

  it("is short and simple on a rider's first show", () => {
    const first = session('z2', { profile: profileWith() });
    expect(snap(first).lobby?.first).toBe(true);
    let at = 0;
    while (first.sim.inMenu?.() && at < 30 * 10) { first.step(1); at++; }
    const vet = session('z2');
    let atVet = 0;
    while (vet.sim.inMenu?.() && atVet < 30 * 10) { vet.step(1); atVet++; }
    expect(at).toBeLessThan(atVet);
  });

  it('opens the same first act and replays deterministically after the lobby', () => {
    const a = session('z2', { seed: 9 }), b = session('z2', { seed: 9 }), direct = session('z2', { seed: 9, simOpts: { backstage: false } });
    expect(snap(a).pairingId).toBe(snap(direct).pairingId);
    a.step(30 * 90); b.step(30 * 90);
    expect(a.sim.summary()).toEqual(b.sim.summary());
  });

  it('resume (a live checkpoint) skips the lobby', () => {
    const s = session('z2', { simOpts: { backstage: false } });
    let cp: SpinFuCheckpoint | null = null;
    for (let i = 0; i < 30 * 240 && !cp; i++) { s.step(1); cp = (s.sim.checkpoint?.() as SpinFuCheckpoint | null) ?? null; }
    expect(cp).not.toBeNull();
    const r = session('idle', { simOpts: { resume: cp } });
    expect(r.sim.inMenu?.()).toBe(false);
    expect(snap(r).phase).not.toBe('lobby');
    r.step(30);
    expect(snap(r).lobby).toBeUndefined();
  });

  it('marks the Studio Wall seals and first catches it added on the wave-clear / winch-catch events', () => {
    const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
    const s = createGameSession({ game: spinfu, profile: profileWith(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 3,
      simOpts: { pairing: 'winch_catches' }, onEmit: (e) => events.push(e as never) });
    s.step(30 * 240);
    const clears = events.filter((e) => e.type === 'wave-clear');
    const sRanks = clears.filter((e) => e.data?.rank === 'S');
    expect(sRanks.length).toBeGreaterThan(0);
    for (const e of sRanks) expect(e.data?.newSeal).toBe(1); // a first show: every S is a first seal (one per act)
    expect(new Set(sRanks.map((e) => e.data?.pairing)).size).toBe(sRanks.length);
    for (const e of clears.filter((c) => c.data?.rank !== 'S')) expect(e.data?.newSeal).toBe(0);
    const catches = events.filter((e) => e.type === 'winch-catch');
    expect(catches.length).toBeGreaterThan(0);
    expect(catches[0]!.data?.first).toBe(true);
  });
});
