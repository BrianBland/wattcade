import { createGameSession, NullInput, testProfile } from '../../../core';
import type { InputState, Profile } from '../../../contracts';
import { module } from '../index';
import type { FullSendSnapshot } from '../sim/sim';

export const idle: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
/** A ride on the fake bike. `store` is the rider's save: read at the start, written back whenever the game saves. */
export function ride(script: string, simOpts: Record<string, unknown>, o: { input?: () => InputState; store?: { data?: unknown }; profile?: Profile } = {}) {
  const profile = o.profile ?? testProfile(), store = o.store ?? {};
  if (store.data) profile.gameData = { fullsend: store.data };
  const s = createGameSession({ game: module, profile, input: o.input ? { beginTick() {}, state: o.input } : new NullInput(), fake: { script }, simOpts, seed: 3, onSave: (d) => { store.data = d; } });
  return { s, snap: () => s.sim.snapshot() as FullSendSnapshot };
}
