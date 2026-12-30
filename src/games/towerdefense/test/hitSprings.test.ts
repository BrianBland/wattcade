// The aliens' hit springs at a low frame rate: the crowd steps walkers every other frame by twice the frame's time, so
// at 10 fps a step is 0.2 s. A spring that is unstable there grows without limit (a Clutchbearer once swelled until the
// camera sat inside her).
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { START, Track } from '../render3d/track';

// a canvas that paints nothing: the aliens' textures are drawn in code as their modules load
const paint = new Proxy({}, { get: (_t, k) => k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paint }) });
const { Crowd } = await import('../render3d/crowd');

it.each(START.map(([species]) => species))('a %s keeps its size when it is hit at 10 fps', (species) => {
  const crowd = new Crowd(new THREE.Scene(), () => 0), track = new Track(100, (d) => ({ x: d * 0.2, z: 0 }), 0.2);
  crowd.grow(species, 1);
  const m = crowd.take(species, 1, track, 0, () => 0), box = new THREE.Box3(), size = new THREE.Vector3();
  m.a.drive = 5;
  const span = () => { box.makeEmpty(); for (const o of m.a.roots()) box.expandByObject(o); return box.getSize(size).length(); };
  let t = 0, calm = 0, most = 0;
  for (let i = 0; i < 20; i++) { crowd.update((t += 0.1), 0.1); calm = Math.max(calm, span()); }
  for (let i = 0; i < 100; i++) {
    if (i % 5 === 0 && i < 50) m.a.hit(m.a.centre.clone().add(new THREE.Vector3(1, 0, 0.5)), 1, (['kinetic', 'fire', 'lightning', 'rail'] as const)[(i / 5) % 4]);
    crowd.update((t += 0.1), 0.1); most = Math.max(most, span());
  }
  expect(calm).toBeGreaterThan(0.1);
  expect(most).toBeLessThan(calm * 1.6);
});
