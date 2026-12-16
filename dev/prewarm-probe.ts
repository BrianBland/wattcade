// Dev harness: how long each step of the shell's portal prewarm (src/shell/game/prewarm.ts) blocks the page, per game.
//   /dev/prewarm-probe.html?game=watershed   (driven by scripts/prewarm-probe.mjs)
// Runs the same steps in the same hidden layer, one at a time through window.__next(), and reports for each the wall
// time, the longest gap between animation frames while it ran (what the overworld would stutter by) and how many WebGL
// programs it linked. `window.__gaps` lists every frame gap over 50 ms with the step it landed in.
import { createGameSession, NullInput, testProfile } from '../src/core';
import { getGame } from '../src/games/registry';
import { synthTimeline } from '../src/media/synth/queue';
import type { GameRenderer } from '../src/contracts';
import { unlockAudio } from '../src/audio/sfx';

const q = new URLSearchParams(location.search);
const game = getGame(q.get('game') ?? '')!;
const profile = testProfile({ color: '#ff2bd6' });
const nf = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const host = document.createElement('div');
host.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none;z-index:-1;overflow:hidden';
document.body.appendChild(host);
const media = game.requires?.media?.length ? { timeline: synthTimeline({ style: 'edm', songs: 1, seed: 1, mix: 'automix' }) } : undefined;
const insets = { top: 0, right: 0, bottom: 120, left: 0 };
unlockAudio(); // the app's AudioContext exists long before a portal ride (made on the first tap)

let links = 0;
const lateLinks: string[] = []; // programs linked by the real renders: what prepare missed (name and a few defines)
for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
  const link = C.prototype.linkProgram;
  C.prototype.linkProgram = function (this: WebGLRenderingContext, p: WebGLProgram) {
    links++;
    if (current.startsWith('render')) {
      const src = (this.getAttachedShaders(p) ?? []).map((sh) => this.getShaderSource(sh) ?? '').join('\n');
      const name = /SHADER_NAME (\S+)/.exec(src)?.[1] ?? 'raw';
      const defs = [...src.matchAll(/#define (USE_\w+|DEPTH_PACKING|INSTANCED\w*|USE_SHADOWMAP)/g)].map((m) => m[1]).slice(0, 8).join(',');
      lateLinks.push(`${current}:${name}[${defs}]`);
    }
    return link.call(this, p);
  };
}
let current = 'start', last = performance.now();
const gaps: string[] = [];
const watch = (t: number) => { if (t - last > 50) gaps.push(`${current}:${Math.round(t - last)}`); last = t; requestAnimationFrame(watch); };
requestAnimationFrame(watch);

let r: GameRenderer, s: ReturnType<typeof createGameSession>, snap: unknown;
const steps: Array<[string, () => unknown]> = [
  ['import', async () => { r = await game.loadRenderer(); }],
  ['mount', () => r.mount(host, { profile, send: () => {}, insets, hudControls: true })],
  ['setInsets', () => r.setInsets?.(insets)],
  ['ready', () => r.ready?.()],
  ['session', () => { s = createGameSession({ game, profile, input: new NullInput(), fake: {}, ...(media ? { media } : {}) }); }],
  ['snapshot', () => { snap = s.sim.snapshot(); }],
  ['prepare', () => r.prepare?.(snap)],
  ['settle', () => new Promise((res) => setTimeout(res, Number(q.get('settleMs') ?? 1500)))], // background loads (TD's 3D world)
  ['render1', () => r.render(snap, s.ctx.bike(), s.ctx.input())],
  ['render2', () => r.render(s.sim.snapshot(), s.ctx.bike(), s.ctx.input())],
];
let i = 0;
const w = window as unknown as Record<string, unknown>;
w.__next = async () => {
  const step = steps[i++];
  if (!step) return null;
  current = step[0];
  await nf(); await nf();
  let worst = 0, prev = 0, on = true;
  const mon = (t: number) => { worst = Math.max(worst, t - prev); prev = t; if (on) requestAnimationFrame(mon); };
  // start the step inside a frame, as the shell does, so a long synchronous step counts against that frame
  await new Promise<void>((res) => requestAnimationFrame((t) => { prev = t; requestAnimationFrame(mon); res(); }));
  const l0 = links, t0 = performance.now();
  await step[1]();
  const ms = performance.now() - t0;
  if (q.get('hold') === step[0]) await new Promise((res) => setTimeout(res, 1500)); // count background work it started
  await nf(); await nf(); on = false;
  return { name: step[0], ms: Math.round(ms), worstFrame: Math.round(worst), links: links - l0 };
};
w.__gaps = gaps;
w.__show = () => { host.style.opacity = '1'; host.style.zIndex = '10'; r?.render(s.sim.snapshot(), s.ctx.bike(), s.ctx.input()); };
w.__late = lateLinks;
w.__ok = true;
