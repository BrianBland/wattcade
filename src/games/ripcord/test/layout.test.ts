import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import type { State } from '../sim/game';
import type { StakesView } from '../sim/stakes';
import { CATALOG } from '../sim/cards';
import { FORGE } from '../sim/forge';
import { layout, tapAction, type Layout, type Rect } from '../render/layout';
import { bannerOf, offerOf, timelineBlocks, type HudState } from '../render/hud';
import { overlay } from '../render/leanHud';
import { createCoach, COACH_MAX, COACH_TEXT } from '../render/coach';
import { hasIcon } from '../render/icons';
import { recorder } from './recorder';

const INSETS = { top: 0, left: 0, right: 0, bottom: 92 };

// Real snapshots from a ride with no presses, every 20 s, and one more with a draft open.
function snapshots() {
  const s = createGameSession({ game, profile: testProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 20 } });
  const out: State[] = [];
  let offer: State | undefined;
  for (let sec = 1; sec < 1190; sec++) {
    s.step(30);
    const snap = s.sim.snapshot() as State;
    if (sec % 20 === 10) out.push(structuredClone(snap));
    if (!offer && snap.offer && snap.offer.options.length === 3) offer = structuredClone(snap);
  }
  s.finish();
  return { snaps: out, drafting: offer! };
}
const { snaps, drafting } = snapshots();

describe('RIPCORD card tray', () => {
  for (const [w, h] of [[1180, 820], [820, 1180]] as const)
    it(w + '×' + h + ': docks over the skyline, its cards big enough to tap, the world lit under it', () => {
      const l = layout(w, h, INSETS);
      const mid = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
      expect(l.tray.y + l.tray.h).toBeLessThan(l.H * 0.42);
      for (const r of [...l.choicesFor(3), ...l.choicesFor(2), l.offerTitle, l.offerHint]) {
        expect(r.x).toBeGreaterThanOrEqual(l.tray.x);
        expect(r.y + r.h).toBeLessThanOrEqual(l.tray.y + l.tray.h);
      }
      for (const r of [...l.choicesFor(2), ...l.choicesFor(3)]) expect(Math.min(r.w, r.h) * l.scale).toBeGreaterThanOrEqual(44);
      expect(l.choicesFor(3).map((r) => tapAction(l, ...mid(r), 3))).toEqual(['left', 'up', 'right']);
      expect(l.choicesFor(2).map((r) => tapAction(l, ...mid(r), 2))).toEqual(['left', 'right']);
      expect(tapAction(l, ...mid(l.slots[0]), 3)).toBeNull(); // the reels wait while it is open
      const { g, texts, fills } = recorder(l.scale);
      overlay(g, drafting as HudState, l, 212, 1, null);
      expect(texts.some((t) => /^CHOOSE A/.test(t.text))).toBe(true); // positive baseline: the tray drew
      for (const f of fills) expect(f.w * f.h, 'a fill over the world').toBeLessThan(0.25 * w * h);
    });
});

describe('RIPCORD effort timeline', () => {
  it('draws exactly the snapshot timeline, scrolling left, and the current block is the cue the sim judges', () => {
    const l = layout(1180, 820, INSETS);
    for (const s of snaps) {
      const blocks = timelineBlocks(s.timeline, s.t, l.timeline);
      expect(blocks.map(({ start, end, label }) => ({ start, end, label }))).toEqual(s.timeline.map(({ start, end, label }) => ({ start, end, label })));
      for (const b of blocks) expect(b.x1).toBeGreaterThanOrEqual(b.x0);
      const now = blocks.filter((b) => b.now);
      expect(now).toHaveLength(1);
      expect(now[0].label).toBe(s.cue.seg.label);
      const later = timelineBlocks(s.timeline, s.t + 1, l.timeline);
      if (blocks[2]) expect(later[2].x0).toBeLessThan(blocks[2].x0);
    }
  });
});

describe('RIPCORD HUD fields', () => {
  it('reads the open draft off the snapshot', () => {
    expect(offerOf(drafting as HudState)!.options.map((o) => o.name)).toEqual(drafting.offer!.options.map((o) => o.name));
    expect(offerOf({ ...drafting, offer: null } as HudState)).toBeNull();
  });
  it('has a picture for every card, perk and patron, each its own', () => {
    const icons = [...CATALOG, ...FORGE].map((c) => c.icon);
    for (const id of icons) expect(hasIcon(id), id).toBe(true);
    expect(hasIcon('zzz')).toBe(false);
    // (the thinning cards share one per kind and wear their soul on it)
    const once = CATALOG.filter((c) => !c.repeatable).map((c) => c.icon);
    expect(new Set(once).size).toBe(once.length);
  });
});

describe('RIPCORD coach', () => {
  const base = { t: 1, reserves: 1, lastSlot: -1, shadow: 0, v8: snaps[0].v8 };
  it('shows one short chip, by state, and retires each lesson once learned', () => {
    for (const text of Object.values(COACH_TEXT)) expect(text.length).toBeLessThanOrEqual(COACH_MAX);
    const c = createCoach();
    expect(c.next(base)?.text).toBe(COACH_TEXT.roll);
    expect(c.next({ ...base, busy: true })).toBeNull();
    expect(c.next({ ...base, reserves: 0 })).toBeNull();
    c.next({ ...base, lastSlot: 2 });
    expect(c.next({ ...base, lastSlot: 2 })).toBeNull();
    // First Afterimage: shown while ready, retired by the cast.
    expect(c.next({ ...base, lastSlot: 2, ready: true, shadow: 1 })?.text).toBe(COACH_TEXT.cast);
    c.next({ ...base, lastSlot: -1, ready: false, shadow: 0 });
    expect(c.next({ ...base, lastSlot: 2, ready: true, shadow: 1 })).toBeNull();
    // First release only, even while busy.
    expect(c.next({ ...base, lastSlot: 2, pending: true, busy: true })?.text).toBe(COACH_TEXT.rip);
    c.next({ ...base, lastSlot: 2, pending: false });
    expect(c.next({ ...base, lastSlot: 2, pending: true })).toBeNull();
  });
  it('says a line for 12 s, rests it, and gives up on a rider who leaves it be', () => {
    const c = createCoach();
    let on = 0,
      runs = 0,
      was = false;
    for (let t = 1; t < 900; t++) {
      const up = c.next({ ...base, t })?.topic === 'roll';
      on += up ? 1 : 0;
      runs += up && !was ? 1 : 0;
      was = up;
    }
    expect([runs, on]).toEqual([3, 36]);
  });
});

describe('RIPCORD stakes HUD', () => {
  const base = snaps[1];
  const stakes = (o: Partial<StakesView> = {}): StakesView => ({
    health: 0.6,
    hurtAt: base.t - 0.1,
    healAt: -1,
    run: 2,
    deaths: 1,
    cleared: 0,
    gates: 5,
    temple: { layers: 1, max: 6, stripped: [] },
    last: null,
    ending: null,
    endedAt: null,
    dying: null,
    blind: { district: 1, name: 'Antenna gate', toll: 500, dealt: 340, endsAt: base.t + 40, state: 'open', ran: 0, vaults: 0, layer: '' },
    ...o,
  });
  const withStakes = (st: StakesView, fx: State['fx'] = base.fx) => ({ ...base, stakes: st, fx }) as unknown as HudState;
  const draw = (s: HudState, l: Layout) => {
    const { g, texts } = recorder(l.scale);
    overlay(g, s, l, 200, 1, null);
    return texts;
  };
  it('plays the hanged beat and the new run: banner and title over the world', () => {
    const l = layout(1180, 820, INSETS);
    const dying = stakes({ health: 0, dying: { at: base.t - 0.4, until: base.t + 0.6 } });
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
  it('titles a missed gate and the ending', () => {
    const l = layout(1180, 820, INSETS);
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
