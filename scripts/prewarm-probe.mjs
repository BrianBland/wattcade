// How much each game's portal prewarm stutters the page, step by step (see dev/prewarm-probe.ts).
//   npm run dev -- --port 5299 &   then   node scripts/prewarm-probe.mjs [game ...]
//   REVIEW_URL=http://127.0.0.1:5299  CHROMIUM_PATH=/path/to/chromium  PROF=1 (CPU profile of slow steps)
// Each step prints `name:wallMs/worstFrameMs#programsLinked`; a worst frame over ~50 ms is a visible hitch. Headless
// SwiftShader inflates GPU costs (shader links especially), so compare before/after rather than reading absolutes.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../package.json', import.meta.url));
const { chromium } = require('playwright-core');

const base = process.env.REVIEW_URL ?? 'http://127.0.0.1:5299';
const all = ['cadenza', 'hamster', 'watershed', 'dungeon', 'lighthouse', 'towerdefense', 'starfighter', 'fullsend', 'seaside', 'penrose', 'cloudcup', 'spinfu'];
const ids = process.argv.slice(2).length ? process.argv.slice(2) : all;
const prof = process.env.PROF === '1';

function hot(profile, n = 12) {
  const byId = new Map(profile.nodes.map((x) => [x.id, x])), self = new Map();
  profile.samples.forEach((id, k) => {
    const cf = byId.get(id).callFrame, key = `${cf.functionName || '(anon)'} ${cf.url.replace(/.*\/(src|node_modules)\//, '$1/').replace(/\?.*/, '')}:${cf.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + (profile.timeDeltas[k] ?? 0));
  });
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => `    ${(us / 1000).toFixed(0).padStart(5)}ms ${k}`).join('\n');
}

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const id of ids) {
    const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = prof ? await page.context().newCDPSession(page) : null;
    try {
      await page.goto(`${base}/dev/prewarm-probe.html?game=${id}`);
      await page.waitForFunction(() => window.__ok, null, { timeout: 60000 });
      const out = [];
      for (;;) {
        if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
        const r = await page.evaluate(() => window.__next());
        const profile = cdp ? (await cdp.send('Profiler.stop')).profile : null;
        if (!r) break;
        out.push(`${r.name}:${r.ms}/${r.worstFrame}${r.links ? '#' + r.links : ''}`);
        if (profile && r.worstFrame > 80 && r.name !== 'import') console.log(`${id} ${r.name}: worst frame ${r.worstFrame} ms\n${hot(profile)}`);
      }
      const gaps = await page.evaluate(() => window.__gaps);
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
