// DOM overlay for Watershed: current block, ride timeline, water-style meter (heavy ↔ light), gorge/delta stats.
import type { WatershedSnapshot } from '../sim/sim';
import type { Style } from '../sim/plan';
import { layout, type Box } from './layout';
import type { Landmark, LandmarkId } from './landmarks';

const STYLE_COLOR: Record<Style, string> = { grind: '#ff9a4a', spin: '#5fd6ff', steady: '#7dff9a', free: '#9aa7b4', salmon: '#ff8a8a' };
const STYLE_WORD: Record<Style, string> = { grind: 'GRIND', spin: 'SPIN', steady: 'STEADY', free: 'EASY', salmon: 'SWIM' };

const CSS = `
.ws-ui { position:absolute; inset:0; pointer-events:none; font: 600 15px/1.25 system-ui, -apple-system, sans-serif; color:#fff; text-shadow: 0 1px 2px #0008; -webkit-user-select:none; user-select:none; }
.ws-panel { position:absolute; box-sizing:border-box; background: rgba(10,26,40,0.6); border: 1px solid rgba(255,255,255,0.14); border-radius: 14px; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); padding: 9px 12px; }
.ws-block { padding: 8px 11px; overflow: hidden }
.ws-block .nm { font-size: 19px; line-height: 1.15; display:flex; justify-content:space-between; gap:8px; align-items:baseline }
.ws-block .nm b { font-size: 15px; font-variant-numeric: tabular-nums; opacity:.85 }
.ws-block .st { display:inline-block; font-size:12px; letter-spacing:.08em; padding:1px 8px; border-radius:9px; color:#0a1a28; margin:3px 0 2px; text-shadow:none }
.ws-block .hint { font-size: 13px; line-height: 1.25; opacity: .9 }
.ws-stats { display:grid; grid-template-columns: 1fr auto; gap:3px 10px; font-size:14px }
.ws-stats b { font-variant-numeric: tabular-nums; text-align:right; font-size: 17px }
.ws-plan { padding: 6px 8px }
.ws-plan .bar { position:relative; display:flex; height: 12px; border-radius: 6px; overflow:hidden; gap:2px }
.ws-plan .bar i { display:block; height:100%; opacity:.55 }
.ws-plan .bar i.cur { opacity: 1 }
.ws-plan .bar u { position:absolute; top:-2px; bottom:-2px; width:3px; background:#fff; border-radius:2px; text-decoration:none; box-shadow:0 0 4px #000a }
.ws-plan .lbl { display:flex; justify-content:space-between; font-size:11px; opacity:.75; margin-top:3px; font-variant-numeric: tabular-nums }
.ws-meter { padding: 6px 12px }
.ws-meter .row { display:flex; justify-content:space-between; font-size:11px; letter-spacing:.06em; opacity:.85 }
.ws-meter .track { position:relative; height:10px; border-radius:5px; margin-top:4px; background: linear-gradient(90deg, #8a5a2b, #3d8fd1 55%, #bfeaff); }
.ws-meter .band { position:absolute; top:-3px; bottom:-3px; border:2px solid #fff; border-radius:6px; box-sizing:border-box }
.ws-meter .dot { position:absolute; top:50%; width:16px; height:16px; margin:-8px 0 0 -8px; border-radius:50%; background:#fff; box-shadow:0 0 6px #000a; transition: left .25s }
.ws-meter .dot.ok { background:#7dff9a }
.ws-meter .surge { position:absolute; top:-7px; bottom:-7px; width:0; border-left:2px dashed #ffd36e; opacity:.35; transition: left .4s, opacity .2s }
.ws-meter .sg { color:#ffd36e; opacity:0; transition: opacity .2s }
.ws-meter .sg.ready, .ws-meter .sg.on { opacity:1 }
.ws-meter .surge.ready { opacity:1 }
.ws-meter .surge.on { opacity:1; border-left-style:solid; filter: drop-shadow(0 0 4px #ffd36e) }
.ws-block .obj { margin-top:3px; font-size:13px; line-height:1.2 }
.ws-block .obj.done b { color:#7dff9a } .ws-block .obj.failed b { color:#ff9a8a }
.ws-block .pbar { height:6px; border-radius:3px; background:rgba(255,255,255,.18); margin-top:3px; overflow:hidden }
.ws-block .pbar i { display:block; height:100%; background:linear-gradient(90deg,#ffd23f,#7dff9a) }
.ws-pop { position:absolute; box-sizing:border-box; text-align:center; padding: 12px 18px; border-radius: 18px; background: rgba(10,26,40,0.72); border:1px solid rgba(255,255,255,.18);
  opacity:0; transform: translateY(-8px) scale(.97); transition: opacity .35s, transform .35s; }
.ws-pop.on { opacity:1; transform:none }
.ws-pop .t { font-size: 26px; font-weight: 800; letter-spacing:.01em }
.ws-pop .s { font-size: 16px; opacity:.92; margin-top:4px }
.ws-pop.salmon { border-color: #ff8a8a } .ws-pop.warn { background: rgba(110,30,20,0.8) }
.ws-cam { pointer-events:auto; cursor:pointer; display:none; align-items:center; justify-content:center; text-align:center; padding:0 12px; height:44px; font-size:15px; touch-action:manipulation }
.ws-cam.on { display:flex }
.ws-look { pointer-events:none; display:flex; flex-direction:column; justify-content:flex-end; gap:6px; padding:0; background:none; border:none; backdrop-filter:none; -webkit-backdrop-filter:none }
.ws-look .lk { pointer-events:auto; cursor:pointer; touch-action:manipulation; height:44px; box-sizing:border-box; display:flex; align-items:center; gap:7px; padding:0 12px; border-radius:22px; font-size:14px;
  background: rgba(10,26,40,0.6); border:1px solid rgba(255,255,255,0.16); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); white-space:nowrap; overflow:hidden }
.ws-look .lk.on { background: rgba(255,210,63,0.28); border-color:#ffd23f }
.ws-stats .fish { grid-column: 1 / 3; font-size: 12px; letter-spacing: .08em; opacity:.8; text-transform: uppercase }
[data-reduced-motion="true"] .ws-pop, [data-reduced-motion="true"] .ws-meter .dot, [data-reduced-motion="true"] .ws-meter .surge, [data-reduced-motion="true"] .ws-meter .sg, [data-reduced-motion="true"] .ws-menu .opt, [data-reduced-motion="true"] .ws-menu .lv { transition: none !important; }
[data-reduced-motion="true"] .ws-pop, [data-reduced-motion="true"] .ws-menu .opt.sel, [data-reduced-motion="true"] .ws-menu .lv.sel { transform: none !important; }
`;

const PHASE_COLOR: Record<string, string> = { evaporate: '#ffd76a', cloud: '#e8f4ff', rain: '#7fb6e0', river: '#3d8fd1', salmon: '#ff8a8a' };
const MENU_CSS = `
.ws-menu { position:absolute; left:50%; transform:translateX(-50%); width:min(92%, 760px); pointer-events:auto; text-align:center; padding:18px; border-radius:20px; background:rgba(10,26,40,0.78); border:1px solid rgba(255,255,255,.18); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px) }
.ws-menu h2 { margin:0 0 4px; font-size:26px } .ws-menu .sub { opacity:.85; margin-bottom:12px }
.ws-menu .opts { display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:10px }
.ws-menu .opt { cursor:pointer; padding:12px 10px; border-radius:14px; background:rgba(255,255,255,.07); border:2px solid transparent; transition: transform .15s }
.ws-menu .opt.sel { border-color:#ffd23f; background:rgba(255,210,63,.14); transform: scale(1.04) }
.ws-menu .opt b { display:block; font-size:30px } .ws-menu .opt small { display:block; font-size:13px; opacity:.85; margin:2px 0 8px; min-height:2.4em }
.ws-menu .tl { display:flex; height:9px; border-radius:5px; overflow:hidden; gap:1px }
.ws-menu .tl i { display:block; height:100% }
.ws-menu .warm { margin-top:12px; display:inline-flex; align-items:center; gap:8px; cursor:pointer; padding:8px 16px; border-radius:12px; background:rgba(255,255,255,.07); border:2px solid transparent; font-size:15px }
.ws-menu .warm.on { border-color:#7fb6e0; background:rgba(127,182,224,.16) } .ws-menu .warm .box { width:18px; height:18px; border-radius:5px; border:2px solid rgba(255,255,255,.7); display:inline-grid; place-items:center; font-size:13px; line-height:1 }
.ws-menu .go { margin-top:14px; display:inline-block; cursor:pointer; padding:10px 26px; border-radius:14px; background:#2f7d3f; font-weight:800; font-size:18px }
.ws-menu .hint { margin-top:8px; font-size:13px; opacity:.75 }
.ws-menu { overflow-y:auto; box-sizing:border-box }
.ws-menu .lvls { display:grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap:8px; text-align:left }
.ws-menu .lv { cursor:pointer; padding:8px 10px; border-radius:12px; background:rgba(255,255,255,.07); border:2px solid transparent; transition: transform .15s; position:relative }
.ws-menu .lv.sel { border-color:#ffd23f; background:rgba(255,210,63,.14); transform: scale(1.03) }
.ws-menu .lv.locked { opacity:.42; cursor:default }
.ws-menu .lv .no { font-size:11px; letter-spacing:.08em; opacity:.75; text-transform:uppercase }
.ws-menu .lv b { display:block; font-size:16px; margin:1px 0 3px }
.ws-menu .lv .dr { font-size:13px; letter-spacing:1px } .ws-menu .lv .mn { float:right; font-size:12px; opacity:.75 }
.ws-menu .about { margin:12px 0 2px; font-size:15px } .ws-menu .about .g { color:#ffd23f } .ws-menu .about small { display:block; opacity:.8; font-size:13px; margin-top:3px }
.ws-menu .lens { display:flex; gap:8px; justify-content:center; margin-top:10px; flex-wrap:wrap }
.ws-menu .ln { cursor:pointer; padding:6px 12px; border-radius:10px; background:rgba(255,255,255,.07); border:2px solid transparent; font-size:14px }
.ws-menu .ln.sel { border-color:#ffd23f; background:rgba(255,210,63,.14) }
.ws-block .lvl { margin-top:3px; font-size:12px; line-height:1.2; opacity:.92; display:flex; flex-wrap:wrap; gap:1px 8px }
.ws-block .lvl .got { color:#7dff9a }
`;
/** The stats panel's label for a level's goal number. */
const GOAL_STAT: Record<string, string> = { 'first-spring': 'Earth carved', 'grist-mill': 'Flour', 'beaver-crew': 'Flour', breadbasket: 'Harvests', 'millbrook-flood': 'Surges held', 'dam-buster': 'Dam worn', homecoming: 'Salmon home', delta: 'Delta' };
/** The goal's number against its target: seconds as m:ss, a 0..1 goal (the dam) as %, counts with separators. */
function goalText(g: NonNullable<WatershedSnapshot['level']>['goal']): string {
  if (g.target === 1) return `${Math.round(Math.min(1, g.value) * 100)}%`;
  const f = (v: number) => (g.unit === ' s' ? fmt(v) : Math.round(v).toLocaleString('en-US'));
  return `${f(g.value)} / ${f(g.target)}`;
}
/** The campaign line under the block: level, drops so far and the two bonus goals (✓ once met). */
function levelLine(s: WatershedSnapshot): string {
  const L = s.level!, lev = s.jobs.levee;
  return `<div class="lvl"><span>L${L.n} ${'💧'.repeat(L.drops)}${'○'.repeat(3 - L.drops)}</span>${L.bonus.map((b) => `<span class="${b.got ? 'got' : ''}">${b.got ? '✓' : '○'} ${b.label}</span>`).join('')}${lev !== null ? `<span>Levee ${Math.round(lev * 100)}%</span>` : ''}</div>`;
}
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Hud {
  private root = document.createElement('div');
  private style = document.createElement('style');
  private block: HTMLDivElement; private stats: HTMLDivElement; private plan: HTMLDivElement; private meter: HTMLDivElement;
  private pop = document.createElement('div'); private popLeft = 0;
  private menuEl = document.createElement('div'); private menuKey = ''; private send?: (a: unknown) => void;
  private planKey = '';
  private cam = document.createElement('div'); private resetView?: () => void;
  private look = document.createElement('div'); private lookKey = ''; private onLook?: (id: LandmarkId) => void;
  private size: [number, number] = [800, 600]; private insetB = 0;
  private rpmLow = 60; private rpmHigh = 110;

  constructor(container: HTMLElement) {
    this.style.textContent = CSS + MENU_CSS;
    this.root.className = 'ws-ui';
    const mk = (cls: string) => { const d = document.createElement('div'); d.className = `ws-panel ${cls}`; this.root.appendChild(d); return d; };
    this.block = mk('ws-block'); this.stats = mk('ws-stats'); this.plan = mk('ws-plan'); this.meter = mk('ws-meter');
    this.pop.className = 'ws-pop'; this.pop.innerHTML = '<div class="t"></div><div class="s"></div>'; this.root.appendChild(this.pop);
    this.meter.innerHTML = '<div class="row"><span>HEAVY · CARVES</span><span class="sg"></span><span>LIGHT · CARRIES</span></div><div class="track"><div class="band"></div><div class="surge"></div><div class="dot"></div></div>';
    this.cam.className = 'ws-panel ws-cam'; this.cam.textContent = '⟲ Reset view'; this.root.appendChild(this.cam);
    this.cam.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.resetView?.(); });
    this.look.className = 'ws-panel ws-look'; this.root.appendChild(this.look);
    this.look.addEventListener('pointerdown', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('.lk'); if (!el) return;
      e.stopPropagation(); this.onLook?.(el.dataset.id as LandmarkId);
    });
    this.menuEl.className = 'ws-menu'; this.menuEl.style.display = 'none'; this.root.appendChild(this.menuEl);
    container.append(this.style, this.root);
  }

  setSend(send?: (a: unknown) => void) { this.send = send; }

  /** The pre-game ride-length menu (cards with a phase timeline each; taps choose, the button starts). */
  private updateMenu(s: WatershedSnapshot) {
    const m = s.menu, open = !!m;
    this.menuEl.style.display = open ? 'block' : 'none';
    for (const el of [this.block, this.stats, this.plan, this.meter, this.look]) el.style.visibility = open ? 'hidden' : 'visible';
    if (!m) return;
    const L = layout(this.size[0], this.size[1], this.insetB);
    this.menuEl.style.top = `${Math.max(12, L.UH * 0.16)}px`;
    this.menuEl.style.maxHeight = `${Math.max(160, L.UH - Math.max(12, L.UH * 0.16) - 12)}px`;
    const key = `${m.level}:${m.sel}:${m.skipWarmup}`;
    if (key !== this.menuKey) {
      this.menuKey = key;
      const cur = m.levels[m.level], free = cur.id === 'free';
      const tl = (blocks: Array<{ phase: string; minutes: number }>) => { const tot = blocks.reduce((a, b) => a + b.minutes, 0); return `<div class="tl">${blocks.map((b) => `<i style="flex:${b.minutes / tot};background:${PHASE_COLOR[b.phase]}"></i>`).join('')}</div>`; };
      const drops = (n: number) => '💧'.repeat(n) + '<span style="opacity:.45">○</span>'.repeat(3 - n);
      this.menuEl.innerHTML = `<h2>Choose your ride</h2><div class="sub">Campaign: ${m.drops} of ${m.maxDrops} 💧 · one goal per ride, ERG all the way.</div><div class="lvls">${m.levels.map((l, i) => `<div class="lv${i === m.level ? ' sel' : ''}${l.locked ? ' locked' : ''}" data-id="${l.id}"><span class="no">${l.id === 'free' ? 'Free Ride' : `Level ${l.n}`}${l.locked ? ' 🔒' : ''}</span><b>${l.name}</b><span class="dr">${l.id === 'free' ? '∞' : drops(l.drops)}</span><span class="mn">${l.minutes} min</span>${tl(l.blocks)}</div>`).join('')}</div>`
        + `<div class="about"><span class="g">◎ ${cur.goal}</span><small>${cur.blurb}</small>${cur.bonus.length ? `<small>Bonus drops: ${cur.bonus.join(' · ')}</small>` : ''}</div>`
        + (free ? `<div class="lens">${m.options.map((o, i) => `<div class="ln${i === m.sel ? ' sel' : ''}" data-min="${o.length}"><b>${o.minutes} min</b> · ${o.blurb}</div>`).join('')}</div>` : '')
        + `<div class="warm${m.skipWarmup ? ' on' : ''}"><span class="box">${m.skipWarmup ? '✓' : ''}</span>Already warm: skip evaporation &amp; cloud, start at the rain</div><br><div class="go">▶ Start</div><div class="hint"></div>`;
      this.menuEl.querySelectorAll<HTMLElement>('.lv:not(.locked)').forEach((el) => el.addEventListener('pointerdown', () => this.send?.({ type: 'level', id: el.dataset.id })));
      this.menuEl.querySelectorAll<HTMLElement>('.ln').forEach((el) => el.addEventListener('pointerdown', () => this.send?.({ type: 'length', minutes: Number(el.dataset.min) })));
      this.menuEl.querySelector('.warm')?.addEventListener('pointerdown', () => this.send?.({ type: 'warmup', skip: !m.skipWarmup }));
      this.menuEl.querySelector('.go')?.addEventListener('pointerdown', () => this.send?.({ type: 'start' }));
    }
    (this.menuEl.querySelector('.hint') as HTMLElement).textContent = `◀▶ level${m.levels[m.level].id === 'free' ? ' · ▲▼ length' : ''} · Y warm-up · A start · starts by itself in ${Math.ceil(m.left)} s`;
  }

  onResetView(cb: () => void) { this.resetView = cb; }
  /** Taps on a landmark button. */
  onLandmark(cb: (id: LandmarkId) => void) { this.onLook = cb; }
  /** The landmark buttons (rebuilt only when the list or the focused one changes). */
  setLandmarks(list: Landmark[], active: LandmarkId | null) {
    const key = list.map((l) => l.id).join(',') + '|' + active;
    if (key === this.lookKey) return;
    this.lookKey = key;
    this.look.innerHTML = list.map((l) => `<div class="lk${l.id === active ? ' on' : ''}" data-id="${l.id}"><span>${l.icon}</span>${l.label}</div>`).join('');
  }
  /** Show the reset-view chip while the player has moved the camera. */
  setResetView(on: boolean) { if (this.cam.classList.contains('on') !== on) this.cam.classList.toggle('on', on); }

  setRpmRange(lo: number, hi: number) { this.rpmLow = lo; this.rpmHigh = hi; }
  setSize(w: number, h: number) { this.size = [w, h]; this.place(); }
  setInsetBottom(b: number) { this.insetB = b; this.place(); }

  private place() {
    const L = layout(this.size[0], this.size[1], this.insetB);
    const put = (el: HTMLElement, b: Box) => Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, minHeight: '0' });
    put(this.block, L.block); this.block.style.maxHeight = `${L.block.h}px`;
    put(this.stats, L.stats); put(this.plan, L.plan); put(this.meter, L.meter); put(this.pop, L.popup); put(this.cam, L.camChip); put(this.look, L.look); this.look.style.height = `${L.look.h}px`;
  }

  /** A one-or-two-line instruction popup for `seconds`. */
  popup(title: string, sub: string, seconds = 4, tone: '' | 'salmon' | 'warn' = '') {
    (this.pop.querySelector('.t') as HTMLElement).textContent = title;
    (this.pop.querySelector('.s') as HTMLElement).textContent = sub;
    this.pop.className = `ws-pop on ${tone}`;
    this.popLeft = seconds;
  }
  tick(dt: number) {
    if (this.popLeft > 0) { this.popLeft -= dt; if (this.popLeft <= 0) this.pop.classList.remove('on'); }
  }

  update(s: WatershedSnapshot) {
    this.updateMenu(s);
    if (s.menu) return;
    const b = s.block, o = s.jobs?.objective && (s.phase === 'river') ? s.jobs.objective : null;
    this.block.innerHTML = `<div class="nm">${b.name}<b>${fmt(b.left)}</b></div>`
      + `<span class="st" style="background:${STYLE_COLOR[b.style]}">${STYLE_WORD[b.style]}${b.rpm ? ` ${b.rpm.min}${b.rpm.max ? `–${b.rpm.max}` : '+'} rpm` : ''}</span>`
      + ` <span style="font-size:13px;opacity:.8">ERG ${Math.round(b.ftp * 100)}% FTP</span>`
      + (o ? `<div class="obj ${o.state}"><b>${o.state === 'done' ? '✓ ' : o.state === 'failed' ? '✗ ' : '◎ '}${o.title}</b><div class="pbar"><i style="width:${Math.round(o.progress * 100)}%"></i></div></div>` : `<div class="hint">${b.hint}</div>`)
      + (s.level ? levelLine(s) : '');
    const f = s.salmon, sky = s.sky;
    this.stats.innerHTML = s.phase === 'evaporate'
      ? `<span>Vapor</span><b>${Math.round(sky.vapor)}</b><span>Sunlight</span><b>${sky.inSun ? '☀️ yes' : '—'}</b>`
      : s.phase === 'cloud'
      ? `<span>Cloud size</span><b>${Math.round(sky.size)}</b><span>Cloudlets</span><b>${sky.caught}</b>`
      : s.phase === 'rain'
      ? `<span>Rainfall</span><b>${Math.round(sky.rained)}</b><span>Cloud left</span><b>${Math.round(sky.size)}</b>`
      : f
      ? `<span class="fish">Salmon run ${f.run}</span><span>School</span><b>${f.alive} 🐟</b><span>Home</span><b>${f.home}</b><span>Lost</span><b>${f.lost}</b>`
      : s.level
      ? `<span>${GOAL_STAT[s.level.id] ?? 'Goal'}</span><b>${goalText(s.level.goal)}</b>`
        + `<span>Gorge depth</span><b>${(s.deepestCut * 4).toFixed(0)} m</b>`
      : `<span>Gorge depth</span><b>${(s.deepestCut * 4).toFixed(0)} m</b>`
        + `<span>Flour · Planks</span><b>${Math.round(s.jobs.mills[0].output)} · ${Math.round(s.jobs.mills[1].output)}</b>`
        + `<span>Harvests</span><b>${s.jobs.fields.reduce((a, f) => a + f.harvests, 0)}</b>`;

    const key = `${s.blocks.length}:${b.index}`;
    if (key !== this.planKey) {
      this.planKey = key;
      this.plan.innerHTML = `<div class="bar">${s.blocks.map((x, i) => `<i class="${i === b.index ? 'cur' : ''}" style="flex:${x.minutes};background:${STYLE_COLOR[x.style]}"></i>`).join('')}<u></u></div><div class="lbl"><span></span><span></span></div>`;
    }
    const u = this.plan.querySelector('u') as HTMLElement;
    u.style.left = `${Math.min(100, (100 * s.t) / s.rideS)}%`;
    const lbl = this.plan.querySelectorAll('.lbl span');
    lbl[0].textContent = fmt(s.t); lbl[1].textContent = `-${fmt(Math.max(0, s.rideS - s.t))}`;

    const pos = (rpm: number) => Math.max(0, Math.min(100, (100 * (rpm - this.rpmLow)) / (this.rpmHigh - this.rpmLow)));
    const band = this.meter.querySelector('.band') as HTMLElement, dot = this.meter.querySelector('.dot') as HTMLElement;
    if (b.rpm) {
      const a = pos(b.rpm.min), z = b.rpm.max !== undefined ? pos(b.rpm.max) : 100;
      Object.assign(band.style, { display: 'block', left: `${a}%`, width: `${Math.max(3, z - a)}%` });
    } else band.style.display = 'none';
    if (f?.needLeap) Object.assign(band.style, { display: 'block', left: `${pos(95)}%`, width: `${100 - pos(95)}%` });
    dot.style.left = `${s.cadNorm * 100}%`;
    // the cadence surge: spin past this mark (your recent cadence + surgeRpm) to set off the phase's boost
    const surge = this.meter.querySelector('.surge') as HTMLElement;
    surge.style.display = s.boost.base > 30 ? 'block' : 'none';
    surge.style.left = `${pos(s.boost.at)}%`;
    surge.classList.toggle('ready', s.boost.ready); surge.classList.toggle('on', s.boost.active);
    const sg = this.meter.querySelector('.sg') as HTMLElement;
    sg.textContent = s.boost.active ? 'SURGING' : `SURGE ${Math.round(s.boost.at)}`;
    sg.classList.toggle('ready', s.boost.ready && s.boost.base > 30); sg.classList.toggle('on', s.boost.active);
    dot.classList.toggle('ok', f?.needLeap ? s.cadence >= 95 : s.inBand);
  }

  unmount() { this.root.remove(); this.style.remove(); }
}
