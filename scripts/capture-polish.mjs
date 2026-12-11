#!/usr/bin/env node
// Shared Playwright + Vite visual QA capture harness for polish loops.
// Captures a game (via /dev/capture.html with a 92 px shell HUD inset guide) or any custom dev URL
// at both iPad landscape (1180x820) and portrait (820x1180), printing any console/page errors.
//
// Examples:
//   node scripts/capture-polish.mjs --game starfighter --out /tmp/sf-before --media edm
//   node scripts/capture-polish.mjs --game watershed --out /tmp/ws-before --shot start:z2:1 --shot storm:sprints:75
//   node scripts/capture-polish.mjs --url "/dev/cadenza.html?script=target-follow&sec=40&autopilot=1" --out /tmp/cad
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(resolve(import.meta.dirname, '..', 'package.json'));
const { chromium } = require('playwright-core');

function parseArgs(argv) {
  const out = { shots: [], urls: [], params: [], insetB: 92, hudGuide: true, settleMs: 600, advanceFrames: 4 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--game') out.game = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--media') out.media = argv[++i];
    else if (a === '--opts') out.opts = argv[++i];
    else if (a === '--profile') out.profile = argv[++i];
    else if (a === '--param') out.params.push(argv[++i]);
    else if (a === '--insetB') out.insetB = Number(argv[++i]);
    else if (a === '--no-guide') out.hudGuide = false;
    else if (a === '--reduced-motion') out.reducedMotion = true;
    else if (a === '--settle-ms') out.settleMs = Number(argv[++i]);
    else if (a === '--advance-frames') out.advanceFrames = Math.max(1, Number(argv[++i]) || 4);
    else if (a === '--shot') out.shots.push(argv[++i]);
    else if (a === '--url') out.urls.push(argv[++i]);
  }
  return out;
}

function findChromium() {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) return process.env.CHROMIUM_PATH;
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

function startVite() {
  return new Promise((resolvePromise, reject) => {
    const root = resolve(import.meta.dirname, '..');
    const proc = spawn('pnpm', ['exec', 'vite', '--host', '127.0.0.1', '--port', '0'], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error(`Vite startup timeout:\n${buf}`)); }, 20000);
    const onData = (chunk) => {
      buf += chunk.toString();
      const m = buf.replace(/\x1b\[[0-9;]*m/g, '').match(/https?:\/\/127\.0\.0\.1:(\d+)/);
      if (m) { clearTimeout(timer); resolvePromise({ proc, origin: `http://127.0.0.1:${m[1]}` }); }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Vite exited (${code}):\n${buf}`)); });
  });
}

function buildJobs(cfg) {
  const jobs = [];
  for (let i = 0; i < cfg.urls.length; i++) {
    const raw = cfg.urls[i];
    const [name, path] = raw.includes('=') && !raw.startsWith('/') ? raw.split(/=(.*)/s) : [`url_${i + 1}`, raw];
    // Only /dev/capture.html exposes window.__advance; game-specific dev pages may use manual=1 with their own hooks.
    jobs.push({ name, path, manual: path.startsWith('/dev/capture.html') && path.includes('manual=1') });
  }
  if (cfg.game) {
    const specs = cfg.shots.length
      ? cfg.shots
      : ['start:z2:1', 'first-min:z2:55', 'intervals:intervals:90', 'sprints:sprints:75'];
    for (const s of specs) {
      const parts = s.split(':');
      const [name, script = 'z2', sec = '10'] = parts;
      const extraOpts = parts.length > 3 ? parts.slice(3).join(':') : undefined;
      const params = new URLSearchParams({
        game: cfg.game, script, sec, manual: '1',
        insetB: String(cfg.insetB), hudGuide: cfg.hudGuide ? '1' : '0',
      });
      if (cfg.media) params.set('media', cfg.media);
      if (cfg.reducedMotion) params.set('reducedMotion', '1');
      if (cfg.profile) params.set('profile', cfg.profile);
      for (const kv of cfg.params) {
        const idx = kv.indexOf('=');
        if (idx > 0) params.set(kv.slice(0, idx), kv.slice(idx + 1));
      }
      if (extraOpts ?? cfg.opts) params.set('opts', extraOpts ?? cfg.opts);
      jobs.push({ name, path: `/dev/capture.html?${params.toString()}`, manual: true });
    }
  }
  return jobs;
}

const cfg = parseArgs(process.argv.slice(2));
const jobs = buildJobs(cfg);
if (!cfg.out || jobs.length === 0) {
  console.error('usage: node scripts/capture-polish.mjs --out <dir> (--game <id> [--media edm] [--opts JSON] [--shot name:script:sec[:opts]]... | --url [name=]/dev/...)');
  process.exit(2);
}
mkdirSync(cfg.out, { recursive: true });

const VIEWPORTS = [
  { tag: 'land', width: 1180, height: 820 },
  { tag: 'port', width: 820, height: 1180 },
];

let vite, browser;
const errors = [];
try {
  vite = await startVite();
  const executablePath = findChromium();
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  for (const job of jobs) {
    for (const vp of VIEWPORTS) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      const tag = `${job.name}_${vp.tag}`;
      page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() !== 'error') return;
        const loc = m.location()?.url ?? '';
        if (loc.endsWith('/favicon.ico')) return;
        errors.push(`[${tag}] console.error: ${m.text()}${loc ? ` (${loc})` : ''}`);
      });
      try {
        if (job.manual) {
          await page.addInitScript(() => {
            let now = 0;
            const orig = performance.now.bind(performance);
            performance.now = () => now;
            window.__vclock = (ms) => { now += ms; };
            window.__origNow = orig;
          });
        }
        await page.goto(`${vite.origin}${job.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        if (job.manual) {
          await page.waitForFunction(() => typeof window.__advance === 'function', { timeout: 25000 });
          await page.evaluate(async (n) => {
            for (let i = 0; i < n; i++) window.__advance(33);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          }, cfg.advanceFrames);
        } else {
          await page.waitForTimeout(cfg.settleMs);
        }
        const file = join(cfg.out, `${tag}.png`);
        await page.screenshot({ path: file, timeout: 60000 });
        console.log(`captured ${file}`);
      } catch (e) {
        errors.push(`[${tag}] capture failed: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        await page.close().catch(() => {});
      }
    }
  }
  if (errors.length) {
    console.error(`\n${errors.length} console/page error(s):\n${errors.join('\n')}`);
    process.exitCode = 1;
  }
} finally {
  await browser?.close().catch(() => {});
  vite?.proc.kill('SIGTERM');
}
