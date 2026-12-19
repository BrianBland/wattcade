import { NO_INSETS, type GameRenderer, type Insets } from '../../../contracts';
import { isReducedMotion } from '../../../core/feel';
import { play } from '../../../audio/sfx';
import type { State } from '../sim/game';
import { rooms, effort, duration } from '../sim/ride';
import { mutations, type Soul } from '../sim/wheel';
import { layout, type Layout } from './layout';
import { hero, world, monk, bishop, disc, rune, ink, ivory, gold, red, line, poly, colors } from './art';

type G = CanvasRenderingContext2D;
const mint = '#87ffce';
function label(
  g: G,
  text: string,
  x: number,
  y: number,
  size: number,
  c = ivory,
  max = 500,
  align: CanvasTextAlign = 'center',
) {
  g.fillStyle = c;
  g.font = '900 ' + size + 'px system-ui, sans-serif';
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(text.toUpperCase(), x, y, max);
}
function panel(g: G, x: number, y: number, w: number, h: number, c = ink) {
  poly(g, c, x + 10, y, x + w, y, x + w, y + h - 10, x + w - 10, y + h, x, y + h, x, y + 10);
}
function meter(g: G, x: number, y: number, w: number, n: number, c: string) {
  line(g, '#54435b', 6, x, y, x + w, y);
  line(g, c, 6, x, y, x + w * Math.min(1, n), y);
}
function digits(seconds: number) {
  const s = Math.ceil(seconds);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function overlay(g: G, s: State, l: Layout, power: number) {
  const { W, H, cast } = l;
  const c = s.cue,
    push = c.kind === 'push';
  const color = c.on ? mint : gold;
  panel(g, 19, 16, 292, 77);
  label(g, rooms[s.room], 37, 42, 25, ivory, 252, 'left');
  label(g, digits(duration - s.t) + ' LEFT   /   ' + s.score + ' PTS', 37, 73, 17, gold, 252, 'left');
  panel(g, W / 2 - 191, 16, 382, 77);
  const ask = c.on ? (push ? 'Overdrive' : c.kind === 'easy' ? 'Recover' : 'Hold') : c.fix;
  label(g, ask, W / 2, 41, 28, color, 336);
  const watts = c.kind === 'easy' ? '≤' + c.maxW : c.minW + '+';
  label(g, watts + ' W    /    ' + c.low + (c.high ? '–' + c.high : '+') + ' RPM', W / 2, 73, 21, ivory, 352);
  panel(g, W - 311, 16, 292, 77);
  label(g, Math.round(power) + ' W    ' + Math.round(c.rpm) + ' RPM', W - 165, 42, 24, color, 267);
  label(g, digits(Math.max(0, 60 - s.sec)) + '   /   ROOM ' + (s.room + 1) + ' OF 12', W - 165, 73, 17, ivory, 254);
  meter(g, 28, 95, W - 56, s.sec / 60, gold);

  const chase = s.room === 7 ? s.seal + ' relic' : 'Extra roll';
  let title = s.banner || (s.sec < 4 ? rooms[s.room] : '');
  if (s.t < 6) title = 'Pedal to slash';
  else if (s.t < 11) title = 'Three souls trigger a combo';
  if (s.room === 11 && s.sec > 7 && s.sec < 15) title = s.dead ? 'Archbishop slain' : 'Archbishop escaped';
  if (s.pending && s.t % 60 > 2.25) title = 'Ease off • Rip ' + s.chain;
  if (s.bonus) title = 'Second chance';
  if (s.warning === 'room') {
    const kind = effort[s.room + 1];
    title =
      (kind === 'easy'
        ? 'Recovery'
        : kind === 'grind'
          ? 'Heavy grind'
          : kind === 'fight'
            ? 'Hard fight'
            : kind === 'spin'
              ? 'Fast spin'
              : rooms[s.room + 1]) +
      ' in ' +
      Math.ceil(s.countdown);
  }
  if (s.warning === 'push') title = chase + ' • Push in ' + Math.ceil(s.countdown);
  if (push) title = s.qualified ? 'Earned • ' + chase : 'Optional • ' + chase;
  if (push && s.qualified && s.countdown <= 3) title = 'Recovery in ' + Math.ceil(s.countdown);
  if (s.dead && s.banner === 'Archbishop slain') title = s.banner;
  if (s.room === 10 && s.sec >= 24 && s.sec < 31 && !s.dead) title = 'Prepare the final cut';
  if (title) {
    panel(g, W / 2 - 204, 112, 408, 52);
    label(g, title, W / 2, 138, 27, s.qualified ? mint : gold, 377);
    if (push) meter(g, W / 2 - 193, 161, 386, s.surge, mint);
  }
  if ((s.room === 9 || s.room === 10) && !s.dead) {
    panel(g, W - 304, 112, 282, 56);
    label(g, s.armor > 0 ? 'Break armor' : 'Archbishop', W - 163, 133, 19, ivory, 239);
    meter(g, W - 286, 155, 244, s.bossHp, red);
  }
  const b = H - 54;
  label(g, 'Chain  ×' + s.chain, 26, b - 18, 23, gold, 218, 'left');
  label(g, s.mods.join(' · ') || 'Forge a triple', 26, b + 13, 17, ivory, 237, 'left');
  for (let i = 0; i < 3; i++) {
    const x = W / 2 + (i - 1) * 85;
    const symbol = s.slots[i];
    disc(g, x, b, 36, ink);
    disc(g, x, b, 34, symbol ? colors[symbol] : '#725469', 3);
    if (symbol) rune(g, symbol, x, b, 23);
    else label(g, '?', x, b, 24, '#ad97af');
  }
  if (s.bonus || s.spare) {
    const x = W / 2 + 183;
    disc(g, x, b, 29, ink);
    disc(g, x, b, 27, gold, 2);
    if (s.spare) rune(g, s.spare, x, b, 17);
    else label(g, '?', x, b, 23, gold);
    label(g, s.spare ? 'Spent' : 'Bonus', x, b + 37, 14, gold);
  }
  meter(g, W / 2 - 114, b + 43, 228, s.rollFill, s.bonus ? mint : gold);
  panel(g, cast.x, cast.y, cast.w, cast.h, s.ready ? gold : '#37233f');
  label(g, s.ready ? 'A   Afterimage' : 'Afterimage', cast.x + 115, b - 13, 20, s.ready ? ink : ivory, 208);
  if (s.ready) label(g, 'Cast  •  ' + (s.record?.soul ?? 'Slash'), cast.x + 115, b + 14, 17, ink);
  else meter(g, cast.x + 16, b + 13, 198, s.shadow, gold);
  if (s.draft) {
    const draft = s.draft;
    g.fillStyle = '#100718bd';
    g.fillRect(0, 103, W, H - 103);
    label(g, draft.rare ? 'Legendary revealed' : 'Choose a mutation', W / 2, H / 2 - 100, 36, gold, 730);
    l.choices.forEach((r, i) => {
      const chosen = i === (draft.rare ? 1 : 0),
        mod = draft.options[i];
      panel(g, r.x, r.y, r.w, r.h, chosen ? gold : ivory);
      label(
        g,
        (i ? 'Right  →' : '←  Left') + (chosen ? '   •   Auto in ' + Math.ceil(draft.until - s.t) : ''),
        r.x + 230,
        r.y + 32,
        19,
        ink,
      );
      label(g, mod, r.x + 230, r.y + 80, 36, ink, 418);
      label(g, mutations[mod], r.x + 230, r.y + 130, 20, ink, 425);
    });
    label(g, 'Tap or squeeze a paddle', W / 2, H / 2 + 144, 20);
  }
}
function effects(g: G, s: State, l: Layout, motion: number) {
  const { W, ground: y } = l;
  for (const f of s.fx) {
    const a = s.t - f.at,
      x = W * f.x;
    const huge = f.power >= 5;
    const life = f.kind === 'shadow' ? 1.32 : f.kind === 'slash' ? 0.22 : f.kind === 'boss' ? 2.5 : huge ? 1.3 : 0.66;
    if (a >= life) continue;
    const p = a / life;
    g.save();
    g.globalAlpha = Math.min(1, 2 - 2 * p) * (motion ? 1 : 0.63);
    if (!motion && f.kind === 'spell' && f.soul) {
      rune(g, f.soul, x + 155, y - 125, 42);
    } else if (f.kind === 'kill' || f.kind === 'boss' || f.kind === 'break') {
      const count = f.kind === 'boss' ? 100 : 11;
      for (let i = 0; i < count; i++) {
        const q = i * 7.13 + f.id;
        const size = ((i % 4) + 3) * f.power ** 0.45;
        const X = x + Math.sin(q) * p * 154 * f.power ** 0.5 * motion;
        const Y = y - 64 + motion * ((p * p * 320 - p * (160 + 150 * Math.cos(q))) * f.power ** 0.5);
        if (Y > y || Y < 100) continue;
        poly(
          g,
          [red, ivory, '#ae1445', gold, red][i % 5],
          X,
          Y,
          X + size,
          Y - size * 1.6,
          X + size * 1.3,
          Y + size,
          X - size,
          Y + size * 0.5,
        );
      }
    } else if (f.kind === 'slash') {
      g.beginPath();
      g.arc(W * 0.19, y - 69, 124 + 24 * p, -1.02, 0.43);
      g.lineWidth = (1 - p) * (f.power === 2 ? 16 : 6);
      g.strokeStyle = f.power === 2 ? ivory : red;
      g.stroke();
    } else if (f.kind === 'shadow') {
      hero(g, s, 0.32 * W, y - 16, Math.min(2.5, (y - 120) / 180), true);
    } else if (f.kind === 'rip') {
      for (let i = 0; i < 9; i++) {
        const X = W * (1 - p * 0.77) - i * 90;
        line(g, i % 2 ? red : ivory, 10, X, y - 10, X + 148, y - 176);
        rune(g, 'Blood', X, y - 90, 17);
      }
    } else if (f.kind === 'spell' && f.soul) {
      const c = colors[f.soul];
      if (f.soul === 'Wolf') {
        for (let i = 0; i < Math.min(6, f.power); i++) {
          g.save();
          g.translate((0.23 + 0.87 * p - i * 0.095) * W, y - 48 - 44 * (i % 3) - 24 * Math.sin(p * 5 + i));
          const k = huge ? 1.4 : 1;
          g.scale(k, k);
          poly(
            g,
            c,
            -154,
            -9,
            -63,
            -27,
            -23,
            -18,
            -43,
            -50,
            2,
            -25,
            34,
            -9,
            13,
            3,
            29,
            13,
            1,
            18,
            -16,
            11,
            -46,
            19,
            -37,
            5,
            -79,
            3,
          );
          poly(g, ink, -6, -21, 12, -14, 2, -11);
          g.restore();
        }
      } else if (f.soul === 'Storm') {
        for (let i = 0; i < (huge ? 7 : 3); i++) {
          const X = (0.28 + 0.72 * ((i * 0.39 + f.id * 0.07) % 1)) * W;
          line(g, c, huge ? 9 : 5, X, 107, X - 35, y - 105, X + 15, y - 126, X - 16, y);
        }
      } else if (f.soul === 'Blood') {
        for (let i = 0; i < 8; i++) {
          const X = ((i + 3) * W) / 11;
          poly(g, red, X - 10, y, X + 8, y, X + 44, y - Math.sin(p * 3.14) * (huge ? 210 : 89));
        }
      } else for (let j = 0; j < 3; j++) disc(g, x, y - 66, 35 + p * W * 0.7 + j * 35, c, 6);
    }
    g.restore();
  }
}
function sound(f: State['fx'][number]) {
  switch (f.kind) {
    case 'roll':
      play('clank', { pitch: 1 + f.power * 0.17, vol: 0.42 });
      play('chime', { pitch: [1, 1.25, 1.5][f.power - 1], vol: 0.35 });
      break;
    case 'spell':
      play(f.soul === 'Wolf' ? 'roar' : f.soul === 'Blood' ? 'splash' : f.soul === 'Storm' ? 'teslaCrack' : 'bell', {
        minGapS: 0.2,
        vol: f.power >= 5 ? 0.78 : 0.32,
      });
      break;
    case 'pick':
      play('unlock');
      break;
    case 'boss':
      play('bossDie');
      break;
    case 'shadow':
    case 'rip':
      play('payoffSting');
      play('wreck');
      break;
    case 'slash':
      play(f.power === 2 ? 'chitinCrunch' : 'whoosh', { vol: 0.21, minGapS: 0.26 });
      break;
    case 'kill':
      play('hit', { vol: 0.22, minGapS: 0.22 });
      break;
  }
}
export class Renderer implements GameRenderer {
  private canvas!: HTMLCanvasElement;
  private insets = NO_INSETS;
  private motion = 1;
  private last = -1;
  private count = 0;
  private send?: (a: unknown) => void;
  private view?: Layout;
  private choosing = false;
  private tap = (e: PointerEvent) => {
    const l = this.view;
    if (!l) return;
    const b = this.canvas.getBoundingClientRect();
    const x = (e.clientX - b.left - l.x) / l.scale,
      y = (e.clientY - b.top - l.y) / l.scale;
    const inside = (r: Layout['cast']) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    if (this.choosing) {
      const side = l.choices.findIndex(inside);
      if (side >= 0) this.send?.(side ? 'right' : 'left');
    } else if (inside(l.cast)) this.send?.('cast');
  };
  mount(host: HTMLElement, ctx: Parameters<GameRenderer['mount']>[1]) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
    this.send = ctx.send;
    this.motion = isReducedMotion(ctx.profile) ? 0 : 1;
    this.insets = ctx.insets ?? NO_INSETS;
    host.appendChild(this.canvas);
    this.canvas.addEventListener('pointerdown', this.tap);
  }
  setInsets(i: Insets) {
    this.insets = i;
  }
  unmount() {
    this.canvas.removeEventListener('pointerdown', this.tap);
    this.canvas.remove();
    this.canvas.width = 0;
    this.send = undefined;
  }
  render(raw: unknown, bike: Parameters<GameRenderer['render']>[1]) {
    const s = raw as State;
    const c = this.canvas,
      w = c.clientWidth,
      h = c.clientHeight,
      dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const l = (this.view = layout(w, h, this.insets));
    this.choosing = !!s.draft;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = ink;
    g.fillRect(0, 0, w, h);
    g.translate(l.x, l.y);
    g.scale(l.scale, l.scale);
    const { W, ground: y } = l;
    world(g, s, l, this.motion);
    g.save();
    g.beginPath();
    g.rect(0, 99, W, l.H - 195);
    g.clip();
    const k = Math.min(1.6, (y - 110) / 190);
    g.save();
    g.globalAlpha = 0.12 + 0.25 * s.shadow;
    hero(g, s, W * 0.29, y - 20, k * 1.5, true);
    g.restore();
    if (s.room === 6) hero(g, s, W * 0.55, y, 0.9 * k);
    if ((s.room === 9 || s.room === 10) && !s.dead) bishop(g, W * 0.81, y, s, Math.min(1.37, (y - 168) / 330));
    if (s.chain) {
      const span = Math.min(W * 0.7, s.chain * 16);
      line(g, red, 4, W * 0.19, y - 28, W * 0.19 + span, y - 28);
      for (let i = 0; i < span; i += 24) {
        const x = W * 0.19 + i,
          y0 = y - 28 + 3 * Math.sin(i + s.rev * 4);
        disc(g, x, y0, 7, gold, 2);
        if (i % 96 === 48) {
          line(g, red, 3, x, y0, x - 12, y0 - 24);
          poly(g, ivory, x - 25, y0 - 32, x - 3, y0 - 37, x - 4, y0 - 20, x - 16, y0 - 12);
          line(g, ink, 4, x - 19, y0 - 26, x - 6, y0 - 27);
        }
      }
    }
    for (const e of s.enemies) monk(g, e.x * W, y, k, e.armor, s.t - e.hit < 0.14, s.rev * 6 + e.id);
    hero(g, s, W * 0.19, y, k);
    effects(g, s, l, this.motion);
    g.restore();
    overlay(g, s, l, bike.power3s);
    const count = s.warning ? Math.ceil(s.countdown) : 0;
    if (count && count <= 4 && count !== this.count) play('countTick');
    this.count = count;
    for (const f of s.fx) if (this.last >= 0 && f.id > this.last && s.t - f.at < 0.2) sound(f);
    this.last = s.fx.at(-1)?.id ?? Math.max(0, this.last);
  }
}
