import type { SongMeta } from '../library/store';
import { CONTEXT_S } from './rolling';

type Decode = (data: ArrayBuffer) => Promise<AudioBuffer>;

/**
 * What the media server sent for the opening of the last online mix, so a restart, or the same mix again, decodes it
 * instead of downloading it again. Never saved to disk, and only until another mix or another game takes its place.
 * Blobs, not ArrayBuffers: the browser holds them outside the page's own memory, and decoding empties the bytes it is given.
 */
export class MixOpening {
  /** Seconds of each song (by id) that belong to the opening. */
  private wanted = new Map<string, number>();
  private pieces = new Map<string, { id: string; startS: number; sent: Blob }>();
  private wants(id: string, startS: number) { return startS + CONTEXT_S < (this.wanted.get(id) ?? 0); }

  /** The mix is now `songs`: keep what falls in its first `seconds`, let go of everything else. */
  mix(songs: readonly SongMeta[], seconds: number): void {
    this.wanted.clear();
    for (const s of songs) {
      if (seconds <= 0) break;
      if (s.sourceUrl) this.wanted.set(s.id, Math.max(seconds, this.wanted.get(s.id) ?? 0));
      seconds -= s.durationS;
    }
    for (const [key, p] of this.pieces) if (!this.wants(p.id, p.startS)) this.pieces.delete(key);
  }
  clear(): void { this.mix([], 0); }

  /** One decoded piece: from here if it is kept, else through `load`, which downloads it and decodes it with what it is given. */
  async piece({ id }: SongMeta, startS: number, durationS: number, decode: Decode, load: (decode: Decode) => Promise<AudioBuffer>): Promise<AudioBuffer> {
    const key = `${id} ${startS} ${durationS}`, kept = this.pieces.get(key);
    if (kept) {
      try { return await decode(await kept.sent.arrayBuffer()); } catch { this.pieces.delete(key); } // lost or unreadable: download it
    }
    let sent: Blob | undefined;
    const buffer = await load((data) => { if (this.wants(id, startS)) sent = new Blob([data]); return decode(data); });
    // A piece that stops short, or does not decode, has to come from the server again.
    if (sent && this.wants(id, startS) && buffer.duration > durationS - 1) this.pieces.set(key, { id, startS, sent });
    return buffer;
  }
}
