// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import type { CadenzaSnapshot } from '../sim/sim';
import { Hud, shipLabel } from '../render/hud';
import { rideTimeline } from './fixtures';

afterEach(() => { document.body.innerHTML = ''; });
it('puts coaching and the countdown in the main text, with the actual target underneath', () => {
  const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'target-follow' }, simOpts: { difficulty: 'pro' }, media: { timeline: rideTimeline([[0, 50, 'verse'], [50, 100, 'drop'], [100, 150, 'break']]) } });
  const hud = new Hud(document.body);
  s.step(48 * 30);
  hud.update(s.sim.snapshot() as CadenzaSnapshot, '#00f0ff', 48);
  expect(document.querySelector('.ws-callout b')!.textContent).toBe('2');
  expect(document.querySelector('.ws-callout span')!.textContent).toBe('Sprint incoming');
  expect(document.querySelector('.ws-zone b')!.textContent).toBe('Z2–3'); // the band asked for, not the countdown's open ceiling
  s.step(2 * 30);
  hud.update(s.sim.snapshot() as CadenzaSnapshot, '#00f0ff', 50, 231.6);
  expect(document.querySelector('.ws-zone span')!.textContent).toBe('0:15 left');
  expect(document.querySelector('.ws-zone')!.textContent).toMatch(/232 \/ \d+\+ W$/); // live watts beside the target
  s.step(30);
  const snap = s.sim.snapshot() as CadenzaSnapshot;
  snap.effort.instruction = 'Harder'; // sustained underpower wins over the usual sprint instruction
  snap.effort.coaching = 'harder';
  hud.update(snap, '#00f0ff', 51);
  expect(document.querySelector('.ws-callout b')!.textContent).toBe('Harder');
  expect(document.querySelector('.ws-zone')!.textContent).not.toContain('DROP');
  expect(document.querySelector('.ws-callout span')!.textContent).toMatch(/^Z5 · \d+\+ W$/);
  hud.dispose();
});

it('fades routine instructions, keeps sustained coaching visible, and clears it when back on target', () => {
  const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'target-follow' }, simOpts: { difficulty: 'pro' }, media: { timeline: rideTimeline([[0, 90, 'verse'], [90, 150, 'break']]) } });
  s.step(30 * 20);
  const snap = s.sim.snapshot() as CadenzaSnapshot, hud = new Hud(document.body);
  const visible = () => document.querySelector('.ws-callout')!.classList.contains('on');
  hud.update(snap, '#00f0ff', 0); expect(visible()).toBe(true);
  hud.update(snap, '#00f0ff', 3.1); expect(visible()).toBe(false);
  snap.effort.coaching = 'harder'; snap.effort.instruction = 'Harder';
  hud.update(snap, '#00f0ff', 4); expect(visible()).toBe(true);
  hud.update(snap, '#00f0ff', 15); expect(visible()).toBe(true);
  snap.effort.coaching = 'easier'; snap.effort.instruction = 'Ease Off';
  hud.update(snap, '#00f0ff', 16); expect(document.querySelector('.ws-callout b')!.textContent).toBe('Ease Off');
  snap.effort.coaching = null; snap.effort.instruction = 'Hold Steady';
  hud.update(snap, '#00f0ff', 17); expect(visible()).toBe(false);
  s.step(30 * 70);
  hud.update(s.sim.snapshot() as CadenzaSnapshot, '#00f0ff', 18);
  expect(visible()).toBe(true); expect(document.querySelector('.ws-callout b')!.textContent).toBe('Break');
  expect(document.querySelector('.ws-callout span')!.textContent).toBe('Easy pedaling · Z1–2');
  hud.update(s.sim.snapshot() as CadenzaSnapshot, '#00f0ff', 22.1); expect(visible()).toBe(false);
  expect(document.querySelector('.ws-zone b')!.textContent).toContain('Z1');
  expect(document.querySelector('.ws-zone')!.textContent).toMatch(/W · easy$/);
  hud.dispose();
});

it('starts the ride from the touch menu', () => {
  const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput() });
  const hud = new Hud(document.body);
  hud.setSend((a) => s.sim.receive?.(a));
  hud.update(s.sim.snapshot() as CadenzaSnapshot, '#00f0ff', 0);
  const row = document.querySelector('[data-i="5"]')!;
  expect(row.textContent).toContain('Ride');
  row.dispatchEvent(new Event('pointerdown', { bubbles: true })); s.step(1);
  expect((s.sim.snapshot() as CadenzaSnapshot).menu).toBeNull();
  hud.dispose();
});

it('preserves touch targets while the countdown fraction and track color change', () => {
  const s=createGameSession({game:module,profile:testProfile(),input:new NullInput()});
  const hud=new Hud(document.body),snap=s.sim.snapshot() as CadenzaSnapshot;
  hud.update(snap,'#00f0ff',0);const row=document.querySelector('[data-i="4"]');
  snap.menu!.left-=.01;hud.update(snap,'#ff3080',.01);
  expect(document.querySelector('[data-i="4"]')).toBe(row);hud.dispose();
});

it('labels the ship row with its lane perk only when it changes the road', () => {
  expect(shipLabel({ name: 'Manta', lanes: 5 })).toBe('Manta · 5 lanes');
  expect(shipLabel({ name: 'Lancer', lanes: 3 })).toBe('Lancer');
  expect(shipLabel(undefined)).toBe('Triad');
});

it('places popups outside the score box and mirrors reducedMotion on the HUD root', () => {
  const hud = new Hud(document.body);
  hud.pop('CHAIN 50', 10);
  const pop = document.querySelector('.ws-pop')!;
  const score = document.querySelector('.ws-score')!;
  expect(pop.textContent).toBe('CHAIN 50');
  expect(score.contains(pop)).toBe(false);
  hud.setReducedMotion(false);
  expect(document.querySelector('.ws-hud')!.getAttribute('data-reduced-motion')).toBe('false');
  hud.setReducedMotion(true);
  expect(document.querySelector('.ws-hud')!.getAttribute('data-reduced-motion')).toBe('true');
  hud.dispose();
});

it('shows RPM guidance on the launch meter in ERG mode and PUNCH IT in grade mode', () => {
  const tl = rideTimeline([[0, 50, 'verse'], [50, 90, 'drop']]);
  const hud = new Hud(document.body);
  const grade = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'target-follow' }, media: { timeline: tl }, simOpts: { difficulty: 'pro', trainer: 'grade' } });
  grade.step(51 * 30);
  hud.update(grade.sim.snapshot() as CadenzaSnapshot, '#00f0ff', 51);
  expect(document.querySelector('.ws-launch .lbl')!.textContent).toBe('PUNCH IT!');

  const erg = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'target-follow' }, media: { timeline: tl }, simOpts: { difficulty: 'pro', trainer: 'erg' } });
  erg.step(51 * 30);
  hud.update(erg.sim.snapshot() as CadenzaSnapshot, '#00f0ff', 51);
  expect(document.querySelector('.ws-launch .lbl')!.textContent).toBe('SPIN 90+ RPM!');
  hud.dispose();
});
