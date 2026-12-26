import { MAX_STREAM_DURATION_S } from './limits';
import type { SongMeta } from '../library/store';
export type OnlineProvider = 'youtube' | 'soundcloud';
interface ResolverConfig { url: string; token: string }
import { mediaServerConfig } from './config';
import { measureMedia, type MediaTimings } from './timing';

async function resolverRequest(config: ResolverConfig, route: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const base = new URL(config.url.replace(/\/$/, '') + '/', location.origin);
  if (!['https:', 'http:'].includes(base.protocol)) throw new Error('Use an HTTP or HTTPS resolver URL.');
  const r = await fetch(new URL(route, base), { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}) },
    body: JSON.stringify(body) });
  if (!r.ok) {
    let error = `Audio resolver failed (${r.status})`;
    try { error = (await r.json()).error ?? error; } catch { /* proxy returned HTML */ }
    throw Object.assign(new Error(error), { status: r.status });
  }
  return r;
}
export async function searchOnline(provider: OnlineProvider, query: string, config = mediaServerConfig(), signal?: AbortSignal): Promise<SongMeta[]> {
  let r: Response | undefined;
  for (let attempt = 0; ; attempt++) {
    try { r = await resolverRequest(config, 'search', { provider, query }, signal); break; }
    catch (e) {
      if ((e as { status?: number }).status !== 429 || attempt >= 3 || signal?.aborted) throw e;
      await new Promise<void>((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(new DOMException('Search cancelled', 'AbortError')); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, 250 * (attempt + 1));
        signal?.addEventListener('abort', abort, { once: true });
      });
    }
  }
  const body = await r.json();
  if (!Array.isArray(body.tracks)) throw new Error('Invalid audio resolver response.');
  return body.tracks.map((t: any) => {
    if (t.source !== provider || !String(t.id).startsWith(`${provider}:`) || typeof t.title !== 'string'
        || typeof t.durationS !== 'number' || !Number.isFinite(t.durationS) || t.durationS <= 0 || t.durationS > MAX_STREAM_DURATION_S
        || typeof t.artist !== 'string' || typeof t.pageUrl !== 'string' || !t.pageUrl.startsWith('https://')) throw new Error('Invalid online track.');
    return { id: t.id, source: t.source, title: t.title, artist: t.artist, durationS: t.durationS,
      sourceUrl: t.pageUrl, addedAt: 0, status: 'remote', credit: { text: `via ${provider === 'youtube' ? 'YouTube' : 'SoundCloud'}`, url: t.pageUrl } };
  });
}
export async function checkMediaServer(config = mediaServerConfig()): Promise<{ name: string }> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000);
  try {
    const r = await resolverRequest(config, 'health', {}, controller.signal), data = await r.json();
    if (data.api !== 2 || data.capabilities?.ranges !== true) throw new Error('Media server needs an update (ranged audio API v2).');
    return { name: data.name };
  } finally { clearTimeout(timer); }
}
/** This browser failed to decode a FLAC window: ask for WAV until the page is reloaded. */
let wavOnly = false;
/** Fetch and decode one window of a streamed song. Asks for FLAC; a media server from before FLAC answers with WAV. */
export async function loadAudioWindow(song: SongMeta, startS: number, durationS: number, decode: (data: ArrayBuffer) => Promise<AudioBuffer>,
  config = mediaServerConfig(), signal?: AbortSignal, timings?: MediaTimings): Promise<AudioBuffer> {
  if (!config.enabled || !song.sourceUrl) throw new Error('Connect a media server to load online music.');
  const load = (format?: 'flac') => measureMedia(timings, 'fetch', async () => {
    const r = await resolverRequest(config, 'chunk', { url: song.sourceUrl, startS, durationS, format }, signal);
    const type = /^audio\/(wav|flac)\b/.exec(r.headers.get('Content-Type') ?? '')?.[1];
    if (!type) throw new Error('Media server did not return a WAV or FLAC audio range.');
    return { type, data: await r.arrayBuffer() };
  });
  const decoded = (data: ArrayBuffer) => measureMedia(timings, 'decode', () => decode(data));
  if (!wavOnly) {
    const { type, data } = await load('flac');
    try { return await decoded(data); } catch (e) { if (type !== 'flac') throw e; wavOnly = true; }
  }
  return decoded((await load()).data);
}
