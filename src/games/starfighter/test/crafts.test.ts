import { describe, it, expect } from 'vitest';
import { createGameSession, testProfile, NullInput, TimelineInput, DataHub, FakeTrainer } from '../../../core';
import { module } from '../index';
import { escortAvailable, strikerAvailable, migrateSave } from '../sim/save';
import { upgradeCost, UPGRADES } from '../sim/meta';
import { arsenalTier, craftLevel, perks } from '../sim/progression';
import type { SfSnapshot } from '../sim/types';
import { longMusic, rig } from './rig';

describe('craft selection and save migration', () => {
  it('preserves legacy investment and best without carrying permanent damage bonuses', () => {
    const legacy = { best: 9999, bank: 250, upgrades: { cannons: 2 }, runs: 4 };
    const s = migrateSave(legacy);
    expect(s.legacy).toEqual(legacy); expect(s.legacyBest).toBe(9999); expect(s.best).toBe(0);
    expect(s.unlockCredit).toBe(250 + upgradeCost(UPGRADES[0], 0) + upgradeCost(UPGRADES[0], 1));
    expect(migrateSave(s as unknown as Record<string, unknown>)).toEqual(s);
  });
  it('new riders start with only the Cruiser; Escort unlocks at Cruiser level 3, persists once, and retains selected craft', () => {
    const fresh = rig(); expect(fresh.snap().crafts.escort.unlocked).toBe(false); expect(fresh.snap().crafts.cruiser.level).toBe(1);
    const nearly = migrateSave({ v: 3, best: 0, legacyBest: 0, runs: 1, onTargetS: 89 * 60, unlockCredit: 0, craft: 'cruiser', totals: { kills: 0, bosses: 0 }, craftS: { cruiser: 89 * 60, escort: 0 }, unlocked: ['cruiser'] });
    expect(escortAvailable(nearly)).toBe(false);
    const r = rig({}, 'z2', undefined, nearly as unknown as Record<string, unknown>); const events: string[] = [];
    r.s.ctx.emit = ((ev: { type: string }) => { events.push(ev.type); }) as typeof r.s.ctx.emit;
    r.seconds(90); expect(r.snap().crafts.cruiser.level).toBe(3); expect(events).toContain('craftLevel'); expect(r.snap().wingmen).toBe(1);
    r.s.sim.dispose!(); expect(escortAvailable(r.saved())).toBe(true); expect(r.saved().unlocked).toContain('escort');
    const before = r.saved().craftS.cruiser; r.s.sim.dispose!(); expect(r.saved().craftS.cruiser).toBe(before);
    const next = rig({ craft: 'escort' }, 'z2', undefined, r.saved() as unknown as Record<string, unknown>);
    expect(next.snap().craft).toBe('escort'); expect(next.saved().runs).toBe(3);
  });
  it('craft levels add companions and arsenal ceiling, never raw damage; tester mode unlocks everything', () => {
    expect(craftLevel(0).level).toBe(1); expect(craftLevel(45 * 60).level).toBe(2); expect(craftLevel(630 * 60)).toMatchObject({ level: 10, nextAtS: null });
    expect(perks('cruiser', 1)).toMatchObject({ arsenalCap: 5, wingmen: 0, heavy: false });
    expect(perks('cruiser', 10)).toMatchObject({ arsenalCap: 8, wingmen: 2, heavy: true, ace: true });
    expect(perks('escort', 1).wingmen).toBe(2);
    expect(arsenalTier(60 * 60, 5)).toBe(5); expect(arsenalTier(60 * 60, 8)).toBe(8); expect(arsenalTier(5 * 60, 8)).toBe(2);
    const t = rig({ craft: 'escort', skipHangar: false }); t.s.tuning.set('starfighter.testerUnlockAll', 1); t.s.step(1);
    expect(t.snap()).toMatchObject({ tester: true, escortUnlocked: true }); expect(t.snap().crafts.cruiser.level).toBe(10);
    t.s.tuning.set('starfighter.arsenalPace', 20); t.s.sim.receive!({ type: 'launch' }); t.seconds(200);
    expect(t.snap().gunLevel).toBe(8); expect(t.snap().heavy).toBe(true); expect(t.snap().lockCapacity).toBe(14);
  });
  it('Escort signatures: wingmen shoot down bullets and a phrase beam sweeps the lane', () => {
    const r = rig({ craft: 'escort' }, 'z2', longMusic(), { bank: 1000 }); const events: string[] = [];
    r.s.ctx.emit = ((ev: { type: string }) => { events.push(ev.type); }) as typeof r.s.ctx.emit; r.seconds(240);
    expect(r.snap().eaten).toBeGreaterThan(20); expect(events.filter(e => e === 'beam').length).toBeGreaterThan(5);
    expect(events).not.toContain('fullLock');
    const c = rig({}, 'z2', longMusic()); const ce: string[] = [];
    c.s.ctx.emit = ((ev: { type: string }) => { ce.push(ev.type); }) as typeof c.s.ctx.emit; c.seconds(240);
    expect(ce).toContain('fullLock'); expect(c.snap().eaten).toBe(0);
  }, 15_000);
  it('locked craft cannot be selected by options or touch', () => {
    const r = rig({ skipHangar: false, craft: 'escort' });
    r.s.sim.receive!({ type: 'craft', craft: 'escort' }); r.seconds(1); expect(r.snap().craft).toBe('cruiser');
    r.s.sim.receive!({ type: 'launch' }); r.seconds(1); expect(r.snap().phase).toBe('run');
  });
  it('the Tempo Striker unlocks at Cruiser level 5 or Escort level 3 and stays unlocked', () => {
    const base = { v: 3, best: 0, legacyBest: 0, runs: 1, onTargetS: 0, unlockCredit: 0, craft: 'striker', totals: { kills: 0, bosses: 0 }, unlocked: ['cruiser'] };
    expect(rig({ craft: 'striker' }).snap().craft).toBe('cruiser');
    expect(rig({ craft: 'striker' }, 'z2', undefined, { ...base, craftS: { cruiser: 209 * 60, escort: 89 * 60, striker: 0 } }).snap().craft).toBe('cruiser');
    expect(strikerAvailable(migrateSave({ ...base, craftS: { cruiser: 210 * 60, escort: 0 } }))).toBe(true);
    const viaEscort = rig({ craft: 'striker' }, 'z2', undefined, { ...base, craftS: { cruiser: 0, escort: 90 * 60, striker: 0 } });
    expect(viaEscort.snap().craft).toBe('striker'); expect(viaEscort.snap().crafts.striker.unlocked).toBe(true);
    viaEscort.s.sim.dispose!(); expect(viaEscort.saved().unlocked).toContain('striker');
    // Controller craft cycling reaches it in the hangar.
    const menu = rig({ skipHangar: false }, 'z2', undefined, { ...base, craft: 'cruiser', craftS: { cruiser: 210 * 60, escort: 0, striker: 0 } },
      new TimelineInput([{ t: 0.2, press: 'left' }, { t: 0.3, release: 'left' }]));
    menu.seconds(1); expect(menu.snap().craft).toBe('striker');
  });
  it('the Striker rides harder in ERG with a spin ask, and its flank moves strike what they pass', () => {
    const save = { v: 3, best: 0, legacyBest: 0, runs: 1, onTargetS: 0, unlockCredit: 0, craft: 'striker', totals: { kills: 0, bosses: 0 }, unlocked: ['cruiser', 'striker'], craftS: { cruiser: 0, escort: 0, striker: 0 } };
    const r = rig({ craft: 'striker' }, 'cadence-follow', longMusic(), save); let rpmSeen = 0;
    for (let i = 0; i < 600; i++) { r.seconds(1); if (r.snap().drive.level === 'burn') rpmSeen = Math.max(rpmSeen, r.snap().drive.rpm ?? 0); }
    const watts = r.s.commands.flatMap(c => c.mode === 'erg' ? [c.watts] : []);
    expect(Math.max(...watts)).toBeLessThanOrEqual(Math.round(0.88 * 200) + 1); expect(Math.max(...watts)).toBeGreaterThan(165);
    expect(watts.some(w => w < 140)).toBe(true); expect(rpmSeen).toBeGreaterThan(95);
    const sum = r.s.sim.summary(); expect(Number(sum.strikeHits)).toBeGreaterThan(10); expect(Number(sum.hits)).toBe(0); expect(r.snap().drive.level).toBeDefined();
    expect(r.s.sim.hud!().gears).toBe(false);
  }, 30_000);
  it.each([0.7, 1.3])('difficulty set to %s from Pause moves the Escort\'s watt band with the trainer', (difficulty) => {
    const r = rig({ craft: 'escort' }, 'z2', longMusic(), { bank: 1000 }); let asked = 120;
    // the trainer holds the rider on the last watts it was sent
    r.s.fakeBike!.useScript({ name: 'hold', description: '', powerFtp: () => { const c = r.s.commands.at(-1); if (c?.mode === 'erg') asked = c.watts; return asked / 200; }, cadence: () => 90 });
    r.seconds(30); r.s.mixer.setDifficulty(difficulty); r.seconds(30);
    const before = Number(r.s.sim.summary().onTargetS); r.seconds(120);
    expect(Number(r.s.sim.summary().onTargetS) - before).toBeGreaterThan(60);
  });
  it('the Striker on a trainer without ERG rides gears with a higher band and more resistance', () => {
    const profile = testProfile(); profile.gameData.starfighter = { v: 3, best: 0, legacyBest: 0, runs: 1, onTargetS: 0, unlockCredit: 0, craft: 'striker', totals: { kills: 0, bosses: 0 }, unlocked: ['cruiser', 'striker'], craftS: { cruiser: 0, escort: 0, striker: 0 } };
    const hub = new DataHub(), trainer = new FakeTrainer(); trainer.capabilities.erg = false; hub.attachTrainer(trainer);
    const s = createGameSession({ game: module, profile, input: new NullInput(), dataHub: hub, fake: false, simOpts: { craft: 'striker', skipHangar: true }, media: { timeline: longMusic() } });
    let burnFloor = 0; for (let i = 0; i < 400; i++) { s.step(30); const snap = s.sim.snapshot() as SfSnapshot; if (snap.drive.level === 'burn') burnFloor = Math.max(burnFloor, snap.effort.floorWatts); }
    expect((s.sim.snapshot() as SfSnapshot).craft).toBe('striker'); expect(s.sim.hud!().gears).toBe(true);
    expect(s.commands.every(c => c.mode !== 'erg')).toBe(true); expect(burnFloor).toBe(160);
    expect(Math.max(...s.commands.flatMap(c => c.mode === 'sim' ? [c.gradePct] : []))).toBeCloseTo(1.2, 5);
  }, 30_000);
  it('keeps the cruiser available and blocks the ERG craft on an unsupported trainer', () => {
    const profile = testProfile(); profile.gameData.starfighter = { bank: 1000 };
    const hub = new DataHub(), trainer = new FakeTrainer(); trainer.capabilities.erg = false; hub.attachTrainer(trainer);
    const s = createGameSession({ game: module, profile, input: new NullInput(), dataHub: hub, fake: false, simOpts: { craft: 'escort', skipHangar: true } });
    s.step(30); const snap = s.sim.snapshot() as SfSnapshot;
    expect(snap.craft).toBe('cruiser'); expect(snap.ergAvailable).toBe(false);
    expect(s.commands.every(c => c.mode !== 'erg')).toBe(true); expect(module.requires?.erg).toBeUndefined();
  });
  it('controller selection and launch match touch behavior', () => {
    const profile = testProfile(); profile.gameData.starfighter = { bank: 1000 };
    const input = new TimelineInput([{ t: 0.2, press: 'right' }, { t: 0.3, release: 'right' }, { t: 0.5, press: 'a' }]);
    const s = createGameSession({ game: module, profile, input, fake: { script: 'z2' } }); s.step(30);
    expect((s.sim.snapshot() as SfSnapshot).craft).toBe('escort'); expect(s.sim.inMenu!()).toBe(false);
  });
  it('publishes explicit touchControls: empty in the tappable hangar, active buttons in flight, plus z on elite wings', () => {
    const r = rig({ skipHangar: false }, 'z2', longMusic());
    expect(r.s.sim.hud!().touchControls).toEqual([]);
    r.s.sim.receive!({ type: 'launch' }); r.seconds(1);
    expect(r.snap().charge).toBeLessThan(100);
    expect(r.s.sim.hud!().touchControls).toEqual(['left', 'right']);
    const novaHint = () => r.s.sim.hud!().controls?.find(c => c.button === 'a');
    expect(novaHint()?.active).toBe(false);
    let sawEliteZ = false;
    for (let i = 0; i < 180 && !sawEliteZ; i++) {
      r.seconds(1);
      if (r.snap().eliteHint !== 0) {
        expect(r.s.sim.hud!().touchControls).toEqual(['left', 'right', ...(r.snap().charge >= 100 ? ['a'] : []), 'z']);
        sawEliteZ = true;
      }
    }
    expect(sawEliteZ).toBe(true);
  });
  it('shows the Nova button only while Nova is charged and not already covering', () => {
    const r = rig({ craft: 'escort' }, 'z2', undefined, { v: 2, bank: 1000 });
    r.s.tuning.set('starfighter.novaChargeS', 10); r.seconds(30);
    const novaHint = () => r.s.sim.hud!().controls?.find(c => c.button === 'a');
    expect(r.snap().charge).toBe(100);
    expect(r.s.sim.hud!().touchControls).toContain('a'); expect(novaHint()?.active).toBe(true);
    r.s.sim.receive!({ type: 'nova' }); r.seconds(1);
    expect(r.snap().coverLeft).toBeGreaterThan(0);
    expect(r.s.sim.hud!().touchControls).not.toContain('a'); expect(novaHint()?.active).toBe(false);
  });
  it('detects Push/Burn spin-up promptly via fastCadence before the 3s cadence average catches up', () => {
    const profile = testProfile();
    const hub = new DataHub(), trainer = new FakeTrainer(); hub.attachTrainer(trainer);
    const s = createGameSession({ game: module, profile, input: new NullInput(), dataHub: hub, fake: false, simOpts: { skipHangar: true }, media: { timeline: longMusic() } });
    // Cruise at 130 W / 86 RPM until a Push or Burn begins and asks for a higher spin.
    let pushed = false;
    for (let i = 0; i < 30 * 120; i++) {
      s.bikeStore.ingestTrainer({ power: 130, cadence: 86 }); s.step(1);
      const snap = s.sim.snapshot() as SfSnapshot;
      if (snap.drive.level !== 'cruise' && snap.drive.rpm !== null && !snap.drive.met) { pushed = true; break; }
    }
    expect(pushed).toBe(true);
    const ask = (s.sim.snapshot() as SfSnapshot).drive.rpm!;
    // Step instantaneous cadence above the ask for 0.6s: fastCadence meets it while cadence3s still lags below ask - 2.
    for (let i = 0; i < 18; i++) { s.bikeStore.ingestTrainer({ power: 135, cadence: ask + 4 }); s.step(1); }
    expect(s.ctx.bike().cadence3s).toBeLessThan(ask - 2);
    expect((s.sim.snapshot() as SfSnapshot).drive.met).toBe(true);
  });
});
