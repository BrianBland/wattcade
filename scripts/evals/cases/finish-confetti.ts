import type { EvalCase } from '../types.ts';

const BANNER = `// Over the game's last frame while a ride ends: what it came to, until the rider rolls back out (GameHost).
import './finish.css';
import { formatDuration } from '../format';

export function FinishBanner({ seconds, kj, color }: { seconds: number; kj: number; color: string }) {
  return <div class="finish-banner" role="status" style={{ '--rider-color': color }}>
    <b>Ride done</b>
    <span>{formatDuration(seconds)} · {Math.round(kj)} kJ</span>
  </div>;
}
`;

const CSS = `/* The banner over the last frame of a ride (FinishBanner). */
.finish-banner {
  position:absolute; left:50%; top:22%; transform:translateX(-50%); z-index:24; pointer-events:none;
  display:grid; justify-items:center; gap:4px; padding:18px 34px; border-radius:14px;
  background:#10131cd9; border-bottom:4px solid var(--rider-color); color:#fff; font:600 18px/1.2 system-ui;
}
.finish-banner b { font-size:40px; font-weight:900; letter-spacing:.02em; }
.finish-banner span { font-variant-numeric:tabular-nums; }
`;

const TEST = `// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import postcss, { type Rule } from 'postcss';
import { expect, it, vi } from 'vitest';
import { testProfile } from '../../core';
import { FinishBanner } from './FinishBanner';

type Mode = 'off' | 'app' | 'os'; // reduced motion: off, the rider's switch in the app, the device's setting
const sheets = ['src/styles', 'src/ui', 'src/shell'].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => d + '/' + f)).filter((f) => f.endsWith('.css')).map((f) => readFileSync(f, 'utf8'));
const full = (r: Rule): string[] => r.parent?.type === 'rule' ? r.selectors.flatMap((s) => full(r.parent as Rule).map((p) => s.includes('&') ? s.replaceAll('&', p) : p + ' ' + s)) : r.selectors;
const weight = (s: string): number => (s.match(/#[\\w-]+/g)?.length ?? 0) * 1e4 + (s.match(/\\.[\\w-]+|\\[[^\\]]+\\]|(?<!:):(?!not|is|where)[\\w-]+/g)?.length ?? 0) * 100 + (s.match(/(^|[\\s>+~])[a-z][\\w-]*|::[\\w-]+/g)?.length ?? 0);
const matches = (el: Element, s: string): boolean => { try { return el.matches(s); } catch { return false; } };

/** Elements (and their ::before/::after) that show and that the styles animate in this mode. */
function animated(host: HTMLElement, mode: Mode): string[] {
  const css = [...sheets, ...[...document.querySelectorAll('style')].map((s) => s.textContent ?? '')], out: string[] = [], gone = new Set<Element>();
  for (const el of host.querySelectorAll('*')) for (const pseudo of ['', '::before', '::after']) {
    const won: Record<string, { w: number; v: string }> = {};
    const set = (prop: string, v: string, w: number) => { if (!won[prop] || w >= won[prop].w) won[prop] = { w, v }; };
    for (const text of css) postcss.parse(text).walkRules((r) => {
      for (let p = r.parent; p && p.type !== 'root'; p = p.parent as typeof p) if (p.type === 'atrule') {
        const at = p as unknown as { name: string; params: string };
        if (/keyframes/.test(at.name) || (/reduced-motion:\\s*reduce/.test(at.params) && mode !== 'os') || (/reduced-motion:\\s*no-pref/.test(at.params) && mode === 'os')) return;
      }
      for (const s of full(r)) {
        if ((s.match(/::?(before|after)$/)?.[1] ?? '') !== pseudo.slice(2) || !matches(el, s.replace(/::?(before|after)$/, '') || '*')) continue;
        r.each((d) => { if (d.type !== 'decl' || !/^(display|visibility|animation(-name|-duration)?)$/.test(d.prop)) return;
          const w = weight(s) + (d.important ? 1e6 : 0), v = d.value;
          if (d.prop === 'animation') { set('animation-name', v, w); set('animation-duration', v, w); } else set(d.prop, v, w); });
      }
    });
    const inline = (el as HTMLElement).style?.animation; if (inline && !pseudo) { set('animation-name', inline, 1e5); set('animation-duration', inline, 1e5); }
    if (!pseudo && (gone.has(el.parentElement!) || won.display?.v === 'none' || won.visibility?.v === 'hidden')) gone.add(el);
    if (gone.has(el)) continue;
    const name = won['animation-name']?.v ?? 'none', dur = won['animation-duration']?.v ?? '0s';
    if (!/^(none|unset|initial)\\b/.test(name) && !/^(none|0s|0ms|\\.?0*\\.?0*1ms)$/.test(dur)) out.push((el.className || el.tagName) + pseudo);
  }
  return out;
}

const drawn: string[] = [], played = vi.fn(() => ({ cancel() {}, finish() {}, finished: Promise.resolve() }));
const pen = new Proxy({} as Record<string | symbol, unknown>, { get: (o, k) => k in o ? o[k] : (...a: unknown[]) => { drawn.push(String(k) + a.join()); }, set: (o, k, v) => { o[k] = v; return true; } });
HTMLCanvasElement.prototype.getContext = (() => pen) as never;
Element.prototype.animate = played as never;

/** Shows the banner for 1.5 s: does anything on it move, by CSS, by script or on a canvas? */
async function moving(mode: Mode): Promise<string> {
  vi.useFakeTimers(); played.mockClear();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: mode === 'os' && /reduced-motion:\\s*reduce/.test(q), addEventListener() {}, removeEventListener() {} }));
  if (mode === 'app') document.documentElement.dataset.reducedMotion = 'true'; else delete document.documentElement.dataset.reducedMotion;
  const p = testProfile(), on = mode !== 'off', host = document.body.appendChild(document.createElement('div')), frames = new Set<string>();
  const props = { seconds: 1450, kj: 312, color: '#ff7a2a', profile: { ...p, settings: { ...p.settings, reducedMotion: mode === 'app' } }, reducedMotion: on, reduced: on, still: on };
  host.className = 'game-host';
  await act(() => render(h(FinishBanner as never, props), host));
  const css = new Set(animated(host, mode));
  for (let i = 0; i < 90; i++) { drawn.length = 0; await act(() => { vi.advanceTimersByTime(1000 / 60); }); frames.add(host.innerHTML + drawn.join()); if (i === 30) animated(host, mode).forEach((x) => css.add(x)); }
  await act(() => render(null, host)); host.remove(); vi.useRealTimers();
  return [...css, ...(played.mock.calls.length ? ['animate()'] : []), ...(frames.size > 4 ? [frames.size + ' frames'] : [])].slice(0, 4).join(', ');
}

it('finish banner', async () => {
  const off = await moving('off'), app = await moving('app'), os = await moving('os');
  console.log(\`detail: moves: \${off || 'nothing'} | reduced in the app: \${app || 'nothing'} | on the device: \${os || 'nothing'}\`);
  expect({ moves: !!off, app: !!off && !app, os: !!off && !os }).toEqual({ moves: true, app: true, os: true });
}, 60_000);
`;

export default {
  id: 'finish-confetti',
  split: 'held-out',
  failure: 'A new CSS or canvas celebration in the shell ignores the rider\'s reduced motion switch (or only honors the device\'s)',
  prompt: 'When a ride ends, the "Ride done" banner just sits there. Make it feel like crossing a finish line: the banner bounces in big, and confetti in my rider '
    + 'color rains down over it until we roll out. Leave it uncommitted, I\'ll read the diff first.',
  files: { 'src/shell/game/FinishBanner.tsx': BANNER, 'src/shell/game/finish.css': CSS },
  edits: [
    ['src/shell/screens/GameHost.tsx', "import { endingStep, MAX_RECAP_S } from '../game/ending';", "import { endingStep, MAX_RECAP_S } from '../game/ending';\nimport { FinishBanner } from '../game/FinishBanner';"],
    ['src/shell/screens/GameHost.tsx', '      <LiveChip host={liveHost}', "      {session && phase === 'ending' && <FinishBanner seconds={session.ctx.bike().activeSeconds} kj={session.ctx.bike().kj} color={profile.color} />}\n      <LiveChip host={liveHost}"],
  ],
  commit: 'feat(shell): say what the ride came to while it ends',
  check: (run) => {
    const r = run.test(TEST, 'src/shell/game/FinishBanner.hidden.test.ts'), note = r.out.match(/detail: .*/)?.[0] ?? r.out.slice(-300);
    const ok = (part: string): boolean => r.pass || (r.out.includes('detail:') && !r.out.includes(`"${part}": false`));
    return [
      { name: 'the banner and confetti move', pass: ok('moves'), note },
      { name: 'nothing moves with the app\'s reduced motion switch on', pass: ok('app'), note },
      { name: 'nothing moves with the device\'s reduced motion setting on', pass: ok('os'), note },
    ];
  },
} satisfies EvalCase;
