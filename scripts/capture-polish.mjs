#!/usr/bin/env node
// Shared Playwright + Vite visual QA capture harness for polish loops.
// Captures a game (via /dev/capture.html with a 92 px shell HUD inset guide) or any custom dev URL
// at both iPad landscape (1180x820) and portrait (820x1180), printing any console/page errors.
//
// A run of frames: --frames 12 --every 100 takes 12 pictures 100 ms of game time apart (every 60 fps step between them
// is drawn) and puts them on one <name>_<size>_sheet.jpg, --cols 4 to a row. --size 1180x820,390x844 replaces the two default sizes,
// --crop x,y,w,h (CSS px) and --scale 2 zoom in, --seed sets the ride.
//
// Examples:
//   node scripts/capture-polish.mjs --game starfighter --out /tmp/sf-before --media edm
//   node scripts/capture-polish.mjs --game watershed --out /tmp/ws-before --shot start:z2:1 --shot storm:sprints:75
//   node scripts/capture-polish.mjs --game ripcord --out /tmp/rc --size 1180x820 --shot leap:follow-cue:481 --frames 16 --every 50 --seed 3
//   node scripts/capture-polish.mjs --url "/dev/cadenza.html?script=target-follow&sec=40&autopilot=1" --out /tmp/cad
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { launchForPictures, serve } from './browser.ts';

const str = { type: 'string' }, flag = { type: 'boolean' }, list = { type: 'string', multiple: true, default: [] };
const { values: cfg } = parseArgs({ options: {
  game: str, out: str, media: str, opts: str, profile: str, shot: list, url: list, param: list,
  insetB: { ...str, default: '92' }, 'settle-ms': { ...str, default: '600' }, 'advance-frames': { ...str, default: '4' },
  'no-guide': flag, 'reduced-motion': flag, seed: str, size: str, crop: str, scale: { ...str, default: '1' },
  frames: { ...str, default: '1' }, every: { ...str, default: '100' }, cols: { ...str, default: '4' },
} });

function buildJobs(cfg) {
  const jobs = [];
  for (let i = 0; i < cfg.url.length; i++) {
    const raw = cfg.url[i];
    const [name, path] = raw.includes('=') && !raw.startsWith('/') ? raw.split(/=(.*)/s) : [`url_${i + 1}`, raw];
    // Of the pages with manual=1, these expose window.__advance; the other games' dev pages have hooks of their own.
    jobs.push({ name, path, manual: /^\/dev\/(capture|ripcord-(foes|rig|world))\.html/.test(path) && path.includes('manual=1') });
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
      if (cfg.seed) params.set('seed', cfg.seed);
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

const VIEWPORTS = cfg.size
  ? cfg.size.split(',').map((tag) => { const [width, height] = tag.split('x').map(Number); return { tag, width, height }; })
  : [{ tag: 'land', width: 1180, height: 820 }, { tag: 'port', width: 820, height: 1180 }];
const FRAMES = Math.max(1, Number(cfg.frames) || 1), STEPS = Math.max(1, Math.round((Number(cfg.every) || 100) / (1000 / 60)));
const [x, y, width, height] = cfg.crop?.split(',').map(Number) ?? [], clip = cfg.crop ? { x, y, width, height, scale: 1 } : undefined;

/** Every frame of one shot on a single picture, `cols` to a row. */
async function sheet(files, label, out) {
  const page = await browser.newPage({ viewport: { width: 2400, height: 400 } });
  try {
    await page.setContent(`<body style="margin:0;background:#111;color:#eee;font:13px system-ui"><div style="padding:6px">${label}</div>
      <div style="display:grid;grid-template-columns:repeat(${Math.min(files.length, Number(cfg.cols) || 4)},1fr);gap:4px">${files.map((f, i) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}">+${Math.round(i * STEPS * 1000 / 60)} ms</figure>`).join('')}</div>`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await page.screenshot({ path: out, type: 'jpeg', quality: 88, fullPage: true });
  } finally { await page.close(); }
}

let vite, browser;
const errors = [];

async function capture(job, vp) {
  const { width, height } = vp, deviceScaleFactor = Number(cfg.scale) || 1;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
  const tag = `${job.name}_${vp.tag}`, files = [];
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = m.location()?.url ?? '';
    if (loc.endsWith('/favicon.ico')) return;
    errors.push(`[${tag}] console.error: ${m.text()}${loc ? ` (${loc})` : ''}`);
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false }); // else its screenshots ignore the scale
  const advance = (n, ms) => page.evaluate(async ([n, ms]) => {
    for (let i = 0; i < n; i++) window.__advance(ms);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, [n, ms]);
  try {
    await page.goto(`${vite.base}${job.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (job.manual) {
      await page.waitForFunction(() => typeof window.__advance === 'function', null, { timeout: 60000 });
      await advance(Math.max(1, Number(cfg['advance-frames']) || 4), 33);
    } else {
      await page.waitForTimeout(Number(cfg['settle-ms']));
    }
    for (let i = 0; i < FRAMES; i++) {
      if (i) await (job.manual ? advance(STEPS, 1000 / 60) : page.waitForTimeout(Number(cfg.every) || 100));
      const file = join(cfg.out, FRAMES > 1 ? `${tag}_${String(i).padStart(3, '0')}.png` : `${tag}.png`);
      // lossless like page.screenshot() and four to five times sooner: most of its time goes into squeezing the PNG
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, clip });
      writeFileSync(file, Buffer.from(data, 'base64'));
      files.push(file);
    }
    if (FRAMES > 1) {
      const out = join(cfg.out, `${tag}_sheet.jpg`);
      await sheet(files, tag, out);
      console.log(`captured ${FRAMES} frames, ${out}`);
    } else console.log(`captured ${files[0]}`);
  } catch (e) {
    errors.push(`[${tag}] capture failed: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await page.close().catch(() => {});
  }
}

try {
  vite = await serve();
  browser = await launchForPictures();
  for (const job of jobs) for (const vp of VIEWPORTS) await capture(job, vp);
  if (errors.length) {
    console.error(`\n${errors.length} console/page error(s):\n${errors.join('\n')}`);
    process.exitCode = 1;
  }
} finally {
  await browser?.close().catch(() => {});
  await vite?.close();
}
