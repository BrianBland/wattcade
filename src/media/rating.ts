import type { MediaTimeline } from '../contracts';

/** Game-neutral numbers for a queue preview (pure). Games add their own effort estimate via mediaPreview. */
interface QueueRating {
  durationS: number; songs: number; drops: number;
  bpmMin: number; bpmMax: number;
  /** 1..5 intensity stars. */
  stars: number;
}

export function rateQueue(tl: MediaTimeline): QueueRating {
  const dur = tl.durationS || 1;
  const energy = tl.intensity.length ? tl.intensity.reduce((s, x) => s + x, 0) / tl.intensity.length : 0;
  const drops = tl.sections.filter((s) => s.kind === 'drop'), dropShare = drops.reduce((s, x) => s + (x.t1 - x.t0), 0) / dur;
  const bpms = tl.songs.map((s) => s.bpm).filter((b) => b > 0);
  const score = 0.55 * energy + 0.45 * Math.min(1, dropShare * 2);
  return {
    durationS: tl.durationS, songs: tl.songs.length, drops: drops.length,
    bpmMin: bpms.length ? Math.round(Math.min(...bpms)) : 0, bpmMax: bpms.length ? Math.round(Math.max(...bpms)) : 0,
    stars: Math.max(1, Math.min(5, Math.round(1 + score * 5))),
  };
}
