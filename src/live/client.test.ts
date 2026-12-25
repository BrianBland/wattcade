import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const feedOf = (...shas: string[]) => JSON.stringify({ versions: shas.map((sha) => ({ sha, checks: 'pass' })) });
const [ONE, TWO] = [feedOf('a'), feedOf('a', 'b')];

let live: typeof import('./client').live;
let heard: ReturnType<typeof vi.fn<() => void>>;
let answers: (() => Response)[];
let asked: (RequestCache | undefined)[];
/** Answers the coming requests, one body (or status) each. */
const serve = (...bodies: (string | number)[]) => answers.push(...bodies.map((b) => () => (typeof b === 'number' ? new Response('no', { status: b }) : new Response(b))));

beforeEach(async () => {
  vi.resetModules();
  ({ live } = await import('./client'));
  heard = vi.fn(); live.subscribe(heard);
  answers = []; asked = [];
  vi.stubGlobal('fetch', async (_url: string, o?: RequestInit) => {
    asked.push(o?.cache);
    const next = answers.shift();
    if (!next) throw new Error('offline');
    return next();
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('leaves an unchanged feed alone and takes a changed one', async () => {
  serve(ONE, ONE, TWO);
  const first = await live.poll();
  expect(first?.versions.map((v) => v.sha)).toEqual(['a']);
  expect(heard).toHaveBeenCalledTimes(1);

  expect(await live.poll()).toBe(first); // the same object: not parsed again
  expect(heard).toHaveBeenCalledTimes(1);

  expect((await live.poll())?.versions.map((v) => v.sha)).toEqual(['a', 'b']);
  expect(heard).toHaveBeenCalledTimes(2);
  expect(asked).toEqual(['no-cache', 'no-cache', 'no-cache']);
});

it.each(['<html>', '{}'])('does not remember a bad body (%s)', async (bad) => {
  serve(ONE, bad, bad, ONE);
  const good = await live.poll();
  for (let i = 0; i < 2; i++) { // the same bad body again is still an error
    expect(await live.poll()).toBe(good);
    expect(live.error).not.toBe('');
  }
  expect(heard).toHaveBeenCalledTimes(2);

  await live.poll(); // back to the feed it already had: the error goes, and listeners hear of it
  expect(live.error).toBe('');
  expect(live.feed).toBe(good);
  expect(heard).toHaveBeenCalledTimes(3);
});

it.each([['an empty body', ''], ['an error status', 500]])('downloads the feed in full after %s', async (_what, bad) => {
  serve(bad, ONE);
  expect((await live.poll())?.versions).toHaveLength(1);
  expect(live.error).toBe('');
  expect(asked).toEqual(['no-cache', 'no-store']);
});

it('reports an error only when the full download fails too, once', async () => {
  serve('', '', 500, 503);
  await live.poll();
  expect(live.error).toBe('feed empty');
  await live.poll();
  expect(live.error).toBe('feed 503');
  await live.poll(); await live.poll(); // offline
  expect(live.error).toBe('offline');
  expect(heard).toHaveBeenCalledTimes(3);
  expect(asked).toHaveLength(8);

  serve(ONE);
  await live.poll();
  expect(live.error).toBe('');
  expect(heard).toHaveBeenCalledTimes(4);
});
