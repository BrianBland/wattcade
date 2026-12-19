import { afterEach, describe, expect, it } from 'vitest';
import { createGameSession, NullInput, SCRIPTS, testProfile, TuningRegistry } from '../../../core';
import type { Button, InputState } from '../../../contracts';
import { module } from '../index';
import { ARCHETYPES } from '../sim/archetypes';
import { loadArt } from '../render/art32';

class TriggerInput {
  private queued = new Set<Button>();
  private st: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 99, source: 'script' };
  press(b: Button) { this.queued.add(b); }
  beginTick() {
    this.st = { ...this.st, pressed: new Set(this.queued), held: new Set(this.queued), released: new Set() };
    this.queued.clear();
  }
  state(): InputState { return this.st; }
}

describe('Purgatour P0 regressions', () => {
  afterEach(() => {
    for (const k of ['test-erg-spin105', 'test-erg-exposed', 'test-erg-surges']) delete SCRIPTS[k];
  });
  it('treats only initial pre-run Camp as inMenu and locks post-death Camp inputs during the DNF banner', () => {
    const reg = new TuningRegistry({ profileId: 'p0-camp' });
    reg.set('dungeon.enemyDamageScale', 3);
    reg.scoped('dungeon').num('playerHp', 100, 20, 500, 10);
    reg.set('dungeon.playerHp', 20);
    reg.scoped('dungeon').num('secondWindCdS', 540, 30, 1800, 10);
    reg.set('dungeon.secondWindCdS', 1800);

    const pad = new TriggerInput();
    const s = createGameSession({ game: module, profile: testProfile(), input: pad, fake: { script: 'z2' }, seed: 5, tuningRegistry: reg });
    const snap = () => s.sim.snapshot() as any;

    expect(snap().phase).toBe('camp');
    expect(s.sim.inMenu!()).toBe(true);
    expect(s.sim.hud!().touchControls).toEqual([]);

    // Start first descent with B
    pad.press('b');
    s.step(1);
    expect(snap().phase).toBe('run');
    expect(s.sim.inMenu!()).toBe(false);
    expect(s.sim.hud!().touchControls).toEqual(['a', 'b', 'y', 'z']);

    // Ride until first death returns to Camp
    for (let i = 0; i < 30 * 60 * 20 && snap().stats.deaths === 0; i++) s.step(1);
    expect(snap().stats.deaths).toBe(1);
    expect(snap().phase).toBe('camp');
    expect(s.sim.inMenu!()).toBe(false);
    expect(s.sim.hud!().touchControls).toEqual([]);

    // During the 2.1 s DNF lock, pressing B or tapping camp row 0 must not immediately restart
    s.step(30); // 1.0 s
    pad.press('b');
    s.sim.receive?.({ type: 'campRow', row: 0 });
    s.step(1);
    expect(snap().phase).toBe('camp');

    // Once past 2.1 s, pressing B starts the next run
    s.step(40); // total > 2.3 s
    pad.press('b');
    s.step(1);
    expect(snap().phase).toBe('run');
  });

  it('emits only a single SECOND WIND banner when Second Wind triggers', () => {
    const reg = new TuningRegistry({ profileId: 'p0-sw' });
    reg.set('dungeon.enemyDamageScale', 3);
    reg.scoped('dungeon').num('playerHp', 100, 20, 500, 10);
    reg.set('dungeon.playerHp', 20);
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { skipCamp: true, skills: 'none' }, tuningRegistry: reg });
    const snap = () => s.sim.snapshot() as any;
    let banners = -1;
    for (let i = 0; i < 30 * 60 * 15 && banners < 0; i++) {
      s.step(1);
      const p = snap();
      if (p.player.secondWindFlash > 0.9) {
        banners = p.fx.filter((f: any) => f.kind === 'banner' && f.text === 'SECOND WIND').length;
      }
    }
    expect(banners).toBe(1);
  });

  it('clears combat resistance grades and hides touch controls when the new-floor Level-Up skill offer opens', () => {
    const reg = new TuningRegistry({ profileId: 'p0-skill-grade' });
    reg.scoped('dungeon').num('baseDamage', 10, 1, 200, 1);
    reg.set('dungeon.baseDamage', 120);
    reg.scoped('dungeon').num('playerHp', 100, 20, 500, 10);
    reg.set('dungeon.playerHp', 500);
    reg.scoped('dungeon').num('skillOfferDelayS', 0.55, 0, 5, 0.1);
    reg.set('dungeon.skillOfferDelayS', 0.2);

    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 7, simOpts: { skipCamp: true, erg: false }, tuningRegistry: reg });
    let opened = false;
    for (let i = 0; i < 30 * 60 * 15 && !opened; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as any;
      if (snap.skillTree?.offer) {
        opened = true;
        s.step(30); // allow ResistanceMixer's 750 ms command rate limit to flush
        expect(s.sim.hud!().touchControls).toEqual([]);
        const dbg = s.mixer.debug();
        const ids = dbg.activeEffects.map((e: { id: string }) => e.id);
        expect(ids).not.toContain('boss-surge');
        expect(ids).not.toContain('swamp');
        expect(ids).not.toContain('wounded');
        expect(ids).not.toContain('curse-mire');
        const cmd = dbg.lastCommand as { gradePct?: number } | null | undefined;
        expect(cmd?.gradePct).toBe(0);
      }
    }
    expect(opened).toBe(true);
  });

  it('honestly gates Strike usable/active on whether an enemy is within Strike reach', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { skipCamp: true } });
    s.step(1);
    const s0 = s.sim.snapshot() as any;
    expect(s0.actions.find((a: any) => a.id === 'strike').usable).toBe(false);
    expect(s.sim.hud!().controls!.find((c) => c.button === 'a')!.active).toBe(false);

    let sawInReach = false;
    for (let i = 0; i < 30 * 120 && !sawInReach; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as any;
      if (snap.skillTree?.offer) continue;
      const act = snap.actions.find((a: any) => a.id === 'strike');
      const hudA = s.sim.hud!().controls!.find((c) => c.button === 'a')!;
      expect(hudA.active).toBe(act.usable);
      if (act.usable) sawInReach = true;
    }
    expect(sawInReach).toBe(true);
  });

  it('lets ERG riders shatter curses by holding their spin-up cadence for 5 s', () => {
    SCRIPTS['test-erg-spin105'] = { ...SCRIPTS.z2, name: 'test-erg-spin105', cadence: () => 105 };
    const reg = new TuningRegistry({ profileId: 'p0-erg-curse' });
    reg.scoped('dungeon').num('curseChance', 0.08, 0, 1, 0.01);
    reg.set('dungeon.curseChance', 1);
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'test-erg-spin105' }, seed: 5, simOpts: { skipCamp: true, erg: true, invulnerable: true, skills: 'none' }, tuningRegistry: reg });

    let sawCurseToast = false, shattered = false, curseStartTick = -1;
    for (let i = 0; i < 30 * 60 * 4 && !shattered; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as any;
      if (curseStartTick < 0 && snap.curse) {
        curseStartTick = i;
        // The toast names the archetype's real spin mark (Rouleur 95), not a flat 100.
        sawCurseToast = snap.toasts.some((t: any) => t.text.includes(`Spin ${ARCHETYPES.rouleur.director.spinRpm}+ 5s`));
      }
      if (curseStartTick >= 0 && !snap.curse && snap.toasts.some((t: any) => /shattered/i.test(t.text))) {
        shattered = true;
        expect(i - curseStartTick).toBeLessThan(30 * 10);
      }
    }
    expect(sawCurseToast).toBe(true);
    expect(shattered).toBe(true);
  });

  it('gives ERG riders a cadence surge as their sprint, with a rest and re-arm, and nothing free in Grade', () => {
    const firedUps = (script: string, erg: boolean) => {
      const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script }, seed: 5, simOpts: { skipCamp: true, erg, invulnerable: true, skills: 'none' }, tuningRegistry: new TuningRegistry({ profileId: `p0-surge-${script}-${erg}` }) });
      const starts: number[] = [];
      let prev = 0, sawGauge = false;
      for (let i = 0; i < 30 * 60 * 3; i++) {
        s.step(1);
        const p = (s.sim.snapshot() as any).player;
        // A fresh surge re-starts Fired Up at full length, so count jumps in the time left.
        if (p.firedUpLeft > prev + 1) starts.push(i);
        prev = p.firedUpLeft;
        if (p.ergSurge && p.ergSurge.frac > 0.3) sawGauge = true;
        if (!erg) expect(p.ergSurge).toBeNull();
      }
      return { starts, sawGauge };
    };
    SCRIPTS['test-erg-spin105'] = { ...SCRIPTS.z2, name: 'test-erg-spin105', cadence: () => 105 };
    const steady = firedUps('test-erg-spin105', true);
    expect(steady.starts.length).toBe(1); // held high cadence never re-arms: one surge, not a stream of them
    expect(steady.starts[0]).toBeLessThan(30 * 15);
    expect(steady.sawGauge).toBe(true);
    expect(firedUps('test-erg-spin105', false).starts.length).toBe(0); // Grade riders must really sprint

    SCRIPTS['test-erg-surges'] = { ...SCRIPTS.z2, name: 'test-erg-surges', cadence: (t) => (t % 40 < 12 ? 106 : 84) };
    const rep = firedUps('test-erg-surges', true);
    expect(rep.starts.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < rep.starts.length; i++) expect(rep.starts[i] - rep.starts[i - 1]).toBeGreaterThanOrEqual(30 * 30);
  }, 30000);

  it('clears Fired Up and a half-held ERG surge on death, so it never carries into the next descent', () => {
    SCRIPTS['test-erg-spin105'] = { ...SCRIPTS.z2, name: 'test-erg-spin105', cadence: () => 105 };
    const reg = new TuningRegistry({ profileId: 'p0-die-fired' });
    reg.set('dungeon.enemyDamageScale', 3);
    reg.scoped('dungeon').num('playerHp', 100, 20, 500, 10);
    reg.set('dungeon.playerHp', 20);
    reg.scoped('dungeon').num('secondWindCdS', 540, 30, 1800, 10);
    reg.set('dungeon.secondWindCdS', 1800);
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'test-erg-spin105' }, seed: 5, simOpts: { skipCamp: true, erg: true, skills: 'none' }, tuningRegistry: reg });
    let before: any = null;
    for (let i = 0; i < 30 * 60 * 10; i++) {
      const prev = (s.sim.snapshot() as any);
      before = { firedUpLeft: prev.player.firedUpLeft, deaths: prev.stats.deaths };
      s.step(1);
      const snap = s.sim.snapshot() as any;
      if (snap.stats.deaths > before.deaths) break;
    }
    const after = s.sim.snapshot() as any;
    expect(after.stats.deaths).toBe(1);
    expect(before.firedUpLeft).toBeGreaterThan(0); // baseline: the rider really was Fired Up when they fell
    expect(after.player.firedUpLeft).toBe(0);
    expect(after.player.ergSurge.frac).toBe(0);
  }, 60000);

  it('disarms the ERG surge when a descent starts from Camp, so spinning hard on the stairs must ease off first', () => {
    SCRIPTS['test-erg-surges'] = { ...SCRIPTS.z2, name: 'test-erg-surges', cadence: (t) => (t < 40 ? 105 : t < 46 ? 84 : 106) };
    const pad = new TriggerInput();
    const s = createGameSession({ game: module, profile: testProfile(), input: pad, fake: { script: 'test-erg-surges' }, seed: 5, simOpts: { erg: true, invulnerable: true, skills: 'none' }, tuningRegistry: new TuningRegistry({ profileId: 'p0-camp-disarm' }) });
    s.step(30 * 3);
    expect((s.sim.snapshot() as any).phase).toBe('camp');
    pad.press('b');
    s.step(1);
    expect((s.sim.snapshot() as any).phase).toBe('run');
    let firedEarly = false, firedLater = false;
    for (let i = 0; i < 30 * 34; i++) { s.step(1); const p = (s.sim.snapshot() as any).player; if (p.firedUpLeft > 0) firedEarly = true; }
    expect((s.sim.snapshot() as any).player.ergSurge.armed).toBe(false);
    for (let i = 0; i < 30 * 20; i++) { s.step(1); const p = (s.sim.snapshot() as any).player; if (p.firedUpLeft > 0) firedLater = true; }
    expect(firedEarly).toBe(false); // still spinning 105 from Camp: no instant surge
    expect(firedLater).toBe(true); // baseline: after easing off to 84 rpm, a fresh spin-up surges
  }, 60000);

  it('reads point-in-time cadence for the ERG surge, so the gauge starts filling within a second of spinning up', () => {
    SCRIPTS['test-erg-surges'] = { ...SCRIPTS.z2, name: 'test-erg-surges', cadence: (t) => (t < 20 ? 84 : 106) };
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'test-erg-surges' }, seed: 5, simOpts: { skipCamp: true, erg: true, invulnerable: true, skills: 'none' }, tuningRegistry: new TuningRegistry({ profileId: 'p0-fast-cad' }) });
    s.step(30 * 19);
    expect((s.sim.snapshot() as any).player.ergSurge.frac).toBe(0); // baseline: no gauge at 84 rpm
    s.step(30 * 2); // 1 s after the jump to 106 rpm (cadence3s would still read under 100)
    expect((s.sim.snapshot() as any).player.ergSurge.frac).toBeGreaterThan(0);
  }, 60000);

  it('sets the ERG surge mark at the class spin-up cadence, the same mark that breaks curses', () => {
    SCRIPTS['test-erg-spin105'] = { ...SCRIPTS.z2, name: 'test-erg-spin105', cadence: () => 100 };
    const fills = (archetype: string) => {
      const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'test-erg-spin105' }, seed: 5, simOpts: { skipCamp: true, erg: true, invulnerable: true, skills: 'none', archetype }, tuningRegistry: new TuningRegistry({ profileId: `p0-mark-${archetype}` }) });
      s.step(30 * 3);
      return (s.sim.snapshot() as any).player.ergSurge.frac;
    };
    expect(ARCHETYPES.grimpeur.director.spinRpm).toBeLessThan(100);
    expect(ARCHETYPES.puncheur.director.spinRpm).toBeGreaterThan(100);
    expect(fills('grimpeur')).toBeGreaterThan(0); // 100 rpm clears the Grimpeur's spin-up mark
    expect(fills('puncheur')).toBe(0); // but not the Puncheur's
  }, 60000);

  it('drives ERG wattage from active shrines and requires ERG surge power for Exposed x2 boss damage', () => {
    const profile = testProfile(); // FTP 200
    const ftp = profile.ftp;
    const shrineErg: Record<string, number> = { fury: 0.85, sprint: 1.22, whirl: 0.6, endurance: 0.65 };

    const reg = new TuningRegistry({ profileId: 'p0-erg-shrine' });
    reg.scoped('dungeon').num('baseDamage', 10, 1, 200, 1);
    reg.set('dungeon.baseDamage', 80);
    const s = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'z2' }, seed: 11, simOpts: { skipCamp: true, erg: true, invulnerable: true, skills: 'none' }, tuningRegistry: reg });
    let checkedShrine = false;
    for (let i = 0; i < 30 * 60 * 10 && !checkedShrine; i++) {
      s.step(1);
      const snap = s.sim.snapshot() as any;
      const act = snap.shrines.find((sh: any) => sh.state === 'active');
      if (act && !snap.hooks.shielded) {
        s.step(30);
        const snap2 = s.sim.snapshot() as any;
        const still = snap2.shrines.find((sh: any) => sh.state === 'active');
        if (still && !snap2.hooks.shielded) {
          const cmd = s.mixer.debug().lastCommand as { watts?: number } | null | undefined;
          expect(cmd?.watts).toBeCloseTo(shrineErg[still.kind] * ftp, 0);
          checkedShrine = true;
        }
      }
    }
    expect(checkedShrine).toBe(true);

    const measureExposedDmg = (exposedFtp: number) => {
      const r = new TuningRegistry({ profileId: `p0-exp-${exposedFtp}` });
      r.scoped('dungeon').num('bossBigEveryS', 20, 6, 60, 1);
      r.set('dungeon.bossBigEveryS', 6);
      const sess = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { skipCamp: true, erg: true, invulnerable: true, skills: 'none' }, tuningRegistry: r });
      // Advance identically until the boss enters its first Exposed window
      for (let i = 0; i < 30 * 60 * 10; i++) {
        sess.step(1);
        if ((sess.sim.snapshot() as any).boss?.cycle === 'exposed') break;
      }
      expect((sess.sim.snapshot() as any).boss?.cycle).toBe('exposed');
      // Now drive sim.update in ERG mode at exposedFtp (0.45 soft vs 1.15 surge) without FakeTrainer clamping power
      const baseBike = sess.bikeStore.get();
      let revs = baseBike.crankRevs, dmg = 0;
      const startHp = (sess.sim.snapshot() as any).boss.hp;
      (sess.ctx as { bike: () => typeof baseBike }).bike = () => ({
        ...baseBike,
        cadence: 85, cadence3s: 85,
        power: exposedFtp * profile.ftp,
        ftpFraction: exposedFtp,
        powerZone: exposedFtp >= 1.05 ? 5 : 1,
        sprinting: false,
        crankRevs: revs,
      });
      for (let k = 0; k < 60; k++) {
        revs += (85 / 60) / 30;
        sess.sim.update(1 / 30);
        const cur = sess.sim.snapshot() as any;
        if (cur.boss?.cycle !== 'exposed') break;
        dmg = startHp - cur.boss.hp;
      }
      return dmg;
    };
    const softDmg = measureExposedDmg(0.45);
    const surgeDmg = measureExposedDmg(1.15);
    expect(softDmg).toBeGreaterThan(0);
    expect(surgeDmg).toBeGreaterThan(0);
    expect(surgeDmg / softDmg).toBeGreaterThan(3.8);
  });

  it('keeps clean metadata, defines 3 launch archetypes, and exposes async renderer.ready() backed by art32 loadArt()', async () => {
    expect(module.blurb.toLowerCase()).not.toContain('shield');
    expect(module.tags).toEqual(expect.arrayContaining(['zone2', 'intervals', 'sprint', 'erg']));
    expect(Object.keys(ARCHETYPES)).toEqual(['rouleur', 'puncheur', 'grimpeur']);
    await expect(loadArt()).resolves.toBeUndefined();
    const renderer = await module.loadRenderer();
    expect(typeof renderer.ready).toBe('function');
    await expect(renderer.ready!()).resolves.toBeUndefined();
  });
});
