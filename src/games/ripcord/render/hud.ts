import type { State } from '../sim/game';
import { rooms, duration } from '../sim/ride';
import { mutations, sockets, souls, finishers } from '../sim/wheel';
import type { Layout } from './layout';
import { disc, rune, ink, ivory, gold, red, line, poly, colors } from './art';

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
// Static screen-space controls. The same layout drives the pointer targets.
function deck(g: G, s: State, l: Layout, motion: number) {
  const { W, H, cast } = l;
  const y = H - 166,
    mid = W / 2 - 114;
  g.fillStyle = '#100c1d';
  g.fillRect(0, y, W, 166);
  line(g, '#754358', 3, 0, y, W, y);
  line(g, gold, 2, mid - 130, y, mid + 130, y);
  const x = l.store.x + l.store.w / 2;
  const capture = s.capture;
  const placing = s.placing && capture;
  label(
    g,
    placing ? 'Place ' + placing : 'Reroll  ×' + s.reserves,
    x,
    y + 30,
    24,
    placing ? colors[placing] : ivory,
    210,
  );
  for (let n = 0; n < 3; n++)
    meter(g, x - 103 + n * 71, y + 52, 65, n < s.reserves ? 1 : n === s.reserves ? s.fill : 0, gold);
  if (!placing) {
    label(g, 'Draw pool  ·  ' + s.wheel.length + ' teeth', x, y + 76, 16, '#cfbacf', 211);
    souls.forEach((soul, i) => {
      const X = x - 90 + 53 * i;
      rune(g, soul, X, y + 104, 13);
      label(g, String(s.wheel.filter((v) => v === soul).length), X + 21, y + 104, 19, colors[soul]);
    });
  } else {
    rune(g, placing, x - 76, y + 92, 24);
    label(g, 'Free swap', x + 30, y + 81, 19, gold, 135);
    label(g, 'Pick a slot', x + 30, y + 105, 18, ivory, 135);
  }
  if (capture) {
    panel(g, x - 111, y + 123, 222, 37, s.canSwitch ? '#4d2e48' : '#24172f');
    label(
      g,
      placing ? 'L paddle  ·  Store' : s.canSwitch ? 'L paddle  ·  Use ' + capture : capture + ' saved',
      x,
      y + 142,
      17,
      ivory,
      202,
    );
  } else label(g, 'Discarded soul excluded', x, y + 140, 15, '#cfbacf', 204);
  l.slots.forEach((r, i) => {
    const soul = s.slots[i],
      c = colors[soul],
      X = r.x + r.w / 2,
      Y = r.y + r.h / 2;
    const struck = s.active === i && s.pulse < 0.18;
    const can = s.canRoll[i];
    const age = s.t - s.changedAt;
    const changed = age < 0.38 && (s.lastSlot === i || s.lastSlot === -1);
    g.save();
    g.translate(X, Y);
    const k = changed && motion ? 1 + 0.08 * Math.sin(8 * age) : 1;
    g.scale(k, k);
    panel(g, -48, -35, 96, 70, changed ? ivory : can ? c : '#503747');
    panel(g, -45, -32, 90, 64, struck || changed ? '#56243c' : '#24172f');
    // A single cut of the toothed drum, then snap into the selected socket.
    // The outcome is already settled by the sim. Reduced motion shows it immediately.
    if (changed && motion) {
      const turn = 3 * (1 - age / 0.38) ** 2;
      const step = Math.floor(turn);
      g.save();
      g.beginPath();
      g.rect(-13, -30, 50, 60);
      g.clip();
      for (let n = step; n <= step + 1; n++) {
        const symbol = n === 0 ? soul : s.wheel[(i + n) % s.wheel.length];
        rune(g, symbol, 10, (n - turn) * 59, 23);
      }
      g.restore();
    } else rune(g, soul, 10, 0, 23);
    disc(g, -27, 0, 14, can ? c : '#54435b');
    label(g, sockets[i].face, -27, 0, 18, can ? ink : ivory);
    if (struck) line(g, ivory, 4, -29, 30, 30, 30);
    g.restore();
  });
  const info = mid + 272;
  label(g, s.hand.lead + ' · ' + s.hand.name, info, y + 36, 26, colors[s.hand.lead], 205);
  label(g, s.hand.passive, info, y + 68, 17, ivory, 207);
  meter(g, info - 91, y + 91, 182, s.pulse, colors[s.hand.lead]);
  label(g, s.mods.length ? s.mods.join(' · ') : 'Pedal to fire', info, y + 126, 17, '#cfbacf', 210);
  const cx = cast.x + cast.w / 2;
  panel(g, cast.x, cast.y, cast.w, cast.h, s.ready ? gold : '#352039');
  label(g, 'Sacrifice ×' + s.hand.strength, cx, cast.y + 26, 21, s.ready ? ink : ivory, 198);
  label(g, finishers[s.hand.lead], cx, cast.y + 55, 21, s.ready ? '#772143' : colors[s.hand.lead], 190);
  if (s.ready) label(g, 'R paddle / tap', cx, cast.y + 90, 17, ink, 189);
  else meter(g, cx - 86, cast.y + 90, 172, s.shadow, gold);
}
function prompt(g: G, s: State, l: Layout) {
  const x = l.W / 2,
    c = s.cue,
    trial = s.trial;
  const offer = s.room === 7 ? s.seal + ' relic' : 'Capture ' + s.prey;
  let title = s.banner;
  let color = gold;
  let fill: number | undefined;
  if (!title) {
    if (s.t < 5) title = 'Pedal to fire all four';
    else if (s.t < 12) title = 'Press a letter to reroll its soul';
    else if (s.t < 18) title = 'Match souls for stronger attacks';
    else if (s.t < 24) title = 'New enemies change the odds';
    else if (s.t < 30) title = 'Most copies set your bonus';
    else if (s.t < 34) title = 'Ties start at Y, then Z, A, B';
    else if (s.t >= 34 && s.t < 41 && s.ready) title = 'Right paddle burns the hand';
    else if (s.room === 11 && s.sec > 6 && s.sec < 14) title = s.dead ? 'Archbishop slain' : 'Archbishop escaped';
    else if (s.sec < 3) title = c.road.name;
  }
  if (s.pending) title = 'Ease off • Rip ×' + s.chain;
  if (s.warning && s.warning !== 'trial')
    title = (s.warning === 'push' ? offer : c.road.next) + ' in ' + Math.ceil(s.countdown) + ' • ' + c.nextRpm + ' rpm';
  if (c.kind === 'push') {
    title = s.qualified ? 'Earned • ' + offer : 'Bonus • ' + offer;
    fill = s.surge;
    if (s.qualified && c.road.left <= 3) title = 'Recovery in ' + Math.ceil(c.road.left);
    if (s.dead && s.banner === 'Archbishop slain') title = s.banner;
  } else if (trial && !trial.won) {
    const wait = trial.start - s.sec;
    const target =
      trial.soul === 'Blood' && !c.erg ? trial.watts + ' W' : trial.low + (trial.high ? '–' + trial.high : '+') + ' RPM';
    color = colors[trial.soul];
    title =
      wait > 0
        ? trial.soul + ' bonus in ' + Math.ceil(wait) + ' • ' + target
        : 'Bonus • ' + target + ' • ' + Math.ceil((1 - trial.progress) * trial.required) + 's for frenzy';
    fill = trial.progress;
  }
  if (title) {
    panel(g, x - 208, 104, 416, 53);
    label(g, title, x, 130, 23, color, 389);
    if (fill !== undefined) meter(g, x - 197, 154, 394, fill, mint);
    if (trial && !trial.won && s.sec >= trial.start) {
      panel(g, x - 123, 157, 246, 32);
      label(g, trial.soul + '  •  ' + Math.ceil(trial.end - s.sec) + 's left', x, 172, 17, color, 223);
    }
  }
  if ((s.room === 9 || s.room === 10) && !s.dead) {
    panel(g, l.W - 297, 104, 279, 54);
    const bossTitle =
      s.armor > 0
        ? 'Break armor'
        : s.bossHp > 0
          ? 'Archbishop'
          : c.kind === 'push'
            ? 'Slay • Hold ' + s.sealLeft + 's'
            : 'Slay in final push';
    label(g, bossTitle, l.W - 157, 123, 18, ivory, 241);
    meter(g, l.W - 279, 145, 241, s.bossHp || s.surge, s.bossHp ? red : mint);
    if (s.armor > 0) meter(g, l.W - 279, 139, 241, s.armor, gold);
  }
}
export function overlay(g: G, s: State, l: Layout, power: number, motion: number) {
  const { W, H } = l,
    c = s.cue;
  const color = c.on ? mint : gold;
  g.fillStyle = '#100c1d';
  g.fillRect(0, 0, W, 95);
  const x = W / 2;
  label(g, rooms[s.room], 25, 31, 26, ivory, 295, 'left');
  label(g, digits(duration - s.t) + ' LEFT   /   ' + s.score + ' PTS', 25, 65, 17, gold, 290, 'left');
  panel(g, x - 187, 7, 374, 75, '#2f1b38');
  const ask = c.on ? (c.kind === 'push' ? 'Overdrive' : c.kind === 'easy' ? 'Recover' : 'Hold') : c.fix;
  label(g, ask, x, 30, 28, color, 330);
  const watts = c.kind === 'easy' ? '≤' + c.maxW : c.minW + '+';
  label(g, watts + ' W   /   ' + c.low + (c.high ? '–' + c.high : '+') + ' RPM', x, 62, 21, ivory, 350);
  label(g, Math.round(power) + ' W   ' + Math.round(c.rpm) + ' RPM', W - 25, 31, 25, color, 290, 'right');
  label(g, digits(60 - s.sec) + '   /   CHAIN ×' + s.chain, W - 25, 65, 18, gold, 277, 'right');
  meter(g, 0, 92, W, s.sec / 60, red);
  deck(g, s, l, motion);
  if (!s.draft) prompt(g, s, l);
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
