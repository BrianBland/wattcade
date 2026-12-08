// Dev harness for arcade card shots (src/shell/cards/shots.ts): one game's real renderer on the fake bike, no shell, no HUD.
//   /dev/capture.html?game=hamster&script=z2&sec=900&seed=1&opts={"autopilot":true}&media=edm
// Steps the sim `sec` seconds headlessly first so it shows a game in full swing, then renders in real time
// (manual=1: only when a script calls __advance(ms), on a virtual clock, for frame-exact screenshots).
import { createGameSession, NullInput, testProfile } from '../src/core';
import { synthTimeline } from '../src/media/synth/queue';
import { getGame } from '../src/games/registry';

const q = new URLSearchParams(location.search);
if (q.get('hudGuide') === '1') await import('../src/styles/main.css');
const game = getGame(q.get('game') ?? '')!;
const baseProfile = testProfile({ color: q.get('color') ?? '#ff2bd6' });
const profilePatch = q.get('profile') ? JSON.parse(q.get('profile')!) as Record<string, unknown> : null;
const mergedProfile = profilePatch
  ? {
      ...baseProfile,
      ...profilePatch,
      settings: { ...baseProfile.settings, ...((profilePatch.settings as Record<string, unknown> | undefined) ?? {}) },
      gameData: { ...baseProfile.gameData, ...((profilePatch.gameData as Record<string, unknown> | undefined) ?? {}) },
    }
  : baseProfile;
const profile = q.get('reducedMotion') === '1'
  ? { ...mergedProfile, settings: { ...mergedProfile.settings, reducedMotion: true } }
  : mergedProfile;
if (q.get('reducedMotion') === '1' || profile.settings.reducedMotion) {
  document.documentElement.dataset.reducedMotion = 'true';
}
const insetB = Math.max(0, Number(q.get('insetB') ?? 0) || 0);
const insets = { top: 0, right: 0, bottom: insetB, left: 0 };
const media = q.get('media') ? { timeline: synthTimeline({ style: q.get('media') as 'edm', songs: 2, seed: 1, mix: 'automix' }) } : undefined;
const session = createGameSession({
  game, profile, input: new NullInput(), fake: { script: q.get('script') ?? 'z2' }, seed: Number(q.get('seed') ?? 1),
  simOpts: JSON.parse(q.get('opts') ?? '{}'), ...(media ? { media } : {}),
});
session.step(Math.round(Number(q.get('sec') ?? 0) * 30));
const r = await game.loadRenderer();
const app = document.getElementById('app')!;
r.mount(app, { profile, send: (a) => session.sim.receive?.(a), insets });
await r.ready?.();
await r.prepare?.(session.sim.snapshot());
r.setInsets?.(insets);
if (insetB > 0 && q.get('hudGuide') === '1') {
  const guide = document.createElement('div');
  guide.id = 'hud-inset-guide';
  guide.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${insetB}px;background:rgba(10,16,30,0.42);border-top:2px dashed rgba(255,215,90,0.85);pointer-events:none;z-index:9999;box-sizing:border-box;`;
  document.body.appendChild(guide);
}
type W = { __frames?: number; __advance?: (ms: number) => void; __vclock?: (ms: number) => void };
const w = window as unknown as W;
const frame = (fraction: number) => { r.render(session.sim.snapshot(), session.bikeStore.get(), session.ctx.input(), fraction); w.__frames = (w.__frames ?? 0) + 1; };
// manual=1 (capture script): time only moves when the script calls __advance(ms); performance.now is virtual (__vclock).
if (q.get('manual')) {
  let acc = 0;
  w.__advance = (ms) => { w.__vclock?.(ms); acc += ms / 1000; const n = Math.floor(acc * 30); acc -= n / 30; if (n) session.step(n); frame(acc * 30); };
} else {
let last = performance.now(), acc = 0;
const loop = (now: number) => {
  acc += Math.min(0.1, (now - last) / 1000); last = now;
  const n = Math.floor(acc * 30); acc -= n / 30;
  if (n) session.step(n);
  frame(acc * 30);
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
}
