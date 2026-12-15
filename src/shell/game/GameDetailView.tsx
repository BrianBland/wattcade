import './detail.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { GameModule, SessionRecord } from '../../contracts';
import { UiPanel } from '../../ui';
import { detailCanvasSize, detailPanelHeight, type GameDetail, type GameDetailPanel } from '../gameDetail';

const reducedMotion = (): boolean =>
  (typeof document !== 'undefined' && document.documentElement.dataset.reducedMotion === 'true') ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/**
 * A game's detail panel on the post-ride Summary: heading + caption, then the game's lazily loaded Canvas art drawn
 * from the save as the ride ended (`gameData`) and the ride's record (`ride`, for "new this ride" highlights).
 * Not focusable: the Summary's ▲▼ scroll reaches it and Continue keeps the controller focus.
 */
export function GameDetailSection({ game, detail, gameData, ride, delayMs = 0 }: { game: GameModule; detail: GameDetail; gameData: unknown; ride?: SessionRecord; delayMs?: number }) {
  const [panel, setPanel] = useState<GameDetailPanel | null>(null);
  const [error, setError] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [height, setHeight] = useState(360);
  let caption: string | null = null;
  try { caption = detail.caption?.(gameData) ?? null; } catch { /* old save */ }

  useEffect(() => {
    let live = true;
    detail.load().then((p) => { if (live) setPanel(p); }, () => { if (live) setError(true); });
    return () => { live = false; };
  }, [detail]);

  // Height follows the width (pure detailPanelHeight), so the art keeps its board shape on phone and iPad.
  useEffect(() => {
    const el = box.current; if (!el) return;
    const fit = () => setHeight(detailPanelHeight(el.clientWidth));
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  useEffect(() => {
    const el = canvas.current; if (!el || !panel) return;
    let raf = 0, dead = false;
    const t0 = performance.now();
    const paint = () => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const size = detailCanvasSize(r.width, r.height, window.devicePixelRatio || 1);
      if (el.width !== size.w || el.height !== size.h) { el.width = size.w; el.height = size.h; }
      const g = el.getContext('2d'); if (!g) return;
      const still = reducedMotion();
      g.setTransform(size.scale, 0, 0, size.scale, 0, 0);
      g.clearRect(0, 0, r.width, r.height);
      try { panel.draw(g, r.width, r.height, gameData, { t: still ? 0 : (performance.now() - t0) / 1000, reducedMotion: still, ...(ride ? { ride } : {}) }); } catch { /* bad save: keep the frame */ }
    };
    const loop = () => { if (dead) return; paint(); raf = requestAnimationFrame(loop); };
    if (panel.animated && !reducedMotion()) loop(); else paint();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (!raf) paint(); }) : null;
    ro?.observe(el);
    void panel.ready?.().then(() => { if (!dead) paint(); }, () => undefined);
    return () => { dead = true; cancelAnimationFrame(raf); ro?.disconnect(); };
  }, [panel, gameData, ride]);

  return (
    <UiPanel class="panel game-detail reveal" style={{ animationDelay: `${delayMs}ms` }} aria-labelledby={`game-detail-${game.id}`}>
      <div class="game-detail-head">
        <h2 id={`game-detail-${game.id}`}>{detail.label}</h2>
        {caption && <span class="game-detail-caption">{caption}</span>}
      </div>
      <div class="game-detail-art" ref={box} style={{ height: `${height}px` }}>
        {!panel && <div class="game-detail-wait" aria-live="polite">{error ? 'Could not load this panel.' : 'Loading…'}</div>}
        <canvas ref={canvas} role="img" aria-label={caption ? `${game.title} ${detail.label}: ${caption}` : `${game.title} ${detail.label}`} hidden={!panel} />
      </div>
    </UiPanel>
  );
}
