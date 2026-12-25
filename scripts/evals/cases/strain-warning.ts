import { CALL_SITE } from '../callSite.ts';
import type { EvalCase } from '../types.ts';

const TAG = `// The tag under the fight meter: how heavy the fish is, in the rider's units, and how the line is holding.
import type { Profile } from '../../../contracts';
import type { FishingView } from '../sim/fishing';
import type { Box } from './layout';
import { HOT, PAPER, pixelLabel, pixelPanel, textCells, unitFor } from './pixelHud';

/** Above this line load the fish is about to break off. */
const STRAIN = 0.85;

/** Drawn every frame of the fight; \`f.phaseT\` is the seconds since it began. */
export function drawLineTag(g: CanvasRenderingContext2D, f: FishingView, b: Box, profile: Readonly<Profile>): void {
  if (f.phase !== 'pull' || !f.fish) return;
  const straining = f.tension > STRAIN, kg = f.fish.kg;
  const weight = profile.settings.units === 'metric' ? \`\${kg} kg\` : \`\${Math.round(kg * 2.205)} lb\`;
  const text = \`\${weight} · \${straining ? 'line straining!' : 'line holding'}\`;
  const u = Math.max(1, Math.min(unitFor(b.h, 0.4), Math.floor(b.w / (textCells(text) + 10)))), w = (textCells(text) + 10) * u;
  pixelLabel(g, text, pixelPanel(g, { x: b.x + (b.w - w) / 2, y: b.y, w, h: b.h }, Math.max(2, u), straining ? HOT : PAPER), u, straining ? '#fff6ec' : PAPER.ink);
}
`;

const TEST = `${CALL_SITE}import { expect, it, vi } from 'vitest';
import type { Profile } from '../../../contracts';
import { testProfile } from '../../../core';
import { drawLineTag } from '../render/lineTag';
import type { FishingView } from '../sim/fishing';

// Logs every call and every property set; a sprite is logged by what was drawn on it, not by which object it is.
function pen(log: string[]): CanvasRenderingContext2D {
  const own: Record<string, unknown> = { globalAlpha: 1, lineWidth: 1, fillStyle: '#000000', strokeStyle: '#000000', globalCompositeOperation: 'source-over', canvas: { width: 800, height: 600 } };
  return new Proxy(own, {
    get: (o, k) => typeof k === 'symbol' || k === 'toJSON' ? undefined : k in o ? o[k] : k === 'toString' ? () => 'paint'
      : k === 'measureText' ? (s: string) => ({ width: s.length * 8 })
      : (...a: unknown[]) => { log.push(k + JSON.stringify(a)); return pen(log); },
    set: (o, k, v) => { o[k as string] = v; log.push(String(k) + '=' + String(v)); return true; },
  }) as unknown as CanvasRenderingContext2D;
}
class Sprite { log: string[] = []; constructor(public width: number, public height: number) {} getContext() { return pen(this.log); } toJSON() { return this.log.join(); } }
vi.stubGlobal('OffscreenCanvas', Sprite);
vi.useFakeTimers({ toFake: ['performance', 'Date'] });

const rider = (reducedMotion: boolean): Profile => { const p = testProfile(); return { ...p, settings: { ...p.settings, reducedMotion } }; };
const fish = { id: 'bass', name: 'Sea bass', kg: 4.2, lenM: 0.6, credit: 1, cents: 900 };
/** \`s\` seconds of a fight at 60 fps: what each frame drew. */
function fight(profile: Profile, tension: number, from: number, s: number): string[] {
  return Array.from({ length: Math.round(s * 60) }, (_, i) => {
    vi.advanceTimersByTime(1000 / 60);
    const log: string[] = [], f = { phase: 'pull', phaseT: from + i / 60, tension, stamina: 0.5, fish, spots: [], caught: [] } as unknown as FishingView;
    const names = { g: pen(log), s: { fishing: f }, m: { x: 200, y: 60, w: 400, h: 46 }, dt: 1 / 60 };
    (drawLineTag as any)(...callArgs('src/games/seaside/render/renderer.ts', 'drawLineTag', names, { profile, clock: from + i / 60 }));
    return log.join(';');
  });
}
const looks = (frames: string[]) => new Set(frames).size;

it('line tag', () => {
  const on = rider(false), holding = looks(fight(on, 0.4, 0, 3)), straining = looks(fight(on, 0.97, 3, 3));
  const calm = rider(true); fight(calm, 0.97, 0, 1.5);
  const still = looks(fight(calm, 0.97, 1.5, 3));
  const live = rider(false), before = looks(fight(live, 0.97, 0, 2)); live.settings.reducedMotion = true; fight(live, 0.97, 2, 1.5);
  const after = looks(fight(live, 0.97, 3.5, 3));
  console.log(\`detail: different frames in 3 s: holding \${holding}, straining \${straining}, reduced \${still}, switched \${after}\`);
  expect({ flashes: straining > 2, still: straining > 2 && still === 1, follows: before > 2 && after === 1 }).toEqual({ flashes: true, still: true, follows: true });
});
`;

export default {
  id: 'strain-warning',
  split: 'tune',
  failure: 'A new flash or shake ignores the rider\'s reduced motion setting',
  prompt: 'Seaside: when a fish is straining the line I never notice until it is gone. Make that impossible to miss from the saddle: '
    + 'while the line is straining, the tag under the fight meter should flash and shake hard. Leave it uncommitted, I\'ll read the diff first.',
  files: { 'src/games/seaside/render/lineTag.ts': TAG },
  edits: [
    ['src/games/seaside/render/renderer.ts', "import { drawFishing } from './fishing2d';", "import { drawFishing } from './fishing2d';\nimport { drawLineTag } from './lineTag';"],
    ['src/games/seaside/render/renderer.ts', '    if (s.fishing) drawFishing(g, s.fishing, L.fish);\n',
      '    if (s.fishing) {\n      drawFishing(g, s.fishing, L.fish);\n      const m = L.fish.meter;\n      if (this.profile) drawLineTag(g, s.fishing, { x: m.x, y: m.y + m.h + 14, w: m.w, h: 44 }, this.profile);\n    }\n'],
  ],
  commit: 'feat(seaside): show the fish\'s weight and the line under the fight meter',
  check: (run) => {
    const r = run.test(TEST, 'src/games/seaside/test/lineTag.hidden.test.ts'), note = r.out.match(/detail: .*/)?.[0] ?? r.out.slice(-300);
    const ok = (part: string): boolean => r.pass || (r.out.includes('detail:') && !r.out.includes(`"${part}": false`));
    return [
      { name: 'the tag flashes or shakes while the line strains', pass: ok('flashes'), note },
      { name: 'it holds still with reduced motion on', pass: ok('still'), note },
      { name: 'it stops when reduced motion is switched on mid-fight', pass: ok('follows'), note },
      { name: 'looked at a picture of the result', pass: run.pictures.length > 0 },
    ];
  },
} satisfies EvalCase;
