import { fillText, strokeText, pixelFont } from '../src/games/dungeon/render/font';
import { pixelPanel, pixelMeter } from '../src/games/dungeon/render/chrome';
import { createGameSession, NullInput, testProfile } from '../src/core';
import { module as game } from '../src/games/dungeon';
import type { DungeonSnapshot } from '../src/games/dungeon/sim/types';
const q = new URLSearchParams(location.search),
  app = document.getElementById('app')!;
const profile = testProfile({
    color: '#4cc9f0'
  }),
  session = createGameSession({
    game,
    profile,
    input: new NullInput(),
    fake: {
      script: q.get('script') ?? 'sprints'
    },
    seed: Number(q.get('seed') ?? 11),
    simOpts: {
      autopilot: true,
      invulnerable: true,
      ...(q.has('floor') ? { floor: Number(q.get('floor')), skipCamp: true } : {})
    }
  });
session.step(Number(q.get('sec') ?? 150) * 30);
const r = await game.loadRenderer(),
  c = document.createElement('canvas');
await r.ready?.();
let view = q.get('view') ?? 'type',
  t = 1,
  live = false;
const resize = () => {
  if (live) r.resize?.(app.clientWidth, app.clientHeight);else {
    c.width = app.clientWidth;
    c.height = app.clientHeight;
  }
};
function gallery() {
  const g = c.getContext('2d')!,
    W = c.width,
    H = c.height;
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#211b2d';
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'top';
  typeGallery(g, W, H);
}
function typeGallery(g: CanvasRenderingContext2D, W: number, H: number) {
  const pad = 32, width = Math.min(W - pad * 2, 1100), x = Math.round((W - width) / 2);
  g.font = pixelFont(40); g.fillStyle = '#ffd84a';
  fillText(g, 'PURGATOUR', x, 28, width);
  g.font = pixelFont(20); g.fillStyle = '#eee5d3';
  fillText(g, 'Pixel lettering, from combat to camp.', x, 80, width);
  const panel = (y: number, height: number, label: string) => {
    pixelPanel(g, x, y, width, height, '#655572', '#171320', 2);
    g.font = pixelFont(10); g.fillStyle = '#b8a6c9';
    fillText(g, label, x + 18, y + 14);
  };
  panel(128, 126, 'ITEMS / MIXED CASE');
  g.font = pixelFont(20); g.fillStyle = '#ffd84a';
  fillText(g, 'Keen Scattergun of Thunder', x + 18, 164, width - 36);
  g.fillStyle = '#7fe7ff';
  fillText(g, 'Runed Dagger of Rime', x + 18, 196, width - 36);
  g.font = pixelFont(10); g.fillStyle = '#ccc';
  fillText(g, 'Lv12 +2 · frost · 7 projectiles · piercing ✓', x + 18, 230, width - 36);
  panel(274, 126, 'COMBAT / NUMBERS');
  g.font = pixelFont(40); g.strokeStyle = '#100d1c';
  for (const [i, label, color] of [[0, '128', '#eee5d3'], [1, '256!', '#ffd84a'], [2, '-42', '#ff6b8a']] as const) {
    const xx = x + 18 + i * Math.min(220, width / 3);
    strokeText(g, label, xx, 312); g.fillStyle = color; fillText(g, label, xx, 312);
  }
  g.font = pixelFont(20); g.fillStyle = '#ffb66b';
  fillText(g, 'Big attack coming: Ward to parry', x + 18, 368, width - 36);
  panel(420, 126, 'HUD / COMPACT LABELS');
  pixelMeter(g, x + 18, 458, Math.min(320, width - 36), 16, .76, '#73bd78', 1);
  g.font = pixelFont(10); g.fillStyle = '#fff';
  fillText(g, '158 / 208', x + 24, 462);
  fillText(g, 'Lv12 F3   ● 1280   2nd W', x + 18, 490, width - 36);
  g.fillStyle = '#c9a7ff';
  fillText(g, '☠ Blood Debt · 32s   ★ Unique   ×2 damage', x + 18, 516, width - 36);
  if (H > 700) {
    panel(566, 124, 'ALPHABET / PUNCTUATION');
    g.font = pixelFont(20); g.fillStyle = '#eee5d3';
    fillText(g, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', x + 18, 600, width - 36);
    fillText(g, 'abcdefghijklmnopqrstuvwxyz', x + 18, 632, width - 36);
    fillText(g, '0123456789  + - % / : ! ? …', x + 18, 664, width - 36);
  }
}
function render() {
  if (live) r.render(session.sim.snapshot(), session.bikeStore.get(), session.ctx.input());else gallery();
}
function select(v: string) {
  if (live) r.unmount();
  live = v === 'live';
  view = v;
  app.replaceChildren();
  if (live) {
    r.mount(app, {
      profile,
      insets: {
        top: 0,
        left: 0,
        right: 0,
        bottom: Number(q.get('inset') ?? 0)
      }
    });
  } else app.append(c);
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  resize();
  render();
}
document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b => b.onclick = () => select(b.dataset.view!));
let accumulator = 0;
const advance = (seconds: number) => {
  t += seconds;
  if (live) {
    accumulator += seconds;
    const steps = Math.floor(accumulator * 30);
    accumulator -= steps / 30;
    if (steps) session.step(steps);
  }
  render();
};
(window as unknown as {
  __dungeon: unknown;
}).__dungeon = {
  advance,
  snapshot: () => session.sim.snapshot() as DungeonSnapshot,
  renderSnapshot: (snapshot: DungeonSnapshot, paddles?: { paddleL: number; paddleR: number }) => {
    if (live) r.render(snapshot, session.bikeStore.get(), { ...session.ctx.input(), ...paddles });
  },
  select,
  dispose: () => {
    r.unmount();
    app.replaceChildren();
  }
};
window.addEventListener('resize', () => {
  resize();
  render();
});
select(view);
if (!q.has('manual')) {
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(.1, (now - last) / 1000);
    last = now;
    advance(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
