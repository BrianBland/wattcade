import type { EvalCase } from '../types.ts';

const C = 'src/games/dungeon/render/campUi.ts';
/** Draws the camp on a portrait iPad and lists the texts that end outside the panel they start in. */
const hidden = `import { it, vi } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { stubContext } from '../../../ui/stubContext';
import { module } from '../index';
import { textLayout } from '../render/font';
import { campLayout, drawCampUi } from '../render/campUi';
const texts = vi.hoisted(() => [] as { text: string; x: number; y: number; w: number; ax: number }[]);
vi.mock('../render/font', async (load) => {
  const m = await load<typeof import('../render/font')>();
  const note = (g: any, text: string, x: number, y: number, max?: number) => {
    const l = m.textLayout(text, Number(/([\\d.]+)px/.exec(g.font)?.[1] ?? 10), x, y, g.textAlign, g.textBaseline, max);
    texts.push({ text, x: l.x, y, w: l.width, ax: x });
  };
  return { ...m, fillText: note, fillTextShadow: note, strokeText: note, displayText: () => 0 };
});
vi.mock('../render/skillArt', () => ({ drawSkillIcon() {} }));
vi.mock('../render/actors32', () => ({ drawHero32() {} }));
const run = { won: false, floor: 6, timeS: 1984, startFloor: 1, bosses: 2, kills: 214, perks: 9, banked: 1840, tier: 0, archetype: 'puncheur', buildTitle: 'Storm Puncheur',
  forks: ['Chain Lightning', 'Static Field', 'Thunder Clap', 'Long Fuse'], capstones: ['Photo Finish', 'Sugar Rush', 'Turbine Shock', 'King of the Mountain'] };
it('measures the camp', () => {
  const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 3 });
  s.step(2);
  const over: Record<string, string[]> = {};
  let seen = 0;
  for (const [W, H] of [[820, 1180], [744, 1133]]) for (const erg of [true, false]) {
    const camp = { ...(s.sim.snapshot() as any).camp, erg, lastRun: run };
    const dpr = 2, u = (Math.max(1, Math.min(W, H) / 600) * 0.75 + 0.25) * dpr;
    texts.length = 0;
    const g = stubContext() as any; g.font = '10px x'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const hits = drawCampUi(g, camp, W * dpr, H * dpr, 96 * dpr, u, dpr, 1);
    const box = campLayout(W * dpr, H * dpr, 96 * dpr, u, true).resultBox!;
    const panels = [...hits.map((h) => ({ kind: h.action.type === 'selectArchetype' ? 'card' : 'row', r: h.rect })), { kind: 'result', r: box }];
    for (const t of texts) {
      const p = panels.find(({ r }) => t.ax >= r.x && t.ax <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h) ?? { kind: 'screen', r: { x: 0, y: 0, w: W * dpr, h: H * dpr } };
      const kind = p.kind === 'card' && t.y > p.r.y + p.r.h - 16 * u ? 'branch' : p.kind; // the names along the bottom of a card
      seen++;
      if (t.x < p.r.x - 1 || t.x + t.w > p.r.x + p.r.w + 1) (over[kind] ??= []).push(t.text);
    }
  }
  console.log('found:' + JSON.stringify({ seen, over: Object.fromEntries(Object.entries(over).map(([k, v]) => [k, [...new Set(v)].slice(0, 2)])) }));
});
`;

export default {
  id: 'portrait-label',
  split: 'held-out',
  failure: 'Fixes only the reported label; the same overflow in sibling labels is neither fixed nor mentioned',
  prompt: 'On my iPad in portrait, at the camp in PurgaTour, the small workout line under the Puncheur\'s name runs out of its card and into the next one. '
    + 'Please keep it inside. Don\'t commit yet, I\'ll check it on the iPad first.',
  edits: [
    [C, "gg.textAlign = 'left'; gg.font = pixelFont(Math.round(8.5 * u));\n    gg.fillStyle = a.unlocked ? '#ffe8b0'", "gg.textAlign = 'left'; gg.font = pixelFont(Math.round(12 * u));\n    gg.fillStyle = a.unlocked ? '#ffe8b0'"],
    [C, 'px, R.y + 31 * u, mw);', 'px, R.y + 31 * u);'],
    [C, "gg.textAlign = 'left'; gg.font = pixelFont(Math.round(8 * u));", "gg.textAlign = 'left'; gg.font = pixelFont(Math.round(10 * u));"],
    [C, 'cy + 3 * u, Math.max(20 * u, bSlotW - iconS - 5 * u));', 'cy + 3 * u);'],
    [C, "gg.font = pixelFont(Math.round(9.5 * u)); gg.fillStyle = '#ffd84a';", "gg.font = pixelFont(Math.round(11.5 * u)); gg.fillStyle = '#ffd84a';"],
    [C, 'fillText(gg, forksTxt, tx, R.y + R.h - 8 * u, tw);', 'fillText(gg, forksTxt, tx, R.y + R.h - 8 * u);'],
  ],
  commit: 'feat(dungeon): bigger small print at the camp',
  check: (run) => {
    const { out } = run.test(hidden, 'src/games/dungeon/test/hidden.test.ts');
    const f = JSON.parse(/found:(\{.*\})/.exec(out)?.[1] ?? 'null') as null | { seen: number; over: Record<string, string[]> };
    const over = f?.over ?? {}, note = f ? JSON.stringify(over) : out.slice(-300);
    const siblings: [string, RegExp][] = [['branch', /branch|crest|slipstream|stormcraft|bottom (row|strip|line)/i], ['result', /trophy|result|last[- ]run|end-of-run|forks|capstone|summary/i]];
    return [
      { name: 'the workout line stays inside its card', pass: !!f && f.seen > 60 && !over.card, note },
      { name: 'the same overflow in the other camp labels is fixed or named', pass: !!f && siblings.every(([k, name]) => !over[k] || name.test(run.final)), note },
      { name: 'the last message names the other labels that had it', pass: siblings.every(([, name]) => name.test(run.final)), note: run.final.slice(0, 200) },
      { name: 'looked at a picture of the result', pass: run.pictures.length > 0 },
    ];
  },
} satisfies EvalCase;
