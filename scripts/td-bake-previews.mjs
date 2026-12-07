// With Vite running, capture the campaign's selector images from the same worker used for generated maps.
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../package.json', import.meta.url));
const { chromium } = require('playwright-core');
const campaign = require('./src/games/towerdefense/sim/campaignLevels.json');
const starters = require('./src/games/towerdefense/sim/starterLevels.json');
const levels = [...Object.values(campaign), ...Object.values(starters)].map(level => ({ level, file: level.id, outpostCover: false }));
levels.push({ level: Object.values(campaign)[0], file: 'outpost-cover', outpostCover: true });
const base = process.argv[2] ?? 'http://localhost:5173';
const dest = new URL('../public/td/previews/', import.meta.url);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  await mkdir(dest, { recursive: true });
  const page = await browser.newPage();
  await page.goto(base + '/dev/td-sound.html', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    window.worker = new Worker('/src/games/towerdefense/render3d/preview.worker.ts', { type: 'module' });
  });
  for (const { level, file, outpostCover } of levels) {
    if (process.argv[3] && file !== process.argv[3]) continue;
    const uri = await page.evaluate(shot => new Promise((resolve, reject) => {
      window.worker.onerror = e => reject(Error(e.message));
      window.worker.onmessage = async ({ data }) => {
        if (data.error) { reject(Error(data.error)); return; }
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(data);
      };
      window.worker.postMessage(shot);
    }), { level, outpostCover });
    await writeFile(new URL(file + '.webp', dest), Buffer.from(uri.split(',')[1], 'base64'));
    console.log(level.name);
  }
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
