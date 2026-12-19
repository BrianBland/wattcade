// @vitest-environment jsdom
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { Craft } from './craft';
import { MixerRig } from './mixerRig';

// The craft paints glow/flame textures on a 2D canvas; jsdom has none, so give it one that accepts anything.
const anything: object = new Proxy(function () {}, { get: () => anything, apply: () => anything, set: () => true });
HTMLCanvasElement.prototype.getContext = (() => anything) as unknown as typeof HTMLCanvasElement.prototype.getContext;

it('Triad mixer meters: band jets replace the exhaust, a starved band blinks red, removing restores the ship', () => {
  const craft = new Craft('#00f0ff', 'triad'), before = craft.hull.children.length;
  const visible = () => craft.hull.children.filter((o) => o.visible && (o as THREE.Sprite).isSprite).length;
  const sprites = visible();
  const rig = new MixerRig(craft);
  expect(visible()).toBeLessThan(sprites);
  // low full, mid half, high starved (below the line)
  rig.update(0.01, { meters: [1, 0.5, 0.05], low: 0.25 }, new THREE.Vector3(), 0);
  const segs = craft.hull.children.find((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).count === 36) as THREE.InstancedMesh;
  const c = new THREE.Color(), lit = (e: number) => { let n = 0; for (let k = 0; k < 12; k++) { segs.getColorAt(e * 12 + k, c); if (c.r + c.g + c.b > 0.5) n++; } return n; };
  // engine order: left pod (low), right pod (high), top (mid)
  expect(lit(0)).toBe(12);
  expect(lit(2)).toBeGreaterThan(4); expect(lit(2)).toBeLessThan(8);
  segs.getColorAt(12 + 0, c); expect(c.r).toBeGreaterThan(c.g * 4); // the starved band's bottom pip is red
  rig.remove();
  expect(craft.hull.children.length).toBe(before);
  expect(visible()).toBe(sprites);
});

it('Lancer / Manta ribbons: one per engine, drawn by their band hits, removed cleanly', async () => {
  const { ShipRibbons } = await import('./ribbons');
  const { U } = await import('./look');
  for (const [kind, n] of [['lancer', 3], ['manta', 4]] as const) { // Lancer: 2 ribbons + hat sparks
    const craft = new Craft('#00f0ff', kind), before = craft.hull.children.length;
    const r = new ShipRibbons(craft, kind);
    expect(craft.hull.children.length).toBe(before + n);
    U.uHits.value.set(1, 1, 1);
    for (let i = 0; i < 10; i++) r.update(1 / 30, 1);
    const ribbon = craft.hull.children.find((o) => (o as THREE.Mesh).isMesh && o.parent === craft.hull && !craft.hull.children.slice(0, before).includes(o)) as THREE.Mesh, ys = ribbon.geometry.getAttribute('position');
    let spread = 0; for (let i = 0; i < ys.count; i += 2) spread = Math.max(spread, Math.abs(ys.getX(i) - ys.getX(0))); // the waveform swings sideways
    expect(spread).toBeGreaterThan(0.01);
    r.remove();
    expect(craft.hull.children.length).toBe(before);
  }
  U.uHits.value.set(0, 0, 0);
});

it('Lancer throws wing-tip sparks on a new hat, and only then', async () => {
  const { ShipRibbons } = await import('./ribbons');
  const { U } = await import('./look');
  const craft = new Craft('#00f0ff', 'lancer'), r = new ShipRibbons(craft, 'lancer');
  const pts = craft.hull.children.find((o) => (o as THREE.Points).isPoints) as THREE.Points, col = pts.geometry.getAttribute('aCol');
  const lit = () => { let n = 0; for (let i = 0; i < col.count; i++) if (col.getX(i) > 0.05) n++; return n; };
  U.uHits.value.set(1, 1, 0);
  for (let i = 0; i < 5; i++) r.update(1 / 30, 1);
  expect(lit()).toBe(0); // kicks and snares alone: no sparks
  U.uHits.value.set(0, 0, 1); r.update(1 / 30, 1);
  expect(lit()).toBeGreaterThanOrEqual(4); // both tips
  for (let i = 0; i < 15; i++) r.update(1 / 30, 1);
  expect(lit()).toBe(0); // a held envelope is one hat, and sparks fade
  r.remove(); U.uHits.value.set(0, 0, 0);
});
