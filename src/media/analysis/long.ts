import { ANALYSIS_SR, type SongAnalysis } from '../types';
import { cutSong, sameSound } from '../player/cut';
import { analyzePartsInWorker } from './client';

/** From here on a song is analysed in parts: an hour decoded whole is 1.4 GB of raw sound, and an iPad ends the page. */
export const LONG_SONG_S = 900;
const PART_S = 60, SEAM = 1000; // samples at the seam that both parts have

/**
 * The analysis of a long MP3 or WAV, decoded a minute at a time: the same as that of the whole song. Null: do it the usual way, because the song
 * is not long, its file is not surely understood, or a part does not sound like the file's own opening or like the part before it where they meet.
 */
export async function analyzeLong(file: ArrayBuffer, progress?: (p: number, stage: string) => void): Promise<SongAnalysis | null> {
  const cut = cutSong(new Uint8Array(file), LONG_SONG_S); if (!cut) return null;
  const sr = ANALYSIS_SR, ctx = new OfflineAudioContext(1, 1, sr);
  /** Sound from `fromS`, and all that was decoded after it. */
  const decode = async (startS: number, endS: number) => {
    const { data, fromS } = cut.piece(startS, endS, sr);
    return mono(await ctx.decodeAudioData(data)).subarray(Math.round((startS - fromS) * sr));
  };
  try {
    const opening = mono(await ctx.decodeAudioData(cut.opening(5))).subarray(3 * sr, 4 * sr);
    if (!sameSound(opening, (await decode(3, 4)).subarray(0, sr))) return null;
    const parts = Math.floor(cut.durationS / PART_S); // the last one takes the rest
    let after: Float32Array | null = null; // the sound just behind the last part
    const analysis = await analyzePartsInWorker(async (i) => {
      if (i === parts) return null;
      const start = i * PART_S, end = start + PART_S, pcm = await decode(start, i < parts - 1 ? end : cut.durationS);
      if (after && !sameSound(after, pcm.subarray(0, after.length))) throw new Error('The parts do not fit.');
      if (i === parts - 1) return pcm.slice();
      after = pcm.slice(PART_S * sr, PART_S * sr + SEAM); if (after.length < SEAM) throw new Error('A part is too short.');
      return pcm.slice(0, PART_S * sr);
    }, parts, sr, progress);
    return { ...analysis, cut: true };
  } catch { return null; }
}

function mono(buf: AudioBuffer): Float32Array {
  const n = buf.length, ch = buf.numberOfChannels, pcm = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) pcm[i] += d[i] / ch; }
  return pcm;
}
