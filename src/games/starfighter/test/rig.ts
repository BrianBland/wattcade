import { createGameSession, testProfile, NullInput, TuningRegistry, type InputSource } from '../../../core';
import { synthTimeline } from '../../../media/synth/queue';
import { module } from '../index';
import type { SfSave, SfSnapshot } from '../sim/types';
import type { MediaTimeline } from '../../../contracts';

export const longMusic = () => synthTimeline({ style: 'mixed', songs: 20, seed: 1 });
/** A Starfighter session past its hangar, with short ways to step it and look at it. */
export function rig(opts: Record<string, unknown> = {}, script = 'z2', timeline?: MediaTimeline, raw?: Record<string, unknown>, input: InputSource = new NullInput()) {
  const profile = testProfile(); if (raw) profile.gameData.starfighter = raw;
  let saved: SfSave | undefined;
  const tuning = new TuningRegistry({ profileId: profile.id, storage: null });
  const s = createGameSession({ game: module, profile, input, fake: { script }, seed: 3,
    simOpts: { skipHangar: true, ...opts }, ...(timeline ? { media: { timeline } } : {}), tuningRegistry: tuning, onSave: d => { saved = d as SfSave; } });
  return { s, profile, snap: () => s.sim.snapshot() as SfSnapshot, saved: () => saved!, seconds: (secs: number) => s.step(Math.round(secs * 30)) };
}
