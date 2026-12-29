// @vitest-environment jsdom
// The shell draws a paused ride ten times a second (`GameRenderer.still`). Drawing the same moment again must change
// nothing, and those far-apart pictures must not pass for a slow device, which loses the glow.
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GameRenderer } from '../../../contracts';
import { synthTimeline } from '../../../media/synth/queue';
import { StillFrames } from '../../../shell/game/stillFrames';
import { SfRenderer } from '../render/renderer';
import type { SfSnapshot } from '../sim/types';
import { rig } from './rig';

/** Answers any property or call with itself: a stand-in for a 2D context and for the graphics chip. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, set: () => true });
vi.mock('three', async (original) => ({
  ...(await original<object>()),
  WebGLRenderer: class {
    domElement = document.createElement('canvas'); info = { reset() {} }; outputColorSpace = 'srgb';
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? Reflect.get(t, k) : anything) }); }
    getPixelRatio() { return 1; }
    getSize(v: THREE.Vector2) { return v.set(1180, 820); }
  },
}));

let now = 5000;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterAll(() => { vi.restoreAllMocks(); });

const timeline = synthTimeline({ style: 'edm', songs: 1, seed: 1 });
/** A ride on screen, drawn when the shell's own gate says so. */
function ride(opts: Record<string, unknown> = {}) {
  const { s, profile, snap, seconds } = rig(opts, 'z2', timeline), r = new SfRenderer(), gate = new StillFrames();
  const host = document.body.appendChild(document.createElement('div'));
  r.mount(host, { profile });
  const inside = r as unknown as { scene: THREE.Scene; camera: THREE.Camera; post: { enabled: boolean; slow: number } };
  const draw = (over: Partial<SfSnapshot> = {}) => r.render({ ...snap(), ...over }, s.ctx.bike(), s.ctx.input());
  const x = {
    s, r, draw, seconds, post: () => inside.post, fog: () => (inside.scene.fog as THREE.Fog).color, paused: false, drawn: 0,
    /** `n` screen refreshes of `ms` each. */
    refresh(n: number, ms: number) {
      for (let i = 0; i < n; i++) {
        now += ms; if (!x.paused) s.frame(ms / 1000);
        if (gate.due(now, r as GameRenderer, x.paused ? 'paused' : 'riding', s.ctx.bike(), s.ctx.input())) { draw(); x.drawn++; }
      }
    },
    /** Places, shapes and colours of all that is drawn, and the panel. */
    picture() {
      const out: unknown[] = [host.innerHTML, x.fog().getHex()];
      for (const root of [inside.scene, inside.camera]) root.traverse((o) => {
        const m = o as THREE.InstancedMesh; out.push(o.visible, ...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray());
        if (m.instanceMatrix) out.push(m.count, m.instanceMatrix.array.subarray(0, m.count * 16).join());
        for (const k of m.material ? [m.material].flat() : []) out.push((k as THREE.MeshBasicMaterial).color?.getHex(), k.opacity);
      });
      return JSON.stringify(out);
    },
    touch: () => gate.wake(),
    done() { r.unmount(); s.sim.dispose?.(); host.remove(); },
  };
  return x;
}

describe('a paused ride', { timeout: 20_000 }, () => {
  it('never stands still in the hangar', () => {
    const x = ride({ skipHangar: false });
    expect(x.r.still).toBeUndefined();
    x.draw(); const turned = x.picture(); now += 100; x.draw();
    expect(x.picture()).not.toBe(turned); expect(x.r.still).toBeUndefined();
    x.done();
  });

  it('stands still, and moves on when it goes on', () => {
    const x = ride(); x.seconds(9); x.refresh(10, 1000 / 60); x.paused = true; x.refresh(600, 1000 / 60); // the fog settles first
    expect(x.r.still).toBe('paused');
    const paused = x.picture(); now += 100; x.draw();
    expect(x.picture()).toBe(paused);
    x.paused = false; x.refresh(4, 1000 / 60); expect(x.picture()).not.toBe(paused);
    x.done();
  });

  it('keeps its full rate until the fog has the colour of a new biome', () => {
    const x = ride(); x.seconds(3); x.draw();
    const { frames } = x.s.sim.snapshot() as SfSnapshot, volcano = { frames: { cur: { ...frames.cur, biome: 5 }, next: { ...frames.next, biome: 5 } } };
    x.draw(volcano); expect(x.r.still).toBeUndefined();
    let n = 0; while (!x.r.still && n < 2000) { x.draw(volcano); n++; }
    expect(n).toBeGreaterThan(180); expect(n).toBeLessThan(600); // the shell's own 180 pictures alone would stop it half-way
    for (let i = 0; i < 180; i++) x.draw(volcano);
    const settled = x.fog().getHex(); for (let i = 0; i < 60; i++) x.draw(volcano);
    expect(x.fog().getHex()).toBe(settled);
    x.done();
  });
});

describe('the glow', { timeout: 20_000 }, () => {
  it('stays on through a long pause, with a touch now and then, and after it', () => {
    const x = ride(); x.seconds(3); x.refresh(60, 1000 / 60); x.paused = true; x.refresh(480, 1000 / 60); // the fog settles first
    for (let i = 0; i < 2; i++) {
      x.touch(); x.refresh(180, 1000 / 60); // full rate after a touch, then rest: more far-apart pictures than a slow device gets
      x.drawn = 0; x.refresh(600, 1000 / 60); expect(x.drawn).toBeGreaterThan(95); expect(x.drawn).toBeLessThan(105); expect(x.post().slow).toBe(0);
    }
    x.paused = false; x.refresh(1, 1000 / 60); expect(x.post().slow).toBe(0);
    x.refresh(60, 1000 / 60); expect(x.post()).toMatchObject({ enabled: true, slow: 0 });
    x.done();
  });

  // 91 pictures more than 24 ms apart, as before; 200 ms is five pictures a second
  it.each([['hangar', 26], ['hangar', 70], ['ride', 26], ['ride', 40], ['ride', 70], ['ride', 200]])('goes off on a slow device: %s, %i ms a picture', (where, ms) => {
    const x = ride({ skipHangar: where === 'ride' }); x.refresh(91, ms);
    expect(x.post()).toMatchObject({ enabled: true, slow: 90 });
    x.refresh(1, ms); expect(x.post().enabled).toBe(false);
    x.done();
  });

  it('is judged where it left off after a pause', () => {
    const x = ride(); x.refresh(61, 40); expect(x.post().slow).toBe(60);
    x.paused = true; x.refresh(300, 40); // a slow device in a pause: its first 180 pictures are not far apart on purpose
    expect(x.post().enabled).toBe(false);
    x.done();
  });
});
