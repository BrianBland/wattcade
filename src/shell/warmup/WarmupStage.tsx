import { FrameGate } from './frameGate';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { GameRenderer, Insets, Profile, SessionRecord } from '../../contracts';
import type { SessionLike } from '../types';
import { lobbyGame } from '../../games/registry';
import { riderLook } from '../../cosmetics/unlocks';
import {
  checkpointLobby, getDeviceStatus, input, lobbyActiveSeconds, lobbyIsReal, lobbySession, onDemoBike, startLobby, stopLobby,
  subscribeDevices, takeLobbyPresses, WARMUP_CREDIT_S,
} from '../services';
import { deliverMenuPresses, setExternalMenuDriver } from '../menuInput';
import { attachFakeKeys } from '../fakeKeysDom';
import { DriveInScreen, type DriveInApi } from '../drivein/DriveInScreen';
import { getDriveIn } from '../drivein/store';
import { HUD_LAYOUT_EVENT, readHudInsets } from '../hud/insets';
import type { LobbyEntrance } from '../../games/warmup/render/entrance';
import { holdX, spawnAheadM, type StageEntrance } from './entrance';
import { keepScreenAwake } from '../wakeLock';
import { useScreenEffect } from '../screenEffect';

/** Stop pedalling this long after a creditable ride and it is saved on its own (a fresh ride starts). */
const AUTO_SAVE_IDLE_S = 180;
const CHECKPOINT_S = 20;

type LobbyRenderer = GameRenderer & {
  setScreen?(r: { x: number; y: number; w: number; h: number } | null): void;
  setEntrance?(e: LobbyEntrance | null): void; entered?(): boolean;
};

/**
 * The Warm-up Ride behind every menu: runs the lobby session, draws the scenery full-bleed, and drives the
 * shared InputHub for the menus. Restarts the ride (keeping the road position) when the rider changes, and
 * between the demo bike and real devices; one that drops or returns is part of the same ride, and so is one that joins
 * later, except the trainer when nobody has pedalled yet: waiting for it is not ride time.
 */
export function WarmupStage({ profile, profiles, hud, restartKey, driveInVisible, onSession, onRideEnded, entrance = null, onEntered }: {
  profile: Profile | null; profiles: readonly Profile[]; hud: boolean; restartKey: number;
  /** The lobby menu screen is up, so the Drive-In screen may show. */
  driveInVisible: boolean;
  onSession: (s: SessionLike | null) => void;
  /** A creditable ride ended because of a restart, rider change, auto-save or leaving for a game. */
  onRideEnded: (r: SessionRecord) => void;
  /** A game's entrance on the road: one to ride into ('enter'), or the one just ridden out of ('exit'). */
  entrance?: StageEntrance | null;
  /** The rider went through the 'enter' entrance (called right after the frame that shows it, flash and all). */
  onEntered?: () => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const renderer = useRef<LobbyRenderer | null>(null);
  const entranceRef = useRef<StageEntrance | null>(entrance); entranceRef.current = entrance;
  const driveIn = useRef<DriveInApi | null>(null);
  const size = useRef({ w: 0, h: 0, inset: 0 });
  const [demo, setDemo] = useState(onDemoBike);
  const [autoSaves, setAutoSaves] = useState(0);
  const cb = useRef({ onSession, onRideEnded, onEntered }); cb.current = { onSession, onRideEnded, onEntered };
  const riders = useMemo(() => profiles.filter(p => p.id !== profile?.id)
    .map(p => ({ id: p.id, name: p.name, look: riderLook(p) })), [profiles, profile?.id]);
  const readInsets = (): Insets => readHudInsets(mount.current, probe.current);

  const [joins, setJoins] = useState(0);
  useEffect(() => {
    let had = getDeviceStatus().trainer.connected;
    return subscribeDevices(() => {
      const has = getDeviceStatus().trainer.connected;
      if (has && !had && lobbyActiveSeconds() < 5) setJoins(n => n + 1); // (a last cadence is held for 3 s)
      had = has; setDemo(onDemoBike());
    });
  }, []);

  // ride lifecycle: cleanup credits the ride that is ending
  useEffect(() => {
    const s = startLobby(profile);
    s.sim.receive?.({ type: 'riders', riders });
    cb.current.onSession(s);
    return () => {
      const rec = stopLobby();
      cb.current.onSession(null);
      if (rec) cb.current.onRideEnded(rec);
    };
  }, [profile?.id, demo, joins, restartKey, autoSaves]);
  useEffect(() => { lobbySession()?.sim.receive?.({ type: 'riders', riders }); }, [riders]);

  // renderer (remounted per rider, and when their look changes in the Locker)
  const lookKey = profile ? JSON.stringify(riderLook(profile)) : '';
  useEffect(() => {
    let disposed = false;
    void lobbyGame.loadRenderer().then((r) => {
      if (disposed || !mount.current) return;
      r.mount(mount.current, { profile: profile ?? { color: '#00f0ff' } as Profile, insets: readInsets(),
        send: action => lobbySession()?.sim.receive?.(action) });
      renderer.current = r;
    });
    return () => { disposed = true; renderer.current?.unmount(); renderer.current = null; };
  }, [profile?.id, lookKey, profile?.settings.units, profile?.settings.reducedMotion]);
  useEffect(() => { renderer.current?.setInsets?.(readInsets()); }, [hud]);

  // frame loop, input, screen kept awake
  useScreenEffect(() => {
    setExternalMenuDriver(true);
    const detachKeys = input.attachKeyboard(window);
    const detachPad = input.attachGamepad();
    const detachFake = attachFakeKeys();
    const releaseWake = keepScreenAwake();
    const onVis = () => { if (document.visibilityState === 'hidden') checkpointLobby(); };
    document.addEventListener('visibilitychange', onVis); window.addEventListener('pagehide', checkpointLobby);
    const el = mount.current!;
    const hudLayout = () => renderer.current?.setInsets?.(readInsets());
    window.addEventListener(HUD_LAYOUT_EVENT, hudLayout);
    const ro = new ResizeObserver(() => { renderer.current?.resize?.(el.clientWidth, el.clientHeight); renderer.current?.setInsets?.(readInsets()); size.current = { w: el.clientWidth, h: el.clientHeight, inset: probe.current?.offsetHeight ?? 0 }; });
    ro.observe(el); if (probe.current) ro.observe(probe.current);

    size.current = { w: el.clientWidth, h: el.clientHeight, inset: probe.current?.offsetHeight ?? 0 };
    let raf = 0, last = performance.now(), still = 0, sinceCheck = 0, sentTo: unknown = null, sentOn = false;
    // the entrance placed on the road: which request it is, where it stands, whether A moved it, and whether it fired
    let lastWant: StageEntrance | null = null;
    let placed: { key: number; x: number; d: number; jumped: boolean; fired: boolean; r: LobbyRenderer } | null = null;
    const placeEntrance = (snap: { d?: number; v?: number; riderView?: { aheadM?: number } }) => {
      const want = entranceRef.current, r = renderer.current, d = snap.d;
      if (want !== lastWant) { if (lastWant && lastWant.key !== want?.key) lastWant.dispose?.(); lastWant = want; } // a replaced entrance lets go of its clip
      if (!want || !r?.setEntrance || typeof d !== 'number') { if (!want && placed) { placed.r.setEntrance?.(null); placed = null; } return; }
      const show = (x: number) => r.setEntrance!({ kind: want.kind, style: want.style, x, color: want.color, label: want.label, ...(want.art ? { art: want.art } : {}) });
      if (placed?.key === want.key && placed.r === r) {
        if (want.kind !== 'enter') return;
        if (want.hold) { const x = holdX(placed.x, placed.d, d); placed.d = d; if (x !== placed.x) { placed.x = x; show(x); } } // still loading: it backs away as you near it
        else if (want.jump && !placed.jumped) { placed.jumped = true; placed.x = d; show(d); }
        return;
      }
      const x = want.kind === 'exit' ? d : d + spawnAheadM(snap.v ?? 0, snap.riderView?.aheadM ?? 25);
      placed = { key: want.key, x, d, jumped: false, fired: false, r };
      show(x);
    };
    const draws = new FrameGate();
    let drawDt = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      const s = lobbySession();
      if (s) {
        s.frame(dt);
        deliverMenuPresses(takeLobbyPresses());
        const on = getDriveIn().on;
        if (s !== sentTo || on !== sentOn) { sentTo = s; sentOn = on; s.sim.receive?.({ type: 'driveIn', on }); } // the scenery blends in / out
        drawDt += dt;
        if (document.visibilityState !== 'hidden' && draws.ready(now)) {
          const snap = s.sim.snapshot();
          const { w, h, inset } = size.current;
          // the DOM video and the canvas frame share one rect, computed before the canvas draws
          renderer.current?.setScreen?.(driveIn.current?.tick(Math.min(0.25, drawDt), w, h, inset, (snap as { driveIn?: number }).driveIn ?? 0) ?? null);
          placeEntrance(snap as { d?: number });
          renderer.current?.render(snap, s.ctx.bike(), input.state());
          drawDt = 0;
          if (placed && !placed.fired && entranceRef.current?.kind === 'enter' && placed.r.entered?.()) { placed.fired = true; cb.current.onEntered?.(); }
        }
        still = s.ctx.bike().cadence3s < 10 ? still + dt : 0;
        sinceCheck += dt;
        if (sinceCheck >= CHECKPOINT_S || (still > AUTO_SAVE_IDLE_S && sinceCheck >= 5)) {
          sinceCheck = 0;
          if (lobbyIsReal() && lobbyActiveSeconds() >= WARMUP_CREDIT_S) {
            if (still > AUTO_SAVE_IDLE_S) { still = 0; setAutoSaves((n) => n + 1); } else checkpointLobby();
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener(HUD_LAYOUT_EVENT, hudLayout); setExternalMenuDriver(false);
      detachKeys(); detachPad(); detachFake();
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', checkpointLobby);
      releaseWake();
      lastWant?.dispose?.();
    };
  }, []);

  return (
    <>
      <div class="game-host stage">
        <div class="mount" ref={mount} />
        <div class="hud-probe" ref={probe} style={hud ? undefined : { height: 0 }} />
      </div>
      <DriveInScreen api={driveIn} visible={driveInVisible} />
    </>
  );
}
