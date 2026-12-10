// Art Lab viewer: grid / compare (wipe slider) / focus / attribute matrix over a study's variants, with lighting,
// layer toggles, captions, verdicts, attribute votes and pinned notes. Every view setting lives in the URL, so a
// reload (study edited, new round) or a link from the CLI digest lands on exactly the same view.
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CameraView, Study, Variant } from './api';
import { fetchLog, fetchSummary, flushQueue, loadStudy, onLogChange, post, queued, studyIds } from './client';
import { agentVerdicts, attrVotes, comments, fmtCost, tally, describeView, QUICK_TAGS, repliesTo, resolvedIds, verdicts, viewQuery, type Entry, type Pin, type Verdict, type ViewState } from './model';
import { BG2D, Stage2D } from './stage2d';
import { LIGHT_LABELS, Stage3D, type Tile } from './stage3d';
import './app.css';

type Mode = 'grid' | 'compare' | 'focus' | 'attrs';
type Sheet = null | 'look' | 'layers' | 'notes' | 'compose' | 'thread';
interface Ui {
  mode: Mode; round: string; hideRejected: boolean; a: string; b: string; split: number; captions: boolean;
  light: string; exp: number; tone: string; shadows: boolean; bg: string; pixelated: boolean; hide: string[];
  paused: boolean; t: number; speed: number; chrome: boolean; cam?: number[];
  /** Design jams: show who made each variant and the agents' votes (off = judge blind). */
  authors: boolean;
}

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);

function readUi(study: Study): Ui {
  const is3d = study.kind === '3d';
  return {
    mode: (q.get('mode') as Mode) ?? 'grid',
    round: q.get('round') ?? 'latest',
    hideRejected: q.get('rej') !== '1',
    a: q.get('a') ?? '', b: q.get('b') ?? '',
    split: num('split', 0.5),
    captions: q.get('captions') !== '0',
    light: q.get('light') ?? (is3d && study.stage?.gameLight ? 'game' : 'studio'),
    exp: num('exp', (is3d && study.stage?.exposure) || 1), tone: q.get('tone') ?? ((is3d && study.stage?.tone) || 'aces'), shadows: q.get('shadows') !== '0',
    bg: q.get('bg') ?? (is3d ? 'preset' : 'backdrop'),
    pixelated: q.has('px') ? q.get('px') === '1' : study.kind === '2d' && !!study.pixelated,
    hide: q.has('hide') ? q.get('hide')!.split(',').filter(Boolean) : (study.context ?? []).filter((c) => c.on === false).map((c) => c.id),
    paused: q.has('t'), t: num('t', 0), speed: num('speed', 1),
    chrome: q.get('chrome') !== '0',
    authors: q.get('authors') === '1',
    cam: q.get('cam')?.split(',').map(Number),
  };
}

// Browsers throttle history.replaceState (Safari: ~100 calls per 10 s, then it throws; Chrome stalls the page), so
// slider drags would freeze the viewer. Coalesce writes: the URL settles 250 ms after the last change.
let urlTimer = 0, urlNext: (() => void) | null = null;
function flushUrl() { clearTimeout(urlTimer); const f = urlNext; urlNext = null; if (f) try { f(); } catch { /* throttled: the next write catches up */ } }
addEventListener('pagehide', flushUrl);
function writeUrl(id: string, ui: Ui, cam?: { position: number[]; target: number[] }) {
  urlNext = () => writeUrlNow(id, ui, cam);
  clearTimeout(urlTimer); urlTimer = window.setTimeout(flushUrl, 250);
}
function writeUrlNow(id: string, ui: Ui, cam?: { position: number[]; target: number[] }) {
  const p = new URLSearchParams({ study: id, mode: ui.mode });
  if (ui.round !== 'latest') p.set('round', ui.round);
  if (!ui.hideRejected) p.set('rej', '1');
  if (ui.a) p.set('a', ui.a);
  if (ui.b && ui.mode === 'compare') p.set('b', ui.b);
  if (ui.mode === 'compare' && ui.split !== 0.5) p.set('split', ui.split.toFixed(2));
  if (!ui.captions) p.set('captions', '0');
  p.set('light', ui.light);
  p.set('exp', String(ui.exp));
  p.set('tone', ui.tone);
  if (!ui.shadows) p.set('shadows', '0');
  if (ui.bg !== 'preset' && ui.bg !== 'backdrop') p.set('bg', ui.bg);
  p.set('px', ui.pixelated ? '1' : '0');
  p.set('hide', ui.hide.join(','));
  if (ui.paused) p.set('t', String(Math.round(ui.t * 1000) / 1000));
  if (ui.speed !== 1) p.set('speed', String(ui.speed));
  if (!ui.chrome) p.set('chrome', '0');
  if (ui.authors) p.set('authors', '1');
  if (cam) p.set('cam', [...cam.position, ...cam.target].map((n) => n.toFixed(2)).join(','));
  history.replaceState(null, '', `?${p}`);
}

// ------------------------------------------------------------------------------------------------ index page
function Index() {
  const [studies, setStudies] = useState<Array<{ id: string; s: Study | null }>>([]);
  const [counts, setCounts] = useState<Record<string, { open: number; total: number }>>({});
  useEffect(() => {
    Promise.all(studyIds().map(async (id) => ({ id, s: await loadStudy(id).catch(() => null) }))).then(setStudies);
    fetchSummary().then(setCounts);
  }, []);
  const scopes = [...new Set(studies.map((x) => x.id.split('/')[0]))].sort((a, b) => (a.startsWith('_') ? 1 : 0) - (b.startsWith('_') ? 1 : 0) || a.localeCompare(b));
  return (
    <div class="al-index">
      <h1>Art Lab</h1>
      <p class="al-muted">Variant studies for game art. New study: <code>npm run art -- new &lt;game&gt;/&lt;name&gt; --kind 2d|3d</code> · guide: docs/ART_LAB.md</p>
      {!studies.length && <p class="al-muted">No studies yet.</p>}
      {scopes.map((scope) => (
        <section key={scope}>
          <h2>{scope}</h2>
          {studies.filter((x) => x.id.startsWith(scope + '/')).map(({ id, s }) => {
            const rounds = s ? Math.max(...s.variants.map((v) => v.round)) : 0, c = counts[id];
            return (
              <a class="al-card" href={`?study=${encodeURIComponent(id)}`} key={id}>
                <b>{s?.title ?? id}</b>
                <span class="al-muted">{s ? `${s.kind.toUpperCase()} · ${s.layer} · ${s.variants.length} variants · round ${rounds}` : 'failed to load'}</span>
                {c?.open ? <span class="al-badge">{c.open} open</span> : null}
              </a>
            );
          })}
        </section>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ study view
function Lab({ id, study }: { id: string; study: Study }) {
  const [ui, setUiRaw] = useState<Ui>(() => readUi(study));
  const setUi = (patch: Partial<Ui>) => setUiRaw((u) => ({ ...u, ...patch }));
  const [log, setLog] = useState<Entry[]>([]);
  // An unsent note survives reloads (Vite reloads the page whenever a study file changes): it is kept in
  // localStorage until it is saved or cancelled, and the composer reopens with it.
  const [draft, setDraftRaw] = useState<Draft | null>(() => loadDraft(id));
  const setDraft = (d: Draft | null) => { setDraftRaw(d); storeDraft(id, d); };
  const [sheet, setSheet] = useState<Sheet>(() => (draft ? 'compose' : null));
  const [pinMode, setPinMode] = useState(false);
  const unsent = !!(draft?.text?.trim() || draft?.tags?.length);
  const [thread, setThread] = useState<string | null>(null);
  const [, force] = useState(0);
  const [toast, setToast] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage2D | Stage3D | null>(null);
  const tilesRef = useRef<Tile[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ready, setReady] = useState(false);

  const all = useMemo(() => [...study.variants].sort((x, y) => x.round - y.round || x.id.localeCompare(y.id)), [study]);
  const latest = Math.max(...all.map((v) => v.round));
  const latestHasFinals = all.some((v) => v.round === latest && v.tier !== 'sketch');
  const vmap = verdicts(log), votes = attrVotes(log), done = resolvedIds(log), avmap = agentVerdicts(log);
  const costLabel = (v: Variant) => {
    const c = stage.current instanceof Stage3D ? stage.current.cost.get(v.id) : undefined;
    return [v.tier === 'sketch' ? 'sketch' : '', c ? fmtCost(c) : ''].filter(Boolean).join(' · ');
  };
  const credit = (v: Variant) => (ui.authors ? [v.by, tally(avmap.get(v.id)) && `agents ${tally(avmap.get(v.id))}`].filter(Boolean).join(' · ') : '');
  const shown = all.filter((v) => {
    const verdict = vmap.get(v.id);
    if (ui.hideRejected && verdict === 'reject' && ui.round !== String(v.round)) return false;
    if (ui.round === 'all') return true;
    // fleet jams: once a round has finals, its sketches step back (All rounds / R<n> still show them)
    if (ui.round === 'latest') return verdict === 'love' || verdict === 'keep' || (v.round === latest && (v.tier !== 'sketch' || !latestHasFinals));
    return String(v.round) === ui.round;
  });
  // the variant you're looking at stays put even if a filter (e.g. rejecting it) would hide it from the grid
  const focusId = all.some((v) => v.id === ui.a) ? ui.a : shown[0]?.id ?? all[0].id;
  const bId = all.some((v) => v.id === ui.b && v.id !== focusId) ? ui.b : (shown.find((v) => v.id !== focusId) ?? all.find((v) => v.id !== focusId))?.id ?? focusId;
  const focus = all.find((v) => v.id === focusId)!;

  // feedback log: initial load, live updates (phone ↔ desktop ↔ agent), offline queue flush
  const reload = () => fetchLog(id).then(setLog);
  useEffect(() => {
    reload();
    const off = onLogChange((s) => { if (s === id) reload(); });
    const retry = setInterval(() => { if (queued(id).length) flushQueue().then(reload); }, 15000);
    return () => { off(); clearInterval(retry); };
  }, [id]);

  // stage lifecycle
  useEffect(() => {
    const el = host.current!;
    const s = study.kind === '3d' ? new Stage3D(el, study) : new Stage2D(el, study);
    stage.current = s;
    let alive = true;
    s.load().then(() => {
      if (!alive) return;
      if (s instanceof Stage3D) {
        const named = study.kind === '3d' ? study.stage?.views?.find((v) => v.label.toLowerCase() === q.get('view')?.toLowerCase()) : undefined;
        if (named) s.setCamera(named);
        else if (ui.cam?.length === 6) s.setCamera({ position: ui.cam.slice(0, 3), target: ui.cam.slice(3) });
        let pending = 0;
        s.controls.addEventListener('change', () => { clearTimeout(pending); pending = window.setTimeout(() => writeUrl(id, uiRef.current, s.cameraState()), 400); });
      }
      setReady(true);
    });
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => { alive = false; ro.disconnect(); s.dispose(); stage.current = null; };
  }, [study]);
  const uiRef = useRef(ui); uiRef.current = ui;
  const lookSeq = useRef(0);

  // look + layers
  useEffect(() => {
    const s = stage.current; if (!s || !ready) return;
    if (s instanceof Stage3D) s.setLook({ light: ui.light, exposure: ui.exp, tone: ui.tone, shadows: ui.shadows, bg: ui.bg });
    else s.setLook({ bg: ui.bg, pixelated: ui.pixelated });
    s.setLayers(Object.fromEntries(s.contextIds().map((c) => [c.id, !ui.hide.includes(c.id)])));
    lookSeq.current++;
  }, [ready, ui.light, ui.exp, ui.tone, ui.shadows, ui.bg, ui.pixelated, ui.hide.join(',')]);

  useEffect(() => { writeUrl(id, ui, stage.current instanceof Stage3D && ready ? stage.current.cameraState() : undefined); }, [ui, ready]);

  // tiles
  const tiles: Tile[] = useMemo(() => {
    const { w: W, h: H } = size;
    if (!W || !H) return [];
    if (ui.mode === 'focus' || ui.mode === 'attrs') return [{ variant: focusId, x: 0, y: 0, w: W, h: H }];
    if (ui.mode === 'compare') {
      const cut = Math.round(W * ui.split);
      return [{ variant: focusId, x: 0, y: 0, w: W, h: H, clipX0: 0, clipX1: cut }, { variant: bId, x: 0, y: 0, w: W, h: H, clipX0: cut, clipX1: W }];
    }
    const n = shown.length, gap = 4, aspect = study.kind === '2d' ? study.frame.w / study.frame.h : 1.25;
    let best = { cols: 1, s: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols), tw = (W - gap * (cols - 1)) / cols, th = (H - gap * (rows - 1)) / rows;
      const s = Math.min(tw, th * aspect);
      if (s > best.s) best = { cols, s };
    }
    const rows = Math.ceil(n / best.cols), tw = (W - gap * (best.cols - 1)) / best.cols, th = (H - gap * (rows - 1)) / rows;
    return shown.map((v, i) => ({ variant: v.id, x: Math.round((i % best.cols) * (tw + gap)), y: Math.round(Math.floor(i / best.cols) * (th + gap)), w: Math.floor(tw), h: Math.floor(th) }));
  }, [size, ui.mode, ui.split, focusId, bId, shown.map((v) => v.id).join()]);
  tilesRef.current = tiles;
  useEffect(() => { if (stage.current) stage.current.dirty = true; }, [tiles]);

  // render loop
  useEffect(() => {
    if (!ready) return;
    let raf = 0, last = performance.now(), t = ui.t, frames = 0, first = true, shownSeq = -1;
    const span = study.duration;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const s = stage.current; if (!s) return;
      const u = uiRef.current;
      if (!u.paused) { t += ((now - last) / 1000) * u.speed; if (span) t %= span; s.tick(t); }
      else if (t !== u.t || first) { t = u.t; s.tick(t); }
      first = false;
      last = now;
      if (s instanceof Stage3D) { s.controls.update(); s.resize(); }
      if (!u.paused || s.dirty) { shownSeq = lookSeq.current; if (s instanceof Stage3D) s.render(tilesRef.current); else s.render(tilesRef.current, t); }
      if (++frames % 10 === 0) force((x) => x + 1); // reproject pins as the camera moves
      // ready for captures only once a frame with the current look and layers is on screen (not the unlit first frame)
      (window as unknown as { __artLab: object }).__artLab = { ready: frames > 2 && lookSeq.current > 0 && shownSeq === lookSeq.current, frames, t,
        cost: s instanceof Stage3D ? Object.fromEntries(s.cost) : {} };
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [ready]);

  const view = (): ViewState => {
    const s = stage.current;
    return {
      mode: ui.mode, round: ui.round === 'latest' || ui.round === 'all' ? ui.round : Number(ui.round),
      a: focusId, b: ui.mode === 'compare' ? bId : undefined, split: ui.mode === 'compare' ? ui.split : undefined,
      ...(study.kind === '3d' ? { light: ui.light, exposure: ui.exp, tone: ui.tone, shadows: ui.shadows, camera: (s as Stage3D | null)?.cameraState() } : { pixelated: ui.pixelated }),
      bg: ui.bg === 'preset' ? undefined : ui.bg,
      layers: Object.fromEntries((s?.contextIds() ?? []).map((c) => [c.id, !ui.hide.includes(c.id)])),
      t: ui.paused ? ui.t : undefined, paused: ui.paused, screen: [innerWidth, innerHeight],
    };
  };
  const restore = (entry: Entry) => {
    const { view: v, variant, revision } = entry;
    if (import.meta.env.ART_REVISION && revision && revision !== import.meta.env.ART_REVISION) {
      location.assign(`/review/${id}/${encodeURIComponent(revision)}/dev/art-lab.html?${viewQuery(id, v, variant)}`);
      return;
    }
    if (!v) { if (variant) setUi({ mode: 'focus', a: variant }); return; }
    const ids = stage.current?.contextIds() ?? [];
    setUi({
      mode: v.mode, a: variant ?? v.a ?? focusId, b: v.b ?? ui.b, split: v.split ?? 0.5,
      ...(v.light ? { light: v.light } : {}), ...(v.exposure != null ? { exp: v.exposure } : {}), ...(v.tone ? { tone: v.tone } : {}),
      shadows: v.shadows !== false, bg: v.bg ?? (study.kind === '3d' ? 'preset' : 'backdrop'), ...(v.pixelated != null ? { pixelated: v.pixelated } : {}),
      hide: ids.filter((c) => v.layers?.[c.id] === false).map((c) => c.id),
      round: 'all', paused: !!v.paused, t: v.t ?? ui.t,
    });
    const s = stage.current;
    if (v.camera && s instanceof Stage3D) s.setCamera(v.camera);
    setSheet(null);
  };

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 1800); };
  const send = async (e: Parameters<typeof post>[1]) => {
    const entry = await post(id, e);
    setLog((l) => [...l, entry]);
    if (queued(id).some((x) => x.id === entry.id)) say('Saved offline — will sync');
    return entry;
  };
  const setVerdict = (variant: string, v: Verdict) => send({ kind: 'verdict', variant, round: all.find((x) => x.id === variant)?.round, verdict: vmap.get(variant) === v ? null : v, view: view() });
  const voteAttr = (variant: Variant, key: string) => {
    const value = variant.attrs[key], cur = votes.get(`${key}=${value}`)?.vote ?? 0;
    const next = cur === 0 ? 1 : cur === 1 ? -1 : 0;
    send({ kind: 'attr', variant: variant.id, round: variant.round, attr: { key, value, vote: next as 1 | -1 | 0 }, view: view() });
  };

  // taps on the stage: focus a tile, or drop a pin
  const down = useRef<{ x: number; y: number; t: number } | null>(null);
  const onDown = (e: PointerEvent) => { down.current = { x: e.clientX, y: e.clientY, t: performance.now() }; };
  const onUp = (e: PointerEvent) => {
    const d = down.current; down.current = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 600) return;
    const r = host.current!.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const tile = tilesRef.current.find((t) => px >= t.x + (t.clipX0 ?? 0) && px < t.x + (t.clipX1 ?? t.w) && py >= t.y && py < t.y + t.h);
    if (!tile) return;
    if (pinMode) {
      const pin = stage.current!.pick(tile, px, py);
      setPinMode(false);
      setDraft({ text: draft?.text, tags: draft?.tags, variant: tile.variant, pin });
      setSheet('compose');
    } else if (ui.mode === 'grid') setUi({ mode: 'focus', a: tile.variant });
  };

  const step = (dir: number) => {
    const i = shown.findIndex((v) => v.id === focusId), n = shown.length;
    if (n) setUi({ a: shown[(i + dir + n) % n].id });
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('textarea,input')) return;
      if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'g') setUi({ mode: 'grid' }); else if (e.key === 'c') setUi({ mode: 'compare' }); else if (e.key === 'f') setUi({ mode: 'focus' });
      else if (e.key === 'a') setUi({ captions: !uiRef.current.captions }); else if (e.key === 'p') setPinMode((x) => !x);
      else if (e.key === ' ') setUi({ paused: !uiRef.current.paused, t: (window as any).__artLab?.t ?? 0 });
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  const allComments = comments(log);
  const noteNo = (e: Entry) => allComments.indexOf(e) + 1;
  const pinsFor = (variant: string) => allComments.filter((e) => e.variant === variant && e.pin && !done.has(e.id));
  const openCount = allComments.filter((e) => e.author === 'human' && !done.has(e.id)).length;
  const s = stage.current;
  const pinPos = (tile: Tile, p: Pin) => {
    if (s instanceof Stage3D && p.world) return s.project(tile, p.world);
    if (s instanceof Stage2D) return s.frameToTile(tile, p);
    return p;
  };
  const rounds = [...new Set(all.map((v) => v.round))];
  const roundBrief = study.rounds.find((r) => r.n === (ui.round === 'latest' || ui.round === 'all' ? latest : Number(ui.round)));

  return (
    <div class={`al-lab ${ui.chrome ? "" : "al-bare"} ${sheet ? "al-has-sheet" : ""}`}>
      {ui.chrome && (
        <header class="al-top">
          <a class="al-btn al-icon" href={import.meta.env.ART_REVISION ? "/" : "?"} aria-label="All studies">‹</a>
          <div class="al-title">
            <b>{study.title}</b>
            <span class="al-muted">{study.scope} · {study.kind.toUpperCase()} {study.layer} · round {latest}</span>
          </div>
          <nav class="al-seg" aria-label="View">
            {(['grid', 'compare', 'focus', 'attrs'] as Mode[]).map((m) => (
              <button key={m} class={ui.mode === m ? 'on' : ''} onClick={() => setUi({ mode: m })}>{m === 'attrs' ? 'Attrs' : m[0].toUpperCase() + m.slice(1)}</button>
            ))}
          </nav>
        </header>
      )}
      {ui.chrome && (
        <div class="al-rounds">
          {['latest', 'all', ...rounds.map(String)].map((r) => (
            <button key={r} class={`al-chip ${ui.round === r ? 'on' : ''}`} onClick={() => setUi({ round: r })}>{r === 'latest' ? 'Latest + keepers' : r === 'all' ? 'All rounds' : `R${r}`}</button>
          ))}
          <button class={`al-chip ${ui.hideRejected ? 'on' : ''}`} onClick={() => setUi({ hideRejected: !ui.hideRejected })}>Hide ✕</button>
          {roundBrief && ui.captions && <span class="al-brief">R{roundBrief.n}: {roundBrief.brief}</span>}
        </div>
      )}

      <main class={`al-stage ${pinMode ? 'al-pinning' : ''}`} ref={host} onPointerDown={onDown} onPointerUp={onUp}>
        {ui.mode !== 'attrs' && tiles.map((tile) => {
          const v = all.find((x) => x.id === tile.variant)!, verdict = vmap.get(v.id);
          const left = tile.x + (tile.clipX0 ?? 0), width = (tile.clipX1 ?? tile.w) - (tile.clipX0 ?? 0);
          return (
            <div class="al-tile" key={tile.variant + ui.mode} style={{ left: `${left}px`, top: `${tile.y}px`, width: `${width}px`, height: `${tile.h}px` }}>
              {ui.mode === 'compare' && ui.chrome ? null /* the cards below the stage carry names, verdicts and attributes */
                : ui.captions
                ? <div class={`al-cap ${ui.mode === 'compare' && tile.clipX0 ? 'right' : ''}`}>
                    <b>{verdict ? VERDICT_ICON[verdict] + ' ' : ''}{v.id} · {v.title}</b>
                    {credit(v) && <span>{credit(v)}</span>}
                    {ui.mode !== 'focus' && <span>{study.axes.map((a) => v.attrs[a.key]).filter(Boolean).join(' · ')}</span>}
                    {costLabel(v) && <span>{costLabel(v)}</span>}
                  </div>
                : <div class={`al-cap min ${ui.mode === 'compare' && tile.clipX0 ? 'right' : ''}`}><b>{verdict ? VERDICT_ICON[verdict] + ' ' : ''}{v.id}{ui.mode === 'grid' ? ` · ${v.title}` : ''}</b></div>}
              {pinsFor(v.id).map((e) => {
                const p = pinPos(tile, e.pin!); if (!p) return null;
                const x = tile.x + p.x * tile.w - left;
                if (x < 0 || x > width) return null;
                return <button key={e.id} class="al-pin" style={{ left: `${x}px`, top: `${p.y * tile.h}px` }} onPointerDown={(ev) => ev.stopPropagation()} onPointerUp={(ev) => ev.stopPropagation()} onClick={() => { setThread(e.id); setSheet('thread'); }}>{noteNo(e)}</button>;
              })}
            </div>
          );
        })}
        {ui.mode === 'compare' && <Wipe split={ui.split} onSplit={(split) => setUi({ split })} />}
        {ui.chrome && ui.mode === 'focus' && shown.length > 1 && <>
          <button class="al-nav l" aria-label="Previous variant" onPointerDown={(e) => e.stopPropagation()} onClick={() => step(-1)}>‹</button>
          <button class="al-nav r" aria-label="Next variant" onPointerDown={(e) => e.stopPropagation()} onClick={() => step(1)}>›</button>
        </>}
        {ui.mode === 'attrs' && <AttrTable study={study} variants={shown} vmap={vmap} votes={votes} onVote={voteAttr} onVerdict={setVerdict} onOpen={(a) => setUi({ mode: 'focus', a })} />}
        {pinMode && <div class="al-hint">Tap the spot you want to talk about</div>}
        {!ready && <div class="al-hint">Building variants…</div>}
        {toast && <div class="al-toast">{toast}</div>}
      </main>

      {ui.chrome && (ui.mode === 'focus' || ui.mode === 'compare') && (
        <section class="al-card-strip">
          {(ui.mode === 'compare' ? [focusId, bId] : [focusId]).map((vid, i) => {
            const v = all.find((x) => x.id === vid)!;
            return (
              <div class="al-vcard" key={vid}>
                <div class="al-vhead">
                  {ui.mode === 'compare'
                    ? <select value={vid} onChange={(e) => setUi(i === 0 ? { a: (e.target as HTMLSelectElement).value } : { b: (e.target as HTMLSelectElement).value })}>
                        {all.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.title}</option>)}
                      </select>
                    : <b>{v.id} · {v.title}</b>}
                  <Verdicts current={vmap.get(vid)} onPick={(x) => setVerdict(vid, x)} />
                </div>
                {ui.captions && <>
                  {(credit(v) || costLabel(v)) && <p class="al-muted">{[credit(v), costLabel(v)].filter(Boolean).join(' · ')}</p>}
                  {v.notes && <p class="al-muted">{v.notes}{v.from ? ` (from ${[v.from].flat().join(', ')})` : ''}</p>}
                  <div class="al-attrs">
                    {study.axes.map((a) => v.attrs[a.key] != null && (
                      <AttrChip key={a.key} label={a.label} value={v.attrs[a.key]} vote={votes.get(`${a.key}=${v.attrs[a.key]}`)?.vote ?? 0} onClick={() => voteAttr(v, a.key)} />
                    ))}
                  </div>
                </>}
              </div>
            );
          })}
        </section>
      )}

      {ui.chrome && ui.paused && <Scrubber study={study} t={ui.t} speed={ui.speed} onT={(t) => setUi({ t })} onPlay={(speed) => setUi({ paused: false, speed })} />}
      {ui.chrome && (
        <footer class="al-bar">
          <button class={`al-btn ${ui.captions ? 'on' : ''}`} onClick={() => setUi({ captions: !ui.captions })} title="Captions (a)">Aa<small>Captions</small></button>
          <button class={`al-btn ${sheet === 'look' ? 'on' : ''}`} onClick={() => setSheet(sheet === 'look' ? null : 'look')}>☀<small>Look</small></button>
          <button class={`al-btn ${sheet === 'layers' ? 'on' : ''}`} onClick={() => setSheet(sheet === 'layers' ? null : 'layers')}>▤<small>Layers</small></button>
          <button class={`al-btn ${ui.paused ? '' : 'on'}`} onClick={() => setUi({ paused: !ui.paused, t: (window as any).__artLab?.t ?? 0 })}>{ui.paused ? '▶' : '❚❚'}<small>{ui.paused ? 'Play' : 'Pause'}</small></button>
          <button class={`al-btn ${pinMode ? 'on' : ''}`} onClick={() => { setPinMode(!pinMode); setSheet(null); }} title="Pin a note (p)">📍<small>Pin note</small></button>
          <button class={`al-btn ${sheet === 'notes' ? 'on' : ''}`} onClick={() => setSheet(sheet === 'notes' ? null : 'notes')}>💬<small>Notes{openCount ? ` ${openCount}` : ''}</small></button>
        </footer>
      )}

      {sheet && (
        <aside class="al-sheet" aria-label="Panel">
          <button class="al-close" onClick={() => { if (sheet === 'compose' && unsent) say('Unsent note kept · Notes → Continue'); setSheet(null); }} aria-label="Close">✕</button>
          {sheet === 'look' && <LookSheet study={study} ui={ui} setUi={setUi} onResetCam={() => (s as Stage3D).resetCamera()} onView={(v) => (s as Stage3D).setCamera(v)} />}
          {sheet === 'layers' && <LayersSheet study={study} ids={s?.contextIds() ?? []} hide={ui.hide} setHide={(hide) => setUi({ hide })} />}
          {sheet === 'notes' && (
            <div>
              <h3>Notes</h3>
              <label class="al-row"><input type="checkbox" checked={ui.authors} onChange={() => setUi({ authors: !ui.authors })} /> Show authors and agent votes (off: judge blind)</label>
              {unsent && draft && <button class="al-wide primary" onClick={() => setSheet('compose')}>Continue unsent note{draft.variant ? ` on ${draft.variant}` : ''}</button>}
              <button class="al-wide" onClick={() => { setDraft({ text: draft?.text, tags: draft?.tags, variant: ui.mode === 'grid' ? undefined : focusId }); setSheet('compose'); }}>+ Note on {ui.mode === 'grid' ? 'the whole study' : focusId}</button>
              {!allComments.length && <p class="al-muted">No notes yet. 📍 pins a note to a spot; verdicts and attribute votes are on each variant card.</p>}
              {[...allComments].reverse().map((e) => (
                <button key={e.id} class={`al-note ${done.has(e.id) ? 'done' : ''}`} onClick={() => { setThread(e.id); setSheet('thread'); }}>
                  <b>#{noteNo(e)} {e.variant ?? 'study'}{e.pin?.hit ? ` · ${e.pin.hit}` : ''}</b>
                  <span>{e.tags?.join(', ')}{e.tags?.length && e.text ? ' — ' : ''}{e.text}</span>
                  <small class="al-muted">{e.author === 'agent' && ui.authors && e.by ? e.by : e.author}{done.has(e.id) ? ' · resolved' : ''}{repliesTo(log, e.id).length ? ` · ${repliesTo(log, e.id).length} repl.` : ''}</small>
                </button>
              ))}
            </div>
          )}
          {sheet === 'compose' && draft && (
            <Composer study={study} draft={draft} view={view()} onChange={(text, tags) => setDraft({ ...draft, text, tags })} onCancel={() => { setSheet(null); setDraft(null); }} onSave={async (text, tags, verdict) => {
              const variant = all.find((v) => v.id === draft.variant);
              await send({ kind: 'comment', variant: draft.variant, round: variant?.round, text, tags, pin: draft.pin, view: view() });
              if (verdict && draft.variant) await setVerdict(draft.variant, verdict);
              setSheet(null); setDraft(null); say('Note saved');
            }} />
          )}
          {sheet === 'thread' && thread && (() => {
            const e = log.find((x) => x.id === thread); if (!e) return null;
            return <Thread entry={e} no={noteNo(e)} replies={repliesTo(log, e.id)} resolved={done.has(e.id)} onRestore={() => restore(e)}
              onReply={(text, resolve) => send({ kind: resolve ? 'resolve' : 'reply', ref: e.id, variant: e.variant, text })} />;
          })()}
        </aside>
      )}
    </div>
  );
}

const VERDICT_ICON: Record<Verdict, string> = { love: '♥', keep: '✓', reject: '✕' };

function Verdicts({ current, onPick }: { current?: Verdict; onPick: (v: Verdict) => void }) {
  return (
    <span class="al-verdicts">
      {(['love', 'keep', 'reject'] as Verdict[]).map((v) => (
        <button key={v} class={`al-v ${v} ${current === v ? 'on' : ''}`} onClick={() => onPick(v)} aria-pressed={current === v} title={v}>{VERDICT_ICON[v]}</button>
      ))}
    </span>
  );
}

function AttrChip({ label, value, vote, onClick }: { label: string; value: string; vote: number; onClick: () => void }) {
  return (
    <button class={`al-attr ${vote > 0 ? 'up' : vote < 0 ? 'down' : ''}`} onClick={onClick} title="Tap: 👍 want → 👎 avoid → neutral">
      <small>{label}</small>{value}{vote > 0 ? ' 👍' : vote < 0 ? ' 👎' : ''}
    </button>
  );
}

const FRAME = 1 / 30;

/** Shown while paused: scrub, step a frame at a time, jump to the study's markers, or resume at a slower speed. */
function Scrubber({ study, t, speed, onT, onPlay }: { study: Study; t: number; speed: number; onT: (t: number) => void; onPlay: (speed: number) => void }) {
  const span = study.duration ?? Math.max(10, Math.ceil(t));
  const set = (x: number) => onT(Math.round((study.duration ? ((x % span) + span) % span : Math.max(0, x)) * 1000) / 1000);
  return (
    <section class="al-scrub">
      <div class="al-scrub-row">
        <button class="al-btn al-sm" onClick={() => set(t - FRAME)} aria-label="Previous frame">⏴</button>
        <input type="range" min="0" max={span} step={FRAME} value={t} aria-label="Time" onInput={(e) => set(Number((e.target as HTMLInputElement).value))} />
        <button class="al-btn al-sm" onClick={() => set(t + FRAME)} aria-label="Next frame">⏵</button>
        <span class="al-time">{t.toFixed(2)}s</span>
      </div>
      <div class="al-chips">
        {(study.markers ?? []).map((m) => <button key={m.label} class="al-chip" onClick={() => set(m.t)}>{m.label}</button>)}
        {[0.25, 0.5, 1].map((x) => <button key={x} class={`al-chip ${speed === x ? 'on' : ''}`} onClick={() => onPlay(x)}>▶ {x}×</button>)}
      </div>
    </section>
  );
}

function Wipe({ split, onSplit }: { split: number; onSplit: (n: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: PointerEvent) => {
    const r = ref.current!.parentElement!.getBoundingClientRect();
    onSplit(Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / r.width)));
  };
  return (
    <div class="al-wipe" ref={ref} style={{ left: `${split * 100}%` }}
      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) move(e); }}
      onPointerUp={(e) => e.stopPropagation()}>
      <span>◀▶</span>
    </div>
  );
}

function AttrTable({ study, variants, vmap, votes, onVote, onVerdict, onOpen }: {
  study: Study; variants: Variant[]; vmap: Map<string, Verdict>; votes: ReturnType<typeof attrVotes>;
  onVote: (v: Variant, key: string) => void; onVerdict: (id: string, v: Verdict) => void; onOpen: (id: string) => void;
}) {
  return (
    <div class="al-table" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <table>
        <thead><tr><th />{variants.map((v) => <th key={v.id}><button class="al-link" onClick={() => onOpen(v.id)}>{v.id}<br /><small>{v.title}</small></button></th>)}</tr></thead>
        <tbody>
          {study.axes.map((a) => (
            <tr key={a.key}>
              <th title={a.hint}>{a.label}{a.hint && <small class="al-muted"><br />{a.hint}</small>}</th>
              {variants.map((v) => <td key={v.id}>{v.attrs[a.key] != null && <AttrChip label="" value={v.attrs[a.key]} vote={votes.get(`${a.key}=${v.attrs[a.key]}`)?.vote ?? 0} onClick={() => onVote(v, a.key)} />}</td>)}
            </tr>
          ))}
          <tr><th>Verdict</th>{variants.map((v) => <td key={v.id}><Verdicts current={vmap.get(v.id)} onPick={(x) => onVerdict(v.id, x)} /></td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

function Chips<T extends string>({ items, value, onPick, label }: { items: T[]; value: T; onPick: (v: T) => void; label?: (v: T) => string }) {
  return <div class="al-chips">{items.map((x) => <button key={x} class={`al-chip ${x === value ? 'on' : ''}`} onClick={() => onPick(x)}>{label ? label(x) : x}</button>)}</div>;
}

function LookSheet({ study, ui, setUi, onResetCam, onView }: { study: Study; ui: Ui; setUi: (p: Partial<Ui>) => void; onResetCam: () => void; onView: (v: CameraView) => void }) {
  if (study.kind === '2d') return (
    <div>
      <h3>Look</h3>
      <label>Backdrop</label>
      <Chips items={Object.keys(BG2D)} value={ui.bg} onPick={(bg) => setUi({ bg })} label={(k) => BG2D[k]} />
      <label class="al-row"><input type="checkbox" checked={ui.pixelated} onChange={() => setUi({ pixelated: !ui.pixelated })} /> Pixelated (nearest-neighbour)</label>
    </div>
  );
  const lights = Object.keys(LIGHT_LABELS).filter((k) => k !== 'game' || study.stage?.gameLight);
  return (
    <div>
      <h3>Lighting</h3>
      <Chips items={lights} value={ui.light} onPick={(light) => setUi({ light })} label={(k) => LIGHT_LABELS[k]} />
      <label>Exposure {ui.exp.toFixed(2)}</label>
      <input type="range" min="0.2" max="3" step="0.05" value={ui.exp} onInput={(e) => setUi({ exp: Number((e.target as HTMLInputElement).value) })} />
      <label>Tone mapping</label>
      <Chips items={['aces', 'agx', 'neutral', 'none']} value={ui.tone} onPick={(tone) => setUi({ tone })} />
      <label>Backdrop</label>
      <Chips items={['preset', 'grey', 'black', 'white']} value={ui.bg} onPick={(bg) => setUi({ bg })} />
      <label class="al-row"><input type="checkbox" checked={ui.shadows} onChange={() => setUi({ shadows: !ui.shadows })} /> Shadows</label>
      {study.stage?.views?.length ? <>
        <label>Camera</label>
        <div class="al-chips">{study.stage.views.map((v) => <button key={v.label} class="al-chip" onClick={() => onView(v)}>{v.label}</button>)}</div>
      </> : null}
      <button class="al-wide" onClick={onResetCam}>Reset camera</button>
    </div>
  );
}

function LayersSheet({ study, ids, hide, setHide }: { study: Study; ids: Array<{ id: string; label: string; layer: string }>; hide: string[]; setHide: (h: string[]) => void }) {
  const layers = [...new Set(ids.map((c) => c.layer))];
  return (
    <div>
      <h3>Layers</h3>
      <p class="al-muted">Studying a <b>{study.layer}</b>. Toggle the rest of the scene to judge it alone or in context.</p>
      <div class="al-chips">
        <button class="al-chip" onClick={() => setHide([])}>Show all</button>
        <button class="al-chip" onClick={() => setHide(ids.map((c) => c.id))}>Asset only</button>
        {layers.map((l) => <button key={l} class="al-chip" onClick={() => setHide(ids.filter((c) => c.layer === l).map((c) => c.id))}>Hide {l}s</button>)}
      </div>
      {!ids.length && <p class="al-muted">This study has no context layers.</p>}
      {layers.map((l) => (
        <fieldset key={l}>
          <legend>{l}</legend>
          {ids.filter((c) => c.layer === l).map((c) => (
            <label class="al-row" key={c.id}><input type="checkbox" checked={!hide.includes(c.id)} onChange={() => setHide(hide.includes(c.id) ? hide.filter((x) => x !== c.id) : [...hide, c.id])} /> {c.label}</label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

type Draft = { variant?: string; pin?: Pin; text?: string; tags?: string[] };
const draftKey = (id: string) => `art-lab:draft:${id}`;
function loadDraft(id: string): Draft | null {
  try { return JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null'); } catch { return null; }
}
function storeDraft(id: string, d: Draft | null) {
  try { if (d) localStorage.setItem(draftKey(id), JSON.stringify(d)); else localStorage.removeItem(draftKey(id)); } catch { /* private mode */ }
}

function Composer({ study, draft, view, onChange, onSave, onCancel }: {
  study: Study; draft: Draft; view: ViewState; onChange: (text: string, tags: string[]) => void;
  onSave: (text: string, tags: string[], verdict?: Verdict) => void; onCancel: () => void;
}) {
  const [text, setTextRaw] = useState(draft.text ?? ''), [tags, setTagsRaw] = useState<string[]>(draft.tags ?? []), [verdict, setV] = useState<Verdict | undefined>();
  const setText = (t: string) => { setTextRaw(t); onChange(t, tags); };
  const setTags = (x: string[]) => { setTagsRaw(x); onChange(text, x); };
  const v = study.variants.find((x) => x.id === draft.variant);
  return (
    <div>
      <h3>{draft.pin ? '📍 Pinned note' : 'Note'} · {v ? `${v.id} ${v.title}` : 'whole study'}</h3>
      <p class="al-muted al-ctx">{draft.pin?.hit ? `On “${draft.pin.hit}”. ` : ''}Saved with the view: {describeView(view)}.</p>
      <div class="al-chips">{QUICK_TAGS.map((t) => <button key={t} class={`al-chip ${tags.includes(t) ? 'on' : ''}`} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>)}</div>
      <textarea rows={4} placeholder="What do you see, and what do you want instead?" value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      {v && <div class="al-row">Verdict too: <Verdicts current={verdict} onPick={(x) => setV(verdict === x ? undefined : x)} /></div>}
      <div class="al-row">
        <button class="al-wide primary" disabled={!text.trim() && !tags.length} onClick={() => onSave(text.trim(), tags, verdict)}>Save note</button>
        <button class="al-wide" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function Thread({ entry, no, replies, resolved, onRestore, onReply }: { entry: Entry; no: number; replies: Entry[]; resolved: boolean; onRestore: () => void; onReply: (t: string, resolve: boolean) => void }) {
  const [text, setText] = useState('');
  return (
    <div>
      <h3>#{no} · {entry.variant ?? 'whole study'}{entry.pin?.hit ? ` · ${entry.pin.hit}` : ''}</h3>
      <p>{entry.tags?.length ? <b>{entry.tags.join(', ')}. </b> : null}{entry.text}</p>
      <p class="al-muted al-ctx">{entry.author} · {new Date(entry.at).toLocaleString()}<br />Seen in: {describeView(entry.view) || '—'}</p>
      <button class="al-wide" onClick={onRestore}>Restore this view</button>
      {replies.map((r) => <p key={r.id} class="al-reply"><b>{r.kind === 'resolve' ? '✅ ' : '↳ '}{r.author}:</b> {r.text}</p>)}
      <textarea rows={2} placeholder="Reply…" value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <div class="al-row">
        <button class="al-wide" disabled={!text.trim()} onClick={() => { onReply(text.trim(), false); setText(''); }}>Reply</button>
        {!resolved && <button class="al-wide" onClick={() => { onReply(text.trim() || 'resolved', true); setText(''); }}>Resolve</button>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ boot
async function boot() {
  const app = document.getElementById('app')!, id = q.get('study');
  if (!id) { render(<Index />, app); return; }
  const study = await loadStudy(id).catch((e) => { console.error(e); return null; });
  if (!study) { render(<p>No study “{id}”. <a href={import.meta.env.ART_REVISION ? "/" : "?"}>All studies</a></p>, app); return; }
  document.title = `${study.title} · Art Lab`;
  render(<Lab id={id} study={study} />, app);
}
boot();
