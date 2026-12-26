// @vitest-environment jsdom
// The shell draws a paused race ten times a second (`GameRenderer.still`), so drawing the same moment again must change
// nothing. The course picker's yard moves by the wall clock and keeps every refresh.
import * as T from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InputState } from '../../../contracts';
import { createGameSession, testProfile } from '../../../core';
import { TimelineInput } from '../../../core/inputs';
import { module } from '..';
import { Renderer } from '../render/renderer';

/** Answers any property or call with itself: a stand-in for a 2D context and for the graphics chip. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, set: () => true });
vi.mock('three', async (original) => ({
  ...(await original<object>()),
  WebGLRenderer: class {
    domElement = document.createElement('canvas');
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? Reflect.get(t, k) : anything) }); }
  },
}));

let now = 5000;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
  HTMLImageElement.prototype.decode = () => Promise.resolve();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterAll(() => { vi.restoreAllMocks(); });

/** A race on `course` with everything the picture is made of: places, shapes and colours of the scene, and the panel. */
function race(course: number) {
  const presses = [...Array.from({ length: course }, (_, i) => ({ t: 0.2 * (i + 1), press: 'b' as const })), ...Array.from({ length: course }, (_, i) => ({ t: 0.2 * (i + 1) + 0.1, release: 'b' as const }))];
  const s = createGameSession({ game: module, profile: testProfile(), input: new TimelineInput([...presses, { t: 1.5, press: 'a' }, { t: 1.6, release: 'a' }]), fake: { script: 'z2' }, seed: 3 });
  const r = new Renderer(), host = document.body.appendChild(document.createElement('div')), inside = r as unknown as { scene: T.Scene; camera: T.Camera; yardMaps: T.Texture[]; animateYard: (...a: unknown[]) => void };
  r.mount(host, { profile: testProfile(), send: () => {} } as unknown as Parameters<Renderer['mount']>[1]);
  inside.yardMaps = [0, 1, 2, 3].map(() => new T.Texture()); // the pictures never arrive here
  const clock: unknown[] = [];
  const draw = () => {
    r.render(s.sim.snapshot() as Parameters<Renderer['render']>[0], s.ctx.bike(), {} as InputState, s.loop.frameFraction);
    const own = inside.animateYard;
    if (!('seen' in own)) inside.animateYard = Object.assign((...a: unknown[]) => { clock.push(a[0]); own(...a); }, { seen: true });
    const out: unknown[] = [clock.at(-1), host.innerHTML];
    for (const root of [inside.scene, inside.camera]) root.traverse((o) => {
      const m = o as T.Mesh & T.InstancedMesh, at = m.geometry?.attributes.position as T.BufferAttribute | undefined;
      out.push(o.visible, ...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray());
      if (at?.usage === T.DynamicDrawUsage) out.push(at.array.join());
      if (m.instanceMatrix?.usage === T.DynamicDrawUsage) out.push(m.instanceMatrix.array.join());
      for (const x of m.material ? [m.material].flat() : []) out.push((x as T.MeshBasicMaterial).color?.getHex(), x.opacity);
    });
    return JSON.stringify(out);
  };
  return { s, r, draw, done: () => { r.unmount(); s.sim.dispose?.(); host.remove(); } };
}

describe.each([0, 1, 2, 3, 4])('course %i', (course) => {
  it('stands still in a paused race, and moves on in the picker', () => {
    const { s, r, draw, done } = race(course);
    expect(r.still).toBeUndefined();
    s.step(30); draw(); expect((s.sim.snapshot() as { course: number; menu: boolean })).toMatchObject({ course, menu: true });
    const picker = draw(); now += 100;
    expect(draw()).not.toBe(picker); expect(r.still).toBeUndefined();
    for (const seconds of [4, 23]) {
      s.step(seconds * 30); s.frame(0.02); draw();
      expect(r.still).toBe('paused');
      const paused = draw(); now += 100;
      expect(draw()).toBe(paused);
    }
    const before = draw(); s.step(1); expect(draw()).not.toBe(before);
    done();
  });
});
