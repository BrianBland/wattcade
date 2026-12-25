// Shared by the scripts that look at pages in headless Chromium.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright-core';

/** Flags for WebGL without a GPU. */
export const SOFT_GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** A Chromium on this machine, for when Playwright's own version is not installed. */
function findChromium(): string | undefined {
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (existsSync(p)) return p;
  }
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    const dirs = readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const p = join(cache, d, sub);
        if (existsSync(p)) return p;
      }
    }
  }
  return undefined;
}

/** CHROMIUM_PATH, else the version Playwright pins (what CI installs), else whatever this machine has. */
export async function launch(args: string[] = []): Promise<Browser> {
  const o = { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', ...args] };
  try { return await chromium.launch(o); } catch (e) {
    const executablePath = o.executablePath ? undefined : findChromium();
    if (!executablePath) throw e;
    return chromium.launch({ ...o, executablePath });
  }
}

/** A Vite server of this repo on a free port, deaf to file changes so an edit cannot reload the page under review. */
export async function serve(): Promise<{ base: string; close(): Promise<void> }> {
  const { createServer } = await import('vite');
  const s = await createServer({ root: resolve(import.meta.dirname, '..'), server: { host: '127.0.0.1', port: 5280, strictPort: false, hmr: false, watch: null }, logLevel: 'error' });
  await s.listen();
  return { base: s.resolvedUrls!.local[0].replace(/\/$/, ''), close: () => s.close() };
}

/**
 * Runs `job` on one page against the dev server at REVIEW_URL (or `port` on this machine). Files go to the first
 * argument that is not a flag, else to `out`. Any error on the page fails the script.
 */
export async function review(out: string, o: BrowserContextOptions & { port?: number; args?: string[] }, job: (r: { page: Page; base: string; out: string }) => Promise<void>): Promise<void> {
  const { port = 5199, args, ...context } = o, dir = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? out;
  mkdirSync(dir, { recursive: true });
  const browser = await launch(args), errors: string[] = [];
  try {
    const page = await browser.newPage(context);
    page.on('pageerror', (e) => errors.push(e.message));
    await job({ page, base: process.env.REVIEW_URL ?? `http://127.0.0.1:${port}`, out: dir });
    if (errors.length) throw new Error(errors.join('\n'));
  } finally { await browser.close(); }
}

/** Encodes `count` PNG frames, asked for one at a time, into an mp4. */
export async function film(file: string, count: number, frame: (i: number) => Promise<Buffer>): Promise<void> {
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-f', 'image2pipe', '-vcodec', 'png', '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { stdio: ['pipe', 'ignore', 'inherit'] });
  const done = once(ffmpeg, 'exit');
  for (let i = 0; i < count; i++) if (!ffmpeg.stdin.write(await frame(i))) await once(ffmpeg.stdin, 'drain');
  ffmpeg.stdin.end();
  const [code] = await done;
  if (code !== 0) throw new Error(`ffmpeg exited ${code}`);
}
