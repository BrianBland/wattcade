import './ribbon.css';
import '../chrome/chrome.css';
import { UiButton } from '../../ui';
import './status.css';
import '../game/controls.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { BikeState, GameHud, PowerBarPref, Profile, TrainerCommand } from '../../contracts';
import type { SessionLike } from '../types';
import { hasConnectedController, input } from '../services';
import { useMenuNav } from '../useMenuNav';
import { ControlLegend, NavigationLegend } from './ControlLegend';
import { ActionIndicators, actionIndicators } from './ActionIndicators';
import { loadHudLayout, resolveHudLayout, type HudLayout } from './layout';
import { Hood, PadKey } from './Pad';
import { buildPad, compactButtons } from './padModel';
import { RideHistory, ZoneWidget, type ZoneView } from './ZoneWidget';
import { FakeBikeHelp } from './FakeBikeHelp';
import { History, boundsFor, effectiveSource, zonePosition, type Bar } from './zoneMath';
import { HUD_LAYOUT_EVENT } from './insets';
import './chrome.css';
import { ChromePeek, chromeMode, offTarget, peekSlot, type PeekSlot } from './chrome';
import { PeekPill } from './PeekPill';
import '../coach/coach.css';
import type { CoachShow } from '../coach/coach';
import { coachCaption, coachCss } from '../coach/hudCue';

/** Fixed SVG bounds keep utility symbols on the same centerline as instruments. */
function ToolIcon({ kind }: { kind: 'history' | 'controls' | 'menu' }) {
  return <b aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="round">
    {kind === 'history' ? <path d="M4 19V11m5 8V5m5 14V9m5 10V3" />
      : kind === 'controls' ? <><rect x="2" y="6" width="20" height="13" rx="3" /><path d="M5 12h6M8 9v6m8-4h.01M19 14h.01" /></>
      : <path d="M4 6h16M4 12h16M4 18h16" />}
  </svg></b>;
}

/** Touch riders get gear keys (in the bar, or by the corner Menu button while it is hidden). */
const gearControlsShown = (controller: boolean, hud: GameHud) => !controller && !!hud.gears;

/** Readouts stay compact on phones, including short landscape viewports. */
function useCompactInstruments() {
  const [compact, setCompact] = useState(() => typeof matchMedia === 'function' && matchMedia('(max-width:700px), (max-height:500px)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const media = matchMedia('(max-width:700px), (max-height:500px)');
    const update = () => setCompact(media.matches); update();
    media.addEventListener('change', update); return () => media.removeEventListener('change', update);
  }, []);
  return compact;
}

interface Frame { bike: BikeState; hud: GameHud; connected: boolean; command?: TrainerCommand | null; held: ReadonlySet<any>; paddles: [number, number]; view: ZoneView; bars: Bar[] }
/** One ride history across lobby -> game -> lobby, independent of chart visibility. */
const rideHistory = new History();
function readFrame(session: SessionLike, profile: Profile): Frame {
  const bike = session.ctx.bike() as BikeState, hud = session.sim.hud?.() ?? {};
  const source = effectiveSource(profile.settings.zoneSource, bike.hr5s, hud.targetZone);
  const frac = source === 'hr' ? (bike.hr5s ?? 0) / profile.maxHr : bike.ftpFraction;
  const st = input.state();
  return { bike, hud, connected: hasConnectedController(), command: session.mixer?.command, held: st.held, paddles: [st.paddleL, st.paddleR], view: { pos: zonePosition(frac, boundsFor(source)), source }, bars: rideHistory.bars.slice() };
}

/** Controller-accessible history, opened from the pause menu without adding a gameplay binding. */
export function PauseHistory({ ftp, onClose }: { ftp: number; onClose(): void }) {
  useMenuNav(1, 1, onClose, onClose);
  return <div class="overlay-modal chrome-ui chrome-history"><section class="modal ride-history-dialog" role="dialog" aria-modal="true" aria-label="Recent effort">
    <h2>Recent effort</h2><p class="dim">Power and heart rate · Last 3 minutes</p>
    <RideHistory bars={rideHistory.bars} ftp={ftp} /><UiButton focused onClick={onClose}>Back to pause</UiButton>
  </section></div>;
}

/** One instrument bar; controller statuses or floating touch controls above it. */
export function HudLayer({ session, profile, paused, layout, fake, menu, onControls, showNavigationLegend = true, coach = null, powerBar }: {
  /** The rider's Pause choice for this game's bar; combined with the game's `hud().chrome`. */
  powerBar?: PowerBarPref;
  fake?: boolean; session: SessionLike; profile: Profile; paused: boolean; layout?: HudLayout;
  /** The Coach's active cue (GameHost): pulses its control or the zone rail, and shows its caption when it has earned words. */
  coach?: CoachShow | null;
  onControls?: () => void;
  /** Menus with their own contextual key hints replace the overworld reminder. */
  showNavigationLegend?: boolean;
  menu?: () => { label: string; onClick: () => void; dim?: boolean };
}) {
  const [f, setF] = useState<Frame>(() => readFrame(session, profile));
  const controller = resolveHudLayout(layout ?? loadHudLayout(), f.connected) === 'controller';
  const navigationLegend = showNavigationLegend && controller && !!f.hud.persistentLegend && !paused;
  const statusCount = controller && !paused && !navigationLegend ? actionIndicators(f.hud.controls ?? []).length : 0;
  const compact = useCompactInstruments();
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsButton = useRef<HTMLButtonElement>(null), tools = useRef<HTMLElement>(null);
  const [panel, setPanel] = useState<'history' | 'controls' | null>(null);
  const [pinned, setPinned] = useState(false);
  const root = useRef<HTMLDivElement>(null), corner = useRef<HTMLDivElement>(null), floating = useRef<HTMLDivElement>(null), peek = useRef<HTMLElement>(null);
  const historyButton = useRef<HTMLButtonElement>(null), controlsButton = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<ReturnType<typeof setTimeout> | null>(null);
  const close = () => { setPanel(null); setPinned(false); setToolsOpen(false); };
  const last = useRef(performance.now());
  // Variable chrome: a game whose world shows the effort hides the bar; it slides back in while the rider is off target.
  const mode = chromeMode(f.hud.chrome, powerBar);
  const peekTimer = useRef(new ChromePeek()), powerBarNow = useRef(powerBar); powerBarNow.current = powerBar;
  const [peeking, setPeeking] = useState(false);
  const [slot, setSlot] = useState<PeekSlot | null>(null);
  // Measure instruments and floating actions separately; optional peeks never reserve space.
  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    const measure = () => {
      // With the bar hidden only the home-indicator band stays reserved (0 on most screens).
      const height = mode.hidden ? 'env(safe-area-inset-bottom, 0px)' : `${Math.ceil(el.getBoundingClientRect().height)}px`;
      const floatHeight = floating.current ? Math.ceil(floating.current.getBoundingClientRect().height) + 8 : 0;
      document.documentElement.style.setProperty('--hud-content-h', height);
      document.documentElement.style.setProperty('--hud-floating-h', `${floatHeight}px`);
      // The returning pill shares the bottom row with the buttons: place it in the free span beside them.
      const host = el.parentElement?.getBoundingClientRect();
      if (mode.hidden && host && host.width > 0) {
        const c = corner.current?.getBoundingClientRect(), fl = floating.current?.getBoundingClientRect();
        const rowR = (c && c.width > 0 ? c.left - host.left : host.width) - 8;
        setSlot(peekSlot(host.width, 12, rowR, fl && fl.width > 0 ? { l: fl.left - host.left, r: fl.right - host.left } : undefined));
      } else setSlot(null);
      window.dispatchEvent(new Event(HUD_LAYOUT_EVENT));
    };
    const observer = new ResizeObserver(measure); observer.observe(el); if (el.parentElement) observer.observe(el.parentElement); if (floating.current) observer.observe(floating.current); if (corner.current) observer.observe(corner.current); measure();
    return () => { observer.disconnect(); document.documentElement.style.removeProperty('--hud-content-h'); document.documentElement.style.removeProperty('--hud-floating-h'); window.dispatchEvent(new Event(HUD_LAYOUT_EVENT)); };
  }, [controller, statusCount, navigationLegend, paused, compact, f.hud.touchControls?.join(), mode.hidden, !!gearControlsShown(controller, f.hud)]);
  useLayoutEffect(() => {
    last.current = performance.now();
    const id = setInterval(() => {
      const next = readFrame(session, profile);
      const now = performance.now(), dt = (now - last.current) / 1000; last.current = now;
      if (!paused) rideHistory.push(dt, next.bike.power3s, next.bike.hr5s, next.view.pos.zone);
      const m = chromeMode(next.hud.chrome, powerBarNow.current), timer = peekTimer.current;
      if (!m.peeks) timer.reset(); else if (!paused) timer.tick(dt, offTarget(next.view, next.hud, next.bike));
      setPeeking(timer.visible);
      next.bars = rideHistory.bars.slice(); setF(next);
    }, 100);
    return () => clearInterval(id);
  }, [session, paused, profile.settings.zoneSource, profile.maxHr]);
  useEffect(() => { close(); }, [paused, session]);
  useEffect(() => {
    if (!panel) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!peek.current?.contains(target) && !historyButton.current?.contains(target) && !controlsButton.current?.contains(target) && !pinned) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      (compact ? toolsButton.current : (panel === 'history' ? historyButton : controlsButton).current)?.focus(); close();
    };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [panel, pinned, compact]);
  useEffect(() => {
    if (!toolsOpen) return;
    const outside = (e: PointerEvent) => { if (!tools.current?.contains(e.target as Node)) setToolsOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setToolsOpen(false); toolsButton.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); };
  }, [toolsOpen]);
  useEffect(() => { setToolsOpen(false); }, [compact, controller]);
  useEffect(() => () => { if (dismiss.current) clearTimeout(dismiss.current); }, []);
  const cancelDismiss = () => { if (dismiss.current) clearTimeout(dismiss.current); };
  const scheduleDismiss = () => {
    cancelDismiss();
    dismiss.current = setTimeout(() => {
      if (!pinned && !peek.current?.matches(':hover') && !peek.current?.contains(document.activeElement) && !historyButton.current?.matches(':hover,:focus-visible')) setPanel(null);
    }, 250);
  };
  const gears = !!f.hud.gears, pad = buildPad(f.hud.controls ?? [], gears);
  const gearShift = [pad.left.shift, pad.right.shift].find(shift => shift?.gears), mb = menu?.();
  const send = (a: unknown) => session.sim.receive?.(a);
  const primary = new Set(f.hud.touchControls ?? []);
  const touchSide = (side: 'L' | 'R') => {
    // Selection never reorders families: all arrow actions left; face buttons A B Y Z right.
    const cluster = side === 'L' ? pad.left.stick : pad.right.stick;
    const selected = compactButtons(cluster).filter(b => primary.has(b.id));
    return selected.length > 0 && <div class={`hud-actions ${side === 'L' ? 'left dpad' : 'right face'}`} role="group" aria-label={`${side === 'L' ? 'Navigation actions' : 'Actions'}`}>
      {selected.map(b => <PadKey key={b.id} b={{ ...b, label: b.label ?? cluster.label }} held={f.held} send={send} disabled={paused} block compact />)}
    </div>;
  };
  const showTouch = !controller && (f.hud.touchControls === undefined || f.hud.touchControls.length > 0);
  const gearControls = !controller && gears && gearShift?.buttons.slice().reverse().map(b => <PadKey key={b.id} b={{ ...b, label: b.glyph === '+' ? 'Gear up' : 'Gear down' }} held={f.held} send={send} disabled={paused} merged />);
  const cue = paused ? null : coach, cueCss = coachCss(cue), caption = coachCaption(cue);
  // A zone cue from the Coach needs the rail it pulses, so it brings the bar back too.
  const peekIn = mode.hidden && mode.peeks && !paused && (peeking || !!cue?.cue.show?.zone);
  const openMenu = () => { close(); (mb?.onClick ?? (() => input.system('pause')))(); };
  return <div class={`ride-hud${controller ? ' is-controller' : ' is-touch'}${compact ? ' compact-instruments' : ''}${mode.hidden ? ' chrome-none' : ''}${peekIn ? ` chrome-peeking${slot?.above ? ' peek-above' : ''}` : ''}`}>
    {cueCss && <style>{cueCss}</style>}
    {caption && <div class="coach-caption" role="status" aria-live="polite" style={{ '--coach-color': cue?.cue.show?.tint ?? caption.glyph?.color }}>
      {caption.glyph && <b style={{ '--glyph-color': caption.glyph.color }} aria-hidden="true">{caption.glyph.glyph}</b>}<span>{caption.text}</span>
    </div>}
    <div ref={root} data-hud-occlusion class="hud hud-ribbon hud-status">
      <div class="hud-center">
        <ZoneWidget compact={compact} ftp={profile.ftp} bike={f.bike} view={f.view} target={f.hud.targetZone} cadenceTarget={f.hud.targetCadence} bars={f.bars} gears={gears} command={f.command} history={false}
          gearControls={!compact && !mode.hidden && gearControls} />
        <nav ref={tools} class={`hud-utilities${toolsOpen ? ' tools-open' : ''}`} aria-label="Ride tools">
          {compact && <button ref={toolsButton} type="button" class="hud-tools-toggle" aria-label="Ride tools" aria-expanded={toolsOpen} aria-controls="ride-tools-list" onClick={() => { setPanel(null); setToolsOpen(!toolsOpen); }}><ToolIcon kind="menu" /></button>}
          <div id="ride-tools-list" class="hud-tools-list" hidden={compact && !toolsOpen}>
          {compact && toolsOpen && !mode.hidden && gearControls && <div class="hud-tools-gears" aria-label="Virtual gears"><span>Gear {f.bike.gear}</span>{gearControls}</div>}
          <button ref={historyButton} type="button" aria-label="Recent effort history" aria-expanded={panel === 'history'}
            onPointerEnter={e => { if (e.pointerType === 'mouse' && !paused && !compact) { cancelDismiss(); setPanel('history'); } }} onPointerLeave={scheduleDismiss}
            onFocus={e => { if (e.currentTarget.matches(':focus-visible') && !paused && !compact) setPanel('history'); }} onBlur={scheduleDismiss}
            onClick={e => { setToolsOpen(false); cancelDismiss(); if (panel === 'history' && (('pointerType' in e && e.pointerType === 'mouse') || e.detail === 0)) setPinned(true); else { setPinned(false); setPanel(panel === 'history' ? null : 'history'); } }}><ToolIcon kind="history" /><span>History</span></button>
          <button ref={controlsButton} type="button" aria-label="Controller guide" aria-expanded={panel === 'controls'} onClick={() => { setToolsOpen(false); if (onControls) { close(); onControls(); } else { setPinned(false); setPanel(panel === 'controls' ? null : 'controls'); } }}><ToolIcon kind="controls" /><span>Controls</span></button>
          <button type="button" class="hud-menu-hit" aria-label={mb?.label ?? 'Open game menu'} title={mb?.label ?? 'Open game menu'} onClick={openMenu}><ToolIcon kind="menu" /><span>Menu</span></button>
          </div>
        </nav>
      </div>
    </div>
    {mode.hidden && <>
      {/* Listed in the occlusions but not in the rectangular inset: games keep their bottom-right UI clear of it (games/kit/hudCorner.ts). */}
      <div ref={corner} data-hud-occlusion="corner" class="hud-corner">
        {gearControls && <div class="hud-corner-gears" aria-label="Virtual gears"><span>Gear {f.bike.gear}</span>{gearControls}</div>}
        <button type="button" class="hud-corner-menu" aria-label={mb?.label ?? 'Open game menu'} title={mb?.label ?? 'Open game menu'} onClick={openMenu}><ToolIcon kind="menu" /></button>
      </div>
      {/* The bar's return: a short pill in the button row, an overlay, so it never changes the game's insets. */}
      <div class={`hud-chrome-peek${peekIn ? ' is-in' : ''}${slot?.above ? ' above' : ''}`} aria-hidden={!peekIn}
        style={slot ? { left: `${slot.left}px`, width: `${slot.width}px` } : undefined}>
        <PeekPill bike={f.bike} view={f.view} target={f.hud.targetZone} cadenceTarget={f.hud.targetCadence} />
      </div>
    </>}
    {showTouch && <div ref={floating} data-hud-occlusion class="hud-control-row hud-ribbon no-pad floating-controls" key="touch">
      {!f.hud.touchControls ? <Hood side="L" model={pad.left} held={f.held} paddle={f.paddles[0]} send={send} disabled={paused} compact /> : touchSide('L')}
      {!f.hud.touchControls ? <Hood side="R" model={pad.right} held={f.held} paddle={f.paddles[1]} send={send} disabled={paused} compact /> : touchSide('R')}
    </div>}
    {navigationLegend && <div ref={floating} data-hud-occlusion class="controller-navigation" aria-label="Controller navigation"><NavigationLegend controls={f.hud.controls ?? []} /></div>}
    {statusCount > 0 && <div ref={floating} data-hud-occlusion class="action-indicators" aria-label="Action status" key="controller"><ActionIndicators controls={f.hud.controls ?? []} /></div>}
    {panel && <section ref={peek} class={`hud-peek ${panel === 'controls' ? 'hud-guide' : ''}`} role="region" aria-label={panel === 'history' ? 'Recent effort' : 'Controller guide'} onPointerEnter={cancelDismiss} onPointerLeave={panel === 'history' ? scheduleDismiss : undefined} onFocusIn={cancelDismiss} onFocusOut={panel === 'history' ? scheduleDismiss : undefined}>
      <header><b>{panel === 'history' ? 'Recent effort' : 'Controls'}</b><span>{panel === 'history' ? 'Last 3 minutes' : 'Zwift Ride'}</span>
        {panel === 'history' && <button type="button" aria-pressed={pinned} onClick={() => setPinned(!pinned)}>{pinned ? 'Unpin' : 'Pin'}</button>}
        <button type="button" aria-label="Close HUD panel" onClick={() => { (compact ? toolsButton.current : (panel === 'history' ? historyButton : controlsButton).current)?.focus(); close(); }}>×</button>
      </header>
      {panel === 'history' ? <><RideHistory ftp={profile.ftp} bars={f.bars} /><footer>Colored bars: power · White line: heart rate</footer></> : <>
        <ControlLegend hud={f.hud} />
        {fake && <FakeBikeHelp />}
      </>}
    </section>}
  </div>;
}
