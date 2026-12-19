#!/usr/bin/env node
// RIPCORD photosensitivity check: steps the real renderer through review moments in headless Chromium at 30 fps and
// fails when a presented frame changes the play band's mean luma by more than GUARD.step (25 %, judged against a
// floor of 0.08) or when any second holds more than three full-stage flashes (pairs of opposing 20 % swings). The
// numbers mirror src/games/ripcord/render/guard.ts; the measurement here is independent of it (the presented canvas).
//   node scripts/check-ripcord-flash.mjs [--set standard|untuned|deck|all] [--dur 3] [--reduced] [--json out.json]
//   node scripts/check-ripcord-flash.mjs --at 694,1323.5 --seed 7 [--opts '{"minutes":32,"autopilot":"triples"}']
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const a = process.argv.slice(2);
const arg = (k, d) => {
  const i = a.indexOf('--' + k);
  return i >= 0 ? a[i + 1] : d;
};
const STEP = 0.25,
  FLOOR = 0.08,
  SWING = 0.2,
  FLASHES = 3;
const W = 1180,
  H = 820,
  INSET = 92;
const dur = Number(arg('dur', '3'));
const reduced = a.includes('--reduced');
const TRIPLES = '{"minutes":32,"autopilot":"triples"}';
const RAND20 = '{"minutes":20,"autopilot":"random"}';
// seed 7 = the nine moments every iteration tunes against; seed 3 and a 20-minute random ride (seed 11) are untuned;
// deck = the moments Deck's iteration-4 evidence flagged (a yank line, the jackpot moon popping in, a ring reticle, the
// Storm sacrifice's bolts over the cap: out/ripcord/v3-evidence/deck4/README.md)
const SETS = {
  standard: [180, 420, 560, 694, 1003, 1300, 1323.5, 1520, 1760].map((at) => ({ at, seed: 7, opts: TRIPLES })),
  untuned: [
    ...[310, 875].map((at) => ({ at, seed: 3, opts: TRIPLES })),
    ...[470, 905].map((at) => ({ at, seed: 11, opts: RAND20 })),
  ],
  deck: [
    ...[81.6, 121.7, 163.9, 210.4].map((at) => ({ at, seed: 7, opts: TRIPLES })),
    ...[757.9, 778, 779.8].map((at) => ({ at, seed: 3, opts: TRIPLES })),
    ...[40.5, 365, 516.3, 589.5].map((at) => ({ at, seed: 11, opts: RAND20 })),
  ],
};
SETS.all = [...SETS.standard, ...SETS.untuned, ...SETS.deck];
const moments = arg('at')
  ? arg('at').split(',').map((s) => ({ at: Number(s), seed: Number(arg('seed', '7')), opts: arg('opts', TRIPLES) }))
  : SETS[arg('set', 'all')];

const { chromium } = createRequire(join(root, 'package.json'))('playwright-core');

function vite() {
  return new Promise((ok, bad) => {
    const p = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '0', '--strictPort', 'false'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    const t = setTimeout(() => {
      p.kill();
      bad(new Error('vite timeout\n' + buf));
    }, 60000);
    const on = (c) => {
      buf += c;
      const m = buf.replace(/\x1b\[[0-9;]*m/g, '').match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (m) {
        clearTimeout(t);
        ok({ p, origin: m[0] });
      }
    };
    p.stdout.on('data', on);
    p.stderr.on('data', on);
  });
}

/** Worst relative step and the most flashes in any second of a luma trace (30 fps). */
function judge(L) {
  let worst = 0,
    at = -1;
  for (let i = 1; i < L.length; i++) {
    const r = Math.abs(L[i] - L[i - 1]) / Math.max(L[i - 1], FLOOR);
    if (r > worst) (worst = r), (at = i);
  }
  const swings = [];
  let dir = 0,
    ext = L[0];
  L.forEach((l, i) => {
    const s = SWING * Math.max(Math.min(ext, l), FLOOR);
    if (dir > 0 && l > ext) ext = l;
    else if (dir < 0 && l < ext) ext = l;
    else if (dir >= 0 && ext - l >= s) (swings.push(i / 30), (dir = -1), (ext = l));
    else if (dir <= 0 && l - ext >= s) (swings.push(i / 30), (dir = 1), (ext = l));
  });
  let flashes = 0;
  for (const t of swings) flashes = Math.max(flashes, swings.filter((u) => u >= t && u < t + 1).length / 2);
  return { worst, at, flashes };
}

let srv, b;
const results = [];
try {
  srv = await vite();
  b = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(() => {
    let vt = 0;
    const real = performance.now.bind(performance);
    const base = real();
    performance.now = () => base + vt;
    window.__vclock = (ms) => {
      vt += ms;
    };
  });
  for (const m of moments) {
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    const url = `/dev/capture.html?manual=1&game=ripcord&script=follow-cue&sec=${m.at}&insetB=${INSET}&seed=${m.seed}&opts=${encodeURIComponent(m.opts)}${reduced ? '&reducedMotion=1' : ''}`;
    await page.goto(srv.origin + url);
    await page.waitForFunction(() => typeof window.__advance === 'function', null, { timeout: 180000 });
    // the world band (the run camera's play band: under the timeline strip, above the deck) and the whole canvas
    const band0 = await page.evaluate(async ([w, h, inset]) => {
      const { layout } = await import('/src/games/ripcord/render/layout.ts');
      const l = layout(w, h, { top: 0, right: 0, bottom: inset, left: 0 });
      return [l.y + l.world.top * l.scale, Math.min(h - inset, l.y + l.world.bottom * l.scale)];
    }, [W, H, INSET]);
    // exact means over every canvas pixel (independent of the guard's own halving chain)
    const sample = () =>
      page.evaluate(
        ([w, top, bottom]) => {
          const c = document.querySelector('#app canvas');
          const k = c.width / w;
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          const r0 = Math.ceil(top * k),
            r1 = Math.floor(bottom * k);
          let s = 0,
            sb = 0;
          for (let y = 0, i = 0; y < c.height; y++) {
            let row = 0;
            for (let x = 0; x < c.width; x++, i += 4) row += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            s += row;
            if (y >= r0 && y < r1) sb += row;
          }
          return { band: sb / ((r1 - r0) * c.width * 255), all: s / (c.width * c.height * 255) };
        },
        [W, band0[0], band0[1]],
      );
    await page.evaluate(() => window.__advance(1000 / 30));
    const band = [],
      all = [],
      raw = [],
      held = [];
    const guard = () =>
      page.evaluate(async () => {
        const { guardLast } = await import('/src/games/ripcord/render/guard.ts');
        return { ...guardLast };
      });
    for (let i = 0; i < Math.round(dur * 30); i++) {
      await page.evaluate(() => window.__advance(1000 / 30));
      const s = await sample();
      band.push(s.band);
      all.push(s.all);
      const gl = await guard();
      raw.push(gl.band);
      if (gl.a < 0.999) held.push([i, +gl.a.toFixed(3)]);
    }
    await page.close();
    const jb = judge(band),
      ja = judge(all),
      jr = judge(raw);
    const ok = jb.worst <= STEP + 0.01 && jb.flashes <= FLASHES && ja.worst <= STEP + 0.01 && ja.flashes <= FLASHES;
    results.push({ ...m, ok, band: jb, all: ja, raw: jr, held, errors: errs.length, trace: band.map((v) => +v.toFixed(4)), rawTrace: raw.map((v) => +v.toFixed(4)) });
    const f = (j) => `step ${(j.worst * 100).toFixed(1)}%${j.at >= 0 ? ` @r${String(j.at).padStart(3, '0')}` : ''}, ${j.flashes} flash/s`;
    const hold = held.length ? ` | guard held ${held.length} frames (min ${Math.min(...held.map((h) => h[1]))}), unguarded ${f(jr)}` : ' | guard idle';
    console.log(`${ok ? 'ok  ' : 'FAIL'} seed ${m.seed} ${String(m.at).padEnd(6)} band ${f(jb)} | canvas ${f(ja)}${hold}${errs.length ? ` | ${errs.length} page errors` : ''}`);
  }
} catch (e) {
  console.error(e);
  process.exitCode = 2;
} finally {
  await b?.close();
  srv?.p.kill();
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(results, null, 1));
const bad = results.filter((r) => !r.ok);
console.log(`${results.length - bad.length}/${results.length} moments within ${STEP * 100}% a frame and ${FLASHES} flashes a second${reduced ? ' (reduced motion)' : ''}`);
if (bad.length && !process.exitCode) process.exitCode = 1;
