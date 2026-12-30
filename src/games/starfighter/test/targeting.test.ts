import { describe, it, expect } from 'vitest';
import { TimelineInput } from '../../../core';
import { TestPad } from '../../../core/testPad';
import { longMusic, rig } from './rig';

describe('musical locks and paddle targeting', () => {
  it.each(['paddleL', 'paddleR'] as const)('moves one flank per direction with %s alone', side => {
    const input = new TestPad();
    const r = rig({}, 'z2', undefined, undefined, input);
    r.seconds(12);
    const start = r.snap().station, dir = start <= 0 ? 1 : -1;
    input[side] = side === 'paddleL' ? -dir : dir;
    r.s.step(10);
    expect(r.snap().station).toBe(start + dir);
    input[side] *= -1;
    r.s.step(10);
    expect(r.snap().station).toBe(start);
    expect(r.s.recorder.events.filter(e => e.type === 'flank' && e.data?.rider)).toHaveLength(2);
  });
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
    r.s.sim.receive!({ type: 'flank', direction: dir }); r.s.step(1);
    expect(lane()).toBe(start + dir);
    // The roll starts this frame (no wait for a beat), protects, and lands a flank (22 units) over in under half a second.
    expect(r.snap().roll?.at).toBeLessThanOrEqual(t0 + 1 / 30 + 1e-6); expect(r.snap().evade).toBeGreaterThan(0);
    r.s.step(2); expect(Math.sign(r.snap().shipX - x0)).toBe(dir);
    r.seconds(0.45); expect(Math.abs(r.snap().shipX - x0)).toBeGreaterThan(15); r.seconds(0.2); expect(r.snap().evade).toBe(0);
    // From an edge, a double press goes all the way across.
    const edge = rig({}, 'z2', tl); edge.seconds(12);
    for (let k = 0; k < 3; k++) { edge.s.sim.receive!({ type: 'flank', direction: -1 }); edge.s.step(1); }
    edge.seconds(6); expect(edge.snap().station).toBe(-1); expect(edge.snap().shipX).toBeLessThan(-12);
    edge.s.sim.receive!({ type: 'flank', direction: 1 }); edge.s.step(1); edge.s.sim.receive!({ type: 'flank', direction: 1 }); edge.s.step(1);
    expect(edge.snap().station).toBe(1); edge.seconds(7); expect(edge.snap().shipX).toBeGreaterThan(12);
    // Pressing into the edge leans out a little and comes back; the station does not change.
    const leans: string[] = []; edge.s.ctx.emit = ((e: { type: string }) => { if (e.type === 'lean') leans.push(e.type); }) as typeof edge.s.ctx.emit;
    edge.s.sim.receive!({ type: 'flank', direction: 1 }); edge.s.step(1); expect(leans).toHaveLength(1); expect(edge.snap().station).toBe(1);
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
    r.s.sim.receive!({ type: 'flank', direction: 1 }); r.seconds(15); expect(quiet).toHaveLength(0);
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
