// What a ride opens on is painted while the rider stands in the lobby (render/opening.ts), so the ride starts without a
// freeze: the first ride frame finds its rooms, lights, fog and the War Temple ready.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_INSETS, type BikeState, type InputState } from '../../../contracts';
import { createGameSession, testProfile, TimelineInput } from '../../../core';
import { module } from '../index';
import { layout, playBand } from '../render/layout';
import { Ahead, OPENING } from '../render/opening';
import { Renderer } from '../render/renderer';
import { createDirector } from '../render/run/director';
import type { State } from '../sim/game';

const W = 1180,
  H = 820,
  insets = { ...NO_INSETS, bottom: 72 };
const ride = (minutes: number | undefined, seed: number) =>
  createGameSession({ game: module, profile: testProfile(), input: new TimelineInput([]), fake: { script: 'cadence-follow' }, seed, simOpts: minutes ? { minutes } : {} });

/** Pictures painted pixel by pixel (rooms' shades, light pools, fog) and canvases made since the last `reset`. */
const made = { pictures: 0, canvases: 0 };
let clock = 0;
beforeEach(() => {
  const canvas = () => {
    made.canvases++;
    const c = { width: 0, height: 0, clientWidth: W, clientHeight: H, style: {}, remove() {}, addEventListener() {}, removeEventListener() {}, getContext: () => g };
    const props: Record<string, unknown> = {
      canvas: c,
      createImageData: (w: number, h: number) => (made.pictures++, { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      measureText: () => ({ width: 10 }),
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createPattern: () => null,
    };
    const g: unknown = new Proxy(props, { get: (o, k: string) => (k in o ? o[k] : () => undefined) });
    return c;
  };
  vi.stubGlobal('document', { createElement: canvas });
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  clock = 0;
  // (every look at the clock costs 5 ms: one piece per lobby frame)
  vi.spyOn(performance, 'now').mockImplementation(() => (clock += 5));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** `lobby` frames in the lobby, then the ride's first frame: what that frame had to make. */
function firstFrame(lobby: number) {
  const r = new Renderer(),
    s = ride(undefined, 1),
    t = ride(32, 1);
  r.mount({ appendChild() {} } as unknown as HTMLElement, { profile: testProfile(), insets, tuning: s.ctx.tuning, send() {} } as unknown as Parameters<Renderer['mount']>[1]);
  const draw = (snapshot: unknown) => r.render(snapshot, s.ctx.bike() as Readonly<BikeState>, s.ctx.input() as Readonly<InputState>);
  expect((s.sim.snapshot() as { phase?: string }).phase).toBe('lobby');
  for (let i = 0; i < lobby; i++) draw(s.sim.snapshot());
  made.pictures = made.canvases = 0;
  draw(t.sim.snapshot());
  const out = { ...made };
  r.unmount();
  return out;
}

describe('the opening of a ride', () => {
  it('is painted in the lobby, not in the first ride frame', () => {
    const cold = firstFrame(0),
      warm = firstFrame(200);
    expect(cold.pictures).toBeGreaterThan(20);
    expect(warm.pictures).toBeLessThan(cold.pictures / 4);
    expect(warm.canvases).toBeLessThan(cold.canvases / 2);
  });

  it('is finished by the ride when the rider starts at once', () => {
    const cold = firstFrame(0),
      some = firstFrame(8);
    expect(some.pictures).toBeLessThanOrEqual(cold.pictures);
    expect(some.pictures).toBeGreaterThan(firstFrame(200).pictures);
  });

  it('is the shot every ride opens on, whatever its length and seed', () => {
    const view = playBand(layout(W, H, insets), W, H, insets);
    const shot = (s: State) => createDirector().frame(s, s.t, { dt: 0, motion: 1, view });
    const want = shot(OPENING);
    for (const minutes of [20, 32, 45])
      for (const seed of [1, 2, 3, 4]) {
        const s = ride(minutes, seed).sim.snapshot() as State;
        expect(s.stage).toMatchObject(OPENING.stage);
        expect(shot(s).camera).toEqual(want.camera);
      }
  });
});

describe('Ahead', () => {
  const log: string[] = [];
  function* work(name: string) {
    try {
      for (let i = 0; i < 3; i++) {
        log.push(name + i);
        yield;
      }
    } finally {
      log.push(name + ' let go');
    }
  }
  it('does a piece a frame, starts over for another screen size, and lets go when the ride starts', () => {
    const a = new Ahead();
    const frame = (key: string) => (a.step(key, () => work(key)), log.splice(0));
    expect(frame('x')).toEqual(['x0']);
    expect(frame('x')).toEqual(['x1']);
    expect(frame('y')).toEqual(['x let go', 'y0']);
    a.stop();
    expect(log.splice(0)).toEqual(['y let go']);
    expect(frame('y')).toEqual([]);
    for (let i = 0; i < 3; i++) frame('z');
    expect(frame('z')).toEqual(['z let go']);
    expect(frame('z')).toEqual([]);
  });
});
