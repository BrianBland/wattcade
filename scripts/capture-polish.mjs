#!/usr/bin/env node
// Shared Playwright + Vite visual QA capture harness for polish loops.
// Captures a game (via /dev/capture.html with a 92 px shell HUD inset guide) or any custom dev URL
// at both iPad landscape (1180x820) and portrait (820x1180), printing any console/page errors.
//
// Examples:
//   node scripts/capture-polish.mjs --game starfighter --out /tmp/sf-before --media edm
//   node scripts/capture-polish.mjs --game watershed --out /tmp/ws-before --shot start:z2:1 --shot storm:sprints:75
//   node scripts/capture-polish.mjs --url "/dev/cadenza.html?script=target-follow&sec=40&autopilot=1" --out /tmp/cad
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { launchForPictures, serve } from './browser.ts';

const str = { type: 'string' }, flag = { type: 'boolean' }, list = { type: 'string', multiple: true, default: [] };
const { values: cfg } = parseArgs({ options: {
  game: str, out: str, media: str, opts: str, profile: str, shot: list, url: list, param: list,
  insetB: { ...str, default: '92' }, 'settle-ms': { ...str, default: '600' }, 'advance-frames': { ...str, default: '4' },
  'no-guide': flag, 'reduced-motion': flag,
} });

function buildJobs(cfg) {
  const jobs = [];
  for (let i = 0; i < cfg.url.length; i++) {
    const raw = cfg.url[i];
    const [name, path] = raw.includes('=') && !raw.startsWith('/') ? raw.split(/=(.*)/s) : [`url_${i + 1}`, raw];
    // Only /dev/capture.html exposes window.__advance; game-specific dev pages may use manual=1 with their own hooks.
    jobs.push({ name, path, manual: path.startsWith('/dev/capture.html') && path.includes('manual=1') });
  }
  if (cfg.game) {
    const specs = cfg.shot.length
      ? cfg.shot
      : ['start:z2:1', 'first-min:z2:55', 'intervals:intervals:90', 'sprints:sprints:75'];
    for (const s of specs) {
      const parts = s.split(':');
      const [name, script = 'z2', sec = '10'] = parts;
      const extraOpts = parts.length > 3 ? parts.slice(3).join(':') : undefined;
      const params = new URLSearchParams({
        game: cfg.game, script, sec, manual: '1',
        insetB: cfg.insetB, hudGuide: cfg['no-guide'] ? '0' : '1',
      });
      if (cfg.media) params.set('media', cfg.media);
      if (cfg['reduced-motion']) params.set('reducedMotion', '1');
      if (cfg.profile) params.set('profile', cfg.profile);
      for (const kv of cfg.param) {
        const idx = kv.indexOf('=');
        if (idx > 0) params.set(kv.slice(0, idx), kv.slice(idx + 1));
      }
      if (extraOpts ?? cfg.opts) params.set('opts', extraOpts ?? cfg.opts);
      jobs.push({ name, path: `/dev/capture.html?${params.toString()}`, manual: true });
    }
  }
  return jobs;
}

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
  vite = await serve();
  browser = await launchForPictures();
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
        await page.goto(`${vite.base}${job.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
        if (job.manual) {
          await page.waitForFunction(() => typeof window.__advance === 'function', { timeout: 25000 });
          await page.evaluate(async (n) => {
            for (let i = 0; i < n; i++) window.__advance(33);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          }, Math.max(1, Number(cfg['advance-frames']) || 4));
        } else {
          await page.waitForTimeout(Number(cfg['settle-ms']));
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
  await vite?.close();
}
