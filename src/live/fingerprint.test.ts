// A game's fingerprints in live/build.json, from real (tiny) live builds: riders are offered an update when one changes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, type Rolldown } from 'vite';
import { liveBuildPlugin, type LiveBuildInfo } from '../../scripts/live/vitePlugin';

const picture = (fill: string) => Buffer.alloc(5000, fill); // past Vite's inlining limit, so it becomes a file
const SAME = {
  'src/main.tsx': 'export {};',
  'src/games/a/index.ts': `export const module = { id: 'a', loadRenderer: () => import('./render') };`,
  'src/games/a/render.ts': `import one from './one.png'; import two from './two.png'; import { sky } from './sky'; import { tint } from '../kit/tint';
    export const mount = () => [one, two, sky, tint, new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })];`,
  'src/games/a/sky.ts': `import deep from './deep.png'; export const sky = [deep];`,
  'src/games/a/worker.ts': `self.postMessage('one');`,
  'src/games/kit/tint.ts': `export const tint = '#123456';`,
  'src/games/a/one.png': picture('1'),
  'src/games/a/two.png': picture('2'),
  'src/games/a/deep.png': picture('3'),
};

let root = '';
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'live-fingerprint-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Game a's fingerprints with `changed` files; `readLast` is the picture whose file is read after the others. */
async function fingerprints(changed: Partial<typeof SAME> = {}, { readLast = 'two.png', base = 'https://c-1.example/' } = {}) {
  for (const [path, content] of Object.entries({ ...SAME, ...changed })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  const { output } = await build({
    configFile: false, root, base, logLevel: 'silent',
    plugins: [
      { name: 'read-last', enforce: 'pre', async load(id) { if (id.includes(readLast)) await new Promise((done) => setTimeout(done, 60)); return null; } },
      liveBuildPlugin({ root, base, gameIds: ['a'], sharedExports: {} }),
    ],
    build: { write: false, rollupOptions: { preserveEntrySignatures: 'exports-only', input: { 'game-a': join(root, 'src/games/a/index.ts'), main: join(root, 'src/main.tsx') } } },
  }) as Rolldown.RolldownOutput;
  const info = output.find((f) => f.fileName === 'live/build.json');
  if (info?.type !== 'asset') throw new Error('the build wrote no live/build.json');
  const { sim, render } = (JSON.parse(String(info.source)) as LiveBuildInfo).games.a;
  return { sim, render };
}

describe('live fingerprints', () => {
  let same: Awaited<ReturnType<typeof fingerprints>>;
  beforeAll(async () => { same = await fingerprints(); });

  it.each(['one.png', 'deep.png'])('stay the same when nothing changed, with %s read last and another version URL', async (readLast) => {
    expect(await fingerprints({}, { readLast, base: 'https://c-2.example/' })).toEqual(same);
  });

  it('stay the same when two pictures hold the same bytes, whichever is read last', async () => {
    const twins = { 'src/games/a/two.png': picture('1') };
    expect(await fingerprints(twins, { readLast: 'one.png' })).toEqual(await fingerprints(twins, { readLast: 'two.png' }));
  });

  it.each<[string, Partial<typeof SAME>]>([
    ['a picture changes under the same name', { 'src/games/a/one.png': picture('9') }],
    ['two pictures swap', { 'src/games/a/one.png': picture('2'), 'src/games/a/two.png': picture('1') }],
    ['a worker changes', { 'src/games/a/worker.ts': `self.postMessage('two');` }],
    ['a picture changes that another file of the art imports', { 'src/games/a/deep.png': picture('9') }],
    ['a shared file changes', { 'src/games/kit/tint.ts': `export const tint = '#654321';` }],
  ])('change the art when %s', async (_what, changed) => {
    const now = await fingerprints(changed);
    expect(now.render).not.toBe(same.render);
    expect(now.sim).toBe(same.sim);
  });
});
