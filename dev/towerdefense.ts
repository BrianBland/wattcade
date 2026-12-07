// Manual control/layout harness: keyboard, touch and mixed input on the fake bike.
import { createGameSession, testProfile } from '../src/core';
import { h, render } from 'preact';
import { input } from '../src/shell/services';
import { HudLayer } from '../src/shell/hud/HudLayer';
import '../src/styles/main.css';
import { module } from '../src/games/towerdefense';
import type { TdSnapshot } from '../src/games/towerdefense/sim/types';
import { layout } from '../src/games/towerdefense/render/layout';
import { radialLayout } from '../src/games/towerdefense/render/construction';
import { BASE_PAD, BASE_X, BASE_Y, PADS } from '../src/games/towerdefense/sim/defs';
import { toScreen } from '../src/games/towerdefense/render/fieldView';
import { LEVEL_0, narrowed, type TdLevel } from '../src/games/towerdefense/sim/level';
import { generateLevel, type GroundStyle, type RoadStyle } from '../src/games/towerdefense/sim/generator';
import { CAMPAIGN } from '../src/games/towerdefense/sim/campaign';
import { HUD_LAYOUT_EVENT, readHudInsets } from '../src/shell/hud/insets';

const q = new URLSearchParams(location.search), inset = Number(q.get('inset') ?? 140);
const offKeys = input.attachKeyboard(window), useHud = q.get('canvas') !== '1';
let legendOn = q.get('legend') !== '0';
// `level=narrow`: level 0's road at the generated levels' narrower sizes (vector ground); `level=mirror`: also mirrored.
// `gen=<seed>[&style=zigzag|trident|lasso|ring|switchback|crossover|fork|merge][&ground=outpost|scrapyard|…]`: a generated level.
const level: TdLevel | undefined = q.get('gen') ? generateLevel(Number(q.get('gen')), { style: (q.get('style') ?? undefined) as RoadStyle | undefined, ground: (q.get('ground') ?? undefined) as GroundStyle | undefined }).level
  : q.get('level') === 'narrow' || q.get('level') === 'mirror' ? {
  ...narrowed(LEVEL_0), id: q.get('level')!,
  ...(q.get('level') === 'mirror' ? {
    waypoints: LEVEL_0.waypoints.map((p) => ({ x: 80 - p.x, y: p.y })), pads: LEVEL_0.pads.map((p) => ({ ...p, x: 80 - p.x })),
    hiveMouth: { x: 80 - LEVEL_0.hiveMouth.x, y: LEVEL_0.hiveMouth.y },
  } : {}),
} : undefined;
// Forward Base caps the start at bestWave - 2: wave 4 is the first boss in the five-wave set.
// ?select=<n>: open on the ride select with the first n campaign levels cleared (level-select review)
const cleared = q.get('select') == null ? null : Number(q.get('select'));
const profile = cleared == null ? testProfile() : testProfile({ gameData: { towerdefense: { v: 4, runs: 3, campaign: Object.fromEntries(CAMPAIGN.slice(0, cleared).map((c, i) => [c.id, (i % 3) + 1])) } } });
const session = createGameSession({ game: module, profile, input, fake: { script: q.get('script') ?? 'z2' }, seed: Number(q.get('seed') ?? 1),
  simOpts: { skipGarage: cleared == null, botBuild: q.get('bot') === '1', weapon: q.get('weapon') === 'auto' ? 'auto' : undefined, level,
    // `campaign=<index>` or `quick=<seed>[&minutes=]`: play a level; `intensity=easy|steady|hard`
    play: q.get('campaign') ? { campaign: Number(q.get('campaign')) } : q.get('quick') ? { quick: { seed: Number(q.get('quick')), minutes: Number(q.get('minutes') ?? 15) } } : undefined,
    intensity: q.get('intensity') ?? undefined, startWave: q.get('boss') === '1' ? 5 : undefined,
    stars: q.get('stars') ? Number(q.get('stars')) : undefined } });
if (q.get('boss') === '1') session.tuning.set('towerdefense.railDamageMult', 0.01); // keep the demo's first opening available for input checks
session.step(Math.max(1, Math.round(Number(q.get('sec') ?? 0) * 30)));
const r = await module.loadRenderer(), app = document.getElementById('field')!;
r.mount(app, { profile: session.ctx.profile, send: a => session.sim.receive?.(a), insets: { top: 0, right: 0, bottom: inset, left: 0 }, hudControls: useHud });
const hudRoot = document.getElementById('hud')!, probe = document.getElementById('probe')!;
const renderHud = () => { if (useHud) render(h(HudLayer, { session, profile, paused: false, layout: legendOn ? 'controller' : 'touch', fake: true }), hudRoot); };
const hudInset = () => useHud ? probe.offsetHeight : inset;
const insets = () => useHud ? readHudInsets(app, probe) : { top: 0, right: 0, bottom: inset, left: 0 };
// __td.power({ grid, stalled, overdrive }) overrides the cables' power state for screenshots
let power: Partial<TdSnapshot> | null = null;
const paint = () => r.render({ ...session.sim.snapshot() as TdSnapshot, ...power }, session.ctx.bike(), input.state());
const resize = () => { r.resize?.(innerWidth, innerHeight); r.setInsets?.(insets()); paint(); };
document.getElementById('inset')!.style.height = `${inset}px`;
document.getElementById('inset')!.hidden = useHud || inset <= 0;
renderHud();
const observer = new ResizeObserver(resize); if (useHud) observer.observe(probe);
window.addEventListener('resize', resize); resize();
window.addEventListener(HUD_LAYOUT_EVENT, resize);
await r.ready?.();
paint();
// ?compose=/path/painting.webp: hide the game canvas and show the single-road painting with real sprites under the
// real status rows and shell HUD, laid out as the new field will be.
const composeBg = q.get('compose');
if (composeBg) {
  const { drawCompose } = await import('./td-paint-guide');
  const gameCanvas = app.querySelector('canvas')!; gameCanvas.style.opacity = '0';
  const own = document.createElement('canvas'); own.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  app.prepend(own);
  const L = layout(innerWidth, innerHeight, insets(), useHud);
  const k = await drawCompose(own, composeBg, innerWidth, innerHeight, L.field, Math.min(2, devicePixelRatio || 1), composeBg.includes('landscape') ? 'landscape' : 'portrait');
  document.body.dataset.compose = JSON.stringify({ k, hud: hudInset(), top: L.current.y + L.current.h + 12 });
}
const L0 = () => layout(innerWidth, innerHeight, insets(), useHud).field;
let raf = 0;
if (q.get('manual') !== '1') {
  let last = performance.now();
  const frame = (now: number) => { session.frame(Math.min(0.1, (now - last) / 1000)); last = now; paint(); raf = requestAnimationFrame(frame); };
  raf = requestAnimationFrame(frame);
}
window.__td = {
  snapshot: () => session.sim.snapshot() as TdSnapshot,
  advance: (seconds: number) => { session.step(Math.round(seconds * 30)); paint(); },
  send: (a: unknown) => { session.sim.receive?.(a); },
  ui: () => {
    const L = layout(innerWidth, innerHeight, insets(), useHud), s = session.sim.snapshot() as TdSnapshot, ws = s.workshop;
    const p = ws?.pad == null || ws.pad === BASE_PAD ? { x: BASE_X, y: BASE_Y } : PADS[ws.pad];
    return { layout: L, base: toScreen(L.field, { x: BASE_X, y: BASE_Y }),
      pads: PADS.map(p => ({ id: p.id, ...toScreen(L.field, p) })),
      menu: ws ? radialLayout(innerWidth, L.UH, toScreen(L.field, p), ws.rows.length) : null };
  },
  drawnField: () => (r as unknown as { L: ReturnType<typeof layout> }).L.field,
  // the 3D battlefield: built for the level being played, and its draw stats
  world3d: () => { const x = r as unknown as { world: { info(): Record<string, unknown> } | null; worldBuilt: unknown; geo: { level: unknown } }; return x.world ? { built: x.worldBuilt === x.geo.level, ...x.world.info() } : null; },
  /** a game point on screen (css px), through the 3D camera when the battlefield is 3D */
  project: (x: number, y: number, h = 0) => { const w = (r as unknown as { world: { project(x: number, y: number, h?: number): { x: number; y: number } } | null }).world; return w ? w.project(x, y, h) : toScreen(L0(), { x, y }); },
  tune: (key: string, v: number) => session.tuning.set(key, v),
  scorches: () => (r as unknown as { world: { scorchesOnScreen(): Array<{ x: number; y: number; heat: number }> } | null }).world?.scorchesOnScreen() ?? [],
  legend: (on: boolean) => { legendOn = on; renderHud(); },
  power: (p: Partial<TdSnapshot> | null) => { power = p; paint(); },
  events: () => session.finish().events,
  dispose: () => { cancelAnimationFrame(raf); observer.disconnect(); render(null, hudRoot); offKeys(); window.removeEventListener('resize', resize); window.removeEventListener(HUD_LAYOUT_EVENT, resize); r.unmount(); session.sim.dispose?.(); },
};
declare global { interface Window { __td: {
  snapshot(): TdSnapshot; advance(seconds: number): void; send(a: unknown): void; project(x: number, y: number, h?: number): { x: number; y: number }; tune(key: string, v: number): void; scorches(): Array<{ x: number; y: number; heat: number }>;
  ui(): { layout: ReturnType<typeof layout>; base: { x: number; y: number }; pads: Array<{ id: number; x: number; y: number }>; menu: ReturnType<typeof radialLayout> | null };
  drawnField(): ReturnType<typeof layout>['field']; world3d(): ({ built: boolean } & Record<string, unknown>) | null; legend(on: boolean): void; power(p: Partial<TdSnapshot> | null): void;
  events(): ReturnType<typeof session.finish>['events']; dispose(): void;
} } }
