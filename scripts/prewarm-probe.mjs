// How much each game's portal prewarm stutters the page, step by step (see dev/prewarm-probe.ts).
//   npm run dev -- --port 5299 &   then   node scripts/prewarm-probe.mjs [game ...]
//   REVIEW_URL=http://127.0.0.1:5299  CHROMIUM_PATH=/path/to/chromium  PROF=1 (CPU profile of steps with a frame over 40 ms)
//   SETTLE=<ms> (how long the settle step waits for background loads, default 1500)
//   SHOT=<dir> (screenshot each game's frame after the steps, made visible)
//   HOLD=<step> (keep measuring 1.5 s after that step: background work it started)
//   GPU=1 (real GPU via ANGLE/Vulkan instead of SwiftShader: closer to a device's shader-compile costs)
// Each step prints `name:wallMs/worstFrameMs#programsLinked`; a worst frame over ~50 ms is a visible hitch. Headless
// SwiftShader inflates GPU costs (shader links especially), so compare before/after rather than reading absolutes.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../package.json', import.meta.url));
const { chromium } = require('playwright-core');

const base = process.env.REVIEW_URL ?? 'http://127.0.0.1:5299';
const all = ['cadenza', 'hamster', 'watershed', 'dungeon', 'lighthouse', 'towerdefense', 'starfighter', 'fullsend', 'seaside', 'penrose', 'cloudcup', 'spinfu'];
const ids = process.argv.slice(2).length ? process.argv.slice(2) : all;
const prof = process.env.PROF === '1';

const label = (cf) => `${cf.functionName || '(anon)'} ${cf.url.replace(/.*\/(src|node_modules)\//, '$1/').replace(/\?.*/, '')}:${cf.lineNumber + 1}`;

// Hot functions in the longest unbroken stretch of main-thread work (the worst frame): self time, then inclusive time
// of the game's own functions, so the culprit shows with its caller chain.
function hot(profile, n = Number(process.env.TOP ?? 12)) {
  const byId = new Map(profile.nodes.map((x) => [x.id, x])), parent = new Map();
  for (const x of profile.nodes) for (const c of x.children ?? []) parent.set(c, x.id);
  let best = [0, 0, 0], start = 0, acc = 0;
  profile.samples.forEach((id, k) => {
    const d = profile.timeDeltas[k] ?? 0;
    if (byId.get(id).callFrame.functionName === '(idle)') { start = k + 1; acc = 0; return; }
    acc += d;
    if (acc > best[2]) best = [start, k, acc];
  });
  const self = new Map(), incl = new Map();
  for (let k = best[0]; k <= best[1]; k++) {
    const d = profile.timeDeltas[k] ?? 0, id = profile.samples[k];
    const sk = label(byId.get(id).callFrame);
    self.set(sk, (self.get(sk) ?? 0) + d);
    const seen = new Set();
    for (let x = id; x != null; x = parent.get(x)) {
      const cf = byId.get(x).callFrame;
      if (!/\/src\//.test(cf.url)) continue;
      const key = label(cf);
      if (!seen.has(key)) { seen.add(key); incl.set(key, (incl.get(key) ?? 0) + d); }
    }
  }
  const fmt = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => `    ${(us / 1000).toFixed(0).padStart(5)}ms ${k}`).join('\n');
  return `  busiest stretch ${(best[2] / 1000).toFixed(0)} ms, self:\n${fmt(self)}\n  inclusive (src):\n${fmt(incl)}`;
}

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ...(process.env.GPU === '1'
    ? ['--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])],
});
try {
  for (const id of ids) {
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = prof ? await page.context().newCDPSession(page) : null;
    try {
      await page.goto(`${base}/dev/prewarm-probe.html?game=${id}${process.env.HOLD ? `&hold=${process.env.HOLD}` : ''}${process.env.SETTLE ? `&settleMs=${process.env.SETTLE}` : ''}`);
      await page.waitForFunction(() => window.__ok, null, { timeout: 60000 });
      const out = [];
      for (;;) {
        if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
        const r = await page.evaluate(() => window.__next());
        const profile = cdp ? (await cdp.send('Profiler.stop')).profile : null;
        if (!r) break;
        out.push(`${r.name}:${r.ms}/${r.worstFrame}${r.links ? '#' + r.links : ''}`);
        if (profile && (r.worstFrame > 40 || r.ms > Number(process.env.SLOW ?? 1e9)) && r.name !== 'import') console.log(`${id} ${r.name}: worst frame ${r.worstFrame} ms\n${hot(profile)}`);
      }
      if (process.env.SHOT) { // what the first frames drew, to check the pieced-together world looks whole
        await page.evaluate(() => window.__show());
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${process.env.SHOT}/${id}.png` });
      }
      const gaps = await page.evaluate(() => window.__gaps);
      const late = await page.evaluate(() => window.__late);
      if (late.length) console.log(`${id} programs prepare missed: ${late.join(' ')}`);
      console.log(`${id.padEnd(13)} ${out.join(' ')}${gaps.length ? `  gaps>50ms ${gaps.join(' ')}` : ''}${errors.length ? `  ERRORS ${errors.join(' | ')}` : ''}`);
    } catch (e) {
      console.log(`${id.padEnd(13)} FAILED ${e.message.split('\n')[0]} ${errors.join(' | ')}`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
