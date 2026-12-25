import { ANALYSIS_SR } from '../types';

/**
 * Decode any browser-playable audio file to mono PCM at `sr` (default the analysis rate). decodeAudioData
 * resamples to its context's rate, so an OfflineAudioContext at `sr` does the resampling for us.
 */
export async function decodeMono(data: ArrayBuffer, sr = ANALYSIS_SR): Promise<{ pcm: Float32Array; durationS: number }> {
  const buf = await new OfflineAudioContext(1, 1, sr).decodeAudioData(data);
  const n = buf.length, ch = buf.numberOfChannels, pcm = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) pcm[i] += d[i] / ch; }
  return { pcm, durationS: n / buf.sampleRate };
}
