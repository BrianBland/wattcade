// v8's lean HUD: the view model (render/v8View.ts), its rectangles and taps (layout.leanLayout) and what it prints.
import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { V8View } from '../sim/v8';
import { hudRects, layout, leanLayout, leanRects, tapAction, MENU_CSS, MIN_TEXT_PX, REEL_ORDER, type Rect } from '../render/layout';
import { overlay } from '../render/hud';
import { leanOverlay } from '../render/leanHud';
import { heavyNotes, strainNotes } from '../render/audio';
import { COACH_MAX, COACH_TEXT, createCoach } from '../render/coach';
import { askParts, createHeavyWatch, createStrainWatch, nextSuits, pedalOf, powerOf, raceOf, sealsOf, strainTagOf, v8Of, wattsOf } from '../render/v8View';

const LONG = 120_000;
const INSETS = { top: 0, left: 0, right: 0, bottom: 92 };
const NO_BAR = { top: 0, right: 0, bottom: 0, left: 0 };
const SIZES = [
  [1180, 820],
  [1366, 1024],
  [1024, 768],
  [820, 1180],
] as const;

type Snap = State & { v8: V8View };
/** Snapshots every `every` seconds of a v8 ride, and L squeezes at the given times. */
function ride(o: { autopilot?: string; every?: number; minutes?: number; seed?: number; taps?: [number, string][]; v8?: boolean }, each?: (s: Snap) => void) {
  const minutes = o.minutes ?? 32;
  const s = createGameSession({
    game,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script: 'follow-cue' },
    seed: o.seed ?? 3,
    simOpts: { minutes, v8: o.v8 ?? true, ...(o.autopilot ? { autopilot: o.autopilot } : {}), ...(o.taps ? { taps: o.taps } : {}) },
  });
  const every = Math.round((o.every ?? 3) * 30);
  for (let i = 0; i < minutes * 60 * 30 && !s.sim.isOver(); i += every) {
    s.step(every);
    each?.(s.sim.snapshot() as Snap);
  }
  s.finish();
}
const seen: Snap[] = [];
ride({ autopilot: 'boost' }, (s) => seen.push(structuredClone(s)));
ride({ autopilot: 'boost-slip', every: 7 }, (s) => seen.push(structuredClone(s)));
ride({ autopilot: 'demand', every: 7 }, (s) => seen.push(structuredClone(s)));

type Text = { text: string; px: number; x: number; y: number; w: number; align: string };
function recorder(base: number) {
  const texts: Text[] = [];
  const fills: Rect[] = [];
  let m = { a: base, d: base, e: 0, f: 0 };
  const stack: (typeof m)[] = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', globalAlpha: 1, textAlign: 'left' };
  const size = () => Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 0);
  const api: Record<string, unknown> = {
    save: () => stack.push({ ...m }),
    restore: () => (m = stack.pop() ?? m),
    translate: (x: number, y: number) => (m = { ...m, e: m.e + m.a * x, f: m.f + m.d * y }),
    scale: (x: number, y: number) => (m = { ...m, a: m.a * x, d: m.d * y }),
    fillText: (text: string, x: number, y: number, max = Infinity) =>
      texts.push({ text, px: size() * Math.min(m.a, m.d), x: m.e + m.a * x, y: m.f + m.d * y, w: m.a * Math.min(max, text.length * size() * 0.6), align: String(state.textAlign) }),
    fillRect: (x: number, y: number, w: number, h: number) => fills.push({ x: m.e + m.a * x, y: m.f + m.d * y, w: m.a * w, h: m.d * h }),
    measureText: (text: string) => ({ width: text.length * size() * 0.6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const g = new Proxy(state, {
    get: (t, k: string) => (k in api ? api[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  return { g, texts, fills };
}
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

const area = (r: Rect) => r.w * r.h;
describe('RIPCORD v8 HUD layout', () => {
  for (const [w, h] of SIZES)
    for (const insets of [NO_BAR, INSETS])
      it(w + '×' + h + ' over ' + insets.bottom + ' px: small parts, apart, on the screen, and the world keeps the rest', () => {
        const l = leanLayout(w, h, insets),
          parts = leanRects(l);
        const menu = { x: l.W - MENU_CSS / l.scale, y: 0, w: MENU_CSS / l.scale, h: 58 / l.scale };
        for (const [name, x] of Object.entries(parts)) {
          expect(Math.min(x.w, x.h), name).toBeGreaterThan(4);
          expect([x.x >= 0, x.y >= 0, x.x + x.w <= l.W + 1e-6, x.y + x.h <= l.H + 1e-6], name).toEqual([true, true, true, true]);
          if (name !== 'strip') expect(overlaps(x, menu), name + ' under the Menu button').toBe(false);
          for (const [other, y] of Object.entries({ ...parts, words: l.status, caption: l.hand, rite: l.castLabel })) if (other !== name) expect(overlaps(x, y), name + ' × ' + other).toBe(false);
        }
        // The point of it: the bands took a quarter of the height edge to edge; these parts cover under a ninth.
        const cover = Object.values(parts).reduce((n, r) => n + area(r), 0) / (l.W * l.H);
        expect(cover).toBeLessThan(0.115);
        const bands = hudRects(layout(w, h, insets)).reduce((n, r) => n + area(r), 0) / (l.W * l.H);
        expect(cover).toBeLessThan(0.5 * bands);
        expect(l.world).toMatchObject({ top: 0, bottom: l.H });
        // The road stays over the reels, and the reels keep their order and their size.
        for (const r of [l.cabinet, l.store, l.cast, l.reroll]) expect(r.y).toBeGreaterThanOrEqual(l.foot.y);
        REEL_ORDER.forEach((socket, k) => expect(l.reels[socket]).toBe(l.windows[k]));
        for (const r of l.windows) expect(Math.min(r.w, r.h) * l.scale).toBeGreaterThanOrEqual(l.portrait || h > 700 ? 70 : 44);
        for (const r of [...l.slots, l.store, l.cast]) expect(Math.min(r.w, r.h) * l.scale).toBeGreaterThanOrEqual(h > 700 ? 44 : 38);
      });
  it('taps: a reel from just over it to the screen edge, the L plate for the load, the medallion for the Rite', () => {
    const l = leanLayout(1180, 820, NO_BAR);
    const mid = (x: Rect) => [x.x + x.w / 2, x.y + x.h / 2] as const;
    expect(tapAction(l, ...mid(l.store), 0, true, true)).toBe('slack');
    expect(tapAction(l, ...mid(l.cast), 0, false, true)).toBe('cast');
    expect(tapAction(l, ...mid(l.reels[0]), 0, false, true)).toBe('y');
    expect(tapAction(l, l.reels[0].x + 9, l.H - 1, 0, false, true)).toBe('y');
    expect(tapAction(l, l.W / 2, l.H / 2, 0, false, true)).toBeNull();
    // The bands' taps are as they were.
    const old = layout(1180, 820, INSETS);
    expect(tapAction(old, ...mid(old.store), 0, true)).toBe('store');
    expect(tapAction(old, ...mid(old.store), 0, false)).toBeNull();
  });
});

describe('RIPCORD v8 HUD reads', () => {
  it('seals say what each socket is: aligned, hot by its notches, cold by its power', () => {
    const kinds = new Set<string>();
    for (const s of seen) {
      const v = s.v8;
      sealsOf(v, s.hand.name).forEach((seal, i) => {
        const k = v.sockets[i];
        if (!v.demand) return expect(seal).toBeNull();
        kinds.add(seal!.kind + (seal!.kind === 'hot' ? seal!.n : seal!.kind === 'cold' ? '/' + seal!.quarters : ''));
        expect(seal!.pips).toBe(k.pips);
        if (s.hand.name === 'Rainbow') return expect(seal!.kind).toBe('even');
        expect(seal!.kind === 'aligned').toBe(k.affinity === 'aligned');
        if (seal!.kind === 'hot') expect(seal!.n).toBe(k.affinity === 'opposed' ? 2 : 1);
        // The chevrons that burn are the load on the trainer: they sum to its notches.
        expect(seal!.live).toBe(k.hot);
      });
      if (s.hand.name !== 'Rainbow') expect(sealsOf(v, s.hand.name).reduce((n, x) => n + (x?.live ? x.n : 0), 0)).toBe(v.strain.notches);
    }
    for (const k of ['aligned', 'hot1', 'hot2', 'cold/1', 'cold/2']) expect([...kinds], k).toContain(k);
  });
  it('the strain tag, the L plate and the watts tell one story', () => {
    const states = new Set<string>();
    for (const s of seen) {
      const v = s.v8,
        x = v.strain,
        tag = strainTagOf(v),
        pedal = pedalOf(v);
      states.add(tag?.state ?? 'none');
      if (!tag) expect(x.applied).toBe(0);
      else if (tag.state === 'slack') expect([x.slack, x.applied, pedal?.word]).toEqual([true, 0, 'Arm']);
      else {
        expect(pedal).toMatchObject({ word: 'Ease', lit: true });
        expect(tag.text).toBe('+' + Math.round(x.target * 100) + '%');
        expect(tag.fill).toBeGreaterThanOrEqual(0);
        expect(tag.fill).toBeLessThanOrEqual(1);
        expect(wattsOf(v, { minW: 1, maxW: 2 }, false)).toBe(x.targetW + ' W');
      }
      // The plate is up exactly when a squeeze does something.
      expect(!!pedal).toBe(x.slack || x.loaded > 0);
      expect(v.edgeFull).toBeGreaterThanOrEqual(v.edge - 1e-6);
    }
    for (const k of ['none', 'ramp', 'on', 'slack']) expect([...states], k).toContain(k);
  });
  it('the race reads the gap in whole seconds on the road and the margin to the wall in a room', () => {
    const texts = new Set<string>();
    let rooms = 0,
      roads = 0;
    for (const s of seen) {
      const race = raceOf(s.v8, s.stakes?.blind?.state ?? 'open', s.ready);
      if (!race) continue;
      expect(race.text).toMatch(/^(|0|[+−]?\d{1,2}|Open|Shut)$/);
      if (race.arena) rooms++;
      else roads++;
      if (!race.arena && race.unit) {
        texts.add(race.good ? 'ahead' : 'behind');
        expect(race.good).toBe(Math.round(s.v8.gate!.gapS) >= 0);
      }
      for (const k of [race.k, race.par]) expect(k >= 0 && k <= 1).toBe(true);
    }
    expect(rooms).toBeGreaterThan(20);
    expect(roads).toBeGreaterThan(200);
    expect([...texts].sort()).toEqual(['ahead', 'behind']);
  });
  it('previews the suits the Demand turns to next, and they come true', () => {
    const v = seen.map((s) => ({ d: s.stage.district, v: s.v8, arena: !!s.v8.arena })).filter((x) => !x.arena);
    let checked = 0;
    for (let i = 1; i < v.length; i++) {
      const a = v[i - 1],
        b = v[i];
      if (a.d !== b.d || b.v.seqI !== a.v.seqI + 1 || b.v.seqI >= b.v.sequence.length) continue;
      expect(nextSuits(a.v).suits[0]).toBe(b.v.demand);
      checked++;
    }
    expect(checked).toBeGreaterThan(8);
  });
  it('the ask: live numbers, and one arrow on the one the sim says to move', () => {
    const v = seen.find((s) => s.v8.strain.targetW > 0 && !s.v8.strain.slip)!.v8;
    const cue = (fix: string, on = !fix) => ({ on, fix, rpm: 81.6, low: 78, high: 90 as number | null, minW: 126, maxW: 150 });
    const at = (fix: string) => {
      const a = askParts(v, cue(fix), 151.4, false);
      return [a.on, a.watts.live, a.watts.move, a.rpm.live, a.rpm.move, a.rpm.target];
    };
    expect(at('')).toEqual([true, '151', 0, '82', 0, '78–90']);
    expect(at('Push')).toEqual([false, '151', 1, '82', 0, '78–90']);
    expect(at('Ease off')).toEqual([false, '151', -1, '82', 0, '78–90']);
    expect(at('Spin up')).toEqual([false, '151', 0, '82', 1, '78–90']);
    expect(at('Slow spin')).toEqual([false, '151', 0, '82', -1, '78–90']);
    // Letting the load go: the plan is met, the watts are still asked for.
    const letGo = { ...v, strain: { ...v.strain, slack: false, target: 0.2, applied: 0.2, slip: 0.6 } } as V8View;
    expect(askParts(letGo, cue(''), 120, false)).toMatchObject({ on: false, watts: { move: 1 }, rpm: { move: 0 } });
    expect(askParts(v, cue(''), 90, true).watts.target).toBe('≤150 W');
  });
  it('shows what the hand is worth, and what its load would make of it', () => {
    const lines = seen.map((s) => powerOf(s.v8));
    expect(lines.every((x) => /^×\d\.\d$/.test(x.text))).toBe(true);
    expect(lines.some((x) => x.full && parseFloat(x.full.slice(1)) > parseFloat(x.text.slice(1)))).toBe(true);
  });
  it('prints every state at 18 CSS px or more, inside the screen, and lets go of what has nothing to say', () => {
    for (const [w, h] of SIZES) {
      const l = leanLayout(w, h, NO_BAR);
      let n = 0;
      const step = Math.max(1, Math.floor(seen.length / 160));
      for (let i = 0; i < seen.length; i += step) {
        const { g, texts, fills } = recorder(l.scale);
        leanOverlay(g, seen[i], l, 200, 1, null);
        const words = texts.map((t) => t.text);
        // Always: his own watts. Only while there is a load to drop or arm: L.
        expect(words).toContain('200');
        expect(words.includes('EASE') || words.includes('ARM')).toBe(!!pedalOf(seen[i].v8)?.lit);
        for (const t of texts) {
          n++;
          expect(t.text).not.toMatch(/NaN|undefined|Infinity|−0/);
          expect(t.px, t.text).toBeGreaterThanOrEqual(MIN_TEXT_PX);
          const x0 = t.align === 'center' ? t.x - t.w / 2 : t.align === 'right' ? t.x - t.w : t.x;
          expect(x0, t.text).toBeGreaterThanOrEqual(-1);
          expect(x0 + t.w, t.text).toBeLessThanOrEqual(w + 1);
          expect(t.y, t.text).toBeLessThanOrEqual(h);
        }
        // Nothing fills a band of the world.
        for (const f of fills) expect(f.w > 0.5 * w && f.h > 12, 'a fill over the world').toBe(false);
      }
      expect(n).toBeGreaterThan(2000);
    }
  }, LONG);
  it('flag off, the HUD never reads v8', () => {
    let n = 0;
    ride({ v8: false, minutes: 20, every: 60 }, (s) => {
      expect(v8Of(s)).toBeNull();
      const l = layout(1180, 820, INSETS);
      const { g, texts } = recorder(l.scale);
      overlay(g, s, l, 200, 1, null);
      expect(texts.some((t) => /POWER ×|^EASE$|^ARM$|TO THE GATE/.test(t.text))).toBe(false);
      n++;
    });
    expect(n).toBeGreaterThan(15);
  }, LONG);
});

describe('RIPCORD v8 L paddle', () => {
  it('does nothing with nothing to ease, and the hint says so', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 20, v8: true } });
    s.step(30 * 30);
    s.sim.receive?.('slack');
    s.step(2);
    expect((s.sim.snapshot() as Snap).v8.strain.slack).toBe(false); // no aspects: nothing to ease
    const hint = () => s.sim.hud!().controls!.find((c) => c.button === 'paddles')!;
    expect(hint().label).not.toMatch(/Ease|Arm/);
    s.finish();
    // The positive baseline: under a loaded hand the squeeze drops it on that tick, and the hint turns to Arm.
    const hot = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 32, v8: true, autopilot: 'boost' } });
    const load = () => (hot.sim.snapshot() as Snap).v8.strain;
    for (let i = 0; i < 32 * 60 * 30 && load().applied < 0.05; i++) hot.step(1);
    const label = () => hot.sim.hud!().controls!.find((c) => c.button === 'paddles')!.label;
    expect(load().applied).toBeGreaterThanOrEqual(0.05);
    expect(label()).toMatch(/L • Ease/);
    hot.sim.receive?.('slack');
    hot.step(1);
    expect(load()).toMatchObject({ slack: true, applied: 0 });
    expect(label()).toMatch(/L • Arm/);
    hot.finish();
  }, LONG);
});

describe('RIPCORD v8 beats', () => {
  it('ratchets up a notch at a time, then hisses or clunks, and every beat has a voice', () => {
    const kinds: string[] = [];
    for (const autopilot of ['boost', 'boost-slip']) {
      const watch = createStrainWatch();
      ride({ autopilot, every: 1 / 30, minutes: 20 }, (s) => {
        const b = watch(s.v8, s.t);
        if (!b) return;
        kinds.push(b.kind);
        const notes = strainNotes(b);
        expect(notes.length).toBeGreaterThan(0);
        for (const n of notes) expect(Number.isFinite(n.dur) && Number.isFinite(n.vol) && n.vol < 0.3).toBe(true);
      });
    }
    for (const k of ['notch', 'ease', 'slip', 'arm']) expect(kinds, k).toContain(k);
    // Not a drone: a boosted 20 has tens of beats, not hundreds.
    expect(kinds.length).toBeLessThan(160);
  }, LONG);
  it('every heavy is heard: it plants, cuts ring on its shield, then it breaks or gets past', () => {
    const kinds: string[] = [];
    let n = 0;
    for (const autopilot of ['boost', undefined]) {
      const watch = createHeavyWatch();
      ride({ ...(autopilot ? { autopilot } : {}), every: 1 / 30, minutes: 20 }, (s) => {
        const b = watch(s.v8, s.t);
        if (!b) return;
        kinds.push(b);
        for (const q of heavyNotes(b)) expect(q.dur > 0 && q.vol > 0 && q.vol < 0.3).toBe(true);
        n = Math.max(n, s.v8.felled?.id ?? 0);
      });
    }
    const count = (k: string) => kinds.filter((x) => x === k).length;
    for (const k of ['plant', 'hew', 'break', 'past']) expect(count(k), k).toBeGreaterThan(3);
    // (one that ends the tick it plants is one beat short, never two over)
    expect(Math.abs(count('plant') - count('break') - count('past'))).toBeLessThan(4);
    expect(n).toBeGreaterThan(0);
  }, LONG);
  it('a jump in time or a new ride only marks history', () => {
    const w = createStrainWatch();
    const at = (applied: number) => ({ strain: { applied, target: 0.2, notches: 4, slack: false, slip: 0 } }) as unknown as V8View;
    expect(w(at(0), 1)).toBeNull();
    expect(w(at(0.2), 60)).toBeNull();
    expect(w(at(0), 60.03)).toEqual({ kind: 'ease' });
    expect(w(at(0.2), 3)).toBeNull();
  });
});

describe('RIPCORD v8 coach', () => {
  const loaded = seen.find((s) => s.v8.strain.target > 0 && s.v8.strain.applied < s.v8.strain.target)!;
  const base = { t: 1, reserves: 1, lastSlot: 2, changedAt: -10, shadow: 0 };
  it('teaches the load once, offers the way out first, and gives the slot back', () => {
    for (const text of Object.values(COACH_TEXT)) expect(text.length).toBeLessThanOrEqual(COACH_MAX);
    const c = createCoach();
    expect(c.next({ ...base, v8: loaded.v8 })?.topic).toBe('heat');
    // Dropping it: the way out outranks a busy banner.
    const slipping = { ...loaded.v8, strain: { ...loaded.v8.strain, slip: 0.5 } };
    expect(c.next({ ...base, busy: true, v8: slipping })?.topic).toBe('ease');
    // Stands 12 s at most.
    expect(c.next({ ...base, t: 20, v8: slipping })?.topic).not.toBe('ease');
    // Captures bank themselves: never "place the soul".
    expect(createCoach().next({ ...base, capture: 'Volt', v8: { ...loaded.v8, strain: { ...loaded.v8.strain, target: 0, loaded: 0 } } })?.topic).not.toBe('place');
  });
});
