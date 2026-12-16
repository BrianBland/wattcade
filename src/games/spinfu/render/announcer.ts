import { ambientDucked, audioOut, claimAudioVoice, soundEnabled } from '../../../audio/sfx';
import reelUrl from './announcer.mp3?url';
import { calls } from './calls';

/** One voice at a time. A late shout would give the rider the wrong cue, so never queue one. */
export class Announcer {
  private readonly request = new AbortController();
  private loading?: Promise<void>;
  private reel?: AudioBuffer;
  private speaking?: AudioBufferSourceNode;
  private nextCallAt = 0;
  private readonly nextTake = new Map<string, number>();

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

  play(text: string, intensity: number): void {
    if (!this.reel || this.speaking) return;
    const key = text.replace(/!+$/, '');
    const takes = calls.get(key);
    if (!takes) return;
    const graph = audioOut();
    if (!graph || graph.ducked || graph.ctx.currentTime < this.nextCallAt) return;
    const { ctx, out } = graph;
    const index = this.nextTake.get(key) ?? 0;
    const [offset, duration] = takes[index];
    // Leave the initial taiko hit clear so the first consonant cuts through.
    const lead = 0.075;
    const start = ctx.currentTime + lead;
    if (!claimAudioVoice(duration + lead, true)) return;
    this.nextTake.set(key, (index + 1) % takes.length);
    this.nextCallAt = start + Math.max(0.65, duration);

    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = this.reel;
    gain.gain.value = 0.45 + intensity * 0.15;
    source.connect(gain);
    gain.connect(out);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (this.speaking === source) this.speaking = undefined;
    };
    this.speaking = source;
    source.start(start, offset, duration);
  }

  private stop(): void {
    this.speaking?.stop();
    this.speaking = undefined;
  }

  dispose(): void {
    this.request.abort();
    this.stop();
    this.reel = undefined;
  }
}
