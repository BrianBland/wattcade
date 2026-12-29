// @vitest-environment jsdom
// The land and the water are redrawn only when that would change them: in the warm-up, minutes go by in which no water is
// on the map and no land moves. Whatever does move has to be in the very redraw that would have shown it before, so each
// case is compared, byte for byte, with views that redraw every time.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { createGameSession, SCRIPTS, testProfile, TimelineInput, TuningRegistry } from '../../../core';
import { module } from '../index';
import { TerrainView } from '../render/terrainView';
import { WaterView } from '../render/waterView';
import type { WatershedOpts, WatershedSnapshot } from '../sim/sim';

class EveryLand extends TerrainView { protected same() { return false; } }
class EveryWater extends WaterView {
  absorb(s: WatershedSnapshot) { this.dry = false; super.absorb(s); }
  update(fh: Float32Array, draws: number) { this.dry = false; super.update(fh, draws); }
}

const ride = (opts: WatershedOpts = {}, seed = 2, planScale = 1) => {
  const tuning = new TuningRegistry({ storage: null }); tuning.scoped('watershed').num('planScale', planScale, 0.1, 2, 0.05);
  const s = createGameSession({ game: module, tuningRegistry: tuning, profile: testProfile(), input: new TimelineInput(SCRIPTS['cadence-follow']!.input), seed, simOpts: { autopilot: true, length: 20, ...opts }, fake: { script: 'cadence-follow' } });
  return { step: (ticks: number) => s.step(ticks), snap: () => s.sim.snapshot() as WatershedSnapshot };
};
/** A copy that a test can change: the ride's own maps are live. */
const hold = (s: WatershedSnapshot): WatershedSnapshot => ({ ...s, h: s.h.slice(), h0: s.h0.slice(), hard: s.hard.slice(), w: s.w.slice(), mat: s.mat.slice(), px: s.px.slice(), py: s.py.slice(), pvx: s.pvx.slice(), pvy: s.pvy.slice(), pvol: s.pvol.slice() });

function valley(s: WatershedSnapshot, Land = TerrainView, Water = WaterView) {
  const at = [s.nx, s.ny, (j: number) => j - s.ny / 2, (i: number) => i - s.nx / 2] as const, land = new Land(...at), water = new Water(...at, new THREE.Vector3(-88, 96, -72));
  const attrs = [...['position', 'normal'].map((k) => land.mesh.geometry.getAttribute(k)), land.skirt.geometry.getAttribute('position'), ...['position', 'normal', 'aDepth', 'aFlow', 'aFoam'].map((k) => water.mesh.geometry.getAttribute(k))] as THREE.BufferAttribute[];
  const maps = Object.values(land).filter((x): x is THREE.DataTexture => x instanceof THREE.DataTexture);
  expect(maps).toHaveLength(4);
  return {
    land, water,
    redraw(next: WatershedSnapshot) { water.absorb(next); land.update(next, water.depth); water.update(land.fh, land.draws); },
    /** How often each map and mesh has been marked for sending to the graphics chip. */
    sent: () => [...maps, ...attrs].map((x) => x.version),
    /** Every byte the graphics chip is given. */
    bytes: () => Buffer.concat([...maps.map((m) => m.image.data as Uint8Array), ...attrs.map((a) => a.array as Float32Array)].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))),
  };
}
/** The views, and ones that redraw every time, on a valley at rest: enough redraws for the last fresh cut to fade. */
function atRest() {
  const s = hold(ride().snap()), now = valley(s), always = valley(s, EveryLand, EveryWater);
  for (let k = 0; k < 3; k++) for (const v of [now, always]) v.redraw(s);
  return { s, now, always };
}

it('redraws nothing, and sends nothing to the graphics chip, while nothing moves', () => {
  const { s, now, always } = atRest(), sent = now.sent(), before = always.sent();
  for (let k = 0; k < 5; k++) for (const v of [now, always]) v.redraw(s);
  expect(always.sent()).toEqual(before.map((n) => n + 5)); // what it saves
  expect(now.sent()).toEqual(sent);
  expect(now.bytes().equals(always.bytes())).toBe(true);
});

const cell = (s: WatershedSnapshot) => 60 * s.nx + 20;
const lava = (s: WatershedSnapshot, age: number) => { s.mat[cell(s)] = 1; s.events = [{ kind: 'volcano', block: 0, frac: 0, state: 'active', age, x: 20, y: 60, warnS: 5, durS: 25, applied: 1 }]; };
const moves: Record<string, (s: WatershedSnapshot) => void> = {
  'the first drop of water': (s) => { s.n = 1; s.px[0] = 20; s.py[0] = 60; s.pvx[0] = 3; s.pvy[0] = 8; s.pvol[0] = 0.4; s.w[cell(s)] = 0.4; },
  'water on the map without a drop': (s) => { s.w[cell(s)] = 0.4; },
  'a drop that has not reached the map': (s) => { s.n = 1; s.px[0] = 20; s.py[0] = 60; s.pvx[0] = 3; s.pvol[0] = 0.4; },
  'a slump': (s) => { s.h[cell(s)]! -= 0.5; s.h[cell(s) + s.nx]! += 0.5; },
  'a slump too small to darken the ground': (s) => { s.h[cell(s)]! -= 0.001; },
  'a dam or a levee going up': (s) => { s.h[cell(s)]! += 0.03; },
  'a quake, which lifts the starting land with it': (s) => { s.h[cell(s)]! += 1; s.h0[cell(s)]! += 1; },
  'the starting land alone': (s) => { s.h0[cell(s)]! += 1; },
  'rock turning softer': (s) => { s.hard[cell(s)] = 0.1; },
  'scorched ground': (s) => { s.mat[cell(s)] = 2; },
  'lava': (s) => lava(s, 3),
  'the last cell of the map': (s) => { s.h[s.h.length - 1]! += 1; },
};
it.each(Object.keys(moves))('shows %s in the next redraw', (kind) => {
  const { s, now, always } = atRest(), rest = now.bytes();
  moves[kind]!(s);
  for (let k = 0; k < 3; k++) {
    for (const v of [now, always]) v.redraw(s);
    expect(now.bytes().equals(always.bytes()), `redraw ${k + 1}`).toBe(true);
  }
  expect(now.bytes().equals(rest)).toBe(false);
});

it('keeps redrawing while lava cools and until a fresh cut has faded', () => {
  const { s, now, always } = atRest(), both = () => { for (const v of [now, always]) v.redraw(s); return now.bytes().equals(always.bytes()); };
  for (const age of [3, 9, 27, 81]) { lava(s, age); expect(both(), `lava, ${age} s`).toBe(true); }
  s.h[cell(s)]! -= 0.003; // the smallest cut that shows
  let shows = 0;
  for (let was = -1; now.land.draws !== was; shows++) { was = now.land.draws; expect(both(), `redraw ${shows} after the cut`).toBe(true); }
  expect(shows).toBeGreaterThan(60); expect(shows).toBeLessThan(120);
  // the old cut goes on fading unseen, or a new one beside it would come out a shade too fresh
  for (let k = 0; k < 40; k++) expect(both()).toBe(true);
  s.h[cell(s) + 1]! -= 1;
  expect(both(), 'a new cut beside the old one').toBe(true);
});

it('draws another level, another ride or a saved one over the last', () => {
  const { now, always } = atRest();
  const river = ride({ skipWarmup: true }); river.step(1200);
  for (const [name, r] of Object.entries({ 'a level with a dam': ride({ level: 'dam-buster', skipWarmup: true }), 'another valley': ride({}, 7), 'a river under way': river, 'the first again': ride() })) {
    const s = hold(r.snap());
    for (const v of [now, always]) v.redraw(s);
    expect(now.bytes().equals(always.bytes()), name).toBe(true);
    const fresh = valley(s); fresh.redraw(s); // a new renderer, as after a live update
    expect(fresh.sent().every((n) => n > 0), name).toBe(true);
  }
});

it('compares everything the land is drawn from', () => {
  const { s, always } = atRest(), read = new Set<PropertyKey>();
  always.land.update(new Proxy(s, { get: (t, k) => { read.add(k); return Reflect.get(t, k); } }), always.water.depth);
  // `update` has to compare anything new here before it leaves the land as it is: add it there and to the moves above
  expect([...read].sort()).toEqual(['events', 'h', 'h0', 'hard', 'mat', 'nx', 'ny']);
});

it('is the same valley, byte for byte, from the last still seconds of a warm-up into the river', () => {
  const r = ride({}, 2, 0.25); r.step(66 * 30); // a warm-up of 75 s: the new valley has stopped slumping by now
  const s = r.snap(), now = valley(s), always = valley(s, EveryLand, EveryWater);
  let still = 0, wet = 0;
  for (let tick = 0; wet < 60; tick++) {
    const next = r.snap(), was = now.land.draws;
    for (const v of [now, always]) { v.water.absorb(next); if (tick % 3 === 0) v.land.update(next, v.water.depth); if (tick % 2) v.water.update(v.land.fh, v.land.draws); }
    if (next.n) wet++; else if (tick % 3 === 0 && now.land.draws === was) still++;
    if (wet || tick % 30 < 2) expect(now.bytes().equals(always.bytes()), `tick ${tick}, ${next.n} drops`).toBe(true);
    r.step(1);
  }
  expect(still).toBeGreaterThan(30);
});
