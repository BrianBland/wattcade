import { afterEach, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { resolverServer } from './server';
import { search } from './service';

type Job = { what: string; signal: AbortSignal; done: () => void };
let server: ReturnType<typeof resolverServer>;
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
/** A server whose searches and pieces take until `done`, or until they are stopped. */
async function rig() {
  const jobs: Job[] = [], work = <T,>(what: string, signal: AbortSignal | undefined, value: T) => new Promise<T>((resolve, reject) => {
    const over = () => jobs.splice(jobs.indexOf(job), 1), job: Job = { what, signal: signal!, done: () => { over(); resolve(value); } };
    signal?.addEventListener('abort', () => { over(); reject(new Error('stopped')); }); jobs.push(job);
  });
  server = resolverServer({ origin: 'http://localhost:5173', search: async (_p, query, _run, signal) => work(query, signal, []), extractRange: async (_url, start, _d, _run, signal) => work(`piece ${start}`, signal, Buffer.from('WAV')) });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const post = (path: string, body: object, signal?: AbortSignal) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }).then((r) => r.status, () => 'gave up');
  const running = (...what: string[]) => expect.poll(() => jobs.map((j) => j.what).sort()).toEqual(what.sort());
  return { jobs, running, find: (query: string, signal?: AbortSignal) => post('/search', { provider: 'youtube', query }, signal), piece: (startS: number) => post('/chunk', { url: 'https://youtu.be/BaW_jenozKc', startS, durationS: 32 }) };
}

it('a search gets through while another device loads its music, and pieces while two search', async () => {
  const r = await rig(), pieces = [r.piece(0), r.piece(28)]; await r.running('piece 0', 'piece 28');
  const searches = [r.find('a'), r.find('b')]; await r.running('piece 0', 'piece 28', 'a', 'b');
  expect([await r.find('c'), await r.piece(58)]).toEqual([429, 429]); // still two of each at most
  for (const j of [...r.jobs]) j.done();
  expect(await Promise.all([...pieces, ...searches])).toEqual([200, 200, 200, 200]);
});
it('stops a search the rider gave up, so it does not stand in the way of the next one', async () => {
  const r = await rig(), rider = new AbortController(), given = [r.find('a', rider.signal), r.find('b', rider.signal)]; await r.running('a', 'b');
  const { signal } = r.jobs[0]; rider.abort(); expect(await Promise.all(given)).toEqual(['gave up', 'gave up']);
  await r.running(); expect(signal.aborted).toBe(true);
  const next = r.find('c'); await r.running('c'); r.jobs[0].done(); expect(await next).toBe(200);
  const last = r.find('d'); await r.running('d'); expect(r.jobs[0].signal.aborted).toBe(false); r.jobs[0].done(); await last;
});
it('hands the stop signal on to yt-dlp', async () => {
  const { signal } = new AbortController(); let got: AbortSignal | undefined;
  await search('youtube', 'song', async (_args, _ms, s) => { got = s; return '{"entries":[]}'; }, signal);
  expect(got).toBe(signal);
});
