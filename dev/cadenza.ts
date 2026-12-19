// Dev harness: Cadenza on the fake bike with a synth queue (no audio), without the shell.
//   /dev/cadenza.html?script=target-follow&style=edm&songs=2&sec=40&autopilot=1&inset=120&speed=1&menu=1&diff=pro&ship=manta   (ship = triad | lancer | manta; unlocks every ship)
import { createGameSession, NullInput, testProfile } from '../src/core';
import { InputHub } from '../src/input';
import { synthTimeline } from '../src/media/synth/queue';
import { module } from '../src/games/cadenza';

const q = new URLSearchParams(location.search);
const inset = Number(q.get('inset') ?? 120), speed = Number(q.get('speed') ?? 1);
const hub = new InputHub(); hub.attachKeyboard(window);
const timeline = synthTimeline({ style: (q.get('style') ?? 'edm') as 'edm', songs: Number(q.get('songs') ?? 2), seed: Number(q.get('seed') ?? 1), mix: 'automix' });
const ship=q.get('ship');
const profile=testProfile({...(q.has('stats')?{settings:{...testProfile().settings,debugStats:true}}:{}),achievements:q.has('ships')||ship?['cz_sets','cz_launches']:[],...(ship?{gameData:{cadenza:{ship}}}:{})});
const session = createGameSession({
  game: module, profile, input: q.get('autopilot') ? new NullInput() : hub, fake: { script: q.get('script') ?? 'target-follow' },
  media: { timeline }, simOpts: { ...(q.get('autopilot') ? { autopilot: true } : {}), ...(q.get('menu') ? {} : { difficulty: q.get('diff') ?? 'pro' }) },
});
// tune=artPass:1,mixer:1 sets cadenza tunables (1/0 = on/off) before the ride starts
for (const kv of (q.get('tune') ?? '').split(',').filter(Boolean)) {
  const [k, v] = kv.split(':'); session.tuning.set(`cadenza.${k}`, v === '1' ? true : v === '0' ? false : Number(v));
}
session.step(Math.round(Number(q.get('sec') ?? 0) * 30));
const app = document.getElementById('app')!, bar = document.getElementById('hudfake')!;
bar.style.height = `${inset}px`;
const r = await module.loadRenderer();
r.mount(app, { profile, send: (a) => { session.sim.receive?.(a); if(speed===0)session.step(1); if(q.has('manual'))r.render(session.sim.snapshot(),session.bikeStore.get(),session.ctx.input()); }, insets: { top: 0, right: 0, bottom: inset, left: 0 } });
if(!q.has('noprep'))await r.prepare?.(session.sim.snapshot()); // as the shell does (GameHost): warm shaders before the first frame
let last = performance.now();
const loop = (now: number) => {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if(speed>0)session.step(Math.max(1, Math.round((dt * speed) / (1 / 30))));
  const b = session.bikeStore.get();
  bar.textContent = `${Math.round(b.power3s)} W · ${Math.round(b.cadence3s)} rpm · grade ${(session.mixer.command as any)?.gradePct?.toFixed?.(1) ?? '-'}% · p ${session.media!.positionS().toFixed(1)} s`;
  r.render(session.sim.snapshot(), b, session.ctx.input());
  (window as any).__frames = ((window as any).__frames ?? 0) + 1;
  if(!q.has('manual'))requestAnimationFrame(loop);
  (window as any).__cadenzaReady=true;
};
requestAnimationFrame(loop);
