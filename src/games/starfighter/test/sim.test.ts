import { describe, it, expect } from 'vitest';
import { synthTimeline } from '../../../media/synth/queue';
import { scenarioTests } from '../../scenarioTests';
import { module } from '../index';
import { scenarios } from '../scenarios';
import type { SfSnapshot } from '../sim/types';
import { longMusic, rig } from './rig';

describe('endurance music combat', () => {
  scenarioTests(module, scenarios);
  it('fires and grows without input; steady Zone 2 survives music drops', () => {
    const r = rig({}, 'z2', longMusic()); r.seconds(300);
    expect(r.snap().kills).toBeGreaterThan(50); expect(r.snap().gunLevel).toBe(2); expect(r.snap().deaths).toBe(0);
    expect(r.snap().effort).toMatchObject({ floorWatts: 112, ceilingWatts: 150, erg: false });
    expect(r.s.commands.every(c => c.mode !== 'erg')).toBe(true);
  });
  it('names a song once: a biome change inside the same song does not announce it again', () => {
    const tl = longMusic(); tl.songs = [{ ...tl.songs[0], t0: 0, t1: tl.durationS, title: 'Long Mix' }];
    const r = rig({}, 'z2', tl), banners = new Set<string>(); let maxSeg = 0;
    while (r.snap().segment.index < 2 && r.s.ctx.media!.positionS() < 1200) { r.seconds(1); banners.add(r.snap().banner); maxSeg = Math.max(maxSeg, r.snap().segment.index); }
    expect(maxSeg).toBe(2); expect(banners.has('New airspace')).toBe(true);
    expect([...banners].some(b => b.includes('Long Mix'))).toBe(false);
  }, 30_000);
  it('sustained shortfall weakens guns and permits ramming; restored riding recovers', () => {
    const r = rig({}, 'idle'); let weakest = 1, lowestShield = 100;
    for (let i = 0; i < 100; i++) { r.seconds(0.25); weakest = Math.min(weakest, r.snap().quality); lowestShield = Math.min(lowestShield, r.snap().shield); }
    expect(weakest).toBeLessThan(0.5); expect(lowestShield).toBeLessThan(100);
    r.s.fakeBike!.useScript('z2'); r.seconds(10);
    expect(r.snap().quality).toBeGreaterThan(0.9); expect(r.snap().effort.status).toBe('on');
  });
  it('brief power dip is tolerated, extra power earns no upgrades or charge', () => {
    const r = rig(); r.seconds(20); r.s.fakeBike!.useScript('idle'); r.seconds(2);
    expect(r.snap().quality).toBeGreaterThan(0.9);
    const fast = rig({}, 'intervals'); fast.seconds(60);
    expect(fast.snap().effort.status).toBe('over'); expect(fast.snap().charge).toBe(0); expect(fast.snap().salvage).toBe(0);
  });
  it('Nova grants protected recovery, reduces ERG target, and cannot recharge during cover', () => {
    const r = rig({ craft: 'escort' }, 'z2', undefined, { v: 2, bank: 1000 });
    r.s.tuning.set('starfighter.novaChargeS', 10); r.seconds(30);
    expect(r.snap().charge).toBe(100); r.s.sim.receive!({ type: 'nova' }); r.seconds(1);
    expect(r.snap().coverLeft).toBeGreaterThan(18); expect(r.snap().effort.status).toBe('recover');
    r.seconds(10); expect(r.snap().charge).toBe(0); expect(r.snap().effort.targetWatts).toBeLessThan(110);
    r.s.sim.receive!({ type: 'nova' }); r.seconds(1); expect(r.snap().coverLeft).toBeLessThan(10);
  });
  it('ERG craft uses measured power and cadence at smoothed, bounded targets', () => {
    const r = rig({ craft: 'escort' }, 'z2', longMusic(), { bank: 1000 }); r.seconds(120);
    expect(r.snap().craft).toBe('escort'); expect(r.snap().wingmen).toBe(2); expect(r.snap().effort.erg).toBe(true);
    expect(r.s.commands.some(c => c.mode === 'erg')).toBe(true);
    expect(r.s.commands.filter(c => c.mode === 'erg').every(c => c.watts <= 141)).toBe(true);
    r.s.fakeBike!.useScript('idle'); let weakest = 1; for (let i = 0; i < 20; i++) { r.seconds(1); weakest = Math.min(weakest, r.snap().quality); } expect(weakest).toBeLessThan(0.5);
  });
  it('bosses announce then appear without imposing intervals, including without beat analysis', () => {
    const r = rig(); r.s.tuning.set('starfighter.bossEveryS', 120); r.s.tuning.set('starfighter.bossHull', 50);
    let announced = -1; for (let i = 0; i < 30 * 120 && announced < 0; i++) { r.s.step(1); if (r.snap().bossIn !== null) announced = r.snap().t; }
    expect(announced).toBeGreaterThan(0); expect(r.snap().bossIn).toBeGreaterThan(0); expect(r.snap().boss).toBeNull(); r.seconds(9);
    expect(r.snap().boss).not.toBeNull(); expect(r.snap().effort.ceilingWatts).toBe(150);
    r.seconds(60); expect(Number(r.s.sim.summary().bossesDefeated)).toBeGreaterThan(0);
  });
  it('idle can regroup indefinitely without terminating playback', () => {
    const r = rig({}, 'idle'); r.seconds(180);
    expect(r.snap().deaths).toBeGreaterThan(0); expect(r.s.sim.isOver()).toBe(false);
  });
  it('ends at the media clock and releases its resistance effect', () => {
    const tl = longMusic(); tl.durationS = 20;
    const r = rig({}, 'z2', tl); r.seconds(22);
    expect(r.s.sim.isOver()).toBe(true); expect(r.snap().t).toBeCloseTo(20, 1);
  });
  it('uncertain online analysis never leaves cruise or asks for a spin', () => {
    const tl = longMusic(); tl.confidence = 'metadata';
    const r = rig({}, 'cadence-follow', tl);
    for (let i = 0; i < 240; i++) {
      r.seconds(1); const s = r.snap();
      expect(s.drive.level).toBe('cruise'); expect(s.upcoming).toBeNull(); expect(r.s.sim.hud!().targetCadence).toBeUndefined();
    }
    expect(r.snap().drive.speed).toBeCloseTo(22, 0);
  });
  it('the ride swells with the music: announced pushes and burns, earned speed, a relative spin ask, a burn shout', () => {
    const r = rig({}, 'cadence-follow', longMusic());
    let prev = 'cruise', lastUpcoming: SfSnapshot['upcoming'] = null, burnFrom = -1, longestBurn = 0, maxSpeed = 0, shout = false;
    const seen = new Set<string>();
    for (let i = 0; i < 30 * 600; i++) {
      r.s.step(1); const s = r.snap(); seen.add(s.drive.level);
      if (s.drive.level !== prev && s.drive.level !== 'cruise' && s.t > 20) {
        // Every rise was announced ahead, with the rider's spin ask.
        expect(lastUpcoming?.level).toBe(s.drive.level); expect(lastUpcoming?.rpm).toBe(s.drive.rpm);
      }
      if (s.drive.level === 'burn') { if (burnFrom < 0) burnFrom = s.t; longestBurn = Math.max(longestBurn, s.t - burnFrom); maxSpeed = Math.max(maxSpeed, s.drive.speed);
        expect(s.drive.rpm).toBeGreaterThanOrEqual(90); expect(s.effort.ceilingWatts).toBeLessThanOrEqual(Math.round(0.78 * 200)); } else burnFrom = -1;
      if (/^Burn · \d+ down/.test(s.banner)) shout = true;
      prev = s.drive.level; lastUpcoming = s.upcoming;
    }
    expect([...seen].sort()).toEqual(['burn', 'cruise', 'push']);
    expect(longestBurn).toBeLessThanOrEqual(91); expect(maxSpeed).toBeGreaterThan(40); expect(shout).toBe(true);
    const sum = r.s.sim.summary();
    expect(Number(sum.burnHeldPct)).toBeGreaterThan(85); expect(Number(sum.absorbed)).toBe(0); expect(Number(sum.deaths)).toBe(0);
    // The Cruiser's resistance stays gentle: a fraction of a percent of extra grade.
    expect(r.s.commands.every(c => c.mode !== 'sim' || c.gradePct <= 0.6)).toBe(true);
    expect(r.s.commands.some(c => c.mode === 'sim' && c.gradePct > 0)).toBe(true);
  }, 30_000);
  it('missing the spin ask slows the ship and lets some fire through, less than riding below the band', () => {
    const r = rig({}, 'z2', longMusic()); let burnSpeed = 0, frames = 0, exposedEarly = false;
    for (let i = 0; i < 30 * 400; i++) {
      r.s.step(1); const s = r.snap();
      if (s.drive.level === 'burn' && !s.drive.met) { burnSpeed += s.drive.speed; frames++; expect(s.quality).toBeGreaterThan(0.9); }
      if (s.drive.level === 'cruise' && s.drive.exposed) exposedEarly = true;
    }
    expect(frames).toBeGreaterThan(0); expect(burnSpeed / frames).toBeLessThan(34); expect(exposedEarly).toBe(false);
    const sum = r.s.sim.summary(), idle = rig({}, 'idle', longMusic()); idle.seconds(400);
    expect(Number(sum.driveHits)).toBeGreaterThan(0); expect(Number(sum.hits)).toBe(Number(sum.driveHits));
    expect(Number(sum.absorbed)).toBe(0); expect(Number(sum.hits)).toBeLessThan(Number(idle.s.sim.summary().hits) / 3);
  }, 30_000);
  it('Escort ERG steps with the drive and stays conversational', () => {
    const r = rig({ craft: 'escort' }, 'z2', longMusic(), { bank: 1000 }); r.seconds(600);
    const watts = r.s.commands.flatMap(c => c.mode === 'erg' ? [c.watts] : []);
    expect(Math.max(...watts)).toBeLessThanOrEqual(141); expect(Math.max(...watts)).toBeGreaterThan(134);
    expect(watts.some(w => w < 126)).toBe(true);
  }, 30_000);
  it('the next place starts where the ship is when the song changes, whatever the drive', () => {
    for (const script of ['cadence-follow', 'z2']) {
      const r = rig({}, script, longMusic()); let before = r.snap(), changes = 0;
      for (let i = 0; i < 30 * 900; i++) {
        r.s.step(1); const s = r.snap();
        if (s.segment.index !== before.segment.index) { changes++; expect(Math.abs(s.frames.cur.s - before.frames.next.s)).toBeLessThan(4); }
        before = s;
      }
      expect(changes).toBeGreaterThan(1);
    }
  }, 60_000);
  it('flies the last song out in its own place: no new biome as the set ends', () => {
    const tl = synthTimeline({ style: 'edm', songs: 2, seed: 4 }), last = tl.songs[tl.songs.length - 1];
    const r = rig({}, 'z2', tl); r.seconds(last.t0 + 20);
    const s0 = r.snap(); expect(s0.segment.nextBiome).toBe(s0.segment.biome);
    expect(s0.frames.next.s - s0.world.s).toBeGreaterThan(5e4);
    let banners = 0;
    while (!r.s.sim.isOver()) { r.s.step(1); const s = r.snap(); expect(s.segment.index).toBe(s0.segment.index); if (/New airspace|Now entering/.test(s.banner) && s.banner !== s0.banner) banners++; }
    expect(banners).toBe(0);
  }, 60_000);
  it('same seed and rider produce identical results', () => {
    const run = () => { const r = rig({}, 'z2', longMusic()); r.seconds(100); return r.s.sim.summary(); };
    expect(run()).toEqual(run());
  });
});
