import { describe, it, expect } from 'vitest';
import { createGameSession, runHeadless, testProfile, NullInput, TimelineInput, TuningRegistry, DataHub, FakeTrainer } from '../../../core';
import { synthTimeline } from '../../../media/synth/queue';
import { module } from '../index';
import { scenarios } from '../scenarios';
import { inCombat, MAX_BOLTS, bulletPattern, wallPattern, groupOf } from '../sim/encounters';
import { newRoute, extendRoute, choreograph, missDistance, routeX, ROUTE } from '../sim/flight';
import { createWeave } from '../sim/weave';
import { createDirector, cadenceFor } from '../sim/director';
import { isOpenBiome } from '../sim/segments';
import { escortAvailable, strikerAvailable, migrateSave } from '../sim/save';
import { upgradeCost, UPGRADES } from '../sim/meta';
import { arsenalTier, craftLevel, perks } from '../sim/progression';
import type { SfSave, SfSnapshot } from '../sim/types';
import type { MediaTimeline } from '../../../contracts';

const longMusic = () => synthTimeline({ style: 'mixed', songs: 20, seed: 1 });
function rig(opts: Record<string, unknown> = {}, script = 'z2', timeline?: MediaTimeline, raw?: Record<string, unknown>, input = new NullInput()) {
  const profile = testProfile(); if (raw) profile.gameData.starfighter = raw;
  let saved: SfSave | undefined;
  const tuning = new TuningRegistry({ profileId: profile.id, storage: null });
  const s = createGameSession({ game: module, profile, input, fake: { script }, seed: 3,
    simOpts: { skipHangar: true, ...opts }, ...(timeline ? { media: { timeline } } : {}), tuningRegistry: tuning, onSave: d => { saved = d as SfSave; } });
  return { s, profile, snap: () => s.sim.snapshot() as SfSnapshot, saved: () => saved!, seconds: (secs: number) => s.step(Math.round(secs * 30)) };
}
describe('endurance music combat', () => {
  for (const sc of scenarios) it(sc.name, () => {
    const r = runHeadless({ game: module, ...sc }); expect(sc.assert(r.summary, r.stats, r)).toEqual([]);
  }, 15_000);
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
describe('musical locks and paddle targeting', () => {
  it('automatically acquires and releases bounded volleys without beat analysis', () => {
    const r = rig(); let sawLocks = false, sawLasers = false;
    for (let i = 0; i < 400; i++) {
      r.seconds(0.1); const s = r.snap(); sawLocks ||= s.locks.length > 0; sawLasers ||= s.lasers.length > 0;
      expect(s.locks.length).toBeLessThanOrEqual(s.lockCapacity); expect(s.lasers.length).toBeLessThanOrEqual(24);
      expect(s.lasers.every(l => Number.isFinite(l.x) && Number.isFinite(l.y))).toBe(true);
    }
    expect(sawLocks).toBe(true); expect(sawLasers).toBe(true); expect(Number(r.s.sim.summary().volleys)).toBeGreaterThan(5);
  });
  it('touch moves one flank per press at once, as an evasive roll; a second press goes on to the far flank; the edge leans', () => {
    const tl = longMusic(), r = rig({}, 'z2', tl); r.seconds(12);
    const lane = () => { const s = r.snap(); return s.station; };
    const start = lane(), dir = start <= 0 ? 1 : -1, x0 = r.snap().shipX, t0 = r.snap().t;
    r.s.sim.receive!({ type: 'target', direction: dir }); r.s.step(1);
    expect(lane()).toBe(start + dir);
    // The roll starts this frame (no wait for a beat), protects, and lands a flank (22 units) over in under half a second.
    expect(r.snap().roll?.at).toBeLessThanOrEqual(t0 + 1 / 30 + 1e-6); expect(r.snap().evade).toBeGreaterThan(0);
    r.s.step(2); expect(Math.sign(r.snap().shipX - x0)).toBe(dir);
    r.seconds(0.45); expect(Math.abs(r.snap().shipX - x0)).toBeGreaterThan(15); r.seconds(0.2); expect(r.snap().evade).toBe(0);
    // From an edge, a double press goes all the way across.
    const edge = rig({}, 'z2', tl); edge.seconds(12);
    for (let k = 0; k < 3; k++) { edge.s.sim.receive!({ type: 'target', direction: -1 }); edge.s.step(1); }
    edge.seconds(6); expect(edge.snap().station).toBe(-1); expect(edge.snap().shipX).toBeLessThan(-12);
    edge.s.sim.receive!({ type: 'target', direction: 1 }); edge.s.step(1); edge.s.sim.receive!({ type: 'target', direction: 1 }); edge.s.step(1);
    expect(edge.snap().station).toBe(1); edge.seconds(7); expect(edge.snap().shipX).toBeGreaterThan(12);
    // Pressing into the edge leans out a little and comes back; the station does not change.
    const leans: string[] = []; edge.s.ctx.emit = ((e: { type: string }) => { if (e.type === 'lean') leans.push(e.type); }) as typeof edge.s.ctx.emit;
    edge.s.sim.receive!({ type: 'target', direction: 1 }); edge.s.step(1); expect(leans).toHaveLength(1); expect(edge.snap().station).toBe(1);
  });
  it('both shifters change Cruiser gears; analog paddles move flanks; Z dives to an elite wing', () => {
    const input = new TimelineInput([{ t: 20.1, press: 'shiftUpR' }, { t: 20.2, release: 'shiftUpR' }, { t: 20.4, press: 'shiftUpL' }, { t: 20.5, release: 'shiftUpL' },
      { t: 20.8, paddleL: 0.9 }, { t: 21.0, paddleL: 0 }]);
    const r = rig({}, 'z2', undefined, undefined, input); r.s.tuning.set('starfighter.novaChargeS',10); r.seconds(20);
    const gear = r.s.ctx.bike().gear!; r.seconds(0.35); expect(r.s.ctx.bike().gear).toBeGreaterThan(gear);
    const afterOne = r.s.ctx.bike().gear!; r.seconds(0.3); expect(r.s.ctx.bike().gear).toBeGreaterThan(afterOne);
    r.seconds(1); expect(r.snap().charge).toBe(100); expect(r.snap().coverLeft).toBe(0);
    // One firm squeeze is one move (re-armed only on release).
    expect(r.s.recorder.events.filter(e => e.type === 'flank' && e.data?.rider)).toHaveLength(1);
    // Z: dive to the flank of an incoming elite wing.
    const z = rig({}, 'z2', longMusic()); for (let i = 0; i < 30 * 600 && !z.snap().eliteHint; i++) z.s.step(1);
    const elite = z.snap().enemies.find(e => e.elite)!, want = Math.max(-1, Math.min(1, Math.round((elite.entry?.toX ?? elite.x) / 22))) || 0;
    z.s.sim.receive!({ type: 'snap' }); z.s.step(1); expect(z.snap().station).toBe(want); expect(z.snap().eliteHint).toBe(0);
  });
  it('locks fill your own flank first and spill only into the next; elites lock only from their own flank', () => {
    const r = rig({}, 'z2', longMusic()); let checked = 0;
    r.s.ctx.emit = ((e: { type: string; data?: Record<string, unknown> }) => {
      if (e.type !== 'lockAcquired') return;
      // At acquisition the target is within reach of the ship's lane (the weave adds up to 7 either way).
      const s = r.snap(), en = s.enemies.find(x => x.id === e.data?.target); if (!en) return;
      const dx = Math.abs(en.x - s.shipX); expect(dx).toBeLessThan(26 + 8); if (en.elite) expect(dx).toBeLessThan(13 + 8); checked++;
    }) as typeof r.s.ctx.emit;
    r.seconds(300); expect(checked).toBeGreaterThan(100);
  }, 20_000);
  it('the hands-off pilot changes flank on swing peaks at most every four bars and leaves a rider alone for a phrase', () => {
    const tl = longMusic(), r = rig({}, 'cadence-follow', tl); const pilot: number[] = [];
    r.s.ctx.emit = ((e: { type: string; data?: Record<string, unknown> }) => { if (e.type === 'flank' && !e.data?.rider) pilot.push(r.snap().t); }) as typeof r.s.ctx.emit;
    r.seconds(300); const moves = pilot.filter((t, i) => i === 0 || t - pilot[i - 1] > 1e-6); expect(moves.length).toBeGreaterThan(5);
    // A two-flank pilot move is two steps at once; decisions are at least about four bars apart.
    const bar = 4 * 60 / 130; for (let i = 1; i < moves.length; i++) expect(moves[i] - moves[i - 1]).toBeGreaterThan(bar * 3);
    const quiet: number[] = []; r.s.ctx.emit = ((e: { type: string; data?: Record<string, unknown> }) => { if (e.type === 'flank' && !e.data?.rider) quiet.push(r.snap().t); }) as typeof r.s.ctx.emit;
    r.s.sim.receive!({ type: 'target', direction: 1 }); r.seconds(15); expect(quiet).toHaveLength(0);
  }, 20_000);
  it('evasive rolls let enemy fire pass through, with a cooldown so mashing is not permanent cover', () => {
    const steer = (gap: number, until: number) => { const ev: Array<{ t: number; press?: 'left' | 'right'; release?: 'left' | 'right' }> = []; let k = 0;
      for (let t = 12; t < until; t += gap) { const b = k++ % 2 ? 'left' as const : 'right' as const; ev.push({ t, press: b }, { t: t + 0.05, release: b }); } return new TimelineInput(ev); };
    // Under the band (idle), fire is aimed at the ship: rolling through it is the rider's own dodge.
    const r = rig({}, 'idle', longMusic(), undefined, steer(1.1, 200)); r.seconds(200);
    expect(Number(r.s.sim.summary().evaded)).toBeGreaterThan(5);
    // Mashing every 0.15 s for 30 s: every press still moves, but rolls are spaced by the cooldown (~1 s apart).
    const m = rig({}, 'z2', longMusic(), undefined, steer(0.15, 42)); m.seconds(43);
    expect(Number(m.s.sim.summary().evades)).toBeLessThanOrEqual(32); expect(Number(m.s.sim.summary().evades)).toBeGreaterThan(10);
  }, 30_000);
  it('rider flank moves never get an on-band ship hit: fire aimed at the new line is spent as grazes', () => {
    const events: Array<{ t: number; press?: 'left' | 'right'; release?: 'left' | 'right' }> = [];
    let seed = 11; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let t = 12; t < 400; t += 0.7 + rand() * 2.5) { const b = rand() < 0.5 ? 'left' as const : 'right' as const; events.push({ t, press: b }, { t: t + 0.1, release: b }); }
    const r = rig({}, 'cadence-follow', longMusic(), undefined, new TimelineInput(events)); r.seconds(400);
    const sum = r.s.sim.summary(); expect(Number(sum.hits)).toBe(0); expect(Number(sum.absorbed)).toBe(0);
    expect(r.s.recorder.events.filter(e => e.type === 'flank' && e.data?.rider).length).toBeGreaterThan(80);
  }, 30_000);
  it('flagship batteries expose the reactor and leave with an escaping boss', () => {
    const r = rig(); r.s.tuning.set('starfighter.bossEveryS',120); r.s.tuning.set('starfighter.bossHull',200);
    for (let i = 0; i < 30 * 120 && !r.snap().boss; i++) r.s.step(1); r.seconds(1);
    expect(r.snap().boss?.stage).toBe('Destroy the batteries');
    expect(r.snap().enemies.filter(e=>!!e.parentId)).toHaveLength(3);
    let exposed=false;
    for(let i=0;i<500;i++){r.seconds(0.1);exposed ||= r.snap().boss?.stage==='Reactor exposed';}
    expect(exposed).toBe(true);
    const idle=rig({},'idle');idle.s.tuning.set('starfighter.bossEveryS',120);idle.s.tuning.set('starfighter.bossTimeoutS',30);
    for (let i = 0; i < 30 * 120 && !idle.snap().boss; i++) idle.s.step(1); expect(idle.snap().boss).not.toBeNull(); idle.seconds(31);
    expect(idle.snap().boss).toBeNull();expect(idle.snap().enemies.some(e=>e.parentId)).toBe(false);
  });
  it('steady riding grazes past choreographed fire; idle never earns volleys or dodges', () => {
    const r = rig({}, 'z2', longMusic()); r.seconds(120);
    expect(Number(r.s.sim.summary().dodges)).toBeGreaterThan(0); expect(r.snap().deaths).toBe(0);
    const idle = rig({}, 'idle', longMusic()); idle.seconds(120);
    expect(Number(idle.s.sim.summary().volleys)).toBe(0); expect(Number(idle.s.sim.summary().dodges)).toBe(0);
  });
});
describe('spectacle encounters', () => {
  it('new formations start outside combat and fly continuously into target range', () => {
    const r=rig();r.seconds(2.1);
    expect(r.snap().enemies.length).toBeGreaterThan(0);
    expect(r.snap().enemies.every(e=>!inCombat(e))).toBe(true);expect(r.snap().selectedId).toBeNull();expect(r.snap().bolts).toHaveLength(0);
    const first=r.snap().enemies.map(e=>({id:e.id,x:e.x,y:e.y}));r.seconds(0.1);
    for(const old of first){const e=r.snap().enemies.find(e=>e.id===old.id)!;expect(Math.hypot(e.x-old.x,e.y-old.y)).toBeGreaterThan(0);expect(Math.hypot(e.x-old.x,e.y-old.y)).toBeLessThan(30);}
    r.seconds(10);expect(r.snap().enemies.some(inCombat)).toBe(true);expect(Number(r.s.sim.summary().volleys)).toBeGreaterThan(0);
  });
  it('steady riding weaves on the beat along a smooth choreographed route that every shot misses', () => {
    const tl=longMusic(), run=(weave:number)=>{const r=rig({},'z2',tl);r.s.tuning.set('starfighter.weave',weave);r.seconds(10);
      let px=r.snap().shipX,pv=0,vPrev=0,maxA=0,peak=0,bolts=0,n=0;const rev:number[]=[];
      for(let i=0;i<180*30;i++){r.s.step(1);const s=r.snap(),v=(s.shipX-px)*30;px=s.shipX;maxA=Math.max(maxA,Math.abs(v-vPrev)*30);vPrev=v;
        if(Math.abs(v)>1.5){if(pv&&Math.sign(v)!==Math.sign(pv))rev.push(r.s.ctx.media!.positionS());pv=v;}peak=Math.max(peak,Math.abs(v));bolts+=s.bolts.length;n++;}
      return {r,rev,maxA,peak,avgBolts:bolts/n};};
    const w=run(1), onBeat=w.rev.filter(t=>tl.beats.some(b=>Math.abs(b-t)<0.09)).length/w.rev.length;
    expect(w.rev.length/3).toBeGreaterThan(40); expect(onBeat).toBeGreaterThan(0.7); expect(w.maxA).toBeLessThan(600); expect(w.peak).toBeLessThan(45);
    const sum=w.r.s.sim.summary();expect(Number(sum.absorbed)).toBe(0);expect(Number(sum.grazes)).toBeGreaterThan(60);
    expect(w.avgBolts).toBeGreaterThan(20);expect(w.avgBolts).toBeLessThan(100);
    const lanes=run(0); expect(lanes.rev.length/3).toBeLessThan(30); expect(Number(lanes.r.s.sim.summary().absorbed)).toBe(0);
  }, 30_000);
  it('weave patterns vary by phrase; below target the flight goes sloppy and off the beat; rolls only when on target', () => {
    const tl = longMusic(), W = createWeave(tl), seen = new Set<string>();
    let prev = ''; for (const ph of tl.phrases.slice(0, 60)) { const pat = W.pattern(ph + 0.1); seen.add(pat); expect(pat).not.toBe(prev); prev = pat; }
    expect(seen.size).toBeGreaterThanOrEqual(3);
    const fly = (script: string) => { const r = rig({}, script, tl); let rolls = 0; r.s.ctx.emit = ((e: { type: string }) => { if (e.type === 'barrelRoll') rolls++; }) as typeof r.s.ctx.emit;
      r.seconds(10); let px = r.snap().shipX, pv = 0; const rev: number[] = [];
      for (let i = 0; i < 30 * 300; i++) { r.s.step(1); const v = (r.snap().shipX - px) * 30; px = r.snap().shipX; if (Math.abs(v) > 1.5) { if (pv && Math.sign(v) !== Math.sign(pv)) rev.push(r.s.ctx.media!.positionS()); pv = v; } }
      return { rolls, onBeat: rev.filter(t => tl.beats.some(b => Math.abs(b - t) < 0.09)).length / Math.max(1, rev.length), deaths: r.snap().deaths }; };
    const on = fly('z2'), off = fly('idle');
    expect(on.rolls).toBeGreaterThan(0); expect(off.rolls).toBe(0); expect(on.deaths).toBe(0); expect(off.deaths).toBeGreaterThan(0);
    expect(off.onBeat).toBeLessThan(on.onBeat - 0.2);
  }, 30_000);
  it('choreographed patterns keep clearance from the route, opening gates when rotation cannot', () => {
    let seed=7;const rand=()=>(seed=(seed*16807)%2147483647)/2147483647;
    const route=newRoute();extendRoute(route,0,rand,()=>0);
    for(let i=0;i<300;i++){
      const t=rand()*2,ex=(rand()-0.5)*80,ey=-20+rand()*60,kind=(['drone','gunner','weaver','turret','tank','boss'] as const)[i%6];
      const e={id:1,kind,x:ex,y:ey,hp:1,maxHp:1,age:rand()*20,fireAt:0,bossStyle:0};
      for(const s of choreograph(route,t,ex,ey,bulletPattern(e,routeX(route,t),84),84))expect(missDistance(route,t,ex,ey,s,84)).toBeGreaterThanOrEqual(ROUTE.clearance);
    }
  });
  it('walls open a wide gate on the route, and formations report clears and perfects', () => {
    const route=newRoute();extendRoute(route,0,()=>0.5,()=>0);
    const e={id:1,kind:'gunner' as const,x:0,y:0,hp:1,maxHp:1,age:0,fireAt:0,bossStyle:0};
    const raw=wallPattern(e,routeX(route,0),84),gated=choreograph(route,0,0,0,raw,84,true);
    expect(gated.length).toBeLessThan(raw.length);expect(gated.length).toBeGreaterThan(raw.length/2);
    for(const s of gated)expect(missDistance(route,0,0,0,s,84)).toBeGreaterThanOrEqual(ROUTE.clearance*1.8);
    const r=rig({},'z2',longMusic());const events:string[]=[];
    r.s.ctx.emit=((ev:{type:string})=>{events.push(ev.type);}) as typeof r.s.ctx.emit;r.seconds(600);
    const sum=r.s.sim.summary();
    expect(events.filter(t=>t==='wall').length).toBeGreaterThan(3);
    expect(Number(sum.clearPct)).toBeGreaterThan(20);expect(Number(sum.perfects)).toBeGreaterThan(0);expect(Number(sum.absorbed)).toBe(0);
    expect(r.snap().clear.rate).toBeCloseTo(Number(sum.clearPct)/100,1);
  }, 15_000);
  it('elite wings reward riding to their flank and never lower the clear rate when ignored', () => {
    const auto = rig({}, 'z2', longMusic()), smart = rig({ smartTarget: true }, 'z2', longMusic());
    auto.seconds(900); smart.seconds(900);
    const a = auto.s.sim.summary(), b = smart.s.sim.summary();
    // Elites dive down a flank the ship is not on: the pilot catches a few by chance, an attentive rider most of them.
    expect(Number(a.elitesSeen)).toBeGreaterThan(5); expect(Number(b.elitesCleared)).toBeGreaterThan(Number(a.elitesCleared) * 3);
    expect(Number(b.elitesCleared)).toBeGreaterThan(Number(b.elitesSeen) / 2); expect(Number(b.score)).toBeGreaterThan(Number(a.score) * 1.15);
    expect(Math.abs(Number(b.clearPct) - Number(a.clearPct))).toBeLessThan(10);
    expect(Number(a.absorbed) + Number(b.absorbed)).toBe(0);
  }, 20_000);
  it('enemies that get past fly on off-screen instead of vanishing beside the ship', () => {
    const r = rig({}, 'z2', longMusic()); r.seconds(20); let last = new Map(r.snap().enemies.map(e => [e.id, { ...e }])), passed = 0, vanishedNearShip = 0;
    for (let i = 0; i < 30 * 240; i++) {
      r.s.step(1); const now = new Map(r.snap().enemies.map(e => [e.id, { ...e }]));
      for (const [id, e] of last) if (!now.has(id) && e.passing) { passed++; if (e.y < 125 && Math.abs(e.x) < 100) vanishedNearShip++; }
      last = now;
    }
    expect(passed).toBeGreaterThan(20); expect(vanishedNearShip).toBe(0); expect(r.snap().deaths).toBe(0);
  }, 15_000);
  it('lancers telegraph beams a bar ahead, fire on beats, miss an on-target rider and can be cancelled by killing them', () => {
    const tl = longMusic(), r = rig({}, 'z2', tl); const fires: number[] = []; let warns = 0;
    r.s.ctx.emit = ((ev: { type: string }) => { if (ev.type === 'beam') fires.push(r.s.ctx.media!.positionS()); if (ev.type === 'beamWarn') warns++; }) as typeof r.s.ctx.emit;
    let longest = 0; for (let i = 0; i < 30 * 300; i++) { r.s.step(1); for (const b of r.snap().beams) longest = Math.max(longest, b.fireAt - b.warnAt); }
    expect(fires.length).toBeGreaterThan(20); expect(warns).toBeGreaterThan(fires.length);
    expect(fires.every(f => tl.beats.some(b => Math.abs(b - f) < 0.04))).toBe(true); expect(longest).toBeGreaterThan(1);
    expect(Number(r.s.sim.summary().absorbed)).toBe(0); expect(r.snap().deaths).toBe(0);
  }, 15_000);
  it('the first song draws its own biome, even when the snapshot is read before the first update', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7]) {
      const r = rig({}, 'z2', synthTimeline({ style: 'mixed', songs: 4, seed })); r.snap(); r.s.step(2);
      expect(r.snap().frames.cur.biome).toBe(r.snap().segment.biome);
    }
  });
  it('the route turns gently only over open biomes, and ground units stay put in the world', () => {
    const r = rig({}, 'z2', longMusic()); let turnedIso = false, maxRate = 0;
    const tracked = new Map<number, { x: number; z: number }>();
    for (let i = 0; i < 30 * 900; i++) {
      r.s.step(1); const s = r.snap();
      if (s.world.turn) { expect(isOpenBiome(s.frames.cur.biome)).toBe(true); turnedIso = true; }
      maxRate = Math.max(maxRate, Math.abs(s.world.turn));
      if (i % 15) continue;
      for (const e of s.enemies) if (e.ground && e.hp > 0) {
        // World position recovered from the flight frame must not drift.
        const ahead = 84 - e.y, fx = -Math.sin(s.world.h), fz = -Math.cos(s.world.h), rx = Math.cos(s.world.h), rz = -Math.sin(s.world.h);
        const w = { x: s.world.x + rx * e.x + fx * ahead, z: s.world.z + rz * e.x + fz * ahead }, prev = tracked.get(e.id);
        if (prev) expect(Math.hypot(prev.x - w.x, prev.z - w.z)).toBeLessThan(0.01); else tracked.set(e.id, w);
      }
    }
    // Turns are arcs in distance: faster drives sweep them faster, still gently (≤ ~9°/s at burn speed).
    expect(turnedIso).toBe(true); expect(maxRate).toBeLessThan(0.16); expect(Number(r.s.sim.summary().absorbed)).toBe(0);
  }, 30_000);
  it('new arsenal tiers unfold on bar lines', () => {
    const tl = longMusic(), r = rig({}, 'z2', tl); r.s.tuning.set('starfighter.arsenalPace', 10); const ups: number[] = [];
    r.s.ctx.emit = ((ev: { type: string }) => { if (ev.type === 'gunUpgrade') ups.push(r.s.ctx.media!.positionS()); }) as typeof r.s.ctx.emit;
    r.seconds(240);
    expect(ups.length).toBe(4); for (const u of ups) expect(tl.downbeats.some(d => Math.abs(d - u) < 0.04) || tl.phrases.some(d => Math.abs(d - u) < 0.04)).toBe(true);
  });
  it('missiles launch on beats with a salvo on each bar line, and land on the next beat', () => {
    const tl = longMusic(), r = rig({}, 'z2', tl); const launches: number[] = [], fulls: number[] = [], impacts: number[] = []; const seen = new Set<number>();
    r.s.ctx.emit = ((ev: { type: string }) => { const p = r.s.ctx.media!.positionS(); if (ev.type === 'lockVolley') launches.push(p); if (ev.type === 'fullLock') fulls.push(p); }) as typeof r.s.ctx.emit;
    for (let i = 0; i < 30 * 180; i++) { r.s.step(1); for (const l of r.snap().lasers) if (l.hit && !seen.has(l.id)) { seen.add(l.id); impacts.push(r.s.ctx.media!.positionS()); } }
    const on = (xs: number[], grid: number[]) => xs.filter(x => grid.some(g => Math.abs(g - x) < 0.04)).length / xs.length;
    // Firing every beat, not after a slow build: hundreds of launches in three minutes, all on the grid.
    expect(launches.length).toBeGreaterThan(200); expect(on(launches, tl.beats)).toBeGreaterThan(0.95);
    expect(fulls.length).toBeGreaterThan(20); expect(on(fulls, tl.downbeats)).toBeGreaterThan(0.95);
    expect(on(impacts, tl.beats)).toBeGreaterThan(0.9);
  }, 15_000);
  it('sustains moderate bullet patterns and destroyable ground enemies within fixed budgets', () => {
    const r=rig({},'z2',longMusic());let peak=0,ground=false,tank=false;
    for(let i=0;i<240;i++){r.seconds(1);const s=r.snap();peak=Math.max(peak,s.bolts.length);ground ||= s.enemies.some(e=>e.ground);tank ||= s.enemies.some(e=>e.kind==='tank');expect(s.bolts.length).toBeLessThanOrEqual(MAX_BOLTS);expect(s.enemies.length).toBeLessThanOrEqual(84);}
    expect(peak).toBeGreaterThan(40);expect(ground).toBe(true);expect(tank).toBe(true);expect(Number(r.s.sim.summary().groundKills)).toBeGreaterThan(0);expect(r.snap().deaths).toBe(0);
  });
});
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
describe('music director revisions and rhythm', () => {
  it('keeps announced timing and section, consumes new beats once', () => {
    const tl = longMusic(); tl.sections = [{ t0: 0, t1: 10, kind: 'verse', energy: 0.5 }, { t0: 10, t1: 30, kind: 'drop', energy: 1 }]; tl.beats = [0, 1, 2, 3, 4];
    const d = createDirector(tl); expect(d.step(3).upcoming).toMatchObject({ at: 10, kind: 'drop' });
    tl.sections[1] = { t0: 12, t1: 30, kind: 'break', energy: 0.1 }; tl.revision = 1;
    expect(d.step(4).upcoming).toMatchObject({ at: 10, kind: 'drop' }); expect(d.step(4).beat).toBe(false);
    expect(d.step(10).kind).toBe('drop');
  });
  it('chooses comfortable subdivisions and skips unsuitable tempos', () => {
    expect(cadenceFor(120)).toBe(90); expect(cadenceFor(174)).toBe(87); expect(cadenceFor(30)).toBeNull();
  });
});
