import { streamBufferS } from './buffer';

interface MediaServerConfig { enabled: boolean; url: string; token: string; bufferS: number }
const KEY = 'wattcade.media.server';
const listeners = new Set<() => void>();
export function mediaServerConfig(): MediaServerConfig {
  let saved: Partial<MediaServerConfig> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed;
  } catch { /* unreadable settings: start from the defaults */ }
  return { enabled: saved.enabled === true, url: typeof saved.url === 'string' ? saved.url : '/media-resolver',
    token: typeof saved.token === 'string' ? saved.token : '', bufferS: streamBufferS(saved.bufferS) };
}
export function saveMediaServerConfig(c: MediaServerConfig): void {
  localStorage.setItem(KEY, JSON.stringify(c));
  for (const cb of listeners) cb();
}
export function subscribeMediaServer(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }
