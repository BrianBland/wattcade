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
