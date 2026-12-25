// Seaside review stills from the real game renderer on the fake bike: one chapter's shots, or a tour of the whole story.
//   npx tsx scripts/seaside-review.ts <morning|belly|island|cavern|flight|ending|tour> [shot or scene names…] [--w 1180 --h 820 --inset 140]
// Stills go to $OUT (default /tmp/seaside-<chapter>; never committed). CHROMIUM_PATH selects a local browser.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { STORY } from '../src/games/seaside/sim/story';

const flag = (k: string, d: number) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const W = flag('w', 1180), H = flag('h', 820), inset = flag('inset', 140);
/** [name, scene, start progress, seconds to ride on from there] */
type Shot = [string, string, number, number];
/** settle: ms for the fine terrain tiles to swap in (default 5000); native: swiftshader's frame rate would push the perf governor to chunky pixels */
const CHAPTERS: Record<string, { shots: Shot[]; settle?: number; native?: boolean }> = {
  morning: { shots: [ // Chapter 1 (#189)
    ['01-title-fog', 'title', 0, 4], ['01b-title-slit', 'title', 0.18, 1], ['01c-title-open', 'title', 0.4, 1], ['02-title-clearing', 'title', 0.8, 1],
    ['03-highway', 'highway', 0.15, 2], ['03b-traffic', 'highway', 0.3, 25], ['03c-traffic', 'highway', 0.45, 40], ['04-big-bird', 'highway', 0.8, 1], ['05-highway-late', 'highway', 0.93, 1],
    ['05b-pull-off', 'highway', 0.988, 1], ['05c-pulling-in', 'highway', 0.996, 1], ['06a-spots', 'turnout1', 0, 0.5], ['06-turnout-cast', 'turnout1', 0, 13], ['06b-leaving', 'rollers', 0.004, 1], ['07-rollers-climb', 'rollers', 0.4, 1], ['08-rollers-crest', 'rollers', 0.66, 1],
    ['09-bridge', 'rollers', 0.853, 1], ['10-lous-lot', 'rollers', 0.97, 1], ['11-descent', 'toPier', 0.4, 1], ['12-town', 'toPier', 0.68, 1],
    ['13-pier-entrance', 'toPier', 0.72, 1], ['14-on-the-pier', 'toPier', 0.88, 1], ['14b-to-the-rail', 'toPier', 0.994, 1], ['15-pier-fishing', 'pier', 0, 14],
    ['16-big-one-wait', 'bigOne', 0.2, 2], ['17-gulls-leave', 'bigOne', 0.28, 3], ['18-shadow', 'bigOne', 0.42, 2],
    ['19-the-pull', 'bigOne', 0.49, 8], ['20-yanked', 'bigOne', 0.64, 1.2], ['21-splash', 'bigOne', 0.65, 1.5], ['22-dragged', 'bigOne', 0.8, 1],
    ['23-under', 'under', 0.2, 1], ['24-mouth', 'under', 0.7, 1], ['25-black', 'under', 0.97, 1],
  ], settle: 0 },
  belly: { shots: [ // Chapter 2a (#190): the first LOD of the gut is coarse and dark
    ['01-black', 'eyesOpen', 0, 2], ['02-first-blink', 'eyesOpen', 0, 12], ['03-second-blink', 'eyesOpen', 0, 22], ['04-awake', 'eyesOpen', 0.9, 1],
    ['05-old-rod', 'belly', 0.06, 1], ['06-nave', 'belly', 0.25, 1], ['07-sign', 'belly', 0.2, 1], ['08-pools', 'belly', 0.5, 1], ['09-junk', 'belly', 0.8, 1],
    ['10-boat', 'spareParts', 0.1, 1], ['11-bit-in-reach', 'spareParts', 0.27, 1], ['12-gearbox', 'spareParts', 0.45, 1], ['13-unfold', 'spareParts', 0.76, 2],
    ['14-drill-ready', 'spareParts', 0.95, 1], ['15-drill-start', 'drill1', 0.05, 1], ['16-flesh', 'drill1', 0.2, 2], ['17-rest', 'drill1', 0.37, 1],
    ['18-cartilage', 'drill1', 0.5, 2], ['19-bone', 'drill1', 0.8, 2], ['20-cracks', 'drill1', 0.97, 2],
    ['21-burst', 'breakthrough', 0, 0.6], ['22-flood', 'breakthrough', 0.05, 1], ['23-rising', 'breakthrough', 0.5, 1], ['24-surface', 'breakthrough', 0.93, 1],
  ] },
  island: { shots: [ // Chapter 2b (#191)
    ['01-surface', 'paddle', 0, 1.5], ['02-paddle', 'paddle', 0.4, 2], ['03-landing', 'paddle', 0.97, 1], ['04-beach-cast', 'beach', 0, 13],
    ['05-boardwalk', 'boardwalk', 0.1, 1], ['06-boardwalk-mid', 'boardwalk', 0.5, 1], ['07-boardwalk-late', 'boardwalk', 0.92, 1],
    ['08-planks-to-stone', 'cutStones', 0.05, 1], ['09-rows', 'cutStones', 0.45, 1], ['10-pillars', 'cutStones', 0.85, 1],
    ['11-approach', 'monkeyMouth', 0.08, 1], ['12-head', 'monkeyMouth', 0.5, 1], ['13-fangs', 'monkeyMouth', 0.88, 1],
    ['14-hall', 'temple', 0.15, 1], ['15-pool', 'temple', 0.5, 1], ['16-statue', 'temple', 0.93, 1],
  ] },
  cavern: { shots: [ // Chapter 3, cavern and gate (#192, #193)
    ['01-passage', 'cavern', 0.01, 1], ['02-torches', 'cavern', 0.2, 1], ['03-descent', 'cavern', 0.6, 1], ['04-red-rock', 'cavern', 0.9, 1],
    ['05-mouth', 'cavern', 0.985, 1], ['06-bridge', 'bridge', 0.1, 1.5], ['07-eels', 'bridge', 0.5, 2], ['08-bridge-late', 'bridge', 0.9, 1],
    ['09-cast', 'magma', 0, 13], ['10-pull', 'magma', 0.37, 30], ['11-fan-hot', 'fan', 0.05, 3], ['12-fan-cooling', 'fan', 0.5, 2], ['13-eat', 'fan', 0.9, 2],
    ['14-causeway', 'toGate', 0.05, 1], ['15-rocks', 'toGate', 0.25, 1], ['16-columns', 'toGate', 0.62, 1], ['17-wall', 'toGate', 0.9, 1], ['18-unfold', 'toGate', 0.985, 1],
    ['19-basalt', 'drill2', 0.25, 1], ['20-obsidian', 'drill2', 0.55, 1], ['21-geode', 'drill2', 0.8, 1], ['22-cracks', 'drill2', 0.97, 1],
    ['23-tip', 'fall', 0.012, 1], ['24-black', 'fall', 0.12, 1], ['25-dot', 'fall', 0.3, 1], ['26-earth', 'fall', 0.95, 1],
  ] },
  flight: { shots: [ // Chapter 3c, re-entry, wings, landing (#194)
    ['01-ignite', 'reentry', 0.03, 1], ['02-sprint', 'reentry', 0.3, 1], ['03-cooling', 'reentry', 0.6, 1], ['04-cloud', 'reentry', 0.73, 1],
    ['05-out', 'reentry', 0.9, 1], ['06-wings', 'wings', 0.05, 1], ['07-ribbon', 'wings', 0.35, 1.5], ['08-in', 'wings', 0.75, 1],
    ['09-cypress', 'wings', 0.9, 1], ['09b-over', 'wings', 0.92, 1], ['10-landing', 'wings', 0.975, 1], ['11-sunset', 'sunset', 0.02, 1],
  ] },
  ending: { shots: [ // Sunset, the cliff, the angel (#195)
    ['01-landed', 'sunset', 0.01, 1], ['02-gone-fishing', 'sunset', 0.49, 1], ['02b-door', 'sunset', 0.505, 1], ['03-bend', 'sunset', 0.985, 1],
    ['04-lift', 'cliff', 0.08, 1], ['05-over', 'cliff', 0.35, 1], ['06-car', 'cliff', 0.64, 1], ['07-lou', 'cliff', 0.71, 1], ['08-pass', 'cliff', 0.755, 1], ['08b-under', 'cliff', 0.772, 1],
    ['09-out', 'cliff', 0.95, 1], ['10-angel-fp', 'angel', 0.01, 1], ['11-easing', 'angel', 0.045, 1], ['12-behind', 'angel', 0.09, 1],
    ['13-title', 'angel', 0.3, 1], ['14-climb', 'angel', 0.6, 1], ['15-small', 'angel', 0.88, 1], ['16-bird', 'angel', 0.97, 1],
  ], native: true },
  tour: { // a few shots per scene from the rollers to the end
    shots: STORY.slice(STORY.findIndex((s) => s.id === 'rollers')).flatMap((s, i) => ([['a', 0.03], ['b', 0.5], ['c', 0.94]] as const)
      .map(([tag, p]): Shot => [`${String(i + 1).padStart(2, '0')}${tag}-${s.id}`, s.id, p, 1.5])),
  },
};
const [chapter = '', ...pick] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));
const plan = CHAPTERS[chapter];
if (!plan) { console.error(`chapter: ${Object.keys(CHAPTERS).join(' | ')}`); process.exit(2); }
const out = process.env.OUT ?? `/tmp/seaside-${chapter}`; mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 5298, strictPort: false, hmr: false, watch: null }, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls!.local[0].replace(/\/$/, '');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors: string[] = [];
try {
  for (const [name, scene, progress, ride] of plan.shots.filter(([n, sc]) => !pick.length || pick.some((p) => n.includes(p) || sc === p))) {
    const t0 = Date.now();
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${base}/dev/seaside-play.html?scene=${scene}&progress=${progress}&speed=0&inset=${inset}&cash=150&creel=1`);
    await page.waitForFunction(() => (window as any).__frames > 2, null, { timeout: 120_000 });
    if (plan.native) await page.evaluate(() => { (window as any).__renderer.view.o.pixel = 'off'; });
    await page.evaluate(async (n) => { const w = window as any; for (let i = 0; i < n; i += 15) { w.__session.step(Math.min(15, n - i)); await new Promise((r) => requestAnimationFrame(r)); } }, Math.round(ride * 30));
    await page.evaluate(async () => {
      const w = window as any; // (no named helpers in here: the bundler would wrap them in __name)
      for (let i = 0; i < 6; i++) { await w.__renderer.view?.terrain.whenReady(); await new Promise((r) => requestAnimationFrame(r)); }
    });
    await page.waitForTimeout(plan.settle ?? 5000);
    const snap = await page.evaluate(() => { const s = (window as any).__session.sim.snapshot(); return `${s.sceneId} p=${s.scene.progress.toFixed(3)} t=${s.sceneT.toFixed(1)}${s.fishing ? ` ${s.fishing.phase}` : ''}${s.flight ? ` ${s.flight.phase} ${JSON.stringify(s.flight).slice(0, 90)}` : ''}${s.pull ? ' pull' : ''}`; });
    await page.screenshot({ path: join(out, `${name}.png`), timeout: 180_000 });
    console.log(`${name.padEnd(24)} ${snap} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
