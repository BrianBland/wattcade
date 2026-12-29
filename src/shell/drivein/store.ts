// Drive-In state shared by the lobby menu button, the channel keys and the screen component. Persisted per rider.
import type { Button } from '../../contracts';
import { allBad, clearBad, DEFAULT_SAVED, flip, initialDial, markBad, parseSaved, storageKey, tryAlone, type Dial } from './channels';

interface DriveInState { profileId: string | null; on: boolean; sound: boolean; dial: Dial; /** bumps on every flip so the screen can play its effects */ flips: number;
  /** bumps when a channel is tried again while none works: no flip, so no effects */ tries: number }

let st: DriveInState = { profileId: null, on: false, sound: false, dial: initialDial(), flips: 0, tries: 0 };
let visible = false;
/**
 * No connection: every channel has failed. Then one channel at a time is tried, `waitMs` apart, until one plays, and the
 * dial goes back to `home`, the rider's channel. Those that had failed before (`dead`, while others played) stay skipped;
 * the others are back on the dial.
 */
let dead: readonly string[] = [], home = st.dial.id, waits = 0, wait: ReturnType<typeof setTimeout> | undefined;
const waitMs = (n: number) => Math.min(15_000, 5000 * n);
/** No channel works for now (then a failure is no news). */
export const waiting = (): boolean => waits > 0;
const connected = () => { waits = 0; clearTimeout(wait); };
const subs = new Set<() => void>();
const emit = () => { for (const f of [...subs]) f(); };
const save = () => {
  if (!st.profileId) return;
  try { localStorage.setItem(storageKey(st.profileId), JSON.stringify({ on: st.on, ch: st.dial.id, sound: st.sound })); } catch { /* private mode */ }
};
const set = (p: Partial<DriveInState>) => { st = { ...st, ...p }; save(); emit(); };

export const getDriveIn = (): Readonly<DriveInState> => st;
export function subscribeDriveIn(cb: () => void): () => void { subs.add(cb); return () => { subs.delete(cb); }; }

/** Switch rider: restore their on/off, last channel and sound choice (guest = off). */
export function loadDriveIn(profileId: string | null): void {
  let saved = DEFAULT_SAVED;
  if (profileId) { try { saved = parseSaved(localStorage.getItem(storageKey(profileId))); } catch { /* ignore */ } }
  connected(); dead = [];
  st = { ...st, profileId, on: saved.on, sound: saved.sound, dial: initialDial(saved.ch) }; home = st.dial.id;
  emit();
}
export function toggleDriveIn(): boolean { connected(); dead = []; set({ on: !st.on, dial: clearBad(st.dial) }); return st.on; }
export function setDriveInSound(sound: boolean): void { if (sound !== st.sound) set({ sound }); }
/** Next (+1) / previous (-1) channel. */
export function flipChannel(dir: 1 | -1): void {
  const dial = waits ? tryAlone(st.dial, dead, dir) : flip(st.dial, dir);
  clearTimeout(wait); home = dial.id;
  set({ dial, flips: st.flips + 1, tries: st.tries + (waits ? 1 : 0) });
}
/** The channel keeps failing: mark it unavailable and move on. */
export function skipBadChannel(): void {
  const dial = markBad(st.dial, st.dial.id);
  if (!allBad(dial)) { set({ dial: flip(dial, 1), flips: st.flips + 1 }); return; }
  set({ dial });
  clearTimeout(wait);
  wait = setTimeout(() => set({ dial: tryAlone(st.dial, dead), tries: st.tries + 1 }), waitMs(++waits));
}
/** A channel plays: the connection is there, so whatever fails from now on is the channel's fault. */
export function channelPlays(): void {
  if (waits) { connected(); set({ dial: { id: home, bad: dead } }); } else { dead = st.dial.bad; home = st.dial.id; }
}

/** The screen is showing (the lobby menu screen is up). Set by the App. */
export function setDriveInVisible(v: boolean): void { if (v !== visible) { visible = v; emit(); } }
const driveInActive = (): boolean => st.on && visible;

/** Controller: Y = next, Z = previous. Returns true if the press set had a channel key and it was used (so it neither wakes the menus nor navigates). */
export function handleChannelPress(pressed: ReadonlySet<Button>): boolean {
  if (!driveInActive()) return false;
  const y = pressed.has('y'), z = pressed.has('z');
  if (y === z) return false;
  flipChannel(y ? 1 : -1);
  return true;
}
