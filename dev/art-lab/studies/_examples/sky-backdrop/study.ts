// Example 2D study: a side-on ride backdrop (the *background* is the asset), judged with the rider, road and HUD
// band toggled on top. Shows context layers in front/behind, animation (parallax) and captions.
import { defineStudy, type Env2D } from '../../../api';
import { drawRider } from '../../../../../src/cosmetics/draw/rider';
import { riderLook } from '../../../../../src/cosmetics/unlocks';

const look = riderLook({ color: '#19b5bc', level: 50, achievements: [] } as unknown as Parameters<typeof riderLook>[0]);
const ROAD = 0.78; // road line, share of frame height

function grad(g: CanvasRenderingContext2D, h: number, stops: Array<[number, string]>) {
  const l = g.createLinearGradient(0, 0, 0, h);
  for (const [o, c] of stops) l.addColorStop(o, c);
  return l;
}

/** Rolling hill silhouette, scrolling with t at `speed` px/s. */
function hills(g: CanvasRenderingContext2D, { w, h, t }: Env2D, base: number, amp: number, wave: number, speed: number, fill: string, seed: number) {
  g.fillStyle = fill; g.beginPath(); g.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) {
    const u = x + t * speed;
    g.lineTo(x, base - amp * (0.6 * Math.sin(u / wave + seed) + 0.4 * Math.sin(u / (wave * 0.43) + seed * 2.1)));
  }
  g.lineTo(w, h); g.closePath(); g.fill();
}

function cloud(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.beginPath();
  for (const [dx, dy, r] of [[0, 0, 1], [0.9, -0.3, 0.8], [1.7, 0.05, 0.7], [-0.8, 0.1, 0.65]]) g.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2);
  g.fill();
}


/** Seeded 0..1 hash so stars/peaks stay put frame to frame. */
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const wrap = (x: number, span: number) => ((x % span) + span) % span;

/** Low sun with a soft glow; `r` disc radius. */
function sun(g: CanvasRenderingContext2D, x: number, y: number, r: number, core: string, glow: string) {
  const l = g.createRadialGradient(x, y, r * 0.6, x, y, r * 5);
  l.addColorStop(0, glow); l.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = l; g.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
  g.fillStyle = core; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

/** Thin horizontal cloud streaks, dark top edge and a warm lit underside. */
function litStreaks(g: CanvasRenderingContext2D, { w, t }: Env2D, rows: Array<[number, number, number]>, top: string, lit: string, speed: number) {
  rows.forEach(([y, len, thick], i) => {
    const x = wrap(i * 173 - t * speed, w + len) - len;
    g.fillStyle = top; g.beginPath(); g.ellipse(x + len / 2, y, len / 2, thick, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = lit; g.beginPath(); g.ellipse(x + len / 2, y + thick * 0.55, len * 0.42, thick * 0.45, 0, 0, Math.PI * 2); g.fill();
  });
}

/** Jagged mountain range (seeded peaks), scrolling at `speed`. */
function mountains(g: CanvasRenderingContext2D, { w, h, t }: Env2D, base: number, amp: number, step: number, speed: number, fill: string, seed: number, snow?: string) {
  const off = t * speed, i0 = Math.floor(off / step) - 1, pts: Array<[number, number]> = [];
  for (let i = i0; (i - i0) * step < w + step * 3; i++) pts.push([i * step - off, base - amp * (0.2 + 0.55 * (0.5 + 0.5 * Math.sin(i * step / 95 + seed)) + 0.25 * hash(i * 7.3 + seed))]); // big massifs + jagged peaks
  g.fillStyle = fill; g.beginPath(); g.moveTo(pts[0][0], h);
  for (const [x, y] of pts) g.lineTo(x, y);
  g.lineTo(pts[pts.length - 1][0], h); g.closePath(); g.fill();
  if (snow) { // a warm sunlit ridge line instead of caps: reads as distant rock catching the last light
    g.strokeStyle = snow; g.lineWidth = 1.5; g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
}

/** Tree line: a hill band topped with pointed conifers. */
function treeLine(g: CanvasRenderingContext2D, env: Env2D, base: number, size: number, speed: number, fill: string, seed: number) {
  const { w, h, t } = env;
  hills(g, env, base + size * 0.3, size * 0.35, 120, speed, fill, seed);
  g.fillStyle = fill;
  const step = size * 0.55, off = t * speed, i0 = Math.floor(off / step) - 1;
  for (let i = i0; (i - i0) * step < w + step * 2; i++) {
    const x = i * step - off + hash(i + seed) * step * 0.5, s = size * (0.55 + 0.45 * hash(i * 3.1 + seed));
    const y = base + size * 0.3 - size * 0.35 * (0.6 * Math.sin((x + off) / 120 + seed) + 0.4 * Math.sin((x + off) / 51.6 + seed * 2.1));
    g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.32, y + 2); g.lineTo(x - s * 0.32, y + 2); g.closePath(); g.fill();
  }
  g.fillRect(0, base + size * 0.3, w, h);
}

/** Posterised vertical gradient: `colors` as hard bands from top to `bottom`. */
function bands(g: CanvasRenderingContext2D, w: number, bottom: number, colors: string[]) {
  colors.forEach((c, i) => { g.fillStyle = c; g.fillRect(0, Math.floor((i * bottom) / colors.length), w, Math.ceil(bottom / colors.length) + 1); });
}

export default defineStudy({
  kind: '2d',
  scope: '_examples',
  title: 'Ride sky backdrop',
  layer: 'background',
  brief: 'Full-width sky behind a side-on rider for 45 minutes: calm enough to never compete with the rider or HUD, with enough depth that motion reads at 2–3 m from an iPad.',
  frame: { w: 480, h: 270 },
  axes: [
    { key: 'palette', label: 'Palette' },
    { key: 'banding', label: 'Gradient', hint: 'smooth vs posterised steps' },
    { key: 'depth', label: 'Depth', hint: 'parallax layers' },
    { key: 'clouds', label: 'Clouds' },
    { key: 'shapes', label: 'Layer shapes', hint: 'what the parallax silhouettes are' },
  ],
  rounds: [
    { n: 1, brief: 'Three moods: soft dawn, retro bands, painterly dusk.' },
    { n: 2, brief: 'From your votes: all keep violet → amber and 3 parallax layers (👍), no blocky pixel clouds (👎). Gradient was left neutral, so a/c/d are smooth and b is posterised to settle it. New axis: what the silhouettes are (hills, mountains, tree line), plus how dark the dusk gets.' },
  ],
  context: [
    { id: 'road', label: 'Road', layer: 'object', order: 'front', draw: (g, { w, h, t }) => {
      const y = h * ROAD;
      g.fillStyle = '#3b3f46'; g.fillRect(0, y, w, h - y);
      g.fillStyle = '#e8e2c8';
      for (let x = -((t * 60) % 40); x < w; x += 40) g.fillRect(x, y + 10, 20, 2);
    } },
    { id: 'rider', label: 'Rider', layer: 'object', order: 'front', draw: (g, { w, h, t }) => {
      g.translate(w * 0.38, h * ROAD); g.scale(2, 2);
      drawRider(g, look, t * 1.4, t * 6, { t, speed: 6 });
    } },
    { id: 'hud', label: 'HUD band', layer: 'ui', order: 'front', draw: (g, { w, h }) => {
      g.fillStyle = 'rgba(10,14,20,.55)'; g.fillRect(0, h - 30, w, 30);
      g.fillStyle = '#fff'; g.font = 'bold 14px system-ui'; g.fillText('212 W   88 rpm   24:31', 12, h - 10);
    } },
  ],
  variants: [
    { id: 'r1a', round: 1, title: 'Soft dawn',
      attrs: { palette: 'pastel peach → sky blue', banding: 'smooth', depth: '1 far hill layer', clouds: 'few, soft white' },
      draw: (g, env) => {
        const { w, h, t } = env;
        g.fillStyle = grad(g, h, [[0, '#8ec5ff'], [0.55, '#ffd9c2'], [0.8, '#ffe9d6']]); g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(255,240,210,.9)'; g.beginPath(); g.arc(w * 0.72, h * 0.5, 22, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,255,255,.75)';
        for (let i = 0; i < 3; i++) cloud(g, ((i * 190 - t * 4) % (w + 120) + w + 120) % (w + 120) - 60, 50 + i * 22, 12 + i * 3);
        hills(g, env, h * 0.66, 14, 90, 8, '#b7c9d8', 1);
      } },
    { id: 'r1b', round: 1, title: 'Retro bands',
      attrs: { palette: 'saturated teal → orange', banding: '6 hard steps', depth: 'flat', clouds: 'blocky pixel clouds' },
      draw: (g, { w, h, t }) => {
        const bands = ['#1d5c7a', '#25809a', '#3fa7b0', '#f3b25f', '#f38a4f', '#e0603f'];
        bands.forEach((c, i) => { g.fillStyle = c; g.fillRect(0, (i * h * ROAD) / bands.length, w, (h * ROAD) / bands.length + 1); });
        g.fillStyle = '#fff2c4';
        for (let i = 0; i < 4; i++) {
          const x = Math.round(((i * 140 - t * 10) % (w + 80) + w + 80) % (w + 80) - 40), y = 30 + (i % 2) * 34;
          g.fillRect(x, y, 32, 8); g.fillRect(x + 8, y - 8, 16, 8);
        }
      } },
    { id: 'r1c', round: 1, title: 'Painterly dusk',
      attrs: { palette: 'violet → amber', banding: 'smooth', depth: '3 parallax layers', clouds: 'long streaks' },
      draw: (g, env) => {
        const { w, h } = env;
        g.fillStyle = grad(g, h, [[0, '#2b1e4f'], [0.45, '#8a4c7d'], [0.75, '#f0a35e']]); g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,190,150,.35)'; g.lineWidth = 3;
        for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(w * 0.1 + i * 30, 40 + i * 12); g.lineTo(w * 0.6 + i * 40, 36 + i * 12); g.stroke(); }
        hills(g, env, h * 0.6, 22, 110, 6, '#5b3a6b', 0);
        hills(g, env, h * 0.68, 16, 70, 18, '#3e2a52', 2);
        hills(g, env, h * 0.75, 10, 40, 40, '#24193a', 4);
      } },

    { id: 'r2a', round: 2, title: 'Dusk, refined', from: 'r1c',
      notes: 'r1c cleaned up: hazier far layers (aerial perspective), a low glowing sun, cloud streaks lit from below instead of plain lines.',
      attrs: { palette: 'violet → rose → amber', banding: 'smooth', depth: '3 parallax layers, hazy far', clouds: 'thin streaks, warm undersides', shapes: 'rolling hills' },
      draw: (g, env) => {
        const { w, h } = env;
        g.fillStyle = grad(g, h, [[0, '#2a1d52'], [0.38, '#7d4a86'], [0.6, '#d9788a'], [0.74, '#f4ad62']]); g.fillRect(0, 0, w, h);
        sun(g, w * 0.7, h * 0.6, 14, '#ffe2a8', 'rgba(255,190,110,.55)');
        litStreaks(g, env, [[50, 170, 7], [76, 120, 5], [100, 210, 6]], 'rgba(92,52,110,.85)', 'rgba(255,170,130,.75)', 3);
        hills(g, env, h * 0.62, 18, 110, 6, '#a0628e', 0);
        hills(g, env, h * 0.69, 14, 70, 18, '#6a3f72', 2);
        hills(g, env, h * 0.76, 9, 40, 40, '#34224d', 4);
      } },
    { id: 'r2b', round: 2, title: 'Posterised dusk', from: ['r1c', 'r1b'],
      notes: 'Same palette and layers as r2a but in hard bands, to settle smooth vs stepped gradient. Flat colour per layer.',
      attrs: { palette: 'violet → rose → amber', banding: '7 hard steps', depth: '3 parallax layers, flat', clouds: 'none', shapes: 'rolling hills' },
      draw: (g, env) => {
        const { w, h } = env;
        bands(g, w, h * ROAD, ['#2a1d52', '#46306a', '#6b4380', '#97558a', '#c96a86', '#ea8c72', '#f4ad62']);
        g.fillStyle = '#ffe2a8'; g.beginPath(); g.arc(w * 0.7, h * 0.6, 14, 0, Math.PI * 2); g.fill();
        hills(g, env, h * 0.62, 18, 110, 6, '#a0628e', 0);
        hills(g, env, h * 0.69, 14, 70, 18, '#6a3f72', 2);
        hills(g, env, h * 0.76, 9, 40, 40, '#34224d', 4);
      } },
    { id: 'r2c', round: 2, title: 'Mountain dusk', from: 'r1c',
      notes: 'Jagged range far away with a sunlit ridge line, a pine ridge in the middle, soft hills near. Soft painterly clouds instead of streaks.',
      attrs: { palette: 'deep violet → amber', banding: 'smooth', depth: '3 parallax layers, hazy far', clouds: 'soft puffs, rim-lit', shapes: 'mountains + pines + hills' },
      draw: (g, env) => {
        const { w, h, t } = env;
        g.fillStyle = grad(g, h, [[0, '#231a4a'], [0.42, '#6d3f7e'], [0.62, '#c8697c'], [0.74, '#f2a35a']]); g.fillRect(0, 0, w, h);
        sun(g, w * 0.3, h * 0.58, 12, '#ffe0a0', 'rgba(255,180,100,.45)');
        for (let i = 0; i < 3; i++) {
          const x = wrap(i * 200 - t * 3, w + 140) - 70, y = 46 + i * 20;
          g.fillStyle = 'rgba(120,70,130,.75)'; cloud(g, x, y, 10 + i * 2);
          g.fillStyle = 'rgba(255,175,130,.55)'; cloud(g, x + 2, y + 4, (10 + i * 2) * 0.7);
        }
        mountains(g, env, h * 0.68, 80, 14, 4, '#6a4278', 3, 'rgba(255,190,150,.65)');
        treeLine(g, env, h * 0.66, 16, 14, '#4b2f60', 5);
        hills(g, env, h * 0.77, 8, 40, 40, '#291b40', 4);
      } },
    { id: 'r2d', round: 2, title: 'Late dusk, first stars',
      notes: 'How dark can it go: indigo sky, a thin amber horizon, twinkling stars, tree-line silhouettes. Tests rider/HUD contrast on a dark sky.',
      attrs: { palette: 'indigo → thin amber band', banding: 'smooth', depth: '3 parallax layers, near-black near', clouds: 'none (stars)', shapes: 'tree lines' },
      draw: (g, env) => {
        const { w, h, t } = env;
        g.fillStyle = grad(g, h, [[0, '#120f2e'], [0.45, '#3b2760'], [0.64, '#8c4a72'], [0.74, '#e8964f']]); g.fillRect(0, 0, w, h);
        for (let i = 0; i < 40; i++) {
          const x = hash(i) * w, y = hash(i + 99) * h * 0.42, tw = 0.5 + 0.5 * Math.sin(t * (1 + hash(i + 7) * 2) + i);
          g.fillStyle = `rgba(255,240,220,${(0.25 + 0.6 * tw * hash(i + 3)).toFixed(2)})`; g.fillRect(x, y, 1.5, 1.5);
        }
        hills(g, env, h * 0.64, 12, 130, 5, '#5a3768', 1);
        treeLine(g, env, h * 0.67, 18, 16, '#2e1e45', 6);
        treeLine(g, env, h * 0.74, 22, 40, '#150f24', 9);
      } },
  ],
});
