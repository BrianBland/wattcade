import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BikeState, Button, GameRenderer, InputState } from '../../contracts';
import { StillFrames } from './stillFrames';

const STEP = 1000 / 30;
/** A ride at `hz` refreshes a second: every refresh runs the steps that are due, then asks the gate. */
function ride(hz: number, still: GameRenderer['still']) {
  const gate = new StillFrames(), renderer = { still } as GameRenderer;
  const bike = { t: 0, connected: { trainer: true, hr: true, controller: false, fake: false } } as unknown as BikeState;
  const input = { held: new Set<Button>(), paddleL: 0, paddleR: 0 } as unknown as InputState;
  const s = { gate, bike, input, renderer, now: 5000, paused: false, play: true, acc: 0, stepped: 0, repeats: 0, drawn: [] as number[],
    refresh(ms = 1000 / hz) {
      s.now += ms;
      let fresh = false;
      if (!s.paused) for (s.acc += ms; s.acc >= STEP - 1e-6; s.acc -= STEP) { bike.t += 1 / 30; fresh = true; }
      const draw = gate.due(s.now, s.renderer, s.play ? (s.paused ? 'paused' : 'riding') : null, bike, input);
      if (fresh) { s.stepped++; if (!draw) throw new Error('a step was not drawn at its own refresh'); }
      if (draw) { s.drawn.push(s.now); if (!fresh) s.repeats++; }
      return draw;
    },
    /** Pictures drawn in the next `sec` seconds. */
    run(sec: number, ms = 1000 / hz) { const n = s.drawn.length; for (let i = 0; i < Math.round(sec * 1000 / ms); i++) s.refresh(ms); return s.drawn.length - n; },
    longestGap(from: number) { const d = s.drawn.slice(from); return Math.max(...d.slice(1).map((t, i) => t - d[i])); },
  };
  return s;
}
/** Paused long enough that it has slowed down. */
const resting = (hz: number, still: GameRenderer['still'] = 'paused') => { const s = ride(hz, still); s.run(1); s.paused = true; s.run(180 / hz + 1); return s; };

describe.each([60, 120, 50, 20])('at %i refreshes a second', (hz) => {
  it('draws a game that asks for nothing at every refresh, riding, paused and in its menus', () => {
    const s = ride(hz, undefined);
    expect(s.run(3)).toBe(3 * hz);
    s.paused = true; expect(s.run(10)).toBe(10 * hz);
    s.play = false; expect(s.run(3)).toBe(3 * hz);
  });
  it("draws a 'paused' game at every refresh of the ride", () => { expect(ride(hz, 'paused').run(5)).toBe(5 * hz); });
  it("draws a 'steps' game once per step, at the refresh the step ran", () => {
    const s = ride(hz, 'steps'); s.refresh(); s.stepped = s.repeats = 0;
    const drawn = s.run(5);
    expect(drawn).toBe(Math.min(hz, 30) * 5); // the last steps' pictures and nothing else
    expect(drawn).toBe(s.stepped); expect(s.repeats).toBe(0);
  });
  it('keeps drawing every refresh for 180 pictures after pausing, then 10 a second and never less', () => {
    const s = ride(hz, 'paused'); s.run(1); s.paused = true;
    for (let i = 0; i < 180; i++) expect(s.refresh()).toBe(true);
    const from = s.drawn.length;
    const n = s.run(20);
    expect(n).toBeGreaterThanOrEqual(199); expect(n).toBeLessThanOrEqual(201);
    expect(s.longestGap(from)).toBeLessThanOrEqual(101);
  });
});

describe('what draws at once', () => {
  const at60: Array<[string, (s: ReturnType<typeof ride>) => void]> = [
    ['resuming', (s) => { s.paused = false; }],
    ['leaving the ride for its ending', (s) => { s.play = false; }],
    ['another renderer (live update)', (s) => { s.renderer = { still: 'paused' } as GameRenderer; }],
    ['a renderer that says it moves again', (s) => { (s.renderer as { still?: string }).still = undefined; }],
    ['a device leaving', (s) => { s.bike.connected.hr = false; }],
    ['a device coming', (s) => { s.bike.connected.controller = true; }],
    ['a held button', (s) => { (s.input.held as Set<Button>).add('a'); }],
    ['a paddle', (s) => { s.input.paddleL = 0.2; }],
    ['wake()', (s) => { s.gate.wake(); }],
  ];
  it.each(at60)('%s', (_, change) => {
    const s = resting(60);
    s.refresh(); while (!s.refresh()) { /* up to a picture, so the next one is not due by itself */ }
    expect(s.refresh()).toBe(false); // resting
    change(s);
    for (let i = 0; i < 170; i++) expect(s.refresh()).toBe(true); // at once, and at full rate until things settle
  });
  it('stays awake as long as a button is held, and settles after it is let go', () => {
    const s = resting(60); (s.input.held as Set<Button>).add('b');
    expect(s.run(10)).toBe(600);
    (s.input.held as Set<Button>).clear(); s.run(3);
    expect(s.run(5)).toBeLessThanOrEqual(51);
  });
  it("a 'steps' ride repaints once when something outside the sim changes", () => {
    const s = ride(120, 'steps'); s.run(1);
    while (!s.refresh()) { /* up to a step */ }
    expect(s.refresh()).toBe(false);
    s.gate.wake(); expect(s.refresh()).toBe(true); expect(s.refresh()).toBe(false);
  });
  it('draws right after a refresh that came late, and early when refreshes are slow', () => {
    const s = resting(60); while (!s.refresh()) { /* up to a picture */ }
    expect(s.refresh(400)).toBe(true); // hidden page, or a hitch
    const slow = resting(60); slow.run(5, 70); const from = slow.drawn.length;
    slow.run(5, 70); expect(slow.longestGap(from)).toBeLessThan(71); // two of these would be 140 ms
  });
});

describe('attach', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(['pointerdown', 'click', 'keydown', 'resize', 'visibilitychange', 'webglcontextrestored', 'contextrestored'])('%s wakes it until detached', (type) => {
    const page = new EventTarget(), s = resting(60), detach = s.gate.attach(page);
    const rest = () => { while (!s.refresh()) { /* up to a picture */ } return s.refresh(); };
    expect(rest()).toBe(false);
    page.dispatchEvent(new Event(type)); expect(s.refresh()).toBe(true); expect(s.refresh()).toBe(true);
    s.run(4); detach(); expect(rest()).toBe(false);
    page.dispatchEvent(new Event(type)); expect(s.refresh()).toBe(false);
  });
  it('wakes when the device turns reduced motion on or off', () => {
    const media = new EventTarget(); vi.stubGlobal('matchMedia', () => media);
    const s = resting(60), detach = s.gate.attach(new EventTarget());
    while (!s.refresh()) { /* up to a picture */ }
    expect(s.refresh()).toBe(false);
    media.dispatchEvent(new Event('change')); expect(s.refresh()).toBe(true);
    detach();
  });
});
