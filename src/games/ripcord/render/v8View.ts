import { RECOVERY } from '../sim/archetypes';
import type { Pace, Soul } from '../sim/types';
import type { V8View } from '../sim/v8';
import { OPPOSITE } from '../sim/souls';

// What the HUD says about ride and roll, as plain data from the snapshot's `v8` (sim/v8.ts). No canvas, no art: v8Hud.ts
// draws these, the coach and the sound read them too.

/**
 * A reel's seal. `aligned`: the Demand's own soul, full power, no load. `hot`: an invested soul off suit, `n` notches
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

/** A reel's seal in one word: does this soul help here, load his legs, or hit soft. */
export const sealWord = (s: Seal) => (s.kind === 'hot' ? 'Heavy' : s.kind === 'cold' ? 'Weak' : 'Boost');
/** The same for a soul he could roll, before he rolls it (`pips`: his aspect level in it). */
export function soulWord(v: V8View, soul: Soul, pips: number): 'Boost' | 'Heavy' | 'Weak' | '' {
  if (!v.demand) return '';
  return soul === v.demand ? 'Boost' : pips > 0 && !v.strain.slack ? 'Heavy' : 'Weak';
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

/** Whole seconds with a sign; level says so. */
const signed = (n: number) => (Math.round(n) === 0 ? 'Even' : (n < 0 ? '−' : '+') + Math.min(99, Math.abs(Math.round(n))) + ' sec');
/** The race down the district: seconds ahead of the gate's pace (or behind) and how far along he is; past the gate, the
 *  metres to the next vault. `pips`: gate, vault, last vault, as they open. Null in an arena. */
export type Gate = { label: string; text: string; good: boolean; k: number; pips: number };
export function gateOf(v: V8View, state: 'open' | 'cleared' | 'failed' = 'open'): Gate | null {
  const g = v.gate;
  if (!g || roomOf(v)) return null;
  const k = Math.max(0, Math.min(1, g.metres / Math.max(1, g.toll))),
    label = 'Gate';
  if (state === 'cleared' || k >= 1) {
    const pips = 1 + g.vaults,
      to = g.marks[g.vaults];
    if (to === undefined) return { label: 'Vaults', text: 'Open', good: true, k: 1, pips };
    const from = g.vaults ? g.marks[g.vaults - 1] : g.toll;
    return { label: 'Vault', text: Math.max(1, Math.ceil(to - g.ran)) + ' m', good: true, k: Math.max(0, Math.min(1, (g.ran - from) / Math.max(1, to - from))), pips };
  }
  if (state === 'failed') return { label, text: 'Shut', good: false, k, pips: 0 };
  return { label, text: signed(g.gapS), good: Math.round(g.gapS) >= 0, k, pips: 0 };
}
const roomOf = (v: V8View) => (v.arena && v.arena.phase !== 'done' ? v.arena : null);
/** The boss fight in words and plates: his plates are his health, `k` is how far the live one is broken. */
export type Fight = {
  boss: NonNullable<V8View['arena']>['boss'];
  plates: readonly { suit: Soul; state: 'pending' | 'broken' | 'missed'; k: number }[];
  /** The live plate's index (−1 between plates). */
  live: number;
  /** What to do now, and the seconds it hangs on ("" when there is no clock). */
  say: string;
  clock: string;
  good: boolean;
};
export function fightOf(v: V8View, ready = false): Fight | null {
  const a = roomOf(v);
  if (!a) return null;
  const live = a.phase === 'assault' ? a.plate : -1;
  const margin = Math.round(a.bellS - a.wallS);
  const base = {
    boss: a.boss,
    plates: a.plates.map((p, i) => ({ suit: p.suit, state: p.state, k: p.state === 'broken' ? 1 : i === live ? Math.max(0, Math.min(1, a.progress)) : 0 })),
    live,
    clock: '',
    good: true,
  };
  if (a.phase === 'assault') return { ...base, say: 'Drive it to the wall', clock: signed(margin), good: margin >= 0 };
  if (a.phase === 'expose') return { ...base, say: ready ? 'Cast the Rite now' : 'Plate broken', clock: Math.ceil(a.expose) + ' sec' };
  if (a.phase === 'under') return { ...base, say: 'Hold your ground' };
  if (a.phase === 'chase') return { ...base, say: 'Final chase' };
  return { ...base, say: 'Next plate' };
}

/** A boss's blow, as the words need it: when it lands, when the boss is open to him until, and whether it got him. */
type BlowState = {
  t: number;
  boss: { attack?: { at: number; hit: number; end: number } | null } | null;
  cue: { on: boolean; settling: boolean };
  seg: { pace: Pace };
  fx: readonly { kind: string; at: number }[];
};
/** His blow in words. Coming: hold what keeps him clear of it, or the word for the number that is off. Landed: that he
 *  is clear of it and the boss is open, or what to do about the next one. Null between blows. */
export function blowOf(s: BlowState, ask: { watts: AskPart; rpm: AskPart }): { say: string; clock: string; good: boolean } | null {
  const a = s.boss?.attack;
  if (!a || s.t < a.at || s.t > a.end) return null;
  const word = ask.watts.word || ask.rpm.word || 'Hold the target';
  if (s.t < a.hit) {
    const clear = s.cue.on || s.cue.settling || RECOVERY.has(s.seg.pace);
    return clear ? { say: 'Blow coming', clock: 'Hold it', good: true } : { say: word, clock: 'to dodge', good: false };
  }
  const near = (kind: string) => s.fx.some((f) => f.kind === kind && f.at > a.hit - 0.1 && f.at < a.hit + 0.2);
  if (near('hurt')) return { say: 'It hit you', clock: word === 'Hold the target' ? word : word + ' to dodge', good: false };
  return near('dodge') ? { say: 'Dodged', clock: 'On target', good: true } : null;
}

/** The zone: the soul that rides free here, the one that rides heaviest, and the next zone once it is near. */
export type Zone = { suit: Soul; word: string; avoid: Soul; next: { suit: Soul; inS: number } | null };
/** Seconds ahead of a change the next zone is named. */
const NEXT_S = 12;
export function zoneOf(v: V8View, stageLeft: number): Zone | null {
  if (!v.demand) return null;
  const n = nextSuits(v),
    inS = n.inS ?? stageLeft;
  const next = n.suits[0] && n.suits[0] !== v.demand && inS <= NEXT_S ? { suit: n.suits[0], inS } : null;
  return { suit: v.demand, word: v.demand + (roomOf(v) ? ' plate' : ' zone'), avoid: OPPOSITE[v.demand], next };
}

/** The suits the Demand turns to next (three at most), and the seconds to that change when it isn't the stage's end. */
export function nextSuits(v: V8View): { suits: Soul[]; inS: number | null } {
  const a = v.arena;
  if (a && a.phase !== 'done') return { suits: a.plates.slice(a.plate + 1).map((p) => p.suit).slice(0, 3), inS: a.plate < a.count ? a.bellS : null };
  return { suits: v.sequence.slice(v.seqI + 1, v.seqI + 4), inS: null };
}

/** The sim counts a plain cut as about 1; everything he hits for is shown as ten times that, in whole numbers. */
export const shownHit = (n: number) => Math.max(1, Math.round(n * 10));
/** What one of his cuts is worth here, the build's strikes counted in (`full`: what it becomes once its load is ridden,
 *  when that is worth more). */
export function powerOf(v: V8View): { text: string; full?: string } {
  const text = String(shownHit(v.power));
  return !v.strain.slack && v.strain.loaded > 0 && v.edgeFull - v.edge > 0.15 ? { text, full: String(shownHit(v.power + v.edgeFull - v.edge)) } : { text };
}

/** The ask's watts: one number. Under a steady or interval effort it is the plan plus the Strain the trainer carries. */
export function wattsOf(v: V8View, c: { minW: number; maxW: number }, easy: boolean): string {
  if (easy) return '≤' + c.maxW;
  return v.strain.eligible ? String(v.strain.targetW) : c.minW + '+';
}

/**
 * One number of the ask: what the rider does now, what is asked, which way to move it (0: leave it) and the word for
 * that. `now`, `lo` and `hi` place it on its gauge (null: open on that side). `calm`: the ask has only just risen and the
 * trainer is still building up to it, so the number points the way without calling him late.
 */
export type AskPart = { live: string; target: string; move: -1 | 0 | 1; word: string; calm?: boolean; now: number; lo: number | null; hi: number | null };
type AskCue = { on: boolean; settling?: boolean; fix: string; rpm: number; low: number; high: number | null; minW: number; maxW: number };
/**
 * The ask as two live numbers. The sim's own verdict picks the one to move (its tolerances, never a second opinion
 * here); a load being let go asks for the watts back even while the plan's cue is met.
 */
export function askParts(v: V8View, c: AskCue, power: number, easy: boolean): { watts: AskPart; rpm: AskPart; on: boolean } {
  const letGo = strainTagOf(v)?.state === 'under';
  const w = c.fix === 'Push' ? 1 : c.fix === 'Ease off' ? -1 : 0,
    r = c.fix === 'Spin up' || c.fix === 'Pedal' ? 1 : c.fix === 'Slow spin' ? -1 : 0;
  const watts = Math.max(0, Math.round(power || 0)),
    rpm = Math.max(0, Math.round(c.rpm || 0));
  const mw = c.on ? (letGo ? 1 : 0) : w,
    mr = c.on ? 0 : r;
  // (easing off is instant, and a standing crank is never on its way)
  const calm = !!c.settling && c.fix !== 'Pedal';
  return {
    on: c.on && !letGo,
    watts: { live: String(watts), target: wattsOf(v, c, easy), move: mw, word: mw > 0 ? (calm ? '' : 'Push') : mw < 0 ? 'Relax' : '', calm: calm && mw > 0, now: watts, lo: easy ? null : v.strain.eligible ? v.strain.targetW : c.minW, hi: easy ? c.maxW : null },
    rpm: { live: String(rpm), target: c.low + (c.high ? '–' + c.high : '+'), move: mr, word: c.fix === 'Pedal' && mr ? 'Pedal' : mr > 0 ? (calm ? '' : 'Faster') : mr < 0 ? 'Slower' : '', calm: calm && mr > 0, now: rpm, lo: c.low, hi: c.high },
  };
}

export type StrainBeat = { kind: 'notch'; n: number } | { kind: 'ease' } | { kind: 'slip' } | { kind: 'arm' };
/**
 * Reads the load's beats off consecutive snapshots: a notch biting as the ramp climbs, an ease, the auto-slip, a
 * re-arm. One watcher per reader (the HUD's flash, the sound).
 */
export function createStrainWatch() {
  let last: { t: number; applied: number; notch: number; slack: boolean; slip: number } | null = null;
  return (v: V8View, t: number): StrainBeat | null => {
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
  return (v: V8View, t: number): HeavyBeat | null => {
    const was = last;
    last = { t, id: v.heavy?.id ?? 0, landed: v.heavy?.landed ?? 0, felled: v.felled?.id ?? 0 };
    if (!was || t < was.t || t - was.t > 0.5) return null;
    if (last.felled !== was.felled) return v.felled!.by === 'past' ? 'past' : 'break';
    if (last.id !== was.id) return last.id ? 'plant' : null;
    return last.landed > was.landed ? 'hew' : null;
  };
}
