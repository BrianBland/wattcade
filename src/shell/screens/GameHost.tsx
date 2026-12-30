import { UiMessage, UiPanel } from '../../ui';
import { Btn } from '../components/Bits';
import { MediaTimingStats } from '../media/MediaTimingStats';
import { BufferProgress } from '../media/BufferProgress';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CoachRecord, GameModule, GameRenderer, Insets, MusicFx, Profile, TipsLevel } from '../../contracts';
import type { MediaRun, SessionLike } from '../types';
import { ProgramSync } from '../../media/clock';
import { canPause, openingPhase, startTarget } from '../countGate';
import { debugActions, getFake, activeSession, hasConnectedController, input, mediaEngine, onSystem, previewAward, startSession, takeLobbyFrame } from '../services';
import { attachFakeKeys } from '../fakeKeysDom';
import { HudLayer, PauseHistory } from '../hud/HudLayer';
import { HUD_LAYOUT_EVENT, readHudInsets } from '../hud/insets';
import { loadHudLayout, resolveHudLayout, saveHudLayout } from '../hud/layout';
import { controlsSignature, needsControls, playControls } from '../game/controlsSeen';
import { PauseMenu, pauseTailStart } from './PauseMenu';
import { GameIntro, IntroHelp } from '../game/GameIntro';
import { endingStep, MAX_RECAP_S } from '../game/ending';
import { adoptWarm, disposeWarm, hasPinnedCode, takeWarmGame } from '../game/prewarm';
import { rememberInsets } from '../game/gameInsets';
import { StillFrames } from '../game/stillFrames';
import { activeChrome, barOptional, loadPowerBar, savePowerBar, topRightTaken } from '../hud/barPref';
import { achievementToast, toast } from '../components/Toasts';
import { Coach, type CoachShow } from '../coach/coach';
import { duckAmbient, play, unlockAudio } from '../../audio/sfx';
import { keepScreenAwake } from '../wakeLock';
import { useScreenEffect } from '../screenEffect';
import { live, resolveLiveRun } from '../../live/client';
import { LiveHost } from '../../live/host';
import { LiveStore } from '../../live/store';
import { emptyCanvases, holdPicture } from '../game/heldPicture';
import { LiveChip, LiveVersions } from '../../live/ui';
import type { TuneDefault } from '../../live/types';
import { loadWhenOnline } from '../../live/client';

/** Ride milestone toast every this many pedalling seconds. */
const MILESTONE_S = 600;
/** A live update's renderer that isn't ready after this long is given up for the built-in one, which gets all the time it needs.
 *  Far more than any needs: Dynamo's takes half a minute on a desktop. */
const BUILD_LIMIT_MS = 300_000;

type Phase = 'intro' | 'menu' | 'play' | 'ending';
const isFake = () => getFake() || !!(activeSession() as any)?.fakeBike;

/**
 * Runs a game: controls card (first play, or when the controls/input changed) -> the game's own pre-game menu, if any
 * (trainer held neutral) -> GO: resistance ramps in at once, no countdown -> play (pause menu, mid-ride toasts) ->
 * optional recap -> onQuit (the rider rides out onto the overworld, then the summary).
 */
export function GameHost({ game, profile, media, onQuit, onAbandon, onRestart, onTrainer, onSave, onControlsSeen, onCoach, onTips }: {
  game: GameModule; profile: Profile; media?: MediaRun; onQuit: () => void; onAbandon: () => void; onRestart: () => void; onSave: (d: unknown) => void;
  /** Asked while the game may start over: if the trainer has just connected to a game on the demo bike, does so with `save` (from before this game) and says true. */
  onTrainer?: (save: unknown) => boolean;
  /** The rider started from the full controls card: remember this signature so it isn't shown again. */
  onControlsSeen?: (signature: string) => void;
  /** The Coach showed a cue or saw it learned: persist this record under `profile.settings.coach[key]`. */
  onCoach?: (key: string, record: CoachRecord) => void;
  /** The rider changed Tips from the Pause menu: persist it as `profile.settings.tips` (the profile editor's setting). */
  onTips?: (v: TipsLevel) => void;
}) {
  // music games: one player for the queue; the sim is locked to it during play (ProgramSync), the session idles while it buffers
  const music = useRef<{ engine: ReturnType<typeof mediaEngine>; sync: ProgramSync } | null>(null);
  const mount = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null); // sized by --hud-h: the band the HUD covers
  const introScroll = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [help, setHelp] = useState(false);
  const [history, setHistory] = useState(false);
  const [versions, setVersions] = useState(false);
  const [liveHost, setLiveHost] = useState<LiveHost | null>(null);
  const [pauseFocus, setPauseFocus] = useState(0);
  // games that draw their own HUD run without the shell's bar, unless the rider brought it back in Pause
  const [bar, setBar] = useState(() => loadPowerBar(game.id));
  const chrome = activeChrome(game, bar), noBar = chrome?.hud === 'mark', noBarRef = useRef(noBar); noBarRef.current = noBar;
  const tail = pauseTailStart(!!onTips, barOptional(game)); // Controls' focus index: Help/History/Versions return focus to their own button
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false); // loading waits for the connection
  // The overworld's last frame stays up while the game loads; the "Preparing" card only appears if loading is slow.
  const backdrop = useRef<HTMLDivElement>(null);
  const [frame] = useState(takeLobbyFrame);
  const [slow, setSlow] = useState(!frame);
  useEffect(() => {
    if (!frame) return;
    if (backdrop.current) { frame.style.cssText = 'width:100%;height:100%;display:block'; backdrop.current.appendChild(frame); }
    const id = setTimeout(() => setSlow(true), 900);
    return () => clearTimeout(id);
  }, []);
  const loadingRef = useRef(true);
  const [musicWait, setMusicWait] = useState('');
  const musicWaitRef = useRef('');
  const [phase, setPhaseState] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const setPhase = (p: Phase) => { phaseRef.current = p; setPhaseState(p); };
  const pausedRef = useRef(false);
  const sessionRef = useRef<SessionLike | null>(null);
  const [session, setSession] = useState<SessionLike | null>(null);
  const [layout, setLayout] = useState(loadHudLayout);
  const timers = useRef({ ending: 0, hold: 0, playS: 0 });
  const controlsSig = useRef<string | null>(null); // set while the controls card is owed this session
  const rendererRef = useRef<GameRenderer | null>(null);
  const left = useRef(false); // leaving (quit/abandon) happens once
  const leave = (fn: () => void) => { if (left.current) return; left.current = true; fn(); };
  const cb = useRef({ onQuit, onAbandon, onTrainer, onCoach }); cb.current = { onQuit, onAbandon, onTrainer, onCoach };
  const profileNow = useRef(profile); profileNow.current = profile; // the Tips setting can change mid-ride
  // The Coach (src/shell/coach): reads the sim's cues ~10 times a second during play and shows at most one
  const [coachShow, setCoachShow] = useState<CoachShow | null>(null);

  const setPause = (p: boolean) => {
    if (loadingRef.current) return;
    if (!canPause(phaseRef.current)) return;
    pausedRef.current = p; setPaused(p); if (!p) { setHelp(false); setHistory(false); setVersions(false); setPauseFocus(0); }
    const s = sessionRef.current; if (!s) return;
    if (phaseRef.current === 'menu') { if (p) s.pause(); else s.resume(); return; } // trainer stays neutral; no music yet
    if (p) { s.sim.receive?.({ type: 'inputCancel' }); s.pause(); debugActions.panic(true); music.current?.engine.pause(); } else { debugActions.panic(false); s.resume(); if (music.current) { music.current.sync = new ProgramSync(); music.current.engine.resume(); } }
  };
  const shownControls = useRef(false); // the full card was shown this session (skip the "controls are in Menu" hint)
  /** GO: release the trainer, ease the game's resistance in and start the music. No splash or sound: the ride just starts (games that race can run their own countdowns). */
  const go = () => {
    const session = sessionRef.current; if (!session || phaseRef.current === 'play') return;
    session.idle(0); // drop the press that started it
    debugActions.panic(false); session.mixer?.rampIn();
    void music.current?.engine.start(0).catch((e) => toast(`Music: ${e instanceof Error ? e.message : e}`));
    setPhase('play');
    const menu = noBarRef.current ? '❚❚' : 'Menu';
    toast(shownControls.current ? `Tap ${menu} for ride options` : `Controls and ride options: tap ${menu}`);
  };
  /** Leaving the controls card: a game still showing its own pre-game menu (variant / loadout) is run through it before GO. */
  const startFromCard = () => {
    if (loadingRef.current) return;
    if (phaseRef.current === 'intro' && controlsSig.current) { onControlsSeen?.(controlsSig.current); controlsSig.current = null; shownControls.current = true; }
    const to = startTarget(phaseRef.current, !!sessionRef.current?.sim.inMenu?.());
    if (to === 'menu') { sessionRef.current?.idle(0); setPhase('menu'); }
    else if (to === 'go') go();
  };
  const toEnding = (over: boolean) => {
    if (phaseRef.current === 'ending') return;
    pausedRef.current = false; setPaused(false); setHelp(false); setHistory(false); setVersions(false);
    setCoachShow(null); try { rendererRef.current?.coach?.(null); } catch { /* best effort */ }
    debugActions.panic(true);
    if (music.current) { music.current.engine.setVolume(0); setTimeout(() => music.current?.engine.stop(), 1500); }
    let hold = 0;
    try { hold = Math.min(MAX_RECAP_S, Math.max(0, Number(rendererRef.current?.ending?.({ over }) ?? 0) || 0)); } catch { /* best effort */ }
    timers.current.ending = 0; timers.current.hold = hold; setPhase('ending');
    if (hold === 0) play(over ? 'gameOver' : 'reward');
  };

  useScreenEffect(() => {
    loadingRef.current = true; setLoading(true); setError('');
    let warmJob = takeWarmGame(game.id, profile.id); // cleared once its game is adopted or disposed; else leaving disposes it
    let raf = 0, disposed = false, ro: ResizeObserver | null = null, renderer: GameRenderer | null = null, warmHost: HTMLElement | null = null;
    const readInsets = (): Insets => readHudInsets(mount.current, probe.current);
    const remember = (i: Insets) => { const el = mount.current; if (el) rememberInsets(game.id, el.clientWidth, el.clientHeight, hasConnectedController(), i, noBarRef.current); return i; };
    const still = new StillFrames(), detachStill = still.attach(window); // skips pictures that would repeat the last one
    const hudLayout = () => { still.wake(); if (!disposed) renderer?.setInsets?.(remember(readInsets())); };
    window.addEventListener(HUD_LAYOUT_EVENT, hudLayout);
    const detachKeys = input.attachKeyboard(window);
    const detachPad = input.attachGamepad();
    const detachTouch = mount.current ? input.attachTouch(mount.current) : () => {};
    const detachFakeKeys = attachFakeKeys();
    unlockAudio(); // GameHost mounts from a menu press, which counts as a user gesture (App keeps unlocking on later ones)
    const offSys = onSystem((a) => { if (a === 'pause') setPause(!pausedRef.current); else if (a === 'panic') debugActions.panic(true); });
    const releaseWake = keepScreenAwake(); // re-acquired after the page hides; video fallback on iOS
    const seen = { ach: new Set<string>(), level: profile.level, milestone: 0, nextCheck: 10 };
    const celebrate = () => {
      const pv = previewAward(profile); if (!pv) return;
      for (const a of pv.achievements) if (!seen.ach.has(a.id)) { seen.ach.add(a.id); achievementToast(a.name, a.description, a.bonusXp); play('unique'); }
      if (pv.level > seen.level) { seen.level = pv.level; toast(`LEVEL UP! You're level ${pv.level}`, 'good'); play('levelup'); }
      const m = Math.floor(pv.activeS / MILESTONE_S);
      if (m > seen.milestone) { seen.milestone = m; toast(`⏱ ${(m * MILESTONE_S) / 60} min ridden · ${Math.round(pv.kj)} kJ`); play('milestone'); }
    };
    let letGo = () => {}; // takes away the picture held up while a live update's renderer is built
    let building: GameRenderer | null = null; // that renderer, until it can draw
    const stopBuilding = () => {
      const b = building, done = warmHost?.querySelectorAll('canvas') ?? []; building = null; if (!b) return;
      try { b.unmount(); } catch { /* best effort */ } emptyCanvases(done);
    };
    (async () => {
      try {
        // Live updates (src/live): start from this game's pinned versions; back up the save when the logic changes
        // (usually resolved with the warm game already; no await when live updates are off)
        const resolved = warmJob && hasPinnedCode(game.id, profile.id) ? (await warmJob)?.liveRun : null;
        const liveRun = live.isEnabled() ? resolved ?? await resolveLiveRun(game, profile).catch(() => null) : null;
        if (disposed) return;
        liveRun?.notes.forEach((n) => toast(n));
        let startProfile = profile;
        if (live.isEnabled()) {
          const store = new LiveStore(profile.id), simSha = liveRun?.layers.sim ?? null, last = store.lastStartedSim(game.id);
          if (last !== undefined && last !== simSha && profile.gameData[game.id] !== undefined)
            store.backup(game.id, { time: Date.now(), beforeSim: last, afterSim: simSha, data: profile.gameData[game.id] });
          store.setStartedSim(game.id, simSha);
          const ri = store.pendingRestore(game.id), b = ri === null ? undefined : store.backups(game.id)[ri];
          store.setPendingRestore(game.id, null);
          if (b) { startProfile = { ...profile, gameData: { ...profile.gameData, [game.id]: b.data } }; onSave(b.data); toast('Save restored from backup'); }
        }
        const simGame = liveRun?.sim ?? game, renderGame = liveRun?.render ?? game;
        const session = startSession(simGame, startProfile, onSave, media ? { timeline: media.timeline, ...(media.rolling?.announce ? { announce: (id: string, t: number) => media.rolling?.announce?.(id, t) } : {}) } : undefined);
        sessionRef.current = session; setSession(session);
        const builtInTuning: Record<string, TuneDefault> = {}; // the built-in defaults, to roll tunables back to
        for (const e of session.tuning?.list(game.id) ?? []) builtInTuning[e.name] = { d: e.def, ...(e.min !== undefined ? { min: e.min, max: e.max } : {}) };
        if (liveRun?.tuning) session.tuning?.applyDefaults(game.id, liveRun.tuning);
        const firstHud = session.sim.hud?.() ?? {};
        const sig = controlsSignature(playControls(firstHud), resolveHudLayout(loadHudLayout(), hasConnectedController()));
        const showCard = needsControls(profile, game.id, sig);
        controlsSig.current = showCard ? sig : null;
        const opening = openingPhase(showCard, !!session.sim.inMenu?.());
        if (opening === 'menu') setPhase('menu'); // seen these controls: straight into the game's own menu
        const goOnReady = opening === 'go';
        if (media && session.media) {
          const engine = mediaEngine(); engine.load(media.plan, media.rolling); engine.setVolume(1); engine.preload();
          music.current = { engine, sync: new ProgramSync() };
          duckAmbient('music', true); // the game's own ambience would fight the music
        }
        debugActions.panic(true); // trainer neutral through the controls card and the game's menu, until GO
        const musicFx = music.current ? (fx: MusicFx) => music.current?.engine.setFx(fx) : undefined;
        let warm = warmJob ? await warmJob : null; // loaded while the rider rode to the portal
        if (disposed) return;
        warmJob = null;
        if (warm && warm.from !== renderGame) { disposeWarm(warm); warm = null; } // another version's renderer: load the right one
        const mountCtx = { profile, send: (a: unknown) => session.sim.receive?.(a), insets: readInsets(), musicFx, hudControls: true };
        if (warm) {
          warm.attach((a) => session.sim.receive?.(a), musicFx);
          adoptWarm(warm, mount.current!); warmHost = warm.host;
          renderer = warm.renderer; rendererRef.current = renderer;
          renderer.resize?.(mount.current!.clientWidth, mount.current!.clientHeight);
        } else {
          renderer = await loadWhenOnline(renderGame, () => disposed, () => setOffline(true)); rendererRef.current = renderer;
          if (disposed) { renderer.unmount(); return; }
          renderer.mount(mount.current!, mountCtx);
        }
        renderer.setInsets?.(remember(readInsets()));
        const el = mount.current!;
        ro = new ResizeObserver(() => { still.wake(); if (!disposed) { renderer?.resize?.(el.clientWidth, el.clientHeight); renderer?.setInsets?.(readInsets()); } });
        ro.observe(el);
        if (probe.current) ro.observe(probe.current);
        // A game loaded ahead of time was readied then; readying it again only catches up with a size change (say the
        // game's HUD is shorter than the overworld's), which games redo lazily, so it never holds the Preparing screen.
        if (warm) void renderer.ready?.()?.catch?.(() => {});
        else await renderer.ready?.();
        if (disposed) return;
        if (!warm && renderer.prepare) { try { await renderer.prepare(session.sim.snapshot()); } catch { /* best effort */ } if (disposed) return; }
        session.idle(0); // discard presses made while loading before exposing game controls
        renderer.render(session.sim.snapshot(), session.ctx.bike(), input.state());
        loadingRef.current = false; setLoading(false);
        // mid-ride swaps for live updates: tunables move at once; a renderer is swapped while the sim keeps running
        const dropRenderer = () => { const old = renderer; renderer = null; rendererRef.current = null; try { old?.unmount(); } catch { /* best effort */ } };
        const swapRenderer = async (mod: GameModule, dropNow = false) => {
          if (dropNow) dropRenderer(); // the sim's snapshots just changed shape: stop drawing them with the old renderer
          const next = await mod.loadRenderer();
          if (disposed) { next.unmount(); return; }
          const old = renderer, done = el.querySelectorAll('canvas');
          if (old) letGo = holdPicture(el, () => old.render(session.sim.snapshot(), session.ctx.bike(), input.state()));
          dropRenderer(); stopBuilding(); // one renderer at a time: a second one doesn't fit in memory on every iPad
          if (old) emptyCanvases(done);
          warmHost?.remove(); warmHost = document.createElement('div'); warmHost.style.cssText = 'position:absolute;inset:0;overflow:hidden'; el.appendChild(warmHost);
          building = next;
          let limit: ReturnType<typeof setTimeout> | undefined;
          try {
            next.mount(warmHost, { ...mountCtx, insets: readInsets() });
            next.setInsets?.(readInsets());
            const get = async () => { await next.ready?.(); if (next.prepare && building === next) { try { await next.prepare(session.sim.snapshot()); } catch { /* best effort */ } } };
            await Promise.race([get(), new Promise((_, no) => { if (mod !== game) limit = setTimeout(() => no(new Error('it took too long to load')), BUILD_LIMIT_MS); })]);
          } catch (e) { if (building !== next) return; stopBuilding(); warmHost.remove(); throw e; } finally { clearTimeout(limit); }
          if (building !== next) return; // the rider left, or a newer change came: it is unmounted already
          building = null;
          next.resize?.(el.clientWidth, el.clientHeight); next.setInsets?.(readInsets()); // the size may have changed while it loaded
          renderer = next; rendererRef.current = next; letGo();
        };
        // a logic change waiting for the sim's next checkpoint (GameSim.checkpoint); the loop hands over
        let queuedSim: { mod: GameModule; sha: string | null } | null = null;
        const host = live.isEnabled() ? new LiveHost(game, profile.id, liveRun?.layers ?? null, {
          swapRenderer: (mod, dropNow) => swapRenderer(mod, dropNow).catch(async (e) => { if (!renderer && !disposed) await swapRenderer(game).catch(() => letGo()); throw e; }), // it broke: back to the built-in one
          applyTuning: (d) => { still.wake(); session.tuning?.applyDefaults(game.id, d ?? builtInTuning); },
          queueSim: (q) => { if (q && typeof session.sim.checkpoint !== 'function') return false; queuedSim = q; return true; },
        }) : null;
        setLiveHost(host);
        const handOver = () => {
          const q = queuedSim; if (!q || !host || !session.swapSim) return;
          const state = session.sim.checkpoint?.();
          if (state === null || state === undefined) return;
          queuedSim = null; still.wake();
          const store = new LiveStore(profile.id), before = store.lastStartedSim(game.id) ?? null, data = session.ctx.load?.();
          if (data !== undefined) store.backup(game.id, { time: Date.now(), beforeSim: before, afterSim: q.sha, data });
          try { session.swapSim(q.mod, state); store.setStartedSim(game.id, q.sha); } catch (e) { toast(`Logic didn't start: ${e instanceof Error ? e.message : e}`); return; }
          void host.simSwapped(q.sha, q.mod).then((msg) => { if (msg) toast(msg, 'good'); });
        };
        if (goOnReady) go();
        const coach = new Coach(game.id, profile.settings?.coach);
        let coachAcc = 0, coachSig = '', coachRenderer: GameRenderer | null = null;
        /** One Coach step: budget, memory, then the HUD pulse and the game's own drawing. */
        const coachStep = () => {
          const bike = session.ctx.bike(), p = profileNow.current;
          const { active, events } = coach.tick({ t: T.playS, now: Date.now(), cues: session.sim.hud?.()?.cues, hard: bike.effortZone >= 5 || bike.sprinting,
            tips: p.settings?.tips, worldDraws: typeof renderer?.coach === 'function' });
          for (const e of events) { cb.current.onCoach?.(e.key, e.record); if (e.type === 'shown') play('uiTick', { vol: 0.6 }); }
          const s = active ? JSON.stringify([active.cue.id, active.caption, active.cue.show]) : '';
          if (s !== coachSig || renderer !== coachRenderer) {
            if (s !== coachSig) setCoachShow(active);
            coachSig = s; coachRenderer = renderer;
            try { renderer?.coach?.(active?.cue ?? null); } catch { /* a game's drawing never stops the ride */ }
          }
        };
        let last = performance.now();
        const T = timers.current;
        const loop = (now: number) => {
          if (disposed) return;
          const dt = Math.min(0.25, (now - last) / 1000); last = now;
          const ph = phaseRef.current;
          // never behind the pause menu, a panic stop or the ending
          if (!pausedRef.current && !left.current && ph !== 'ending' && !(ph === 'play' && session.mixer?.stopped) && cb.current.onTrainer?.(startProfile.gameData[game.id])) { disposed = left.current = true; return; }
          const audioEngine = music.current?.engine;
          const waiting = ph === 'play' && !pausedRef.current && audioEngine && ['starting', 'buffering'].includes(audioEngine.getState());
          const wait = waiting ? audioEngine.lastError ? `Music is waiting · ${audioEngine.lastError}` : 'Buffering music…' : '';
          if (wait !== musicWaitRef.current) { musicWaitRef.current = wait; setMusicWait(wait); }
          if (ph === 'intro') {
            const p = session.idle(dt);
            if (p.has('down')) introScroll.current?.scrollBy({ top: 140, behavior: 'smooth' });
            if (p.has('up')) introScroll.current?.scrollBy({ top: -140, behavior: 'smooth' });
            if (p.has('a')) startFromCard();
            else if (p.has('b')) { disposed = true; leave(cb.current.onAbandon); return; }
          } else if (ph === 'menu') { // the game's own pre-game menu: run the sim (trainer stays neutral), GO once it's dismissed
            if (!pausedRef.current) {
              session.frame(dt); handOver();
              if (session.sim.isOver()) toEnding(true);
              else if (!session.sim.inMenu?.()) go(); // the menu's own Start is GO
            }
          } else if (ph === 'play') {
            if (!pausedRef.current) {
              const m = music.current;
              if (m && session.media && m.engine.getState() === 'ended') {
                // the music has finished: the heard position stops short of the end by the output latency, so let the sim run out on its own clock
                session.media.setTrim(null); session.frame(dt);
              } else if (m && session.media) {
                const trim = m.sync.update(m.engine.positionS(), session.media.positionS(), m.engine.playing(), dt);
                session.media.setTrim(trim);
                if (trim > 0) session.frame(dt); else session.idle(dt); // hold the sim (not the bike) while the music buffers
                if ((T.playS % 0.5) < dt) { for (const [k, v] of Object.entries(m.engine.debug())) session.ctx.debug?.(`music.${k}`, v); session.ctx.debug?.('music.err', +m.sync.errS.toFixed(3)); }
              } else session.frame(dt);
              handOver();
              T.playS += dt;
              coachAcc += dt; if (coachAcc >= 0.1) { coachAcc = 0; coachStep(); }
              if ((T.playS >= seen.nextCheck)) { seen.nextCheck = T.playS + 10; celebrate(); }
              if (session.sim.isOver()) toEnding(true);
            }
          } else {
            const p = session.idle(dt);
            T.ending += dt;
            if (endingStep(T.ending, T.hold, p.has('a')).leave) { disposed = true; leave(cb.current.onQuit); return; }
          }
          const bike = session.ctx.bike(), ride = pausedRef.current ? 'paused' : phaseRef.current === 'play' ? 'riding' : null;
          if (renderer && still.due(now, renderer, ride, bike, input.state())) renderer.render(session.sim.snapshot(), bike, input.state(), session.loop?.frameFraction);
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) { if (!disposed) { setLoading(false); setError(e instanceof Error ? e.message : String(e)); } }
    })();
    return () => {
      disposed = true; window.removeEventListener(HUD_LAYOUT_EVENT, hudLayout); detachStill(); detachFakeKeys(); cancelAnimationFrame(raf); ro?.disconnect(); offSys(); detachKeys(); detachPad(); detachTouch();
      void warmJob?.then((w) => { if (w) disposeWarm(w); });
      renderer?.unmount(); rendererRef.current = null; releaseWake(); setLiveHost(null);
      music.current?.engine.setFx({ degrade: 0 }); music.current?.engine.stop(); music.current = null; duckAmbient('music', false);
      stopBuilding(); letGo();
    };
  }, [game]);

  const liveHud = session?.sim.hud?.() ?? {};
  const hud = { ...liveHud, controls: playControls(liveHud) }; // the card and help teach gameplay, also while a game menu is open
  return (
    <div class={`game-host${noBar ? ' no-bar' : ''}`}>
      {frame && <div ref={backdrop} style={{ position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none', transition: 'opacity 700ms ease-out', opacity: loading ? 1 : 0 }}
        onTransitionEnd={() => backdrop.current?.remove()} />}
      <div class="mount" ref={mount} />
      <div class="hud-probe" ref={probe} />
      {loading && slow && !error && <div class="game-loading chrome-ui"><UiMessage title={`Preparing ${game.title}`} busy action={<Btn onClick={()=>leave(onAbandon)}>Back</Btn>}>{offline ? 'No connection. Your ride starts when it is back.' : 'Your ride starts when the scene is ready.'}</UiMessage></div>}
      {(musicWait || (profile.settings?.debugStats && media?.timings)) && <div class="game-message chrome-ui">
        {musicWait ? <UiMessage title="Preparing music" busy>
          {musicWait}<BufferProgress read={() => music.current?.engine.bufferProgress() ?? null} />
          <MediaTimingStats timings={profile.settings?.debugStats ? media?.timings : undefined} />
        </UiMessage> : <UiPanel><MediaTimingStats timings={media?.timings} /></UiPanel>}
      </div>}
      {error && <div class="game-loading chrome-ui"><UiMessage title="Could not start the ride" tone="error" action={<Btn onClick={()=>leave(onAbandon)}>Back</Btn>}>{error}</UiMessage></div>}
      {session && <HudLayer session={session} profile={profile} paused={paused || loading || phase === 'intro' || phase === 'ending'} layout={layout} fake={isFake()} coach={phase === 'play' ? coachShow : null} chrome={chrome} gameId={game.id}
        onControls={() => { if (canPause(phaseRef.current)) { setPause(true); setHelp(true); } }} />}
      {session && !loading && !error && phase === 'intro' && (
        <GameIntro game={game} hud={hud} profile={profile} fake={isFake()} scrollRef={introScroll} mode="pre"
          startLabel={session.sim.inMenu?.() ? 'Next: choose your setup →' : undefined}
          onStart={startFromCard} onBack={() => leave(onAbandon)} />
      )}
      {paused && help && session && <IntroHelp game={game} hud={hud} profile={profile} fake={isFake()} onClose={() => setHelp(false)} />}
      {paused && history && <PauseHistory ftp={profile.ftp} onClose={() => setHistory(false)} />}
      {paused && versions && liveHost && <LiveVersions host={liveHost} onClose={() => setVersions(false)} />}
      <LiveChip host={liveHost} hidden={loading || phase === 'intro' || phase === 'ending' || paused} below={topRightTaken(chrome)} />
      {paused && !help && !history && !versions && (
        <PauseMenu tuning={session?.tuning} fake={isFake()} onVersions={liveHost ? () => { setPauseFocus(tail + 3); setVersions(true); } : undefined} onHistory={() => { setPauseFocus(tail + 1); setHistory(true); }} layout={layout} onLayout={(v) => { setLayout(v); saveHudLayout(v); }}
          onResume={() => setPause(false)} onHelp={() => { setPauseFocus(tail); setHelp(true); }} initial={pauseFocus} onRestart={onRestart}
          tips={profile.settings?.tips ?? 'on'} onTips={onTips} rideS={session?.ctx.bike().activeSeconds ?? 0}
          bar={bar} onBar={barOptional(game) ? (v) => { setBar(v); savePowerBar(game.id, v); } : undefined}
          extensions={session?.sim.menuActions?.() ?? []} onExtension={(action) => { session?.sim.receive?.(action); setPause(false); }}
          {...(phase === 'menu' || (session?.sim.inMenu?.() && (session.ctx.bike().activeSeconds ?? 0) <= 0)
            ? { quitLabel: 'Exit game', onQuit: () => leave(onAbandon) }
            : { onQuit: () => toEnding(false) })} />
      )}
    </div>
  );
}
