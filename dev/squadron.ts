import '../src/styles/main.css';
import { createGameSession, NullInput, testProfile } from '../src/core';
import { synthTimeline } from '../src/media/synth/queue';
import { module } from '../src/games/starfighter';
import { LEVEL_MINUTES } from '../src/games/starfighter/sim/progression';
import { SfRenderer } from '../src/games/starfighter/render/renderer';
const q = new URLSearchParams(location.search), profile = testProfile({ color: '#73c6d9' });
// ?level=N seeds every craft at level N (minutes from the level table); ?pace=N speeds in-ride arsenal tiers.
const craft = q.get('craft') ?? 'cruiser', s = LEVEL_MINUTES[Math.max(0, Math.min(9, Number(q.get('level') ?? 1) - 1))] * 60;
if (q.get('level') || q.get('unlocked') === '1' || craft !== 'cruiser') profile.gameData.starfighter = { v: 3, best: 0, legacyBest: 0, runs: 1, onTargetS: s, unlockCredit: 1000, craft, totals: { kills: 0, bosses: 0 }, craftS: { cruiser: s, gunship: s, escort: s, striker: s }, unlocked: ['cruiser', 'gunship', 'escort', 'striker'] };
const session = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: q.get('script') ?? 'z2' },
  seed: Number(q.get('seed') ?? 1), simOpts: { skipHangar: q.get('menu') !== '1', craft },
  media: { timeline: synthTimeline({ style: (q.get('style') ?? 'mixed') as 'mixed', songs: Number(q.get('songs') ?? 20), seed: Number(q.get('mseed') ?? 3) }) } });
if (q.get('tester') === '1') session.tuning.set('starfighter.testerUnlockAll', 1);
if (q.get('weave')) session.tuning.set('starfighter.weave', Number(q.get('weave')));
if (q.get('pace')) session.tuning.set('starfighter.arsenalPace', Number(q.get('pace')));
// ?tune=burnDip:6,burnFov:3 sets any starfighter tunable.
for (const kv of (q.get('tune') ?? '').split(',').filter(Boolean)) { const [k, v] = kv.split(':'); session.tuning.set(`starfighter.${k}`, Number(v)); }
const renderer = new SfRenderer();
renderer.mount(document.getElementById('app')!, { profile, send: a => session.sim.receive?.(a), insets: { top: 0, left: 0, right: 0, bottom: Number(q.get('inset') ?? 100) } });
session.step(Math.round(Number(q.get('sec') ?? 0) * 30));
const frame = () => renderer.render(session.sim.snapshot(), session.ctx.bike(), session.ctx.input());
const api = { advance(seconds: number, render = true) { session.step(Math.round(seconds * 30)); if(render) frame(); }, snapshot: () => session.sim.snapshot(),
  // Review: draw a doctored snapshot (e.g. a chosen flagship, or explosions at fixed ages).
  draw: (s: unknown) => renderer.render(s, session.ctx.bike(), session.ctx.input()),
  resources: () => renderer.debugResources(), audit: (on: boolean) => renderer.debugAudit(on), position: () => session.ctx.media?.positionS() ?? 0, script: (name: string) => session.fakeBike?.useScript(name),
  dispose: () => { renderer.unmount(); session.sim.dispose?.(); } };
Object.assign(window, { __squadron: api });
if (q.get('manual') === '1') frame(); else { let last = performance.now(); const loop = (now: number) => { session.frame(Math.min(0.1, (now - last) / 1000)); last = now; frame(); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
