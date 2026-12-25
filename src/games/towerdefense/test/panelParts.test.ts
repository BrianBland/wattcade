// @vitest-environment jsdom
// The weapon, power and radar panel during a ride: only the part that changed is written, what is on the page is what a
// panel written whole would show, and nothing in it stays long enough for its animation to show (the radar's sweep, a cued
// tier key's pulse), as when all of it was written every frame.
import { expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile, type Script } from '../../../core';
import { hash01 } from '../../../core/rng';
import { module } from '../index';
import { TdHud } from '../render/panels';
import { layout } from '../render/layout';
import type { TdSnapshot } from '../sim/types';

/** Power wavers with every reading of a real trainer (four a second), so the needle moves in nearly every frame. */
const rider: Script = { name: 'rider', description: '', cadence: () => 88, powerFtp: (t) => 0.6 + 0.1 * hash01(Math.floor(t * 4)) };
const L = layout(1180, 820, 110);
const start = (script: string) => createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script }, seed: 7, simOpts: { skipGarage: true } });
/** the weapons, the power ladder, the radar */
const parts = (hud: TdHud) => [...hud.root.querySelector('.td-current')!.children];

const page = (hud: TdHud) => hud.root.querySelector('.td-current')!.outerHTML;

/** Seconds the sweep of a new radar waits before it moves, from the panel's own styles. */
function standstill(hud: TdHud): number {
  const rule = /\.td-radar-well::before\s*\{[^}]*?animation:\s*td-radar-sweep-h\s([^;}]*)/.exec(hud.root.querySelector('style')!.textContent!)![1]!;
  const [, delay] = [...rule.matchAll(/(?<![\w.])(\d*\.?\d+)s\b/g)].map((m) => Number(m[1])); // duration, then delay
  return delay ?? 0;
}

it.each(['idle', 'rider'])('every radar of a ride is replaced before its sweep starts to move (%s)', (who) => {
  const s = start('idle');
  if (who === 'rider') s.fakeBike!.useScript(rider);
  const hud = new TdHud(), whole = new TdHud(), writes = [0, 0, 0];
  let kept: Element[] = [], since = 0, longest = 0, frames = 0;
  for (let i = 0; i < 30 * 40; i++) {
    s.step(1);
    const x = s.sim.snapshot() as TdSnapshot, b = s.bikeStore.get();
    if (i === 30 * 28) s.sim.receive!({ type: 'weapon', weapon: 'rail', epoch: x.inputEpoch }); // its charge moves every frame
    const extras = { bike: { watts: b.power3s, rpm: b.raw.cadence ?? 0, hr: null, elapsedS: b.activeSeconds } };
    hud.render(x, L, 1180, null, extras);
    whole.render({ ...x, radar: x.radar && { ...x.radar } }, L, 1180, null, extras);
    expect(page(hud), `step ${i}`).toBe(page(whole));
    if (!hud.root.querySelector('.td-radar-well')) { kept = []; continue; }
    const now = parts(hud); frames++;
    if (now[2] !== kept[2]) since = i;
    now.forEach((el, k) => { writes[k]! += Number(el !== kept[k]); });
    kept = now; longest = Math.max(longest, (i + 1 - since) / 30);
  }
  expect(frames).toBeGreaterThan(30 * 20); // the radar was up for a while
  expect(longest).toBeGreaterThan(0);
  expect(standstill(hud), 'the sweep\'s delay (animation in render/panels.ts)').toBeGreaterThan(longest * 1.5);
  expect(writes[2], 'the radar is not written with every move of the needle').toBeLessThan(frames / 5);
  if (who === 'rider') expect(writes[0]! + writes[1]!, 'the needle and the rail\'s charge moved').toBeGreaterThan(frames / 3);
}, 20000);

it('writes only what changed between two radar pictures, and all of it with a new one, even one that looks the same', () => {
  const s = start('z2'), hud = new TdHud();
  s.step(30 * 40);
  const x = s.sim.snapshot() as TdSnapshot, draw = (radar: TdSnapshot['radar'], ftp: number) => { hud.render({ ...x, radar, power: { ...x.power, nowFtp: ftp } }, L, 1180); return parts(hud); };
  expect(x.radar).not.toBeNull();
  const a = draw(x.radar, 0.6), b = draw(x.radar, 0.7), c = draw({ ...x.radar! }, 0.8);
  expect(a.map((el, k) => el === b[k])).toEqual([true, false, true]);
  expect(b.map((el, k) => el === c[k])).toEqual([false, false, false]);
  // paused: the same picture over and over, so the sweep still crosses the radar behind the pause screen
  for (let i = 0; i < 30; i++) expect(draw(x.radar, 0.8)[2]).toBe(c[2]);
});
