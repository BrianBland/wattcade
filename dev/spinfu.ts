// Standalone dev harness for Spin-Fu without the shell:
//   /dev/spinfu.html?script=cadence-follow&inset=80&pairing=gloves_butts
//   &save=<json> plays with that Spin-Fu save (the backstage Studio Wall); &backstage=0 skips the backstage lobby.
import { unlockAudio } from '../src/audio/sfx';
import { createGameSession, testProfile } from '../src/core';
import { InputHub } from '../src/input';
import { module as spinfu } from '../src/games/spinfu';
import { ROSTER } from '../src/games/spinfu/sim/roster';
import type { SpinFuSnapshot } from '../src/games/spinfu/sim/types';

const q = new URLSearchParams(location.search);
const inset = Number(q.get('inset') ?? 72);
const script = q.get('script') ?? 'cadence-follow';
let pairing = q.get('pairing') ?? undefined;
const winchCatch = q.get('winchCatch') ?? undefined;

const hub = new InputHub();
hub.attachKeyboard(window);
window.addEventListener('pointerdown', () => unlockAudio(), { once: true });

const save = q.get('save');
const base = testProfile();
const profile = save ? { ...base, gameData: { ...base.gameData, spinfu: JSON.parse(save) } } : base;
const backstage = q.get('backstage') === '0' ? { backstage: false } : {};
const app = document.getElementById('app')!;
const bar = document.getElementById('hudfake')!;
bar.style.height = `${inset}px`;

const simOpts = { ...backstage, ...(pairing ? { pairing } : {}), ...(winchCatch ? { winchCatch } : {}) };
let session = createGameSession({
  game: spinfu,
  profile,
  input: hub,
  fake: { script },
  seed: 1,
  simOpts,
});

const r = await spinfu.loadRenderer();
r.mount(app, { profile, insets: { top: 0, right: 0, bottom: inset, left: 0 } });
await r.ready?.();
await r.prepare?.(session.sim.snapshot());

const sel = document.createElement('select');
const optAuto = document.createElement('option');
optAuto.value = '';
optAuto.textContent = 'Auto Endless Show';
sel.appendChild(optAuto);
for (const p of ROSTER) {
  const o = document.createElement('option');
  o.value = p.id;
  o.textContent = `${p.weightClass.toUpperCase()}: ${p.weapon.name} vs ${p.enemy.name}`;
  if (p.id === pairing) o.selected = true;
  sel.appendChild(o);
}
sel.addEventListener('change', () => {
  pairing = sel.value || undefined;
  session = createGameSession({
    game: spinfu,
    profile,
    input: hub,
    fake: { script },
    seed: 1,
    simOpts: { ...backstage, ...(pairing ? { pairing } : {}) },
  });
});

const status = document.createElement('span');
bar.appendChild(sel);
bar.appendChild(status);

const manual = q.get('manual') === '1';

const advance = (dt: number) => {
  session.frame(dt);
  const b = session.bikeStore.get();
  const snap = session.sim.snapshot() as SpinFuSnapshot;
  status.textContent = `${Math.round(b.power3s)} W · ${Math.round(b.cadence3s)} rpm · lvl ${snap.studio.resistanceLevelPct}% · ${snap.phase} · ${snap.weapon.name} · KOs ${snap.rider.totalKos}`;
  r.render(snap, b, session.ctx.input());
  return snap;
};

(window as unknown as { __sf: unknown; __sfAdvance: (dt: number) => SpinFuSnapshot }).__sf = {
  get session() { return session; },
  r,
};
(window as unknown as { __sfAdvance: (dt: number) => SpinFuSnapshot }).__sfAdvance = advance;

if (manual) {
  advance(1 / 30);
} else {
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    advance(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
