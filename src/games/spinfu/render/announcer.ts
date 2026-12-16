import { ambientDucked, audioOut, claimAudioVoice, soundEnabled } from '../../../audio/sfx';
import type { AudioCue, ShowPhase } from '../sim/types';
import reelUrl from './announcer.mp3?url';
import { calls } from './calls';

// A boss defeat can emit guard break, K.O. and grade together. Give that moment one line.
const commentary = new Set(['STRIKE', 'SPARE', 'GUARD BROKEN']);
function priority(key: string): number {
  if (commentary.has(key)) return 0;
  switch (key) {
    case 'SPIN FU': return 1;
    case 'GO FAST': case 'NEW RECORD': return 2;
    case 'NEW BEST': case 'PERFECT': case 'SUPER': case 'CLEAR': return 3;
    default: return 4; // Specific act finishes, reveals and effort instructions.
  }
}

export function chooseCall(fresh: readonly AudioCue[], phase: ShowPhase, remaining = Infinity) {
  let best: { key: string; intensity: number; incidental: boolean } | undefined;
  for (const cue of fresh) {
    if (cue.kind === 'curtain' && phase === 'intro') {
      best ??= { key: 'SPIN FU', intensity: 1, incidental: false };
      continue;
    }
    if ((cue.kind !== 'announce' && cue.kind !== 'mid_rush') || !cue.text) continue;
    let key = cue.text.replace(/!+$/, '');
    // The bowling intro invites the rider to play. Save the first strike for when they earn it.
    if (key === 'STRIKE' && (phase === 'transition' || phase === 'intro')) key = 'BOWLING';
    // Leave room for the grade instead of starting a throwaway line right at the buzzer.
    const incidental = commentary.has(key);
    if (incidental && remaining < 2) continue;
    if (!best || priority(key) > priority(best.key)) {
      best = { key, incidental, intensity: cue.intensity ?? (cue.kind === 'mid_rush' ? 0.95 : 0.8) };
    }
  }
  return best;
}

/** Use every read before reshuffling. Keep the last one out of the first draw of the next bag. */
function takeOrder(count: number, last?: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (count > 1 && order[0] === last) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

/** One voice at a time. A late shout would give the rider the wrong cue, so never queue one. */
export class Announcer {
  private readonly request = new AbortController();
  private loading?: Promise<void>;
  private reel?: AudioBuffer;
  private speaking?: { source: AudioBufferSourceNode; gain: GainNode; key: string };
  private nextCommentAt = 0;
  private lastRecordAt = -Infinity;
  private readonly bags = new Map<string, number[]>();

  /** Also called on frames after mount, since Bluefy may still be waiting for an unlock gesture. */
  sync(): Promise<void> | undefined {
    if (this.request.signal.aborted) return;
    if (!soundEnabled() || ambientDucked()) {
      this.stop();
      return;
    }
    if (!this.loading) {
      const graph = audioOut();
      if (graph) this.loading = this.load(graph.ctx);
    }
    return this.loading;
  }

  private async load(ctx: AudioContext): Promise<void> {
    const { signal } = this.request;
    try {
      const response = await fetch(reelUrl, { signal });
      if (!response.ok) return;
      const reel = await ctx.decodeAudioData(await response.arrayBuffer());
      if (!signal.aborted) this.reel = reel;
    } catch {
      // Offline, unsupported decoder or unmounted. Banners, brass and whistles still land on time.
    }
  }

  /** Seconds to leave space in the mix, or zero if this cue stays instrumental. */
  play(text: string, intensity: number): number {
    if (!this.reel) return 0;
    const key = text.replace(/!+$/, '');
    const takes = calls.get(key);
    if (!takes) return 0;
    const graph = audioOut();
    if (!graph || graph.ducked) return 0;
    const { ctx, out } = graph;
    const now = ctx.currentTime;
    if (commentary.has(key) && now < this.nextCommentAt) return 0;
    // If the host just celebrated the record mid-act, let the grade fanfare close it.
    if (key === 'NEW BEST' && now - this.lastRecordAt < 8) return 0;
    if (this.speaking && priority(key) <= priority(this.speaking.key)) return 0;

    const order = this.bags.get(key) ?? takeOrder(takes.length);
    const index = order[0];
    const [offset, duration] = takes[index];
    const lead = key === 'SPIN FU' ? 0.02 : 0.075;
    if (!claimAudioVoice(duration + lead, true)) return 0;
    this.bags.set(key, order.length > 1 ? order.slice(1) : takeOrder(takes.length, index));
    // Let the pins and the crowd tell most of the story. Leave breathing room after any call.
    this.nextCommentAt = Math.max(this.nextCommentAt, now + (commentary.has(key) ? 10 : duration + 2));
    if (key === 'NEW RECORD') this.lastRecordAt = now;
    if (this.speaking) {
      const { source, gain } = this.speaking;
      gain.gain.setTargetAtTime(0, now, 0.006);
      source.stop(now + 0.025);
    }

    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = this.reel;
    gain.gain.value = 0.45 + intensity * 0.15;
    source.connect(gain);
    gain.connect(out);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (this.speaking?.source === source) this.speaking = undefined;
    };
    this.speaking = { source, gain, key };
    source.start(now + lead, offset, duration);
    return duration + lead;
  }

  private stop(): void {
    this.speaking?.source.stop();
    this.speaking = undefined;
  }

  dispose(): void {
    this.request.abort();
    this.stop();
    this.reel = undefined;
  }
}
