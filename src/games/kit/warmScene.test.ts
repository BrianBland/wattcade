import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { programKey, warmGroups, warmScene, withoutDrawing } from './warmScene';

/** What three would draw now: visible all the way up, material visible, light on. */
function drawnNow(scene: THREE.Object3D) {
  const meshes: string[] = [], lights: string[] = [];
  scene.traverseVisible((o) => {
    if ((o as THREE.Light).isLight) lights.push(o.name);
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if ((o as THREE.Mesh).isMesh && m?.visible) meshes.push(o.name);
  });
  return { meshes, lights };
}

function scene() {
  const s = new THREE.Scene();
  const geo = new THREE.BoxGeometry();
  const red = new THREE.MeshStandardMaterial({ color: 'red' }), blue = new THREE.MeshBasicMaterial({ color: 'blue' });
  const a = new THREE.Mesh(geo, red); a.name = 'a';
  const a2 = new THREE.Mesh(geo, red); a2.name = 'a2'; // same program as a
  const b = new THREE.Mesh(geo, blue); b.name = 'b';
  const pool = new THREE.Group(); pool.visible = false; // e.g. effects that appear mid-ride
  const fx = new THREE.Mesh(geo, new THREE.MeshLambertMaterial()); fx.name = 'fx';
  const fxLight = new THREE.PointLight(); fxLight.name = 'fxLight'; // off now: warming must not count it
  pool.add(fx, fxLight);
  const child = new THREE.Mesh(geo, new THREE.MeshPhongMaterial()); child.name = 'child'; // under a, drawn on its own
  a.add(child);
  const sun = new THREE.DirectionalLight(); sun.name = 'sun';
  s.add(a, a2, b, pool, sun);
  return { s, a, a2, b, pool, fx, fxLight, child };
}

describe('games/kit/warmScene', () => {
  it('groups objects by the programs they need, hidden ones included', () => {
    const { s, a, a2, b, fx, child } = scene();
    expect(programKey(a)).toBe(programKey(a2));
    expect(programKey(a)).not.toBe(programKey(b));
    const groups = warmGroups(s).map((g) => g.map((o) => o.name).sort());
    expect(groups).toHaveLength(4);
    expect(groups).toContainEqual(['a', 'a2']);
    for (const o of [b, fx, child]) expect(groups).toContainEqual([o.name]);
  });

  it('leaves out what no camera sees: a draw of its own would warm nothing', () => {
    const { s, fx, child } = scene();
    fx.layers.set(1); child.layers.enable(1); // child stays on layer 0 as well
    const names = warmGroups(s).flat().map((o) => o.name).sort();
    expect(names).toEqual(['a', 'a2', 'b', 'child']);
  });

  it('draws nothing first, then each group on its own (hidden ones too), and restores the scene after every draw', async () => {
    const { s, pool, fx } = scene();
    fx.frustumCulled = true;
    const before = drawnNow(s);
    expect([...before.meshes].sort()).toEqual(['a', 'a2', 'b', 'child']); // baseline: the pool is off
    const draws: Array<{ meshes: string[]; lights: string[]; culled?: boolean }> = [];
    const n = await warmScene(s, () => draws.push({ ...drawnNow(s), culled: fx.frustumCulled }), { nextFrame: async () => {} });
    expect(n).toBe(5);
    expect(draws[0]!.meshes).toEqual([]);
    const shown = draws.slice(1).map((d) => d.meshes.sort());
    expect(shown).toContainEqual(['a', 'a2']); // a shared material shows on every object that has it
    expect(shown).toContainEqual(['b']);
    expect(shown).toContainEqual(['child']);
    expect(shown).toContainEqual(['fx']); // the hidden pool, opened for its own draw
    const fxDraw = draws.find((d) => d.meshes.includes('fx'))!;
    expect(fxDraw.lights).toEqual(['sun']); // the pool's light stays off: light counts are part of every program
    expect(fxDraw.culled).toBe(false); // empty bounds (instanced before first update) must not cull it
    for (const d of draws) expect(d.lights).toContain('sun');
    expect(drawnNow(s)).toEqual(before);
    expect(pool.visible).toBe(false);
    expect(fx.frustumCulled).toBe(true);
  });

  it('spreads draws over frames (budget and per-frame cap) and stops when cancelled', async () => {
    const { s } = scene();
    let frames = 0, draws = 0;
    await warmScene(s, () => { draws++; }, { nextFrame: async () => { frames++; }, maxPerFrame: 2, budgetMs: 1e9, now: () => 0 });
    expect(draws).toBe(5);
    expect(frames).toBe(3); // first a frame for whatever the caller built, then 2 + 2 + 1
    let t = 0; frames = 0;
    await warmScene(s, () => { t += 20; }, { nextFrame: async () => { frames++; }, maxPerFrame: 99, budgetMs: 10, now: () => t });
    expect(frames).toBe(6); // the caller's frame, then each draw blows the budget
    draws = 0;
    let stop = false;
    const n = await warmScene(s, () => { draws++; stop = draws >= 2; }, { nextFrame: async () => {}, cancelled: () => stop });
    expect(n).toBe(2);
  });

  it('restores visibility even when a draw throws', async () => {
    const { s } = scene();
    const before = drawnNow(s);
    await expect(warmScene(s, () => { throw new Error('lost context'); }, { nextFrame: async () => {} })).rejects.toThrow('lost context');
    expect(drawnNow(s)).toEqual(before);
  });

  it('withoutDrawing runs a frame with render switched off, on a class method or an own property (as three has)', () => {
    class R { calls = 0; render() { this.calls++; } }
    const r = new R();
    let inside = -1;
    withoutDrawing(r, () => { r.render(); inside = r.calls; });
    expect(inside).toBe(0);
    expect(Object.prototype.hasOwnProperty.call(r, 'render')).toBe(false);
    r.render();
    expect(r.calls).toBe(1); // baseline: drawing works again
    class Three { calls = 0; render: () => void; constructor() { this.render = () => { this.calls++; }; } }
    const t = new Three();
    withoutDrawing(t, () => t.render());
    expect(t.calls).toBe(0);
    t.render();
    expect(t.calls).toBe(1);
  });
});
