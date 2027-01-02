// The HUD: the view model (render/v8View.ts), its rectangles and taps (render/layout.ts) and what it prints.
import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { V8View } from '../sim/v8';
import { ELITE_NAMES } from '../sim/course';
import { OPPOSITE } from '../sim/souls';
import type { Soul } from '../sim/types';
import { hudRects, layout, tapAction, MENU_CSS, MIN_TEXT_PX, REEL_ORDER, type Rect } from '../render/layout';
import { overlay } from '../render/leanHud';
import { heavyNotes, strainNotes } from '../render/audio';
import { COACH_MAX, COACH_TEXT, createCoach } from '../render/coach';
import { LONG, ride as v8Ride, type Ride } from './v8Ride';
import { badgeRects } from '../render/layout';
import { gainedOf } from '../render/buildHud';
import { askParts, createHeavyWatch, createStrainWatch, fightOf, gateOf, nextSuits, pedalOf, powerOf, sealWord, sealsOf, soulWord, strainTagOf, wattsOf, zoneOf } from '../render/v8View';
import { recorder } from './recorder';

const INSETS = { top: 0, left: 0, right: 0, bottom: 92 };
const NO_BAR = { top: 0, right: 0, bottom: 0, left: 0 };
const SIZES = [
  [1180, 820],
  [1366, 1024],
  [1024, 768],
  [820, 1180],
] as const;

type Snap = State;
/** A 32-minute ride, looked at every `every` seconds. */
const ride = ({ every = 3, ...o }: Ride, each: (s: Snap) => void) => v8Ride({ minutes: 32, every: Math.round(every * 30), ...o }, (s) => each(s));
const seen: Snap[] = [];
ride({ autopilot: 'boost' }, (s) => seen.push(structuredClone(s)));
ride({ autopilot: 'boost-slip', every: 7 }, (s) => seen.push(structuredClone(s)));
ride({ autopilot: 'demand', every: 7 }, (s) => seen.push(structuredClone(s)));

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

const area = (r: Rect) => r.w * r.h;
describe('RIPCORD HUD layout', () => {
  for (const [w, h] of SIZES)
    for (const insets of [NO_BAR, INSETS])
      it(w + '×' + h + ' over ' + insets.bottom + ' px: small parts, apart, on the screen, and the world keeps the rest', () => {
        const l = layout(w, h, insets),
          parts = hudRects(l);
        const menu = { x: l.W - MENU_CSS / l.scale, y: 0, w: MENU_CSS / l.scale, h: 58 / l.scale };
        for (const [name, x] of Object.entries(parts)) {
          expect(Math.min(x.w, x.h), name).toBeGreaterThan(4);
          expect([x.x >= 0, x.y >= 0, x.x + x.w <= l.W + 1e-6, x.y + x.h <= l.H + 1e-6], name).toEqual([true, true, true, true]);
          if (name !== 'strip') expect(overlaps(x, menu), name + ' under the Menu button').toBe(false);
          for (const [other, y] of Object.entries({ ...parts, words: l.status, caption: l.hand, rite: l.castLabel, ...(name === 'gate' || name === 'gateBar' ? {} : { boss: l.boss, fight: l.bossStatus }) })) if (other !== name) expect(overlaps(x, y), name + ' × ' + other).toBe(false);
        }
        // The screen belongs to the world: with ten upgrades held the parts cover under a sixth of it (a little more upright).
        const cover = [...Object.entries(parts).flatMap(([name, r]) => (name === 'build' ? [] : [r])), ...badgeRects(l, 10).at].reduce((n, r) => n + area(r), 0) / (l.W * l.H);
        expect(cover).toBeLessThan(l.portrait ? 0.185 : 1 / 6);
        // The road stays over the reels, and the reels keep their order and their size.
        for (const r of [l.cabinet, l.store, l.cast, l.reroll]) expect(r.y).toBeGreaterThanOrEqual(l.foot.y);
        REEL_ORDER.forEach((socket, k) => expect(l.reels[socket]).toBe(l.windows[k]));
        for (const r of l.windows) expect(Math.min(r.w, r.h) * l.scale).toBeGreaterThanOrEqual(l.portrait || h > 700 ? 70 : 44);
        for (const r of [...l.slots, l.store, l.cast]) expect(Math.min(r.w, r.h) * l.scale).toBeGreaterThanOrEqual(h > 700 ? 44 : 38);
      });
  it('taps: a reel from just over it to the screen edge, the L plate for the load, the medallion for the Rite', () => {
    const l = layout(1180, 820, NO_BAR);
    const mid = (x: Rect) => [x.x + x.w / 2, x.y + x.h / 2] as const;
    expect(tapAction(l, ...mid(l.store), 0)).toBe('slack');
    expect(tapAction(l, ...mid(l.cast), 0)).toBe('cast');
    expect(tapAction(l, ...mid(l.reels[0]), 0)).toBe('y');
    expect(tapAction(l, l.reels[0].x + 9, l.H - 1, 0)).toBe('y');
    expect(tapAction(l, l.W / 2, l.H / 2, 0)).toBeNull();
  });
});

describe('RIPCORD HUD reads', () => {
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
        // The hot souls that are live are the load on the trainer: they sum to its notches.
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
        expect(wattsOf(v, { minW: 1, maxW: 2 }, false)).toBe(String(x.targetW));
      }
      // The plate is up exactly when a squeeze does something.
      expect(!!pedal).toBe(x.slack || x.loaded > 0);
      expect(v.edgeFull).toBeGreaterThanOrEqual(v.edge - 1e-6);
    }
    for (const k of ['none', 'ramp', 'on', 'slack']) expect([...states], k).toContain(k);
  });
  it('one place each: the gate on the road, the plates in a room, the zone and what to avoid in both', () => {
    const gates = new Set<string>(),
      says = new Set<string>();
    let next = 0;
    for (const s of seen) {
      const v = s.v8,
        gate = gateOf(v, s.stakes?.blind?.state ?? 'open'),
        fight = fightOf(v, s.ready),
        zone = zoneOf(v, s.stage.len - s.sec);
      expect(!!(gate && fight)).toBe(false);
      if (gate) {
        // Up to the gate: seconds against its pace. Past it: metres to the next vault, a pip for each one open.
        const g = v.gate!;
        expect(gate.label).toBe(!gate.pips ? 'Gate' : g.vaults < 2 ? 'Vault' : 'Vaults');
        expect(gate.pips).toBe(g.metres >= g.toll ? 1 + g.vaults : 0);
        expect(gate.text).toMatch(!gate.pips ? /^(Shut|Even|[+−]\d{1,2} sec)$/ : g.vaults < 2 ? /^\d{1,3} m$/ : /^Open$/);
        expect(gate.k >= 0 && gate.k <= 1).toBe(true);
        if (/sec|Even/.test(gate.text)) expect(gate.good).toBe(Math.round(v.gate!.gapS) >= 0);
        gates.add(gate.pips ? 'open' : gate.good ? 'ahead' : 'behind');
      }
      if (fight) {
        says.add(fight.say);
        expect(ELITE_NAMES[fight.boss]).toBeTruthy();
        // His plates are his health: a broken one is empty, only the live one moves.
        fight.plates.forEach((p, i) => expect(p.k === 0 || p.state === 'broken' || i === fight.live).toBe(true));
      }
      expect(!!zone).toBe(!!v.demand);
      if (!zone) continue;
      expect([zone.suit, zone.avoid]).toEqual([v.demand, OPPOSITE[v.demand!]]);
      expect(zone.word).toBe(v.demand + (fight ? ' plate' : ' zone'));
      if (zone.next) {
        next++;
        expect(zone.next.inS).toBeLessThanOrEqual(12);
        expect(zone.next.suit).not.toBe(zone.suit);
      }
    }
    expect([...gates].sort()).toEqual(['ahead', 'behind', 'open']);
    for (const k of ['Drive it to the wall', 'Plate broken', 'Next plate']) expect([...says], k).toContain(k);
    expect(next).toBeGreaterThan(5);
  });
  it('a soul reads the same before he rolls it as on the reel', () => {
    const words = new Set<string>();
    for (const s of seen) {
      if (s.hand.name === 'Rainbow') continue;
      sealsOf(s.v8, s.hand.name).forEach((seal, i) => {
        const rune = s.slots[i];
        if (!seal || !(rune in OPPOSITE)) return;
        words.add(sealWord(seal));
        expect(soulWord(s.v8, rune as Soul, s.v8.sockets[i].pips)).toBe(sealWord(seal));
      });
    }
    expect([...words].sort()).toEqual(['Boost', 'Heavy', 'Weak']);
  });
  it('names an upgrade as it is taken, and keeps a badge of every one', () => {
    let named = 0;
    const l = layout(1180, 820, NO_BAR);
    for (const s of seen) if (gainedOf(s)) named++;
    expect(named).toBeGreaterThan(3);
    const all = seen.reduce((a, s) => (s.build.cards.length > a.build.cards.length ? s : a));
    expect(all.build.cards.length).toBeGreaterThan(5);
    for (const [w, h] of SIZES)
      for (const n of [1, 5, 6, 9, 30]) {
        const m = layout(w, h, NO_BAR),
          { at, more } = badgeRects(m, n);
        expect(at.length - (more ? 1 : 0) + more).toBe(n);
        for (const r of at) expect([r.x >= m.build.x - 1e-6, r.x + r.w <= m.build.x + m.build.w + 1e-6, r.y + r.h <= m.H]).toEqual([true, true, true]);
      }
    // The sheet lists each by name with what it does.
    const { g, texts } = recorder(l.scale);
    overlay(g, { ...all, offer: null, sheet: true }, l, 200, 1, null);
    const words = texts.map((t) => t.text);
    for (const c of all.build.cards) {
      expect(words).toContain(c.name.toUpperCase());
      // (a long sentence wraps)
      expect(words.join(' ')).toContain(c.short);
    }
    for (const t of texts) expect(t.px, t.text).toBeGreaterThanOrEqual(MIN_TEXT_PX);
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
    // The word says what to do about it, and nothing when there is nothing to do.
    const word = (fix: string) => [askParts(v, cue(fix), 151, false).watts.word, askParts(v, cue(fix), 151, false).rpm.word];
    expect(['', 'Push', 'Ease off', 'Spin up', 'Slow spin', 'Pedal'].map(word)).toEqual([['', ''], ['Push', ''], ['Relax', ''], ['', 'Faster'], ['', 'Slower'], ['', 'Pedal']]);
    expect(at('Push')).toEqual([false, '151', 1, '82', 0, '78–90']);
    expect(at('Ease off')).toEqual([false, '151', -1, '82', 0, '78–90']);
    expect(at('Spin up')).toEqual([false, '151', 0, '82', 1, '78–90']);
    expect(at('Slow spin')).toEqual([false, '151', 0, '82', -1, '78–90']);
    // Letting the load go: the plan is met, the watts are still asked for.
    const letGo = { ...v, strain: { ...v.strain, slack: false, target: 0.2, applied: 0.2, slip: 0.6 } } as V8View;
    expect(askParts(letGo, cue(''), 120, false)).toMatchObject({ on: false, watts: { move: 1 }, rpm: { move: 0 } });
    expect(askParts(v, cue(''), 90, true).watts.target).toBe('≤150');
    // While a new ask is still building up, the arrow stays and nobody is told he is late; easing off is asked for at once.
    const rising = (fix: string) => askParts(v, { ...cue(fix), settling: true }, 151, false);
    expect(rising('Push').watts).toMatchObject({ move: 1, word: '', calm: true });
    expect(rising('Spin up').rpm).toMatchObject({ move: 1, word: '', calm: true });
    expect(rising('Ease off').watts).toMatchObject({ move: -1, word: 'Relax', calm: false });
    expect(rising('Pedal').rpm).toMatchObject({ move: 1, word: 'Pedal', calm: false });
  });
  it('shows what the hand is worth, and what its load would make of it', () => {
    const lines = seen.map((s) => powerOf(s.v8));
    expect(lines.every((x) => /^\d+$/.test(x.text))).toBe(true);
    expect(lines.some((x) => x.full && Number(x.full) > Number(x.text))).toBe(true);
  });
  it('prints every state at 18 CSS px or more, inside the screen, and lets go of what has nothing to say', () => {
    for (const [w, h] of SIZES) {
      const l = layout(w, h, NO_BAR);
      let n = 0;
      const step = Math.max(1, Math.floor(seen.length / 160));
      for (let i = 0; i < seen.length; i += step) {
        const { g, texts, fills } = recorder(l.scale);
        overlay(g, seen[i], l, 200, 1, null);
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
});

describe('RIPCORD L paddle', () => {
  it('does nothing with nothing to ease, and the hint says so', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 20 } });
    s.step(30 * 30);
    s.sim.receive?.('slack');
    s.step(2);
    expect((s.sim.snapshot() as Snap).v8.strain.slack).toBe(false); // no aspects: nothing to ease
    const hint = () => s.sim.hud!().controls!.find((c) => c.button === 'paddles')!;
    expect(hint().label).not.toMatch(/Ease|Arm/);
    s.finish();
    // The positive baseline: under a loaded hand the squeeze drops it on that tick, and the hint turns to Arm.
    const hot = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 32, autopilot: 'boost' } });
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

describe('RIPCORD beats', () => {
  /** One 20-minute ride per rider, every tick, heard by both watches. */
  const rides = new Map<string, ReturnType<typeof listen>>();
  function listen(autopilot?: string) {
    const strainWatch = createStrainWatch(),
      heavyWatch = createHeavyWatch();
    const strain: NonNullable<ReturnType<typeof strainWatch>>[] = [],
      heavy: NonNullable<ReturnType<typeof heavyWatch>>[] = [];
    let felled = 0;
    ride({ ...(autopilot ? { autopilot } : {}), every: 1 / 30, minutes: 20 }, (s) => {
      const b = strainWatch(s.v8, s.t);
      if (b) strain.push(b);
      const h = heavyWatch(s.v8, s.t);
      if (!h) return;
      heavy.push(h);
      felled = Math.max(felled, s.v8.felled?.id ?? 0);
    });
    return { strain, heavy, felled };
  }
  const heard = (autopilot?: string) => {
    let r = rides.get(autopilot ?? '');
    if (!r) rides.set(autopilot ?? '', (r = listen(autopilot)));
    return r;
  };

  it('ratchets up a notch at a time, then hisses or clunks, and every beat has a voice', () => {
    const beats = [...heard('boost').strain, ...heard('boost-slip').strain];
    for (const b of beats) {
      const notes = strainNotes(b);
      expect(notes.length).toBeGreaterThan(0);
      for (const n of notes) expect(Number.isFinite(n.dur) && Number.isFinite(n.vol) && n.vol < 0.3).toBe(true);
    }
    const kinds = beats.map((b) => b.kind);
    for (const k of ['notch', 'ease', 'slip', 'arm']) expect(kinds, k).toContain(k);
    // Not a drone: a boosted 20 has tens of beats, not hundreds.
    expect(kinds.length).toBeLessThan(160);
  }, LONG);
  it('every heavy is heard: it plants, cuts ring on its shield, then it breaks or gets past', () => {
    const both = [heard('boost'), heard()];
    const kinds = both.flatMap((r) => r.heavy);
    for (const b of kinds) for (const q of heavyNotes(b)) expect(q.dur > 0 && q.vol > 0 && q.vol < 0.3).toBe(true);
    const count = (k: string) => kinds.filter((x) => x === k).length;
    for (const k of ['plant', 'hew', 'break', 'past']) expect(count(k), k).toBeGreaterThan(3);
    // (one that ends the tick it plants is one beat short, never two over)
    expect(Math.abs(count('plant') - count('break') - count('past'))).toBeLessThan(4);
    expect(Math.max(...both.map((r) => r.felled))).toBeGreaterThan(0);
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

describe('RIPCORD coach', () => {
  const loaded = seen.find((s) => s.v8.strain.target > 0 && s.v8.strain.applied < s.v8.strain.target)!;
  const base = { t: 1, reserves: 1, lastSlot: 2, shadow: 0 };
  it('teaches the load once, offers the way out first, and gives the slot back', () => {
    for (const text of Object.values(COACH_TEXT)) expect(text.length).toBeLessThanOrEqual(COACH_MAX);
    const c = createCoach();
    expect(c.next({ ...base, v8: loaded.v8 })?.topic).toBe('heat');
    // Dropping it: the way out outranks a busy banner.
    const slipping = { ...loaded.v8, strain: { ...loaded.v8.strain, slip: 0.5 } };
    expect(c.next({ ...base, busy: true, v8: slipping })?.topic).toBe('ease');
    // Stands 12 s at most.
    expect(c.next({ ...base, t: 20, v8: slipping })?.topic).not.toBe('ease');
  });
});
