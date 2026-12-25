import { describe, it, expect } from 'vitest';
import { synthTimeline } from '../../../media/synth/queue';
import { inCombat, MAX_BOLTS, bulletPattern, wallPattern } from '../sim/encounters';
import { newRoute, commandMove, choreograph, missDistance, routeX, ROUTE } from '../sim/flight';
import { createWeave } from '../sim/weave';
import { isOpenBiome } from '../sim/segments';
import { longMusic, rig } from './rig';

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
    const route=newRoute();for(let i=0;i<4;i++)commandMove(route,1+i*2,1,(rand()-0.5)*60);
    for(let i=0;i<300;i++){
      const t=rand()*2,ex=(rand()-0.5)*80,ey=-20+rand()*60,kind=(['drone','gunner','weaver','turret','tank','boss'] as const)[i%6];
      const e={id:1,kind,x:ex,y:ey,hp:1,maxHp:1,age:rand()*20,fireAt:0,bossStyle:0};
      for(const s of choreograph(route,t,ex,ey,bulletPattern(e,routeX(route,t),84),84))expect(missDistance(route,t,ex,ey,s,84)).toBeGreaterThanOrEqual(ROUTE.clearance);
    }
  });
  it('walls open a wide gate on the route, and formations report clears and perfects', () => {
    const route=newRoute();for(let i=0;i<4;i++)commandMove(route,1+i*2,1,i%2?22:-22);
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
