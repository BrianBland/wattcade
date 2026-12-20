import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { BuildView, Card, Objective, Offer, SnapshotV3Extra } from '../sim/types';
import { cathedralCourse } from '../sim/course';
import { hudCoverage, hudRects, layout, tapAction, COVER, MIN_TEXT_PX, REEL_ORDER, type Layout, type Rect } from '../render/layout';
import { overlay, timelineBlocks, timelineOf, offerOf, objectiveOf, bannerOf, stakesOf, wardText, type HudState, type StakesView } from '../render/hud';
import { createCoach, COACH_MAX, COACH_TEXT } from '../render/coach';
import { iconDrawer } from '../render/icons';

const INSETS = { top: 0, left: 0, right: 0, bottom: 92 };
const SIZES = [
  [1180, 820],
  [820, 1180],
] as const;

/* A recording 2D context: tracks translate/scale and records every fillText with its CSS-px size and position. */
type Text = { text: string; px: number; x: number; y: number };
function recorder(base: number) {
  const texts: Text[] = [];
  /** Every fillRect in CSS px (to catch a full-screen veil). */
  const fills: Rect[] = [];
  let m = { a: base, d: base, e: 0, f: 0 };
  const stack: (typeof m)[] = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', globalAlpha: 1 };
  const api: Record<string, unknown> = {
    save: () => stack.push({ ...m }),
    restore: () => (m = stack.pop() ?? m),
    translate: (x: number, y: number) => {
      m = { ...m, e: m.e + m.a * x, f: m.f + m.d * y };
    },
    scale: (x: number, y: number) => {
      m = { ...m, a: m.a * x, d: m.d * y };
    },
    fillText: (text: string, x: number, y: number) => {
      const size = Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 0);
      texts.push({ text, px: size * Math.min(m.a, m.d), x: m.e + m.a * x, y: m.f + m.d * y });
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      if (Number(state.globalAlpha) > 0) fills.push({ x: m.e + m.a * x, y: m.f + m.d * y, w: m.a * w, h: m.d * h });
    },
    measureText: (text: string) => ({
      width: text.length * Number(/([\d.]+)px/.exec(String(state.font))?.[1] ?? 10) * 0.6,
    }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const g = new Proxy(state, {
    get: (t, k: string) => (k in api ? api[k] : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => ((t[k] = v), true),
  }) as unknown as CanvasRenderingContext2D;
  return { g, texts, fills };
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function disjoint(named: Record<string, Rect>) {
  const out: string[] = [];
  const list = Object.entries(named);
  for (const [i, [an, a]] of list.entries())
    for (const [bn, b] of list.slice(i + 1)) if (overlaps(a, b)) out.push(an + ' × ' + bn);
  return out;
}
const play = (l: Layout) => ({
  status: l.status,
  ask: l.ask,
  objective: l.objective,
  timeline: l.timeline,
  reroll: l.reroll,
  store: l.store,
  Y: l.slots[0],
  Z: l.slots[1],
  A: l.slots[2],
  B: l.slots[3],
  hand: l.hand,
  relics: l.relics,
  cast: l.cast,
  castLabel: l.castLabel,
});

// Real snapshots from a seeded ride with the hand autopilot, at the capture seconds.
function snapshots() {
  const s = createGameSession({
    game,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script: 'follow-cue' },
    seed: 7,
    simOpts: { autopilot: 'triples', minutes: 12 },
  });
  const out: State[] = [];
  let at = 0;
  for (const sec of [10, 60, 153, 188, 240, 293, 302, 490, 560, 610, 657]) {
    s.step(Math.round((sec - at) * 30));
    at = sec;
    out.push(structuredClone(s.sim.snapshot() as State));
  }
  s.finish();
  // Without the autopilot the 188 s draft stays open.
  const plain = createGameSession({
    game,
    profile: testProfile(),
    input: new InputHub(),
    fake: { script: 'follow-cue' },
    seed: 7,
    simOpts: { minutes: 12 },
  });
  plain.step(188 * 30);
  out.push(structuredClone(plain.sim.snapshot() as State));
  plain.finish();
  return out;
}
const snaps = snapshots();

const card = (id: string, kind: Card['kind'], icon: string, rarity: Card['rarity'] = 1): Card => ({
  id,
  kind,
  name: id,
  short: 'Two pair counts as Triple',
  icon,
  rarity,
  family: 'Maw',
});
const relics: Card[] = ['Rusted Rosary', 'Bent Halo', 'Tithe Box', 'Crooked Die', 'Lantern of Ash', 'Debt Ledger'].map(
  (n, i) => card(n, 'relic', n.toLowerCase().replace(/ /g, '-'), (i % 4) as Card['rarity']),
);
const objective: Objective = {
  piece: 'procession',
  verb: 'Split shields',
  progress: 0.4,
  count: [2, 5],
  state: 'active',
};
function extra(s: State, o: Partial<SnapshotV3Extra> = {}): HudState {
  const build: BuildView = {
    cards: relics,
    teeth: { Maw: 4, Blood: 2, Volt: 2, Siren: 2 },
    tithes: 3,
    odds: [0, 0.4, 0.7, 0.1],
  };
  return {
    ...s,
    seg: { pace: 'threshold', label: 'Shield wall', left: 20 },
    timeline: [
      { start: s.t - 10, end: s.t + 20, pace: 'threshold', label: 'Shield wall' },
      { start: s.t + 20, end: s.t + 35, pace: 'sprint', label: 'Soul hunt', surge: 'capture' },
      { start: s.t + 35, end: s.t + 95, pace: 'easy', label: 'Bone ferry' },
      { start: s.t + 95, end: s.t + 140, pace: 'over', label: 'Over-under' },
    ],
    objective,
    build,
    offer: null,
    mixHole: -1,
    coach: null,
    ...o,
  } as HudState;
}
const offer3 = (s: State) =>
  extra(s, { offer: { kind: 'relic', options: relics.slice(0, 3), preselect: 1, until: s.t + 12 } satisfies Offer });

describe('RIPCORD HUD layout', () => {
  for (const [w, h] of SIZES)
    describe(w + '×' + h, () => {
      const l = layout(w, h, INSETS);
      it('keeps chrome slim and everything above the shell HUD', () => {
        if (!l.portrait) expect(l.chrome).toBeLessThanOrEqual(COVER + 1e-9);
        expect(l.portrait).toBe(h > w);
        expect(l.scale).toBeCloseTo(l.portrait ? w / 720 : Math.min(w / 1060, (h - 92) / 580));
        const rects = { ...play(l), deck: l.deck, ...Object.fromEntries(l.choices.map((r, i) => ['card' + i, r])) };
        for (const [name, r] of Object.entries(rects)) {
          expect(r.x, name).toBeGreaterThanOrEqual(0);
          expect(r.y, name).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w, name).toBeLessThanOrEqual(l.W + 1e-6);
          expect((r.y + r.h) * l.scale, name).toBeLessThanOrEqual(h - INSETS.bottom + 1e-6);
        }
        expect(l.world.top).toBe(l.timeline.y + l.timeline.h);
        expect(l.world.bottom).toBe(l.deck.y);
        expect(l.ground + 24).toBeLessThan(l.deck.y);
        // Nothing the HUD paints during play sits inside the world band.
        for (const r of [...Object.values(play(l)), l.deck, l.cabinet, ...l.windows])
          expect(r.y >= l.world.bottom - 1e-6 || r.y + r.h <= l.world.top + 1e-6, 'outside the world band').toBe(true);
      });
      it('gives the reels the deck: four big windows in diamond order, letters legible', () => {
        // Z, Y, B, A left to right: the controller diamond read across.
        expect(REEL_ORDER.map((i) => ['y', 'z', 'a', 'b'][i])).toEqual(['z', 'y', 'b', 'a']);
        const xs = l.windows.map((w) => w.x);
        expect([...xs].sort((a, b) => a - b)).toEqual(xs);
        for (const w of l.windows) {
          // At least 2.5× the v3 iter-1 window (48 × 53 u) in area, and 80 CSS px tall.
          expect(w.w * w.h).toBeGreaterThan(2.5 * 48 * 53);
          expect(w.h * l.scale).toBeGreaterThanOrEqual(80);
          expect(w.y).toBeGreaterThanOrEqual(l.deck.y);
          expect(w.y + w.h).toBeLessThanOrEqual(l.deck.y + l.deck.h);
        }
        REEL_ORDER.forEach((socket, k) => expect(l.reels[socket]).toBe(l.windows[k]));
      });
      it('never overlaps two HUD parts', () => {
        expect(disjoint(play(l))).toEqual([]);
        for (const n of [2, 3]) {
          const cards = Object.fromEntries(l.choicesFor(n).map((r, i) => ['card' + i, r]));
          expect(
            disjoint({
              header: l.header,
              timeline: l.timeline,
              deck: l.deck,
              title: l.offerTitle,
              hint: l.offerHint,
              ...cards,
            }),
          ).toEqual([]);
        }
      });
      it('docks the card tray over the skyline: the world stays lit and the standing hero clear', () => {
        const band = (l.world.bottom - l.world.top) * l.scale;
        // The tray sits inside the world band, above where the hero stands (about 1/6 of the play height tall).
        expect(l.tray.y).toBeGreaterThanOrEqual(l.world.top);
        expect(l.tray.y + l.tray.h).toBeLessThan(l.ground - (l.world.bottom - l.world.top) / 6 - 8);
        expect(l.tray.h * l.scale).toBeLessThan(0.4 * band);
        for (const r of [...l.choicesFor(3), ...l.choicesFor(2), l.offerTitle, l.offerHint]) {
          expect(r.x).toBeGreaterThanOrEqual(l.tray.x);
          expect(r.y + r.h).toBeLessThanOrEqual(l.tray.y + l.tray.h);
        }
        // With an offer open, nothing fills the world band (v5b drew a 0.84-black veil over all of it).
        const { g, texts, fills } = recorder(l.scale);
        overlay(g, offer3(snaps[2]), l, 212, 1, null);
        expect(texts.some((t) => t.text === 'CHOOSE A RELIC')).toBe(true); // positive baseline: the tray drew
        const top = l.world.top * l.scale,
          bottom = l.world.bottom * l.scale;
        for (const f of fills) {
          const cover = Math.max(0, Math.min(bottom, f.y + f.h) - Math.max(top, f.y)) * Math.min(f.w, l.W * l.scale);
          expect(cover, 'a fill over the world band').toBeLessThan(0.25 * band * l.W * l.scale);
        }
      });
      it('keeps every touch target at least 44 CSS px', () => {
        for (const r of [...l.slots, l.store, l.cast, ...l.choicesFor(2), ...l.choicesFor(3)]) {
          expect(r.w * l.scale).toBeGreaterThanOrEqual(44);
          expect(r.h * l.scale).toBeGreaterThanOrEqual(44);
        }
      });
      it('routes taps to sockets, the chip, the Afterimage and offer cards', () => {
        const mid = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
        expect(l.slots.map((r) => tapAction(l, ...mid(r), 0, false))).toEqual(['y', 'z', 'a', 'b']);
        expect(tapAction(l, ...mid(l.cast), 0, false)).toBe('cast');
        expect(tapAction(l, ...mid(l.store), 0, true)).toBe('store');
        expect(tapAction(l, ...mid(l.store), 0, false)).toBeNull();
        expect(l.choicesFor(3).map((r) => tapAction(l, ...mid(r), 3, false))).toEqual(['left', 'up', 'right']);
        expect(l.choicesFor(2).map((r) => tapAction(l, ...mid(r), 2, false))).toEqual(['left', 'right']);
        expect(tapAction(l, ...mid(l.slots[0]), 3, false)).toBeNull();
      });
      it('draws every label at 18 CSS px or more, above the shell HUD', () => {
        const coach = { text: COACH_TEXT.place, topic: 'place' as const };
        const states: HudState[] = [
          ...snaps,
          ...snaps.map((s) => extra(s)),
          offer3(snaps[2]),
          extra(snaps[3], { offer: null }),
        ];
        let count = 0;
        for (const s of states) {
          const { g, texts } = recorder(l.scale);
          overlay(g, s, l, 212, 1, coach);
          count += texts.length;
          for (const t of texts) {
            expect(t.px, t.text).toBeGreaterThanOrEqual(MIN_TEXT_PX);
            expect(t.y, t.text).toBeLessThanOrEqual(h - INSETS.bottom);
            expect(t.y, t.text).toBeGreaterThanOrEqual(0);
            expect(t.x, t.text).toBeGreaterThanOrEqual(0);
            expect(t.x, t.text).toBeLessThanOrEqual(w);
          }
        }
        expect(count).toBeGreaterThan(states.length * 10);
      });
      it('drops the old clutter: no draw pool, discard text, passive prose or idle chain', () => {
        const { g, texts } = recorder(l.scale);
        overlay(g, snaps[1], l, 200, 1, null);
        const all = texts.map((t) => t.text).join(' | ');
        expect(all).toContain(((snaps[1].stage as { label?: string }).label ?? snaps[1].stage.name).toUpperCase());
        for (const gone of ['DRAW POOL', 'DISCARDED', 'CHAIN ×0', 'PTS', snaps[1].hand.passive.toUpperCase()])
          expect(all).not.toContain(gone);
        // One clock: the stage's time left. No live watts or rpm: the shell's bar shows them.
        expect(new Set(texts.filter((t) => /\d:\d\d/.test(t.text)).map((t) => t.text)).size).toBe(1); // (inked text draws twice)
        expect(all).not.toMatch(/\d+ W(?! ·)| RPM$/);
      });
    });
});

describe('RIPCORD HUD diet', () => {
  // iPad landscape sizes with the shell's bar under the game (92 px) and a desktop window.
  const sizes = [
    [1180, 820],
    [1194, 834],
    [1024, 768],
    [1366, 1024],
    [1280, 800],
  ] as const;
  it('covers at most 24 % of the screen in landscape, measured over every painted rectangle', () => {
    for (const [w, h] of sizes) {
      const l = layout(w, h, INSETS);
      const cover = hudCoverage(l);
      expect(cover, w + '×' + h).toBeLessThanOrEqual(COVER + 1e-9);
      // The rectangles are the whole story: two bands, nothing in the world between them.
      expect(hudRects(l)).toHaveLength(2);
      expect(cover).toBeCloseTo((l.world.top + l.deck.h) / l.H, 9);
    }
    // Portrait (iPad 820 × 1180 over the shell bar): at most 26 % (it was 33 % before the v3 iter-3 diet).
    expect(hudCoverage(layout(820, 1180, INSETS))).toBeLessThanOrEqual(0.26);
    // For the record: 1180 × 820 is 23.9 % (iteration 1 covered ~33 % plus floating cards).
    expect(hudCoverage(layout(1180, 820, INSETS))).toBeGreaterThan(0.2);
  });
});

describe('RIPCORD effort timeline', () => {
  const l = layout(1180, 820, INSETS);
  it('draws exactly the snapshot timeline, scrolling left', () => {
    const s = extra(snaps[2]);
    const blocks = timelineBlocks(s.timeline!, s.t, l.timeline);
    expect(
      blocks.map(({ start, end, pace, label, surge }) => ({ start, end, pace, label, ...(surge ? { surge } : {}) })),
    ).toEqual(s.timeline);
    expect(blocks[0].now).toBe(true);
    expect(blocks[0].x0).toBe(l.timeline.x + 16);
    for (const b of blocks) expect(b.x1).toBeGreaterThanOrEqual(b.x0);
    expect(blocks.at(-1)!.x1).toBeCloseTo(l.timeline.x + l.timeline.w - 16);
    // A second later every future block moved left by the same amount.
    const later = timelineBlocks(s.timeline!, s.t + 1, l.timeline);
    expect(later[2].x0).toBeCloseTo(blocks[2].x0 - (l.timeline.w - 32) / 120);
    // The strip is colour only (8 u): its labels would drop under the text floor.
    const { g, texts } = recorder(l.scale);
    overlay(g, s, l, 200, 1, null);
    const printed = texts.map((t) => t.text);
    for (const b of blocks.slice(1)) expect(printed).not.toContain(b.label.toUpperCase());
  });
  it('falls back to the course window, and the current block is the cue the sim judges', () => {
    for (const s of snaps) {
      const tl = timelineOf(s);
      expect(tl).toEqual(cathedralCourse.window(s.t, 120));
      const now = timelineBlocks(tl, s.t, l.timeline).filter((b) => b.now);
      expect(now).toHaveLength(1);
      expect(now[0].label).toBe(s.cue.seg.label);
    }
  });
});

describe('RIPCORD HUD fields', () => {
  it('reads wave-1 offers and objectives, and falls back to drafts and the boss', () => {
    // Live snapshots carry the build engine's offer; a legacy two-option draft still maps.
    const live = snaps.find((s) => s.offer)!;
    expect(live).toBeDefined();
    expect(offerOf(live)!.options.map((o) => o.name)).toEqual(live.offer!.options.map((o) => o.name));
    const draft = { options: ['Kennel', 'Copper'], until: 9, rare: true };
    const legacy = offerOf({ ...snaps[0], offer: null, draft } as unknown as HudState)!;
    expect(legacy.options.map((o) => o.name)).toEqual(draft.options);
    expect(legacy.preselect).toBe(1);
    expect(offerOf(offer3(snaps[0]))!.options).toHaveLength(3);
    expect(objectiveOf(extra(snaps[0]))).toEqual(objective);
    const boss = snaps.find((s) => s.stage.boss && !s.dead)!;
    expect(objectiveOf(boss)?.verb).toBeTruthy();
    // v6: on a ride with blinds the War Temple is fought through its heart toll, never "Slay in the push"
    const story = { ...boss, stakes: { temple: { layers: 1, max: 6, stripped: [] } } } as unknown as HudState;
    expect(objectiveOf(story)).toBeNull();
    expect(objectiveOf(snaps[0])?.verb).toBe('Jack the antennas'); // the sim's set-piece objective (W1-C)
    expect(objectiveOf({ ...snaps[0], objective: null })).toBeNull();
    // Elites meter their own armor from the boss view.
    const elite = { ...snaps[0], objective: null, stage: { ...snaps[0].stage, boss: 'kennelmaster' }, boss: { id: 'kennelmaster', armor: 0.25 } } as unknown as HudState;
    expect(objectiveOf(elite)).toMatchObject({ verb: 'Break armor', progress: 0.75 });
  });
  it('teaches no rules with banners', () => {
    expect(bannerOf({ ...snaps[0], banner: '' } as HudState)).toBeNull();
  });
  it('draws a badge for every catalog icon from the concept sheet', () => {
    for (const id of [
      'rusted-rosary',
      'bent-halo',
      'tithe-box',
      'gravedigger-shovel',
      'crooked-die',
      'martyrs-nail',
      'glass-reliquary',
      'stray-dog',
      'censer-chain',
      'weathervane',
      'lantern-of-ash',
      'debt-ledger',
      'wolf-collar',
      'ninth-wound',
      'thunderhead',
      'hubcap-halo',
    ])
      expect(iconDrawer(id), id).not.toBeNull();
    expect(iconDrawer('zzz')).toBeNull();
  });
});

describe('RIPCORD coach', () => {
  const base = { t: 1, reserves: 1, lastSlot: -1, changedAt: -10, shadow: 0 };
  it('shows one short chip, by state, and retires each lesson once learned', () => {
    for (const text of Object.values(COACH_TEXT)) expect(text.length).toBeLessThanOrEqual(COACH_MAX);
    const c = createCoach();
    expect(c.next(base)?.text).toBe(COACH_TEXT.roll);
    expect(c.next({ ...base, busy: true })).toBeNull();
    expect(c.next({ ...base, reserves: 0 })).toBeNull();
    c.next({ ...base, lastSlot: 2, changedAt: 3 });
    expect(c.next({ ...base, lastSlot: 2, changedAt: 3 })).toBeNull();
    // First Afterimage: shown while ready, retired by the cast.
    expect(c.next({ ...base, lastSlot: 2, ready: true, shadow: 1 })?.text).toBe(COACH_TEXT.cast);
    c.next({ ...base, lastSlot: -1, changedAt: 20, ready: false, shadow: 0 });
    expect(c.next({ ...base, lastSlot: 2, ready: true, shadow: 1 })).toBeNull();
    // First release only, even while busy.
    expect(c.next({ ...base, lastSlot: 2, pending: true, busy: true })?.text).toBe(COACH_TEXT.rip);
    c.next({ ...base, lastSlot: 2, pending: false });
    expect(c.next({ ...base, lastSlot: 2, pending: true })).toBeNull();
    // A sim-provided line wins, capped at 24 characters.
    expect(c.next({ ...base, coach: 'x'.repeat(40) })?.text).toHaveLength(COACH_MAX);
  });
});

describe('RIPCORD stakes HUD (v4)', () => {
  const base = snaps[1];
  const stakes = (o: Partial<StakesView> = {}): StakesView => ({
    health: 0.6,
    hurtAt: base.t - 0.1,
    healAt: -1,
    run: 2,
    deaths: 1,
    dying: null,
    blind: { district: 1, name: 'Antenna toll', toll: 500, dealt: 340, ward: { soul: 'Siren', rule: 'cancel' }, endsAt: base.t + 40, state: 'open' },
    ...o,
  });
  const withStakes = (st: StakesView | null, fx: State['fx'] = base.fx) => ({ ...extra(base), stakes: st, fx }) as unknown as HudState;
  const draw = (s: HudState, l: Layout) => {
    const { g, texts } = recorder(l.scale);
    overlay(g, s, l, 200, 1, null);
    return texts;
  };
  for (const [w, h] of SIZES)
    it(w + '×' + h + ': the health bar and toll meter sit in the top bar, labels legible', () => {
      const l = layout(w, h, INSETS);
      const inside = (a: Rect, b: Rect) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.w <= b.x + b.w + 1e-6 && a.y + a.h <= b.y + b.h + 1e-6;
      expect(inside(l.health, l.status)).toBe(true);
      expect(inside(l.toll, l.objective)).toBe(true);
      for (const r of [l.health, l.toll]) expect(r.y + r.h).toBeLessThanOrEqual(l.world.top);
      for (const st of [stakes(), stakes({ dying: { at: base.t - 0.3, cause: 'health', until: base.t + 1 }, health: 0 }), stakes({ blind: null })]) {
        const texts = draw(withStakes(st), l);
        for (const t of texts) {
          expect(t.px, t.text).toBeGreaterThanOrEqual(MIN_TEXT_PX);
          expect(t.y, t.text).toBeLessThanOrEqual(h - INSETS.bottom);
          expect(t.x, t.text).toBeGreaterThanOrEqual(0);
          expect(t.x, t.text).toBeLessThanOrEqual(w);
        }
      }
    });
  it('names the blind, its toll and its ward; hides everything without the seam', () => {
    const l = layout(1180, 820, INSETS);
    // Without a set-piece objective the blind's name and toll ride the row above the meter (with one, its count does).
    const open = draw({ ...withStakes(stakes()), objective: null } as HudState, l)
      .map((t) => t.text)
      .join(' | ');
    expect(open).toContain('340/500');
    expect(open).toContain('ANTENNA TOLL');
    expect(draw(withStakes(stakes()), l).map((t) => t.text).join(' | ')).toContain('2/5');
    expect(wardText(stakes().blind!.ward)).toBe('Siren cancels');
    expect(wardText({ soul: 'Blood', rule: 'double' })).toBe('Blood ×2');
    // Without the stakes seam nothing of it shows (the positive case above shows it does draw).
    expect(stakesOf({ ...base, stakes: undefined } as unknown as HudState)).toBeNull();
    const none = draw({ ...withStakes(null), objective: null } as HudState, l).map((t) => t.text).join(' | ');
    expect(none).not.toContain('340/500');
    expect(none).not.toContain('HANGED');
  });
  it('plays the hanged beat and the new run: banner and title over the world', () => {
    const l = layout(1180, 820, INSETS);
    const dying = stakes({ health: 0, dying: { at: base.t - 0.4, cause: 'health', until: base.t + 0.6 } });
    expect(bannerOf(withStakes(dying))?.text).toBe('Hanged · run 2 lost');
    const titles = draw(withStakes(dying), l).map((t) => t.text);
    expect(titles).toContain('HANGED');
    expect(titles).toContain('RUN 2 IS LOST');
    const fx = [...base.fx, { id: 99999, at: base.t - 0.5, travel: 0, kind: 'respawn', x: 0, power: 1 } as unknown as State['fx'][number]];
    const reborn = withStakes(stakes({ run: 3, deaths: 2 }), fx);
    expect(bannerOf(reborn)?.text).toBe('Run 3 · start again');
    expect(draw(reborn, l).map((t) => t.text)).toContain('RUN 3');
    // Long after, the title is gone.
    expect(draw({ ...reborn, t: base.t + 5 } as HudState, l).map((t) => t.text)).not.toContain('RUN 3');
  });
  it('reads the blind as the War Temple layer it strips, and titles a missed one and the ending', () => {
    const l = layout(1180, 820, INSETS);
    const layered = stakes({ blind: { ...stakes().blind!, layer: 'bell' } });
    expect(draw({ ...withStakes(layered), objective: null } as HudState, l).map((t) => t.text).join(' | ')).toContain('STRIP THE BELL');
    const kept = stakes({ blind: null, last: { district: 1, layer: 'bell', state: 'failed', at: base.t - 0.5 } });
    expect(draw(withStakes(kept), l).map((t) => t.text)).toContain('TEMPLE KEEPS ITS BELL');
    expect(draw({ ...withStakes(kept), t: base.t + 3 } as HudState, l).map((t) => t.text)).not.toContain('TEMPLE KEEPS ITS BELL');
    const fx = [...base.fx, { id: 99998, at: base.t - 1, travel: 0, kind: 'ending', x: 0.81, power: 4 } as unknown as State['fx'][number]];
    for (const [ending, title] of [['fallen', 'THE WAR TEMPLE FALLS'], ['crippled', 'THE WAR TEMPLE LIMPS AWAY'], ['whole', 'THE WAR TEMPLE WALKS AWAY WHOLE']] as const)
      expect(draw(withStakes(stakes({ blind: null, ending }), fx), l).map((t) => t.text)).toContain(title);
    // v6: with endedAt the caption waits for the giant to show its fate (after its fx have expired), then reads
    const decided = (ending: 'fallen' | 'whole', since: number) => withStakes({ ...stakes({ blind: null, ending }), endedAt: base.t - since });
    expect(draw(decided('fallen', 1), l).map((t) => t.text)).not.toContain('THE WAR TEMPLE FALLS');
    expect(draw(decided('fallen', 4), l).map((t) => t.text)).toContain('THE WAR TEMPLE FALLS');
    expect(draw(decided('whole', 3.5), l).map((t) => t.text)).toContain('THE WAR TEMPLE WALKS AWAY WHOLE');
    expect(draw(decided('whole', 12), l).map((t) => t.text)).not.toContain('THE WAR TEMPLE WALKS AWAY WHOLE');
    // (no ending fx, no title: the positive cases above draw it)
    expect(draw(withStakes(stakes({ blind: null, ending: 'whole' })), l).map((t) => t.text)).not.toContain('THE WAR TEMPLE WALKS AWAY WHOLE');
  });
});
