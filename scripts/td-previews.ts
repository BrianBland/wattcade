// Generate selector stills with the same worker that draws seeded maps in the game.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { availableParallelism } from 'node:os';
import { chromium } from 'playwright-core';
import { build, type Plugin } from 'vite';
import { OPENING_MAPS, BAKED_LEVELS } from '../src/games/towerdefense/sim/baked';
import { launchOnGpu } from './browser';
import { importGraph } from './cards-key';

const entry = resolve('src/games/towerdefense/render3d/preview.worker.ts');
const levels = new Map(Object.values(OPENING_MAPS).map(level => [level.id + '.webp', { level, outpostCover: false }]));
levels.set('outpost-cover.webp', { level: Object.values(BAKED_LEVELS)[0], outpostCover: true });
const prefix = 'td/previews/';
/** Maps drawn at a time. Half the threads: the software WebGL behind them wants the rest (CI: 111 s with 1, 75 s with 2 or 3). */
const WORKERS = Math.min(4, Math.ceil(availableParallelism() / 2));

function previewInputs() {
  const inputs = importGraph([entry, resolve('src/games/towerdefense/sim/baked.ts')], () => false);
  return [...inputs, resolve('scripts/td-previews.ts'), resolve('package-lock.json')];
}

function previewKey() {
  const hash = createHash('sha256');
  for (const path of previewInputs()) {
    hash.update(relative(process.cwd(), path)).update('\0').update(readFileSync(path)).update('\0');
  }
  return hash.digest('hex');
}

function isWebp(bytes: Buffer) {
  return bytes.length > 20 && bytes.toString('ascii', 0, 4) === 'RIFF'
    && bytes.toString('ascii', 8, 12) === 'WEBP' && bytes.readUInt32LE(4) + 8 === bytes.length;
}

async function cached(dir: string, name: string) {
  try {
    const bytes = await readFile(join(dir, name));
    return isWebp(bytes) ? bytes : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function launchBrowser() {
  const gpu = await launchOnGpu(); // the same pictures sooner; CI and machines without a GPU draw them in software
  if (gpu) return gpu;
  const options = { args: ['--enable-unsafe-swiftshader'], executablePath: process.env.CHROMIUM_PATH };
  if (process.env.GITHUB_ACTIONS && !options.executablePath) return chromium.launch({ ...options, channel: 'chrome' });
  try { return await chromium.launch(options); }
  catch (error) {
    if (options.executablePath || !String(error).includes("Executable doesn't exist")) throw error;
    execFileSync(process.execPath, [resolve('node_modules/playwright-core/cli.js'), 'install', '--only-shell', 'chromium'], { stdio: 'inherit' });
    return chromium.launch(options);
  }
}

async function bake(dir: string, names: string[]) {
  // Bundle the worker on its own. This also works in a cold checkout and under an absolute LIVE_BASE.
  const output = await build({
    configFile: false, publicDir: false, logLevel: 'silent',
    build: { write: false, lib: { entry, name: 'tdPreview', formats: ['iife'] } },
  });
  const bundle = Array.isArray(output) ? output[0] : output;
  const chunk = 'output' in bundle && bundle.output.find(item => item.type === 'chunk' && item.isEntry);
  if (!chunk || chunk.type !== 'chunk') throw new Error('Dynamo preview worker was not built');
  const browser = await launchBrowser();
  try {
    await mkdir(dir, { recursive: true });
    const queue = [...names];
    await Promise.all(Array.from({ length: Math.min(WORKERS, names.length) }, async () => {
      const page = await browser.newPage();
      const worker = await page.evaluateHandle(code => new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))), chunk.code);
      for (let name = queue.shift(); name; name = queue.shift()) {
        const data = await worker.evaluate((w, shot) => new Promise<string>((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('Preview worker timed out')), 180_000);
          w.onerror = event => { clearTimeout(timeout); reject(Error(event.message)); };
          w.onmessage = ({ data }: MessageEvent<Blob | { error: string }>) => {
            clearTimeout(timeout);
            if (!(data instanceof Blob)) { reject(Error(data.error)); return; }
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(data);
          };
          w.postMessage(shot);
        }), levels.get(name)!);
        const bytes = Buffer.from(data, 'base64');
        if (!isWebp(bytes)) throw new Error('Invalid WebP for ' + name);
        const path = join(dir, name), temp = path + '.' + randomUUID() + '.tmp';
        await writeFile(temp, bytes);
        await rename(temp, path);
      }
    }));
  } finally { await browser.close(); }
}

/** The newest cached picture of this name from any earlier version of the maps and renderer. */
async function earlier(root: string, name: string) {
  const found: Array<{ dir: string; at: number }> = [];
  for (const key of await readdir(root).catch(() => [])) {
    const at = await stat(join(root, key, name)).then(s => s.mtimeMs, () => 0);
    if (at) found.push({ dir: join(root, key), at });
  }
  for (const { dir } of found.sort((a, b) => b.at - a.at)) {
    const bytes = await cached(dir, name);
    if (bytes) return bytes;
  }
}

/** TD_PREVIEWS=reuse: an out-of-date picture will do (drawing them all takes minutes); only a level without any is drawn. */
const reuse = process.env.TD_PREVIEWS === 'reuse';

function previewCache() {
  const root = resolve('.cache/td-previews'), dir = join(root, previewKey());
  const queued = new Set<string>();
  let active: Promise<void> | undefined;

  async function images(names: string[]) {
    const files = new Map<string, Buffer>();
    for (const name of names) {
      const bytes = await cached(dir, name) ?? (reuse ? await earlier(root, name) : undefined);
      if (bytes) files.set(name, bytes);
      else queued.add(name);
    }
    if (files.size === names.length) return files;
    // Multiple dev requests share one browser batch. Concurrent build processes publish each file atomically.
    while (queued.size || active) {
      if (!active) {
        const batch = [...queued];
        queued.clear();
        active = bake(dir, batch).finally(() => { active = undefined; });
      }
      await active;
    }
    for (const name of names) if (!files.has(name)) files.set(name, await readFile(join(dir, name)));
    return files;
  }

  return images;
}

export function tdPreviews(): Plugin {
  let images = previewCache();
  return {
    name: 'dynamo-level-previews',
    configureServer(server) {
      const inputs = new Set(previewInputs());
      server.watcher.on('change', file => {
        if (inputs.has(file)) images = previewCache();
      });
      server.middlewares.use('/' + prefix, (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1);
        if (!levels.has(name)) return next();
        images([name]).then(files => {
          res.setHeader('Content-Type', 'image/webp');
          res.end(files.get(name));
        }).catch(next);
      });
    },
    async generateBundle() {
      for (const [name, bytes] of await images([...levels.keys()])) {
        this.emitFile({ type: 'asset', fileName: prefix + name, source: bytes });
      }
    },
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  console.log(previewKey());
}
