import type { State } from '../sim/game';
import { passTimes, type Reel } from '../sim/reel';
import type { Rune } from '../sim/types';
import { hiss, thud, toll, type Note } from './music';

// Reel sounds as pure note lists (audio.ts voices them, one composite per reel). The ticks come from
// the same strip timing the HUD draws, so every rune that crosses the payline clicks, slower and
// heavier as the reel winds down; a clunk on the stop, a rising tension tone while a set is in play,
// and a chord when the landing completes a pair (bigger for a triple or quartet).

/** Minimum gap between two ticks: the fast blur is a ratchet rattle, not a buzz. */
const TICK_GAP = 0.03;
const PAIR = [440, 554.37];
const TRIPLE = [293.66, 440, 554.37, 659.25];
const QUAD = [220, 293.66, 440, 554.37, 739.99, 880];

/** How many sockets will hold the reel's soul when it lands (itself included). */
export function setSize(s: Pick<State, 'slots' | 'reels' | 't'>, r: Reel): number {
  const target = r.strip[r.land];
  let n = 1;
  for (let j = 0; j < s.slots.length; j++) {
    if (j === r.index) continue;
    const o = s.reels?.[j];
    const spinning = o && o.stop > s.t && o !== r;
    const v: Rune | null = spinning ? (o.stop < r.stop ? o.strip[o.land] : null) : s.slots[j];
    if (v === target) n++;
  }
  return n;
}

/** The notes for one reel, relative to sim time `now` (past ticks are dropped). */
export function reelNotes(r: Reel, now: number, size: number): Note[] {
  const out: Note[] = [];
  const ticks = passTimes(r);
  let last = -Infinity;
  for (let k = 0; k < ticks.length - 1; k++) {
    const at = ticks[k] - now;
    if (at < 0 || ticks[k] - last < TICK_GAP) continue;
    last = ticks[k];
    // Late ticks (slow, readable runes) are louder and lower: each one is a decision.
    const late = Math.min(1, (ticks[k] - r.start) / Math.max(0.1, r.stop - r.start));
    const slow = late * late;
    out.push(hiss(3600 - 1400 * slow, 0.02 + 0.05 * slow, 0.012 + 0.01 * slow, at, undefined, 9));
    out.push({ wave: 'square', filter: 'lowpass', f: 1500 - 500 * slow, dur: 0.01 + 0.012 * slow, vol: 0.008 + 0.018 * slow, at });
  }
  const stop = r.stop - now;
  if (stop < 0) return out;
  // Tension: a filtered saw that climbs while the matching soul is in play.
  if (r.stake) {
    const from = Math.max(0, r.start - now);
    const top = r.stake === 4 ? 2 : 1.5;
    out.push({ wave: 'sawtooth', filter: 'lowpass', f: 196, to: 196 * top, dur: stop - from, vol: 0.03, atk: (stop - from) * 0.85, at: from, q: 4 });
    out.push({ wave: 'triangle', f: 392, to: 392 * top, dur: stop - from, vol: 0.018, atk: (stop - from) * 0.9, at: from });
  }
  // The clunk: the drum's pawl drops into the notch.
  out.push(thud(150, 0.16, 0.13, stop), hiss(1100, 0.08, 0.05, stop, 400, 3), { wave: 'square', filter: 'lowpass', f: 98, to: 70, dur: 0.08, vol: 0.05, at: stop });
  if (r.stake && r.match && r.match !== r.strip[r.land]) {
    // A tease that misses: the tension sags and the pawl drops with a dull, dead clunk.
    const top = r.stake === 4 ? 2 : 1.5;
    out.push(thud(82, 0.2, 0.22, stop), { wave: 'sawtooth', filter: 'lowpass', f: 196 * top, to: 98, dur: 0.28, vol: 0.03, at: stop, q: 2 });
    return out;
  }
  if (size >= 2) {
    const chord = size >= 4 ? QUAD : size === 3 ? TRIPLE : PAIR;
    const vol = size >= 4 ? 0.04 : size === 3 ? 0.045 : 0.04;
    const at = stop + 0.04;
    chord.forEach((f, i) => out.push({ wave: 'triangle', f, dur: 0.5 + size * 0.18, vol, at: at + i * 0.018 }));
    if (size >= 3) out.push(...toll(chord[0] * 2, 0.05, 1.2, at));
    if (size >= 4) out.push(hiss(6200, 0.05, 0.9, at, 2600, 0.7), thud(70, 0.22, 0.6, at));
  }
  return out;
}

/** The sacrifice spinning up: a breath that rises into the finisher (sim times `at` → `fire`). */
export function jackpotNotes(at: number, fire: number, now: number): Note[] {
  const from = Math.max(0, at - now),
    len = Math.max(0.05, fire - Math.max(at, now));
  return [
    { ...hiss(500, 0.08, len, from, 4200, 1.5), atk: len * 0.9 },
    { wave: 'sawtooth', filter: 'lowpass', f: 55, to: 220, dur: len, vol: 0.05, atk: len * 0.8, at: from, q: 5 },
    { wave: 'triangle', f: 146.83, to: 587.33, dur: len, vol: 0.025, atk: len * 0.7, at: from },
  ];
}
