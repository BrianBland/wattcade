// The whole HUD for a game that draws its own (GameModule.chrome 'mark'): a plain pause mark, the gear for a moment after
// a shift, and without a controller gear keys and steering by the sides of the screen. See GameChrome in contracts.ts.
import './mark.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Button, GameChrome } from '../../contracts';
import { input } from '../services';
import { loadSideUses, saveSideUses, sideAt, SIDE_LESSONS, type Side } from './sides';

type MarkChrome = Extract<GameChrome, { hud: 'mark' }>;
/** How long the gear stays up after a shift. */
export const GEAR_FLASH_MS = 1200;

export function MarkHud({ gameId, chrome, touch, gears, gear, playing, onPause, label = 'Pause' }: {
  gameId: string; chrome: MarkChrome; touch: boolean;
  /** The game uses virtual gears right now (grade mode). */
  gears: boolean; gear: number;
  /** The rider is in play: not paused, not in the game's own menu. */
  playing: boolean; onPause: () => void; label?: string;
}) {
  const m = chrome.mark, corner = m.corner ?? 'bottom-right';
  const keys = touch && gears && playing;
  const flash = useGearFlash(gear, gears && playing && !touch);
  const style = { '--mark-color': m.color, '--mark-edge': m.edge, '--mark-slant': `${m.slantDeg ?? 0}deg`, '--mark-font': m.font };
  return <>
    {chrome.sides && <Sides gameId={gameId} sides={chrome.sides} active={touch && playing} />}
    <div class={`mark-corner corner-${corner}${m.pixel ? ' pixel' : ''}`} style={style}>
      {flash && <div class="gear-flash" role="status" aria-label={`Gear ${gear}`}>{gear}</div>}
      {keys && <div class="gear-keys" data-hud-occlusion role="group" aria-label={`Gear ${gear}`}>
        <HoldKey button="shiftDnR" label="Gear down">−</HoldKey><b>{gear}</b><HoldKey button="shiftUpR" label="Gear up">+</HoldKey>
      </div>}
      <button type="button" class="pause-mark" data-hud-occlusion aria-label={label} title={label} onClick={onPause}>
        <svg viewBox="0 0 32 32" aria-hidden="true" shape-rendering={m.pixel ? 'crispEdges' : undefined}>
          {[4, 19].map((x) => <rect key={x} x={x} y="1" width="9" height="30" rx={m.radius ?? 0} />)}
        </svg>
      </button>
    </div>
  </>;
}

/** True for a moment after the gear changes while `on` (never for the gear the ride starts in). */
function useGearFlash(gear: number, on: boolean): boolean {
  const last = useRef(gear), [show, setShow] = useState(false);
  useEffect(() => {
    const changed = gear !== last.current; last.current = gear;
    if (!on) { setShow(false); return; }
    if (!changed) return;
    setShow(true);
    const id = setTimeout(() => setShow(false), GEAR_FLASH_MS);
    return () => clearTimeout(id);
  }, [gear, on]);
  return show && on;
}

/** Holds a virtual button while the pointer is down. */
function HoldKey({ button, label, children }: { button: Button; label: string; children: string }) {
  const held = useRef(new Set<number>());
  const release = (id: number) => { if (held.current.delete(id)) input.releaseTouch(id); };
  useEffect(() => () => { for (const id of [...held.current]) release(id); }, []);
  return <button type="button" aria-label={label} onContextMenu={(e) => e.preventDefault()}
    onPointerDown={(e) => { e.preventDefault(); held.current.add(e.pointerId); input.holdTouch(e.pointerId, button); }}
    onPointerUp={(e) => release(e.pointerId)} onPointerCancel={(e) => release(e.pointerId)} onPointerLeave={(e) => release(e.pointerId)}>{children}</button>;
}

/** Steering by touch: press a side of the game to hold its button. Taps on the game's own controls are left alone. */
function Sides({ gameId, sides, active }: { gameId: string; sides: NonNullable<MarkChrome['sides']>; active: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<Record<Side, boolean>>({ left: false, right: false });
  const uses = useRef(loadSideUses(gameId));
  const [learned, setLearned] = useState(() => ({ left: uses.current.left >= SIDE_LESSONS, right: uses.current.right >= SIDE_LESSONS }));
  const { left, right, edges } = sides;
  useLayoutEffect(() => {
    if (!active) return;
    const surface = root.current?.closest('.game-host')?.querySelector<HTMLElement>('.mount');
    if (!surface) return;
    const down = new Map<number, Side>();
    const show = () => { const v = [...down.values()]; setHeld({ left: v.includes('left'), right: v.includes('right') }); };
    const press = (e: PointerEvent) => {
      if (e.button > 0 || (e.target as Element | null)?.closest?.('button,a,input,select,[role="button"],[data-tap]')) return;
      const r = surface.getBoundingClientRect(), side = sideAt(e.clientX - r.left, e.clientY - r.top, r.width, r.height, !!edges);
      if (!side) return;
      if (edges) e.stopPropagation(); // the middle's drag camera must not start here
      down.set(e.pointerId, side); input.holdTouch(e.pointerId, side === 'left' ? left : right); show();
      if (uses.current[side] < SIDE_LESSONS) { uses.current[side]++; saveSideUses(gameId, uses.current); if (uses.current[side] >= SIDE_LESSONS) setLearned((l) => ({ ...l, [side]: true })); }
    };
    const lift = (id: number) => { if (down.delete(id)) { input.releaseTouch(id); show(); } };
    const up = (e: PointerEvent) => lift(e.pointerId), all = () => { for (const id of [...down.keys()]) lift(id); };
    const hidden = () => { if (document.hidden) all(); };
    surface.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true); window.addEventListener('blur', all);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      surface.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); window.removeEventListener('blur', all);
      document.removeEventListener('visibilitychange', hidden); all();
    };
  }, [active, gameId, left, right, edges]);
  // only the edges steer: the marks are the controls, so they stay. Otherwise they fade for good once learned
  const hint = (side: Side) => <i class={`side-hint ${side}${held[side] ? ' held' : ''}${!active || (learned[side] && !edges) ? ' off' : ''}`}>
    <svg viewBox="0 0 24 40" aria-hidden="true"><path d="M17 6 7 20l10 14" /></svg></i>;
  return <div ref={root} class="side-hints" aria-hidden="true">{hint('left')}{hint('right')}</div>;
}
