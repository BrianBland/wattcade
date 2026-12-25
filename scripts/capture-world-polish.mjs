import { review } from './browser.ts';
const ids = ['countryside','seaside','underwater','jungle','desert','volcano','snow','moon','autumn','marsh','market','sky'];
await review('/tmp/wattcade-biomes', { viewport: { width: 1200, height: 800 } }, async ({ page, base, out }) => {
  for (const [startBiome, id] of ids.entries()) {
    const opts = encodeURIComponent(JSON.stringify({ startBiome, startDistance: 500, terrainSeed: 17 }));
    await page.goto(`${base}/dev/capture.html?game=warmup&manual=1&hour=14&opts=${opts}`);
    await page.waitForFunction(() => window.__advance);
    await page.evaluate(() => window.__advance(1000));
    await page.screenshot({ path: `${out}/${id}.png` });
  }
  console.log(`Captured all 12 live biomes in ${out}`);
});
