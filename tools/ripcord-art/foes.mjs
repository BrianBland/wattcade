#!/usr/bin/env node
// RIPCORD v3 Bestiary art generator: keys the Grok foe sheets (#00FF00 chroma), splits them into sprites by connected
// components, flips every body to face +x, box-downsamples to REF art px per world unit with a hard alpha edge, and
// quantises each sprite to a small palette. Writes small PNGs + manifest.json to src/games/ripcord/render/rig/art/foes/.
// The Grok originals stay out of the repo (dev/art-lab/studies is gitignored scratch).
//   node tools/ripcord-art/foes.mjs --src <dir with 43-foes-a.png …>            write the sprites
//   node tools/ripcord-art/foes.mjs --src <dir> --dump 45-foes-parts.png        list components (bbox, area)
// Uses the repo's playwright-core Chromium for PNG decode/encode (no extra deps).
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const a = process.argv.slice(2);
const arg = (k, d) => (a.includes('--' + k) ? a[a.indexOf('--' + k) + 1] : d);
const SRC = resolve(arg('src', '/home/brian/.t3/worktrees/wattcade/t3-2d70f40a-9941e7bf001b1bb5/dev/art-lab/studies/ripcord/v3/parts'));
/** The round-1 concepts (19-elites.png is keyed off its flat violet background, not chroma). */
const CONCEPT = resolve(arg('concept', join(SRC, '../../concept')));
const OUT = join(ROOT, 'src/games/ripcord/render/rig/art/foes');
const DUMP = arg('dump', '');
/** Art px per world unit the shipped bodies are stored at (the runtime box-downsamples to the stage's u). */
const REF = 96;

// Bodies: sheet cell (col,row) by component centroid; `h` = the idle frame's height in world units (sets the
// kind's scale; the attack frame reuses it); `flip` = the sheet draws it facing left.
const BODY_SHEETS = {
  '43-foes-a.png': {
    cols: [0, 440, 800, 1280],
    rows: [0, 355, 720],
    sprites: {
      monk: { col: 0, h: 1.05 },
      knight: { col: 1, h: 1.28 },
      hound: { col: 2, h: 0.78 },
    },
  },
  '44-foes-b.png': {
    cols: [0, 450, 820, 1280],
    rows: [0, 350, 720],
    sprites: {
      acolyte: { col: 0, h: 1.05, flip: true },
      wraith: { col: 1, h: 1.38, flip: true },
      brute: { col: 2, h: 1.8, flip: true },
    },
  },
};
// Fodder (48, presentation-only small fry the hero cuts through between sim foes): idle row over the hop/attack row.
BODY_SHEETS['48-fodder.png'] = {
  cols: [0, 260, 500, 650, 820, 1065, 1280],
  rows: [0, 350, 720],
  sprites: {
    rat: { col: 0, h: 0.5 },
    crow: { col: 1, h: 0.5 },
    imp: { col: 2, h: 0.62 },
    doll: { col: 3, h: 0.66 },
    beetle: { col: 4, h: 0.42 },
    novice: { col: 5, h: 0.64, flip: true },
  },
};
// Breakables (49): per prop its sheet cell [x0, y0, x1, y1] and the intact prop's height in world units. The largest
// component is the intact prop (`<name>`); the other big ones are its broken pieces (`<name>-p0..`) at the same scale.
const PROPS = {
  urn: [[0, 0, 330, 340], 0.56],
  candelabra: [[330, 0, 630, 340], 0.78],
  crate: [[630, 0, 960, 340], 0.56],
  reliquary: [[960, 0, 1280, 340], 0.5],
  skulls: [[0, 340, 330, 720], 0.62],
  lantern: [[330, 340, 630, 720], 0.5],
  pew: [[630, 340, 960, 720], 0.6],
  gargoyle: [[960, 340, 1280, 720], 0.66],
};
// Elites (concept 19, one pose each): kennelmaster with his hounds, the ossuary queen on her throne, the foundry
// abbot, the many-armed market saint.
const ELITES = {
  cols: [0, 360, 650, 950, 1280],
  rows: [0, 565, 9999],
  sprites: {
    kennelmaster: { col: 0, h: 2.3, only: 1 },
    'ossuary-queen': { col: 1, h: 2.5, only: 1 },
    'foundry-abbot': { col: 2, h: 2.2, only: 1 },
    'market-saint': { col: 3, h: 2.5, only: 1 },
  },
};
// Parts: explicit source boxes [x0, y0, x1, y1] (components whose centroid falls inside are kept) and the longest
// side in world units.
const PARTS = {
  '45-foes-parts.png': {
    tooth0: [[257, 67, 316, 149], 0.075],
    tooth1: [[68, 235, 131, 321], 0.075],
    tooth2: [[158, 301, 207, 372], 0.065],
    chip0: [[100, 356, 129, 385], 0.03],
    chip1: [[326, 345, 359, 382], 0.035],
    chip2: [[215, 597, 242, 631], 0.03],
    maskA: [[84, 60, 222, 224], 0.27],
    maskB: [[237, 164, 385, 351], 0.3],
    springA: [[438, 78, 577, 267], 0.17],
    springB: [[544, 402, 613, 528], 0.13],
    gear0: [[680, 225, 770, 303], 0.12],
    gear1: [[509, 268, 600, 350], 0.12],
    gear2: [[427, 353, 519, 440], 0.12],
    gear3: [[465, 464, 523, 525], 0.07],
    gear4: [[435, 547, 545, 640], 0.12],
    gear5: [[581, 549, 681, 643], 0.12],
    bit0: [[560, 187, 622, 253], 0.07],
    bit1: [[393, 286, 456, 341], 0.065],
    bit2: [[666, 410, 715, 463], 0.055],
    bit3: [[656, 487, 715, 543], 0.06],
    bit4: [[706, 594, 751, 642], 0.05],
    plateA: [[384, 65, 469, 169], 0.15],
    plateB: [[622, 77, 762, 213], 0.22],
    plateC: [[612, 316, 693, 401], 0.13],
    shieldL: [[76, 394, 239, 645], 0.6],
    shieldR: [[269, 406, 421, 647], 0.58],
    houndHead: [[750, 351, 960, 616], 0.5],
    hammer: [[881, 469, 1222, 655], 0.75],
    glass0: [[785, 58, 842, 161], 0.176],
    glass1: [[915, 78, 947, 134], 0.109],
    glass2: [[1017, 59, 1060, 128], 0.128],
    glass3: [[866, 133, 908, 212], 0.142],
    glass4: [[963, 136, 996, 191], 0.108],
    glass5: [[1073, 116, 1103, 155], 0.085],
    glass6: [[1126, 80, 1200, 188], 0.184],
    glass7: [[784, 180, 815, 226], 0.095],
    glass8: [[918, 190, 965, 270], 0.144],
    glass9: [[1025, 182, 1093, 295], 0.191],
    glass10: [[834, 216, 892, 324], 0.184],
    glass11: [[979, 232, 1004, 270], 0.084],
    glass12: [[1142, 198, 1209, 284], 0.152],
    glass13: [[735, 312, 799, 394], 0.146],
    glass14: [[928, 280, 981, 370], 0.158],
    glass15: [[1019, 315, 1070, 397], 0.146],
    glass16: [[1101, 285, 1153, 359], 0.135],
    glass17: [[985, 391, 1009, 427], 0.081],
    glass18: [[1153, 345, 1204, 415], 0.129],
    glass19: [[1068, 394, 1135, 453], 0.125],
    glass20: [[986, 441, 1042, 526], 0.151],
  },
  '46-archbishop.png': {
    archbishop: [[20, 10, 720, 665], 4.6],
    archLeg: [[700, 280, 780, 540], 1.4],
    archPipes: [[805, 265, 925, 520], 1.3],
    archHeart: [[940, 335, 1065, 485], 0.9],
    archPriest: [[1085, 310, 1250, 520], 1.0],
  },
};

const { chromium } = createRequire(join(ROOT, 'package.json'))('playwright-core');
const b = await chromium.launch({ args: ['--no-sandbox'] });
const page = await b.newPage();
await page.setContent('<canvas id=c></canvas>');

/** In-page: key, label components, crop, downsample, quantise. Returns PNG data URLs. */
async function run(file, job) {
  const url = 'data:image/png;base64,' + readFileSync(join(job.dir ?? SRC, file)).toString('base64');
  return page.evaluate(
    async ({ url, job, REF }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const W = img.width,
        H = img.height;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, W, H).data;
      // key: green-dominant pixels are background; despill the rest (or flood a flat background colour)
      const fg = new Uint8Array(W * H);
      if (job.flood) {
        const [br, bgc, bb, tol, maxY] = job.flood;
        const near = (i, t) => Math.abs(px[i * 4] - br) + Math.abs(px[i * 4 + 1] - bgc) + Math.abs(px[i * 4 + 2] - bb) < t;
        const bgm = new Uint8Array(W * H);
        const st = [];
        for (let x = 0; x < W; x++) st.push(x, (H - 1) * W + x);
        for (let y = 0; y < H; y++) st.push(y * W, y * W + W - 1);
        while (st.length) {
          const i = st.pop();
          if (bgm[i] || !near(i, tol)) continue;
          bgm[i] = 1;
          const x = i % W,
            y = (i / W) | 0;
          if (x > 0) st.push(i - 1);
          if (x < W - 1) st.push(i + 1);
          if (y > 0) st.push(i - W);
          if (y < H - 1) st.push(i + W);
        }
        for (let i = 0; i < W * H; i++) fg[i] = bgm[i] || near(i, tol * 0.45) || ((i / W) | 0) >= maxY ? 0 : 1;
      } else
      for (let i = 0; i < W * H; i++) {
        const r = px[i * 4],
          gg = px[i * 4 + 1],
          bb = px[i * 4 + 2];
        const m = Math.max(r, bb);
        if (gg > 90 && gg > m + 40) continue;
        fg[i] = 1;
        if (gg > m) px[i * 4 + 1] = m + (gg - m) * 0.25;
      }
      // label components (8-connected)
      const lab = new Int32Array(W * H).fill(-1);
      const comps = [];
      const stack = new Int32Array(W * H);
      for (let s = 0; s < W * H; s++) {
        if (!fg[s] || lab[s] >= 0) continue;
        const id = comps.length;
        let sp = 0,
          n = 0,
          sx = 0,
          sy = 0,
          x0 = W,
          y0 = H,
          x1 = 0,
          y1 = 0;
        stack[sp++] = s;
        lab[s] = id;
        while (sp) {
          const i = stack[--sp];
          const x = i % W,
            y = (i / W) | 0;
          n++;
          sx += x;
          sy += y;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx,
                ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
              const j = ny * W + nx;
              if (fg[j] && lab[j] < 0) {
                lab[j] = id;
                stack[sp++] = j;
              }
            }
        }
        comps.push({ id, n, cx: sx / n, cy: sy / n, x0, y0, x1, y1 });
      }
      if (job.dump) return comps.filter((q) => q.n > 30).map((q) => [q.x0, q.y0, q.x1, q.y1, q.n, Math.round(q.cx), Math.round(q.cy)]);
      const outs = {};
      const make = (name, keep, scale, flip) => {
        let x0 = W,
          y0 = H,
          x1 = 0,
          y1 = 0;
        for (const q of keep) {
          x0 = Math.min(x0, q.x0);
          y0 = Math.min(y0, q.y0);
          x1 = Math.max(x1, q.x1);
          y1 = Math.max(y1, q.y1);
        }
        const ids = new Set(keep.map((q) => q.id));
        const sw = x1 - x0 + 1,
          sh = y1 - y0 + 1;
        const ow = Math.max(1, Math.round(sw * scale)),
          oh = Math.max(1, Math.round(sh * scale));
        const o = new Uint8ClampedArray(ow * oh * 4);
        // box filter with premultiplied alpha, hard alpha edge at 50 %
        for (let oy = 0; oy < oh; oy++)
          for (let ox = 0; ox < ow; ox++) {
            const ax = x0 + (ox / ow) * sw,
              bx = x0 + ((ox + 1) / ow) * sw,
              ay = y0 + (oy / oh) * sh,
              by = y0 + ((oy + 1) / oh) * sh;
            let r = 0,
              gg = 0,
              bb = 0,
              al = 0,
              tot = 0;
            for (let y = Math.floor(ay); y < Math.ceil(by); y++)
              for (let x = Math.floor(ax); x < Math.ceil(bx); x++) {
                tot++;
                const i = y * W + x;
                if (!ids.has(lab[i])) continue;
                al++;
                r += px[i * 4];
                gg += px[i * 4 + 1];
                bb += px[i * 4 + 2];
              }
            if (!tot || al / tot < 0.45) continue;
            const k = ((oy * ow) + (flip ? ow - 1 - ox : ox)) * 4;
            o[k] = r / al;
            o[k + 1] = gg / al;
            o[k + 2] = bb / al;
            o[k + 3] = 255;
          }
        // quantise: k-means to 28 colours (keeps the pixel-art banding crisp)
        const cols = [];
        for (let i = 0; i < ow * oh; i++) if (o[i * 4 + 3]) cols.push(i);
        const K = Math.min(28, cols.length);
        const cen = [];
        for (let k = 0; k < K; k++) {
          const i = cols[Math.floor(((k + 0.5) / K) * cols.length)];
          cen.push([o[i * 4], o[i * 4 + 1], o[i * 4 + 2]]);
        }
        cen.sort((p, q) => p[0] + p[1] + p[2] - (q[0] + q[1] + q[2]));
        const asg = new Int32Array(cols.length);
        for (let it = 0; it < 8; it++) {
          const acc = cen.map(() => [0, 0, 0, 0]);
          cols.forEach((i, j) => {
            let best = 0,
              bd = 1e9;
            for (let k = 0; k < K; k++) {
              const d = (o[i * 4] - cen[k][0]) ** 2 * 0.3 + (o[i * 4 + 1] - cen[k][1]) ** 2 * 0.59 + (o[i * 4 + 2] - cen[k][2]) ** 2 * 0.11;
              if (d < bd) {
                bd = d;
                best = k;
              }
            }
            asg[j] = best;
            const A = acc[best];
            A[0] += o[i * 4];
            A[1] += o[i * 4 + 1];
            A[2] += o[i * 4 + 2];
            A[3]++;
          });
          acc.forEach((A, k) => {
            if (A[3]) cen[k] = [A[0] / A[3], A[1] / A[3], A[2] / A[3]];
          });
        }
        cols.forEach((i, j) => {
          const C = cen[asg[j]];
          o[i * 4] = C[0];
          o[i * 4 + 1] = C[1];
          o[i * 4 + 2] = C[2];
        });
        // feet anchor: centre of the opaque pixels in the bottom 6 % of rows
        let fx = 0,
          fn = 0;
        for (let y = Math.floor(oh * 0.94); y < oh; y++)
          for (let x = 0; x < ow; x++)
            if (o[(y * ow + x) * 4 + 3]) {
              fx += x;
              fn++;
            }
        const oc = document.createElement('canvas');
        oc.width = ow;
        oc.height = oh;
        oc.getContext('2d').putImageData(new ImageData(o, ow, oh), 0, 0);
        outs[name] = { png: oc.toDataURL('image/png'), w: ow, h: oh, ax: fn ? Math.round(fx / fn) : ow >> 1, ay: oh };
      };
      if (job.bodies) {
        const { cols, rows, sprites } = job.bodies;
        const big = comps.filter((q) => q.n > 12);
        for (const [kind, s] of Object.entries(sprites)) {
          let scale = 0;
          for (let r = 0; r < (s.only ?? 2); r++) {
            const keep = big.filter((q) => q.cx >= cols[s.col] && q.cx < cols[s.col + 1] && q.cy >= rows[r] && q.cy < rows[r + 1]);
            if (r === 0) {
              const top = Math.min(...keep.map((q) => q.y0)),
                bot = Math.max(...keep.map((q) => q.y1));
              scale = (s.h * (job.ref ?? REF)) / (bot - top + 1);
            }
            make(s.only ? kind : `${kind}-${r ? 'attack' : 'idle'}`, keep, scale, !!s.flip);
          }
        }
      }
      if (job.parts)
        for (const [name, [[x0, y0, x1, y1], len]] of Object.entries(job.parts)) {
          const keep = comps.filter((q) => q.n > 4 && q.cx >= x0 && q.cx <= x1 && q.cy >= y0 && q.cy <= y1);
          if (!keep.length) continue;
          const bw = Math.max(...keep.map((q) => q.x1)) - Math.min(...keep.map((q) => q.x0)) + 1;
          const bh = Math.max(...keep.map((q) => q.y1)) - Math.min(...keep.map((q) => q.y0)) + 1;
          make(name, keep, (len * job.ref) / Math.max(bw, bh), false);
        }
      if (job.props)
        for (const [name, [[x0, y0, x1, y1], h]] of Object.entries(job.props)) {
          const inCell = comps.filter((q) => q.n > 4 && q.cx >= x0 && q.cx < x1 && q.cy >= y0 && q.cy < y1).sort((p, q) => q.n - p.n);
          if (!inCell.length) continue;
          const intact = inCell[0];
          const scale = (h * job.ref) / (intact.y1 - intact.y0 + 1);
          make(name, [intact], scale, false);
          inCell
            .slice(1)
            .filter((q) => q.n >= 150)
            .slice(0, 7)
            .forEach((q, i) => make(`${name}-p${i}`, [q], scale, false));
        }
      return outs;
    },
    { url, job, REF },
  );
}

try {
  if (DUMP) {
    console.log(JSON.stringify(await run(DUMP, { dump: true })));
  } else {
    mkdirSync(OUT, { recursive: true });
    const manifest = { ref: REF, sprites: {} };
    const save = (outs, ref) => {
      for (const [name, o] of Object.entries(outs)) {
        writeFileSync(join(OUT, name + '.png'), Buffer.from(o.png.split(',')[1], 'base64'));
        manifest.sprites[name] = { w: o.w, h: o.h, ax: o.ax, ay: o.ay, ref };
      }
    };
    for (const [file, bodies] of Object.entries(BODY_SHEETS)) save(await run(file, { bodies }), REF);
    save(await run('19-elites.png', { dir: CONCEPT, flood: [18, 8, 40, 30, 565], bodies: ELITES, ref: 64 }), 64);
    for (const [file, parts] of Object.entries(PARTS)) {
      const ref = file.startsWith('46') ? 48 : REF;
      save(await run(file, { parts, ref }), ref);
    }
    save(await run('49-breakables.png', { props: PROPS, ref: REF }), REF);
    writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    console.log(Object.keys(manifest.sprites).length, 'sprites ->', OUT);
  }
} finally {
  await b.close();
}
