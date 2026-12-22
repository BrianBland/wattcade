import type { Soul } from '../sim/types';
import type { V8View } from '../sim/v8';

// v8 (ripcord.v8): what the HUD says about ride and roll, as plain data from the snapshot's `v8` (sim/v8.ts). No canvas,
// no art: v8Hud.ts draws these, the coach and the sound read them too.

export const v8Of = (s: object): V8View | null => (s as { v8?: V8View }).v8 ?? null;

/**
 * A reel's seal. `aligned`: the Demand's own soul, full power, no load. `hot`: an invested soul off suit, `n` chevrons
 * of load (`live` once it is on the trainer, `held` the share being ridden). `cold`: uninvested off suit, `quarters` of
 * full power. `even`: a Rainbow, every socket full.
 */
export type Seal = { kind: 'aligned' | 'hot' | 'cold' | 'even'; n: number; quarters: number; pips: number; live: boolean; held: number; suit: Soul | null };
export function sealsOf(v: V8View, hand: string): (Seal | null)[] {
  return v.sockets.map((k) => {
    if (!k.affinity || !v.demand) return null;
    const base = { n: 0, quarters: 4, pips: k.pips, live: false, held: 0, suit: v.demand };
    if (hand === 'Rainbow') return { ...base, kind: 'even' };
    if (k.affinity === 'aligned') return { ...base, kind: 'aligned' };
    if (k.pips > 0 && !v.strain.slack) return { ...base, kind: 'hot', n: k.affinity === 'opposed' ? 2 : 1, live: k.hot, held: k.held };
    return { ...base, kind: 'cold', quarters: Math.max(1, Math.min(3, Math.round(k.factor * 4))) };
  });
}

/** The strain tag: `text` is the ask, `fill` how much of it the trainer carries, `held` how much of that is ridden. */
export type StrainTag = { state: 'wait' | 'ramp' | 'on' | 'under' | 'slack'; text: string; fill: number; held: number; slip: number };
export function strainTagOf(v: V8View): StrainTag | null {
  const s = v.strain;
  if (s.slack) return { state: 'slack', text: 'Slack', fill: 0, held: 0, slip: 0 };
  if (s.target <= 0) return null;
  const fill = Math.max(0, Math.min(1, s.applied / s.target));
  const held = v.sockets.reduce((m, k) => Math.max(m, k.held), 0);
  return {
    state: s.slip > 0.25 ? 'under' : s.applied <= 0 ? 'wait' : fill < 0.995 ? 'ramp' : 'on',
    text: '+' + Math.round(s.target * 100) + '%',
    fill,
    held,
    slip: s.slip,
  };
}

/** The L plate: what a squeeze does now, in watts. Null when it does nothing. `lit` false: it only acts at the next bell. */
export function pedalOf(v: V8View): { word: 'Ease' | 'Arm'; watts: string; lit: boolean } | null {
  const s = v.strain;
  const text = (n: number) => (n ? (s.slack ? '+' : '−') + n + ' W' : '');
  if (s.slack) return { word: 'Arm', watts: text(Math.round(s.planW * s.armed)), lit: true };
  if (!s.loaded) return null;
  return { word: 'Ease', watts: text(Math.round(s.planW * s.target)), lit: s.target > 0 };
}

/** Whole seconds with a sign; level is plain 0 (never "−0"). */
const signed = (n: number) => (Math.round(n) === 0 ? '0' : (n < 0 ? '−' : '+') + Math.min(99, Math.abs(Math.round(n))));
/** The race: on the road the toll against the par marker, in an arena the room. `good` null: nothing to race right now. */
export type Race = {
  arena: boolean;
  /** The big number (`unit` after it, small), or a word. */
  text: string;
  unit: string;
  good: boolean | null;
  /** What an arena's phase asks (the road needs no words). */
  verb: string;
  /** Road: distance and par, 0..1 of the toll. */
  k: number;
  par: number;
  /** Arena: hero and boss across the room, the wall the boss is driven at, the plate's suit and every plate. */
  hero: number;
  boss: number;
  dir: 1 | -1;
  suit: Soul | null;
  plates: readonly { suit: Soul; state: 'pending' | 'broken' | 'missed' }[];
};
export function raceOf(v: V8View, gateState: 'open' | 'cleared' | 'failed' = 'open', ready = false): Race | null {
  const base = { arena: false, unit: '', k: 0, par: 0, hero: 0, boss: 1, dir: 1 as const, suit: null, plates: [], good: null, verb: '' };
  const a = v.arena;
  if (a && a.phase !== 'done') {
    const room = { ...base, arena: true, hero: a.heroAt, boss: a.bossAt, dir: a.dir, suit: a.suit, plates: a.plates };
    if (a.phase === 'assault') return { ...room, text: signed(a.bellS - a.wallS), unit: 's', good: Math.round(a.bellS - a.wallS) >= 0, verb: 'Break the plate' };
    if (a.phase === 'expose') return { ...room, text: String(Math.ceil(a.expose)), unit: 's', good: null, verb: ready ? 'Rite: cast it now' : 'Plate broken' };
    if (a.phase === 'under') return { ...room, text: '', verb: 'Hold your ground' };
    if (a.phase === 'chase') return { ...room, text: '', verb: 'Final chase' };
    return { ...room, text: '', verb: 'Next plate' };
  }
  const g = v.gate;
  if (!g) return null;
  const k = Math.max(0, Math.min(1, g.metres / Math.max(1, g.toll))),
    par = Math.max(0, Math.min(1, g.par / Math.max(1, g.toll)));
  if (gateState === 'cleared' || k >= 1) return { ...base, k: 1, par, text: 'Open', good: true };
  if (gateState === 'failed') return { ...base, k, par, text: 'Shut', good: false };
  return { ...base, k, par, text: signed(g.gapS), unit: 's', good: Math.round(g.gapS) >= 0 };
}

/** The suits the Demand turns to next (three at most), and the seconds to that change when it isn't the stage's end. */
export function nextSuits(v: V8View): { suits: Soul[]; inS: number | null } {
  const a = v.arena;
  if (a && a.phase !== 'done') return { suits: a.plates.slice(a.plate + 1).map((p) => p.suit).slice(0, 3), inS: a.plate < a.count ? a.bellS : null };
  return { suits: v.sequence.slice(v.seqI + 1, v.seqI + 4), inS: null };
}

/** What the hand is worth on this Demand (`full`: what it becomes once its load is ridden, when that is worth more). */
export function powerOf(v: V8View): { text: string; full?: string } {
  const text = '×' + v.edge.toFixed(1);
  return !v.strain.slack && v.strain.loaded > 0 && v.edgeFull - v.edge > 0.15 ? { text, full: '×' + v.edgeFull.toFixed(1) } : { text };
}

/** The ask's watts: one number. Under a steady or interval effort it is the plan plus the Strain the trainer carries. */
export function wattsOf(v: V8View, c: { minW: number; maxW: number }, easy: boolean): string {
  if (easy) return '≤' + c.maxW + ' W';
  return v.strain.eligible ? v.strain.targetW + ' W' : c.minW + '+ W';
}

/** One number of the ask: what the rider does now, what is asked, and which way to move it (0: leave it). */
export type AskPart = { live: string; target: string; move: -1 | 0 | 1 };
type AskCue = { on: boolean; fix: string; rpm: number; low: number; high: number | null; minW: number; maxW: number };
/**
 * The ask as two live numbers. The sim's own verdict picks the one to move (its tolerances, never a second opinion
 * here); a load being let go asks for the watts back even while the plan's cue is met.
 */
export function askParts(v: V8View, c: AskCue, power: number, easy: boolean): { watts: AskPart; rpm: AskPart; on: boolean } {
  const letGo = strainTagOf(v)?.state === 'under';
  const w = c.fix === 'Push' ? 1 : c.fix === 'Ease off' ? -1 : 0,
    r = c.fix === 'Spin up' || c.fix === 'Pedal' ? 1 : c.fix === 'Slow spin' ? -1 : 0;
  return {
    on: c.on && !letGo,
    watts: { live: String(Math.max(0, Math.round(power || 0))), target: wattsOf(v, c, easy), move: c.on ? (letGo ? 1 : 0) : w },
    rpm: { live: String(Math.max(0, Math.round(c.rpm || 0))), target: c.low + (c.high ? '–' + c.high : '+'), move: c.on ? 0 : r },
  };
}

/* ------------------------------------------------------------------ beats */

export type StrainBeat = { kind: 'notch'; n: number } | { kind: 'ease' } | { kind: 'slip' } | { kind: 'arm' };
/**
 * Reads the load's beats off consecutive snapshots: a notch biting as the ramp climbs, an ease, the auto-slip, a
 * re-arm. One watcher per reader (the HUD's flash, the sound).
 */
export function createStrainWatch() {
  let last: { t: number; applied: number; notch: number; slack: boolean; slip: number } | null = null;
  return (v: V8View | null, t: number): StrainBeat | null => {
    if (!v) return (last = null);
    const s = v.strain;
    const step = s.notches > 0 && s.target > 0 ? s.target / s.notches : 0;
    const was = last;
    const notch = step && s.applied > 0 ? Math.floor(s.applied / step + 1e-6) : 0;
    last = { t, applied: s.applied, notch, slack: s.slack, slip: s.slip };
    // (the first look and any jump in time only mark history)
    if (!was || t < was.t || t - was.t > 0.5) return null;
    if (s.slack && !was.slack) return { kind: was.slip >= 0.8 ? 'slip' : 'ease' };
    if (!s.slack && was.slack) return { kind: 'arm' };
    if (s.applied < was.applied - 0.01) return { kind: 'ease' };
    if (s.applied > was.applied && notch > was.notch) return { kind: 'notch', n: notch };
    return null;
  };
}

export type HeavyBeat = 'plant' | 'hew' | 'break' | 'past';
/** The heavy's beats off consecutive snapshots: it plants, a cut lands on its shield, it breaks or shoulders past. */
export function createHeavyWatch() {
  let last: { t: number; id: number; landed: number; felled: number } | null = null;
  return (v: V8View | null, t: number): HeavyBeat | null => {
    if (!v) return (last = null);
    const was = last;
    last = { t, id: v.heavy?.id ?? 0, landed: v.heavy?.landed ?? 0, felled: v.felled?.id ?? 0 };
    if (!was || t < was.t || t - was.t > 0.5) return null;
    if (last.felled !== was.felled) return v.felled!.by === 'past' ? 'past' : 'break';
    if (last.id !== was.id) return last.id ? 'plant' : null;
    return last.landed > was.landed ? 'hew' : null;
  };
}
