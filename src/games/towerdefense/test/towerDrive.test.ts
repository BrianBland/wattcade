// A tower part that its rehearsal (World3D.makeTower) never moved is joined into one mesh for good. Were anything to move,
// hide or repaint it later, the picture would keep showing it as it was, and nothing would say so. This says so: the game's
// own frame code drives every kind of tower through all that can happen to it, while every such part is watched.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createGameSession, testProfile, TimelineInput } from '../../../core';
import { module } from '../index';
import { BAKED_LEVELS } from '../sim/baked';
import { levelGeometry } from '../sim/level';
import type { TdSnapshot, TowerView } from '../sim/types';
import type { Levels } from '../render3d/levels';

// a canvas that paints nothing: the towers' textures are drawn in code as their modules load
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paint }) });
/** the parts of each tower as it was built, before any was joined, and what each hung on */
const parts = vi.hoisted(() => new Map<unknown, Map<unknown, unknown>>());
vi.mock('../render3d/merge', async (orig) => {
  const m = await orig<typeof import('../render3d/merge')>();
  return { ...m, mergeLevels: (...a: Parameters<typeof m.mergeLevels>) => { const all = new Map<unknown, unknown>(); a[1].traverse((o) => { all.set(o, o.parent); }); parts.set(a[1], all); m.mergeLevels(...a); } };
});
const { World3D } = await import('../render3d/world');
const { useLevel } = await import('../render3d/env');
const { rng, matPrint, PRINT_SKIP } = await import('../render3d/util');

const KINDS = ['tesla', 'flamer', 'lens', 'mortar'] as const;
interface Entry { kind: string; level: number; t: { root: THREE.Group; lv: Levels } }
interface World { scene: THREE.Scene; towers: Map<number, Entry>; render(s: TdSnapshot, bike: unknown): void; resetRun(): void }
const nothing = new Proxy({}, { get: () => () => [] }), at = { p: new THREE.Vector3(0, 0.5, 0), d: new THREE.Vector3(0, 0, 1) };
const level = Object.values(BAKED_LEVELS)[0], BIKE = { cadence3s: 85, raw: { cadence: 85 } };
/** the 3D world as it runs a frame, but for its picture, its aliens and its turret */
function makeWorld(): World {
  return Object.assign(Object.create(World3D.prototype) as object, {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), sun: new THREE.DirectionalLight(), level, geo: levelGeometry(level), field: null, director: { reset() {} },
    towers: new Map(), spareTowers: new Map(), shapes: new Map(), slots: new Map(), corpses: [], bolts: [], recent: [], shells: new Set(), burns: new Map(), R: rng(77), cables: null, cablesKey: '', atmosphere: null, padRings: null,
    lob: nothing, trace: nothing, scorches: nothing, telegraphs: nothing, crowd: nothing, glows: nothing, lights: nothing, composer: nothing, bloom: {}, lighting: {}, renderer: { shadowMap: {} },
    outpost: new Proxy({ root: new THREE.Group(), muzzle: () => at }, { get: (o, k) => (k in o ? o[k as keyof typeof o] : () => {}) }), head: 'gatling', railHold: null, syncEnemies() {},
    lastT: -1, lastFx: -1, realT: 0, physAcc: 0, crank: 0, shake: 0, impact: 0, shadowTick: 0, W: 800, H: 600, dpr: 1,
  }) as unknown as World;
}

const SKIP = new Set(PRINT_SKIP), looks = new Map<THREE.Material, string>();
/** a material's settings as text (printed once a frame: most are shared) */
const look = (m: THREE.Material) => { let p = looks.get(m); if (p === undefined) looks.set(m, (p = matPrint(m, SKIP) ?? m.uuid)); return p; };
const none: number[] = [];
const place = (o: THREE.Object3D) => { const p = o.position, q = o.quaternion, s = o.scale; return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, s.x, s.y, s.z]; };
const shape = (o: THREE.Object3D) => { const m = o as THREE.InstancedMesh, g = m.geometry, a = g?.attributes.position as THREE.BufferAttribute | undefined; return g ? [g.id, a?.version ?? 0, a?.count ?? 0, g.drawRange.start, g.drawRange.count, m.count ?? 0, m.instanceMatrix?.version ?? 0, m.instanceColor?.version ?? 0] : none; };
const far = (a: number[], b: number[], by: number) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !(Math.abs(a[i] - b[i]) <= by)) return true; return false; };
/** watches one tower's parts from the moment it is built: `check` names each part that is no longer what was joined */
function watch(e: Entry) {
  const root = e.t.root, up = parts.get(root) as Map<THREE.Object3D, THREE.Object3D>, all = [...up.keys()], name = (o: THREE.Object3D) => `${e.kind} part ${all.indexOf(o)} (${o.type})`, wrong = new Set<string>();
  const joined: THREE.Mesh[] = []; root.traverse((o) => { if (o.name === 'merged') joined.push(o as THREE.Mesh); });
  const still = all.filter((o) => o !== root && !o.userData.moves).map((o) => ({ o, place: place(o), shape: shape(o), shown: o.visible, group: !!e.t.lv.range(o) }));
  const moving = new Map(all.filter((o) => o.userData.moves).map((o) => [o, JSON.stringify([place(o), o.visible, shape(o)])]));
  // a joined part is painted by the material of the mesh it went into: its own must stay just like it
  const worn = still.filter(({ o }) => o.userData.merged).map(({ o }) => {
    const own = (o as THREE.Mesh).material as THREE.Material; let on = up.get(o)!; while (on !== root && !on.userData.moves) on = up.get(on)!;
    const near = joined.filter((j) => j.parent === on).map((j) => j.material as THREE.Material);
    return { o, own, by: near.find((m) => m === own) ?? near.find((m) => look(m) === look(own)) };
  });
  // (it stays hidden, so hiding it once more would not show: marked with a zero, any switching of it does)
  for (const s of still) if (s.o.userData.merged) s.o.visible = s.shown = 0 as unknown as boolean;
  // (and it has left the tree: code that asks where it is would be told wrong, so here it fails)
  for (const { o } of worn) { expect(o.parent, name(o)).toBeNull(); o.matrixWorld = null!; }
  return {
    joined: worn.map((w) => w.o as THREE.Mesh), moving,
    check(all: boolean) {
      for (const s of still) {
        if (far(place(s.o), s.place, 1e-5)) wrong.add(`${name(s.o)} moved`);
        if (far(shape(s.o), s.shape, 0)) wrong.add(`${name(s.o)} changed shape`);
        if (!s.group && s.o.visible !== s.shown) wrong.add(`${name(s.o)} was shown or hidden`);
      }
      if (!all) return wrong;
      for (const { o } of worn) if (o.children.length) wrong.add(`${name(o)} was given a part of its own`);
      for (const { o, own, by } of worn) if ((o as THREE.Mesh).material !== own || !by || (by !== own && look(by) !== look(own))) wrong.add(`${name(o)} changed its look`);
      for (const [o, was] of moving) if (was !== JSON.stringify([place(o), o.visible, shape(o)])) moving.delete(o);
      return wrong;
    },
  };
}

/** plays snapshots into a world, watching each tower that is built */
function drive(world = makeWorld()) {
  const seen = new Map<Entry, ReturnType<typeof watch>>(), wrong = new Set<string>(), built = new Set<string>(); let n = 0;
  return {
    world, seen, wrong, built,
    frame(s: TdSnapshot) {
      world.render(s, BIKE); n++; looks.clear();
      for (const e of world.towers.values()) {
        let w = seen.get(e); if (!w) seen.set(e, (w = watch(e)));
        built.add(`${e.kind}${e.level}`); for (const x of w.check(n % 10 === 0)) wrong.add(x);
      }
    },
  };
}
function ride(script: string, simOpts: Record<string, unknown>) {
  const s = createGameSession({ game: module, profile: testProfile(), input: new TimelineInput([]), fake: { script }, seed: 1, simOpts: { stars: 99, autopilot: true, skipGarage: true, level, ...simOpts } });
  s.tuning.set('towerdefense.scrapMult', 5); s.step(1); return { s, snap: () => s.sim.snapshot() as TdSnapshot };
}

describe('what a rehearsal took for still', () => {
  beforeAll(() => { useLevel(level); });
  afterAll(() => { parts.clear(); });

  it('stays still in real rides: waves, a boss, Overdrive and a stall', () => {
    const d = drive(), saw = { overdrive: 0, stalled: 0, boss: 0, fx: new Set<string>() };
    // (a long ride, drawn for four seconds of every ninety; then one that stops pedalling)
    for (const [script, o, blocks, off] of [['sprints', { startWave: 9 }, 10, 86], ['idle', { startWave: 14 }, 6, 0]] as Array<[string, Record<string, unknown>, number, number]>) {
      const r = ride(script, o); d.world.resetRun();
      for (let b = 0; b < blocks; b++) {
        for (let i = 0; i < 4 * 30; i++) { r.s.step(1); const s = r.snap(); d.frame(s); if (s.overdrive) saw.overdrive++; if (s.stalled) saw.stalled++; if (s.boss) saw.boss++; for (const f of s.fx) saw.fx.add(f.kind); }
        r.s.step(off * 30);
      }
      r.s.finish();
    }
    expect([...d.wrong]).toEqual([]);
    for (const k of KINDS) expect([...d.built].filter((x) => x.startsWith(k)), k).not.toEqual([]);
    expect(saw.overdrive).toBeGreaterThan(0); expect(saw.stalled).toBeGreaterThan(0); expect(saw.boss).toBeGreaterThan(0);
    expect([...saw.fx]).toEqual(expect.arrayContaining(['zap', 'lens', 'boom', 'death']));
  }, 60_000);

  it('stays still at every level, firing, turning, upgraded mid-shot, sold, rebuilt and dropping in, whatever the ride is doing', () => {
    const r = ride('z2', {}), base = r.snap(); r.s.finish();
    const d = drive(); let t = 100, id = 1, n = 0, shells: TdSnapshot['shells'] = [];
    const pads = levelGeometry(level).pads.map((_, i) => i).slice(0, 8), make = (pad: number, kind: number, lv = 1): TowerView => ({ pad, kind: KINDS[kind % 4], level: lv, angle: pad, charge: 0, firedAt: -9 });
    let towers = pads.map((pad) => make(pad, pad));
    const play = (secs: number, o: Partial<TdSnapshot> = {}) => {
      for (const end = t + secs; t < end; t += 1 / 30, n++) {
        const fx: TdSnapshot['fx'] = [];
        shells = shells.map((x) => ({ ...x, k: x.k + 1 / 33 })).filter((x) => x.k < 1);
        for (const tw of towers) {
          tw.angle += 0.06 * Math.sin(n / 20 + tw.pad); if ((n + tw.pad * 7) % 35) continue;
          const p = levelGeometry(level).pads[tw.pad], x1 = p.x + 14 * Math.sin(n), y1 = p.y + 14 * Math.cos(n); tw.firedAt = t;
          if (tw.kind === 'tesla') fx.push({ id: id++, t0: t, life: 0.22, kind: 'zap', pad: tw.pad, pts: [{ x: p.x, y: p.y }, { x: x1, y: y1 }] });
          else if (tw.kind === 'lens') fx.push({ id: id++, t0: t, life: 0.35, kind: 'lens', pad: tw.pad, x0: p.x, y0: p.y, x1, y1 });
          else if (tw.kind === 'flamer') { tw.burstAt = t; tw.burstS = 0.7; } else shells.push({ x0: p.x, y0: p.y, x1, y1, k: 0, r: 4, tower: true, pad: tw.pad });
        }
        d.frame({ ...base, t, fx, shells, towers: towers.map((x) => ({ ...x })), ...o });
      }
    };
    for (let lv = 1; lv <= 5; lv++) {
      play(2.2); play(0.4, { overdrive: true, grid: 1 }); play(0.4, { stalled: true, grid: 0 });
      if (lv < 5) for (const tw of towers) tw.level++; // (some of them in the middle of a shot)
    }
    play(1, { baseHp: 1, weapon: 'flame', swapLeft: 0 }); play(1, { over: true, weapon: 'rail', swapLeft: 0 });
    for (let k = 0; k < 20; k++) d.frame({ ...base, t, fx: [], shells, towers: towers.map((x) => ({ ...x })) }); // (paused: the clock stands still)
    towers = towers.filter((x) => x.pad % 3); play(0.3); // sold
    towers = pads.map((pad) => make(pad, pad + 1, pad % 5 + 1)); play(2); // another kind on each pad, at once at any level (a live update builds them so)
    d.world.resetRun(); d.world.towers.clear(); play(0.5);
    expect([...d.wrong]).toEqual([]);
    for (const k of KINDS) for (let lv = 1; lv <= 5; lv++) expect(d.built, `${k}${lv}`).toContain(k + lv);
    // and it was a real test: hundreds of joined parts, and whatever did move in the rehearsal moved here too
    for (const k of KINDS) {
      const of = [...d.seen].filter(([e]) => e.kind === k).map(([, w]) => w); expect(of.every((w) => w.joined.length > 100), k).toBe(true);
      expect(Math.min(...of.map((w) => w.moving.size)), k).toBe(0);
    }
  }, 60_000);

  it.each([
    ['moved', (o: THREE.Mesh) => { o.rotation.z += 0.01; }], ['was shown or hidden', (o: THREE.Mesh) => { o.visible = false; }], ['changed shape', (o: THREE.Mesh) => { o.geometry = new THREE.BoxGeometry(); }],
    ['changed its look', (o: THREE.Mesh) => { o.material = new THREE.MeshBasicMaterial(); }],
  ] as Array<[string, (o: THREE.Mesh) => void]>)('a part that %s after all is named', (what, change) => {
    const r = ride('z2', {}), base = r.snap(), d = drive(); r.s.finish(); 
    const at = (t: number): TdSnapshot => ({ ...base, t, fx: [], shells: [], towers: KINDS.map((kind, pad) => ({ pad, kind, level: 3, angle: 0, charge: 0, firedAt: -9 })) });
    for (let i = 0; i < 20; i++) d.frame(at(i / 60)); expect([...d.wrong]).toEqual([]);
    change([...d.seen.values()][3].joined[3]);
    for (let i = 20; i < 40; i++) d.frame(at(i / 60)); expect([...d.wrong].filter((x) => x.endsWith(what))).toHaveLength(1);
  });
});
