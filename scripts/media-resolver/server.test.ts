import { afterEach, expect, it } from 'vitest';
import { resolverServer } from './server';
import type { AddressInfo } from 'node:net';
const servers: ReturnType<typeof resolverServer>[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()); }))); });
it('serves browser-search and audio requests with origin/token protection and useful errors', async () => {
  const server = resolverServer({ origin: 'http://localhost:5173', token: 'test-token', search: async () => [],
    extractRange: async (url, start, duration) => { expect(url).toContain('youtu.be'); expect([start, duration]).toEqual([28, 34]); return Buffer.from('WAV'); } });
  servers.push(server); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = { Origin: 'http://localhost:5173', Authorization: 'Bearer test-token', 'Content-Type': 'application/json' };
  expect((await fetch(base + '/chunk', { method: 'OPTIONS', headers })).status).toBe(204);
  expect((await fetch(base + '/search', { method: 'POST', headers: { ...headers, Origin: 'https://evil.test' }, body: '{}' })).status).toBe(403);
  expect((await fetch(base + '/chunk', { method: 'POST', headers: { ...headers, Authorization: 'wrong' }, body: '{}' })).status).toBe(401);
  const search = await fetch(base + '/search', { method: 'POST', headers, body: JSON.stringify({ provider: 'youtube', query: 'test' }) });
  expect(await search.json()).toEqual({ tracks: [] });
  expect(search.headers.get('Access-Control-Allow-Origin')).toBe(headers.Origin);
  const health = await fetch(base + '/health', { method: 'POST', headers, body: '{}' });
  expect(await health.json()).toMatchObject({ api: 2, capabilities: { ranges: true } });
  const chunk = await fetch(base + '/chunk', { method: 'POST', headers, body: JSON.stringify({ url: 'https://youtu.be/BaW_jenozKc', startS: 28, durationS: 34 }) });
  expect(chunk.headers.get('Content-Type')).toBe('audio/wav'); expect(await chunk.text()).toBe('WAV'); expect(chunk.headers.get('Cache-Control')).toBe('no-store');
  expect((await fetch(base + '/chunk', { method: 'POST', headers, body: JSON.stringify({ url: 'https://youtu.be/BaW_jenozKc' }) })).status).toBe(400);
});
it('serves FLAC only when a request asks for it, and WAV to apps that do not', async () => {
  const server = resolverServer({ origin: 'http://localhost:5173', extractRange: async (_url, _start, _duration, _run, _signal, format) => Buffer.from(`${format} bytes`) });
  servers.push(server); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const chunk = async (extra: object) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/chunk`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://youtu.be/BaW_jenozKc', startS: 28, durationS: 34, ...extra }) });
    return [r.headers.get('Content-Type'), r.headers.get('Content-Length'), await r.text()];
  };
  expect(await chunk({ format: 'flac' })).toEqual(['audio/flac', '10', 'flac bytes']);
  for (const extra of [{}, { format: 'wav' }, { format: 'exe' }, { format: ['flac'] }]) expect(await chunk(extra)).toEqual(['audio/wav', '9', 'wav bytes']);
});
it('runs two ranges concurrently and releases their slots when the browser cancels', async () => {
  let started!: () => void, cancelled!: () => void;
  const bothStarted = new Promise<void>(r => { started = r; });
  const bothCancelled = new Promise<void>(r => { cancelled = r; });
  let active = 0, aborted = 0;
  const server = resolverServer({ origin: 'http://localhost:5173', search: async () => [],
    extractRange: async (_url, _start, _duration, _run, signal) => new Promise((_resolve, reject) => {
      if (++active === 2) started();
      signal!.addEventListener('abort', () => {
        reject(new Error('cancelled'));
        if (++aborted === 2) cancelled();
      }, { once: true });
    }) });
  servers.push(server); await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = { 'Content-Type': 'application/json' };
  const abort = new AbortController();
  const requests = [0, 28].map(startS => fetch(base + '/chunk', { method: 'POST', headers, signal: abort.signal,
    body: JSON.stringify({ url: 'https://youtu.be/BaW_jenozKc', startS, durationS: 32 }) }).catch(() => null));
  await bothStarted;
  expect((await fetch(base + '/chunk', { method: 'POST', headers, body: '{}' })).status).toBe(429);
  abort.abort(); await Promise.all(requests); await bothCancelled;
  const search = await fetch(base + '/search', { method: 'POST', headers, body: JSON.stringify({ provider: 'youtube', query: 'next' }) });
  expect(search.status).toBe(200); expect(aborted).toBe(2);
});
