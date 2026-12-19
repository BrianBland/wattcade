import type { SfSnapshot } from '../sim/types';
import { TIER_NAMES } from '../sim/progression';
import { craftName } from '../sim/save';
import { WEAPON_LABEL } from '../sim/weapons';
import { CRAFTS } from '../sim/progression';
import type { CraftId } from '../sim/types';
import type { layout } from './layout';

/**
 * Floating arcade HUD in the shared wattcade look (main.css tokens, .card/.btn/.tag, neon italic numerals).
 * Watts, zone and controller hints belong to the shell HUD; this only shows what the game adds.
 */
const CSS = `
.sq-hud { position:absolute; inset:0; pointer-events:none; color:var(--fg,#e9e6ff); text-shadow:0 1px 2px #000, 0 0 6px #000c; }
/* Soft dark fades behind the top corners keep text legible without boxes. */
.sq-hud::before { content:''; position:absolute; inset:0; pointer-events:none; background:radial-gradient(ellipse 340px 150px at 0% 0%,#07060f99,transparent 70%),radial-gradient(ellipse 380px 150px at 100% 0%,#07060f99,transparent 70%); }
.sq-box { position:absolute; box-sizing:border-box; }
.sq-top { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; }
.sq-title { min-width:0; flex:1; }
.sq-title span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.sq-chip { display:inline-flex; align-items:baseline; gap:8px; }
.sq-chip b { color:var(--acc,var(--neon,#00f0ff)); font:900 13px system-ui; letter-spacing:1.5px; text-transform:uppercase; }
.sq-chip span { font:700 12px system-ui; color:#d8d4f5; }
.sq-title b { display:block; font-size:clamp(15px,2vw,20px); font-weight:900; font-style:italic; letter-spacing:3px; text-transform:uppercase; color:var(--acc,var(--neon,#00f0ff)); text-shadow:0 0 14px color-mix(in srgb,var(--acc,var(--neon,#00f0ff)) 55%,transparent), 0 2px 0 #000; }
.sq-title span { font:800 12px system-ui; letter-spacing:2px; text-transform:uppercase; color:var(--dim,#a29dcc); }
.sq-stats { flex:none; display:flex; gap:clamp(12px,2.4vw,26px); justify-content:flex-end; text-align:right; }
.sq-stat b { display:block; font:900 clamp(18px,2.6vw,26px) system-ui; color:#fff; letter-spacing:0.5px; font-variant-numeric:tabular-nums; line-height:1.05; }
.sq-stat b em { font-style:normal; color:var(--acc,#00f0ff); }
.sq-stat span { font:800 10px system-ui; letter-spacing:1.5px; text-transform:uppercase; color:#cfcaf3; }
.sq-locks i { display:inline-block; width:9px; height:9px; margin-left:4px; border-radius:50%; border:2px solid #fff36b; vertical-align:middle; }
.sq-locks i.on { background:#fff36b; box-shadow:0 0 8px #fff36b; }
.sq-status { text-align:center; font:800 13px system-ui; letter-spacing:2px; text-transform:uppercase; }
.sq-status > span { display:inline-block; padding:2px 14px; background:linear-gradient(90deg,transparent,#07060f99 20%,#07060f99 80%,transparent); }
.sq-status .sq-elite { display:block; width:fit-content; margin:4px auto 0; padding:2px 14px; background:linear-gradient(90deg,transparent,#07060fb3 20%,#07060fb3 80%,transparent); }
.sq-status .sq-subwarn { display:block; width:fit-content; margin:4px auto 0; padding:2px 14px; color:var(--warn,#ffb020); background:linear-gradient(90deg,transparent,#07060fb3 20%,#07060fb3 80%,transparent); }
.sq-elite { margin-top:4px; color:#ffd34d; font:900 italic 13px system-ui; letter-spacing:3px; text-shadow:0 0 calc(4px + var(--b,0) * 10px) #ffd34d, 0 1px 2px #000; }
.sq-status.warn { color:var(--warn,#ffb020); }
.sq-bar { height:10px; margin:6px auto 0; max-width:360px; border:2px solid var(--pink,#ff2bd6); border-radius:3px; background:#0009; transform:skewX(-20deg); overflow:hidden; }
.sq-bar i { display:block; height:100%; background:linear-gradient(90deg,var(--pink,#ff2bd6),#fff); transition:width .2s; }
.sq-callout { text-align:center; opacity:0; transform:scale(.9); transition:opacity .3s, transform .3s; }
.sq-callout.on { opacity:1; transform:none; }
.sq-callout > div { display:inline-block; padding:14px 26px; border-radius:22px; background:radial-gradient(ellipse at center,#07060fb0 0%,#07060f70 60%,transparent 100%); }
.sq-callout b { display:block; font-size:clamp(34px,6vw,58px); font-weight:900; font-style:italic; letter-spacing:6px; text-transform:uppercase; color:#fff; line-height:1; text-shadow:0 0 22px var(--acc,#ff2bd6), 0 0 4px var(--acc,#ff2bd6), 0 3px 0 #000; }
.sq-callout span { display:block; margin-top:6px; font:900 clamp(13px,1.8vw,18px) system-ui; letter-spacing:4px; text-transform:uppercase; color:var(--acc,#ff2bd6); }
.sq-foot { display:flex; align-items:flex-end; justify-content:space-between; gap:10px; }
.sq-shield { min-width:120px; font:800 11px system-ui; letter-spacing:2px; text-transform:uppercase; color:var(--dim,#a29dcc); }
.sq-shield .sq-bar { margin:4px 0 0; width:clamp(110px,18vw,180px); border-color:var(--neon,#00f0ff); }
.sq-shield .sq-bar i { background:linear-gradient(90deg,var(--neon,#00f0ff),#fff); }
.sq-shield.low .sq-bar i { background:linear-gradient(90deg,var(--bad,#ff4d6d),var(--warn,#ffb020)); }
.sq-song { flex:1; min-width:0; text-align:center; font:700 12px system-ui; opacity:.95; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sq-song > span { display:inline-block; max-width:100%; padding:3px 16px; border-radius:14px; background:radial-gradient(ellipse at center,#07060fb0 0%,#07060f70 68%,transparent 100%); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sq-song small { display:block; font-weight:800; letter-spacing:2px; text-transform:uppercase; color:#cfcaf3; }
.sq-actions { display:flex; gap:8px; align-items:center; pointer-events:auto; }
.sq-actions .btn { pointer-events:auto; }
.sq-actions .btn.ready { border-color:var(--neon,#00f0ff); box-shadow:0 0 18px #00f0ff88; }
.sq-menu { position:absolute; display:none; align-items:flex-start; justify-content:center; padding:12px; box-sizing:border-box; background:#07060fb3; pointer-events:auto; overflow:hidden; }
.sq-menu .panel { width:min(620px,100%); max-height:100%; display:flex; flex-direction:column; text-align:center; padding:12px 16px; box-sizing:border-box; overflow:hidden; }
/* Hangar showcase: the turning craft takes the free side (right in landscape, bottom in portrait). */
.sq-menu.wide { justify-content:flex-start; align-items:center; padding-left:max(12px, 2.5%); background:linear-gradient(90deg,#07060fd9 0%,#07060f99 50%,transparent 68%); } .sq-menu.wide .panel { width:min(540px, 52%); }
.sq-menu.tall { align-items:flex-start; padding-top:12px; background:linear-gradient(180deg,#07060fd9 0%,#07060f99 50%,transparent 68%); } .sq-menu.tall .panel { width:min(640px,100%); max-height:58%; }
.sq-grow { margin:0 0 8px; font:800 11px system-ui; letter-spacing:2px; text-transform:uppercase; color:var(--neon,#00f0ff); }
.sq-menu h2 { margin:0; font-size:clamp(20px,2.2vw,24px); font-style:italic; letter-spacing:4px; text-transform:uppercase; color:var(--neon,#00f0ff); text-shadow:0 0 14px #00f0ff99, 0 2px 0 #000; }
.sq-menu .sub { margin:4px 0 8px; font-size:13px; line-height:1.3; color:var(--dim,#a29dcc); }
.sq-crafts { display:grid; gap:8px; grid-template-columns:repeat(2,minmax(0,1fr)); margin-bottom:10px; text-align:left; overflow-y:auto; min-height:0; padding:3px; }
.sq-crafts .card { font:inherit; color:inherit; padding:10px 12px; }
.sq-crafts .card h3 { font-size:clamp(15px,1.6vw,18px); margin:0 0 4px; line-height:1.15; }
.sq-crafts .card .tag { font-size:10px; padding:1px 7px; margin:0 4px 3px 0; }
.sq-crafts .card:disabled { opacity:.45; cursor:default; }
.sq-crafts .card p { margin:4px 0 6px; color:var(--dim,#a29dcc); font-size:12px; line-height:1.3; }
.sq-crafts .card small { font-weight:800; letter-spacing:1px; text-transform:uppercase; font-size:11px; }
.sq-lvl { display:flex; align-items:center; gap:8px; margin:4px 0 2px; font:800 11px system-ui; letter-spacing:1px; text-transform:uppercase; }
.sq-lvl .bar { flex:1; height:7px; }
.sq-next { font-size:11px; color:var(--dim,#a29dcc); margin-bottom:2px; }
.sq-launch { flex:none; display:flex; flex-direction:column; align-items:center; gap:5px; padding-top:2px; }
.sq-launch .btn.primary { min-height:44px; padding:10px 24px; font-size:16px; }
.sq-locks { position:relative; }
.sq-pop { position:absolute; right:0; top:100%; margin-top:6px; white-space:nowrap; font:900 italic 13px system-ui; letter-spacing:2px; text-transform:uppercase; color:#fff36b; text-shadow:0 0 10px #fff36b; opacity:0; transition:opacity .2s; }
.sq-pop.on { opacity:1; }
.sq-tester { display:inline-block; margin-bottom:8px; }
.sq-amp { display:inline-block; width:64px; height:6px; margin-left:4px; border-radius:3px; background:#ffffff22; overflow:hidden; vertical-align:middle; }
.sq-amp i { display:block; height:100%; background:linear-gradient(90deg,var(--neon,#00f0ff),var(--pink,#ff2bd6)); }
.sq-score { text-align:center; opacity:0; transform:translateY(10px) scale(.96); transition:opacity .35s, transform .35s; }
.sq-score.on { opacity:1; transform:none; }
.sq-score > div { display:inline-grid; grid-template-columns:auto auto; gap:2px 18px; align-items:center; padding:16px 26px; border-radius:20px; background:radial-gradient(ellipse at center,#07060fd0 0%,#07060fa0 65%,#07060f40 100%); }
.sq-score .g { grid-row:span 6; font:900 italic clamp(64px,10vw,104px)/1 system-ui; color:var(--gc); text-shadow:0 0 26px var(--gc), 0 3px 0 #000; padding-right:6px; }
.sq-score h4 { margin:0 0 4px; font:900 13px system-ui; letter-spacing:3px; text-transform:uppercase; color:var(--dim,#a29dcc); text-align:left; max-width:260px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.sq-score .r { display:flex; justify-content:space-between; gap:18px; font:800 13px system-ui; letter-spacing:1px; text-transform:uppercase; color:#cfcaf3; min-width:200px; }
.sq-score .r b { color:#fff; font-variant-numeric:tabular-nums; }
.sq-menu .hint { margin:0; font-size:12px; color:var(--dim,#a29dcc); }
@media (max-width: 520px) { .sq-crafts { grid-template-columns:1fr; } }
.sq-hud.hangar > .sq-box { visibility:hidden; }
.sq-hud[data-reduced-motion="true"] .sq-callout, .sq-hud[data-reduced-motion="true"] .sq-score, .sq-hud[data-reduced-motion="true"] .sq-pop, .sq-hud[data-reduced-motion="true"] .sq-bar i, .sq-hud[data-reduced-motion="true"] .card, .sq-hud[data-reduced-motion="true"] .btn { transition:none !important; }
@media (prefers-reduced-motion: reduce) { .sq-callout, .sq-score, .sq-pop, .sq-bar i { transition:none !important; } }
@media (max-width: 560px) { .sq-title b { font-size:13px; letter-spacing:2px; } .sq-title span { font-size:10px; letter-spacing:1px; display:block; } .sq-stats { gap:10px; } .sq-stat b { font-size:18px; } .sq-stat span { font-size:9px; letter-spacing:1px; } .sq-locks div, .sq-long { display:none; } .sq-shield { min-width:0; } .sq-shield .sq-bar { width:90px; } }
@media (min-width: 561px) { .sq-short { display:none; } }
`;

const STATUS_BASE: Record<SfSnapshot['effort']['status'], string> = {
  on: '', settling: 'Find your rhythm', under: 'Keep the pedals turning', over: 'Ease off · back to Zone 2', recover: 'Escort cover · easy spin',
};
const STATUS_PEDALLING = { ...STATUS_BASE, under: 'A little more power' };

export interface StatusView {
  text: string;
  warn: boolean;
  bossSubWarn: string;
}

/**
 * Pure status banner priority: critical effort corrections (`under` / `over`) always override routine
 * drive countdowns or spin-up prompts so an idle or over-target rider never receives conflicting advice.
 */
export function statusPresentation(
  s: Pick<SfSnapshot, 'boss' | 'bossIn' | 'upcoming' | 'drive' | 'effort' | 'quality'>,
  pedalling = false,
): StatusView {
  const effortOff = s.effort.status === 'under' || s.effort.status === 'over';
  // Under while the cranks turn (and the trainer is not holding watts) is a power ask, not a stopped rider.
  const STATUS = pedalling && !s.effort.erg ? STATUS_PEDALLING : STATUS_BASE;
  if (s.boss) {
    return {
      text: `${s.boss.name} · ${s.boss.stage} · ${Math.ceil(s.boss.left)}s`,
      warn: effortOff || s.quality < 0.6 || s.drive.exposed,
      bossSubWarn: effortOff ? STATUS[s.effort.status] : '',
    };
  }
  if (effortOff) return { text: STATUS[s.effort.status], warn: true, bossSubWarn: '' };
  if (s.bossIn !== null) return { text: `Flagship inbound · ${Math.ceil(s.bossIn)}s`, warn: s.quality < 0.6, bossSubWarn: '' };
  if (s.upcoming) {
    const cue = s.upcoming.watts ? ` · ${s.upcoming.watts} W` : s.upcoming.rpm ? ` · spin ${s.upcoming.rpm} RPM` : '';
    return { text: `${s.upcoming.label} in ${Math.ceil(s.upcoming.left)}s${cue}`, warn: s.quality < 0.6 || s.drive.exposed, bossSubWarn: '' };
  }
  if (s.drive.level !== 'cruise' && !s.drive.met) {
    const base = s.drive.rpm ? `Spin up · ${s.drive.rpm} RPM` : 'Hold the push';
    return { text: base + (s.drive.exposed ? ' · shots getting through' : ''), warn: s.drive.exposed || s.quality < 0.6, bossSubWarn: '' };
  }
  return { text: STATUS[s.effort.status], warn: s.quality < 0.6, bossSubWarn: '' };
}

export class SquadronHud {
  readonly root = document.createElement('div');
  private top = this.box('sq-top'); private title = this.part(this.top, 'sq-title'); private stats = this.part(this.top, 'sq-stats'); private status = this.box('sq-status');
  private callout = this.box('sq-callout'); private score = this.box('sq-score'); private foot = this.box('sq-foot'); readonly menu = document.createElement('div');
  private shield!: HTMLElement; private song!: HTMLElement; private nova!: HTMLButtonElement;
  private menuKey = ''; private callUntil = 0; private lastClearAt = -1; private lastBanner = '';

  constructor(sharedControls = false, reducedMotion = false) {
    this.root.className = 'sq-hud';
    if (reducedMotion) this.root.dataset.reducedMotion = 'true';
    const style = document.createElement('style'); style.textContent = CSS; this.root.appendChild(style);
    this.foot.innerHTML = `<div class="sq-shield"><span>Shield</span><div class="sq-bar"><i></i></div></div><div class="sq-song"></div>`
      + `<div class="sq-actions"><button class="btn small" data-action="flank" data-direction="-1" aria-label="Flank left">‹</button>`
      + `<button class="btn small" data-action="flank" data-direction="1" aria-label="Flank right">›</button><button class="btn small" data-action="nova"></button></div>`;
    this.shield = this.foot.querySelector('.sq-shield')!; this.song = this.foot.querySelector('.sq-song')!;
    this.nova = this.foot.querySelector('[data-action="nova"]')!;
    // Shell touch buttons / compact controller statuses own these actions.
    if (sharedControls) this.foot.querySelector<HTMLElement>('.sq-actions')!.style.display = 'none';
    this.menu.className = 'sq-menu'; this.root.appendChild(this.menu);
  }
  private box(cls: string) { return this.part(this.root, `sq-box ${cls}`); }
  private part(parent: HTMLElement, cls: string) { const el = document.createElement('div'); el.className = cls; parent.appendChild(el); return el; }

  setReducedMotion(on: boolean) {
    if (on) this.root.dataset.reducedMotion = 'true';
    else delete this.root.dataset.reducedMotion;
  }
  place(l: ReturnType<typeof layout>) {
    const { safe } = l, pad = 16, place = (el: HTMLElement, x: number, y: number, w: number, h?: number) =>
      Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(0, w)}px`, ...(h !== undefined ? { height: `${Math.max(0, h)}px` } : {}) });
    place(this.top, safe.x + pad, safe.y + 12, safe.w - pad * 2);
    place(this.status, safe.x + pad, safe.y + l.header - 4, safe.w - pad * 2);
    place(this.callout, safe.x + pad, safe.y + safe.h * 0.34, safe.w - pad * 2);
    place(this.score, safe.x + pad, safe.y + safe.h * 0.26, safe.w - pad * 2);
    place(this.foot, safe.x + pad, safe.y + safe.h - l.footer + 8, safe.w - pad * 2, l.footer - 16);
    place(this.menu, safe.x, safe.y, safe.w, safe.h);
    const wide = safe.w > safe.h * 1.1; this.menu.classList.toggle('wide', wide); this.menu.classList.toggle('tall', !wide);
  }

  /** `pedalling`: the cranks are turning (from the live bike), so an `under` status asks for power, not pedalling. */
  update(s: SfSnapshot, pedalling = false) {
    // No title during play: just the arsenal tier (and a tester tag), small, on a legible chip.
    this.title.innerHTML = `<span class="sq-chip"><b>Arsenal ${s.gunLevel}</b><span>${TIER_NAMES[s.gunLevel]}${s.tester ? ' · Tester' : ''}</span></span>`
      + `<div class="sq-chip" style="display:flex;margin-top:4px"><span>Amp</span><span class="sq-amp"><i style="width:${Math.round((0.15 + s.amp * 0.85) * (0.9 + s.beat * 0.1) * 100)}%"></i></span></div>`
      // Drive chip: only when the music pushes past cruising.
      + (s.drive.level !== 'cruise' ? `<div class="sq-chip" style="display:flex;margin-top:4px;--acc:${s.drive.level === 'burn' ? '#ff8a3c' : '#fff36b'}"><b>${s.drive.level === 'burn' ? 'Burn' : 'Push'}</b><span>${s.drive.met ? 'full speed' : s.drive.rpm ? `spin ${s.drive.rpm}` : 'hold it'}</span></div>` : '');
    this.renderScore(s);
    const pips = Array.from({ length: s.lockCapacity }, (_, i) => `<i class="${i < s.locks.length ? 'on' : ''}"></i>`).join('');
    this.stats.innerHTML = `<div class="sq-stat"><b>${s.score.toLocaleString()}</b><span>Score</span></div>`
      + `<div class="sq-stat" style="--acc:#b6ff3b"><b><em>${Math.round(s.clear.rate * 100)}%</em></b><span>Cleared</span></div>`
      + `<div class="sq-stat sq-locks" style="--acc:#fff36b">${s.weapon === 'missiles' ? `<b><em>${s.locks.length}</em>/${s.lockCapacity}</b><span>Locks</span><div>${pips}</div>`
        : `<b><em>${WEAPON_LABEL[s.weapon]}</em></b><span>On the beat</span>`}`
      + `<em class="sq-pop${s.fullLock > 0 ? ' on' : ''}">Full lock</em><em class="sq-pop${s.clear.streak > 1 && s.clear.last?.perfect && s.t - s.clear.last.at < 3 ? ' on' : ''}">Perfect ×${s.clear.streak}</em></div>`;
    const st = statusPresentation(s, pedalling);
    this.status.classList.toggle('warn', st.warn);
    this.status.innerHTML = s.boss
      ? `<span>${st.text}</span><div class="sq-bar"><i style="width:${Math.max(0, s.boss.hp / s.boss.maxHp * 100)}%"></i></div>${st.bossSubWarn ? `<div class="sq-subwarn">${st.bossSubWarn}</div>` : ''}`
      : st.text ? `<span>${st.text}</span>` : '';
    if (s.eliteHint) this.status.insertAdjacentHTML('beforeend', `<div class="sq-elite" style="--b:${s.beat.toFixed(2)}">${s.eliteHint < 0 ? '◀ Elite wing' : 'Elite wing ▶'}</div>`);
    // Callouts: perfect formations take priority over banners.
    const last = s.clear.last;
    if (last && last.at !== this.lastClearAt) {
      this.lastClearAt = last.at;
      if (last.perfect && bigPerfect(s.clear.streak)) this.call('Perfect', s.clear.streak > 1 ? `Streak ×${s.clear.streak}` : 'Formation cleared', '#fff36b', s.t, 1.6);
    }
    if (s.banner && s.banner !== this.lastBanner && s.t >= this.callUntil) {
      const [head, ...rest] = s.banner.split(' · ');
      this.call(head, rest.join(' · '), '#ff2bd6', s.t, 2.4);
    }
    this.lastBanner = s.banner;
    this.callout.classList.toggle('on', s.t < this.callUntil);
    this.shield.classList.toggle('low', s.shield < 35);
    this.shield.querySelector<HTMLElement>('i')!.style.width = `${Math.max(0, s.shield)}%`;
    this.song.innerHTML = `<span><small>${s.section === 'drop' ? 'Full spectrum' : s.sectorName}</small>${escapeHtml(s.song)}</span>`;
    const ready = s.charge >= 100 && s.coverLeft <= 0 && s.rejoinLeft <= 0;
    const nova = s.coverLeft > 0 ? `Cover ${Math.ceil(s.coverLeft)}s` : ready ? 'Nova · take a breather' : `Nova ${Math.floor(s.charge)}%`;
    if (this.nova.getAttribute('aria-label') !== nova) {
      this.nova.setAttribute('aria-label', nova);
      this.nova.innerHTML = ready ? '<span class="sq-long">Nova · take a breather</span><span class="sq-short">Nova</span>' : nova;
    }
    this.nova.disabled = !ready; this.nova.classList.toggle('ready', ready);
    this.renderMenu(s);
  }
  private scoreAt = -1;
  /** End-of-segment scorecard: big letter grade with the numbers behind it, during the breather. */
  private renderScore(s: SfSnapshot) {
    const c = s.scorecard, on = !!c && s.t - c.at < 7.5;
    this.score.classList.toggle('on', on);
    if (!c || c.at === this.scoreAt) return;
    this.scoreAt = c.at;
    const color = { S: '#ffd34d', A: '#b6ff3b', B: '#00f0ff', C: '#ffb020', D: '#9aa0b4' }[c.grade];
    const row = (k: string, v: string) => `<div class="r"><span>${k}</span><b>${v}</b></div>`;
    this.score.innerHTML = `<div style="--gc:${color}"><span class="g">${c.grade}</span><h4>${escapeHtml(c.title)}</h4>`
      + row('Cleared', `${c.clearPct}%`) + row('On target', `${c.onTargetPct}%`) + row('Perfect wings', String(c.perfects)) + row('Elites', c.elites) + row('Flagship', c.boss) + `</div>`;
  }
  private call(head: string, sub: string, color: string, t: number, dur: number) {
    this.callout.style.setProperty('--acc', color);
    this.callout.innerHTML = `<div><b>${escapeHtml(head)}</b>${sub ? `<span>${escapeHtml(sub)}</span>` : ''}</div>`;
    this.callUntil = t + dur;
  }
  private renderMenu(s: SfSnapshot) {
    this.root.classList.toggle('hangar', s.phase === 'hangar');
    this.menu.style.display = s.phase === 'hangar' ? 'flex' : 'none';
    const countdown = `Pedalling launches in ${Math.ceil(s.menuLeft)}s · A to launch`;
    const key = `${s.phase}:${s.craft}:${s.ergAvailable}:${s.tester}:${CRAFTS.map(c => `${s.crafts[c].level}${s.crafts[c].unlocked}`).join()}`;
    if (key === this.menuKey) { const c = this.menu.querySelector('.hint'); if (c) c.textContent = countdown; return; }
    this.menuKey = key;
    const TAGS: Record<CraftId, string> = { cruiser: '<span class="tag zone2">Zone 2</span><span class="tag">Gears</span>',
      gunship: '<span class="tag zone2">Zone 2</span><span class="tag">Gears</span><span class="tag" style="color:var(--neon,#00f0ff)">Spin</span>', escort: '<span class="tag zone2">Zone 2</span><span class="tag erg">ERG</span>',
      striker: `<span class="tag zone2">Zone 2–3</span><span class="tag">${s.ergAvailable ? 'ERG' : 'Gears'}</span><span class="tag" style="color:var(--warn,#ffb020)">Harder</span>` };
    const BLURB: Record<CraftId, string> = { cruiser: 'Ride steady with virtual gears. Missiles lock and launch on every beat, with a gold salvo on each bar.',
      gunship: 'Light gears, fast legs: pushes and burns ask for a much quicker spin. Flak shells burst over whole wings on the beat.',
      escort: 'The trainer holds the watts. Arc lightning jumps through a wing on every beat; wingmen shoot down bullets; a plasma beam sweeps your lane each phrase.',
      striker: 'Rides harder when the music swells: burns near 88% FTP and a faster spin. Twin rails fire on every eighth note; flank moves in a push or burn strike everything you pass under.' };
    const card = (c: CraftId) => {
      const locked = !s.crafts[c].unlocked || c === 'escort' && !s.ergAvailable;
      const info = s.crafts[c];
      const note = c === 'escort' && !s.ergAvailable ? 'Requires an ERG trainer' : !info.unlocked ? (c === 'escort' ? 'Unlocks at Cruiser level 3' : c === 'gunship' ? 'Unlocks at Cruiser level 2' : 'Unlocks at Cruiser level 5 or Escort level 3') : c === s.craft ? 'Selected' : 'Choose';
      const level = locked ? '' : `<div class="sq-lvl">Lv ${info.level}<div class="bar"><i style="width:${Math.round(info.progress * 100)}%"></i></div></div>`
        + `<div class="sq-next">${info.next ? `Lv ${info.level + 1}: ${escapeHtml(info.next)}${info.minutesToNext ? ` · ${info.minutesToNext} min` : ''}` : 'Max level'}</div>`;
      return `<button class="card${c === s.craft ? ' focused' : ''}" data-action="craft" data-craft="${c}" ${locked ? 'disabled' : ''}>`
        + `<h3>${craftName(c)}</h3>${TAGS[c]}<p>${BLURB[c]}</p>${level}<small>${note}</small></button>`;
    };
    this.menu.innerHTML = `<div class="panel">${s.tester ? '<span class="tag sq-tester" style="color:var(--warn,#ffb020)">Tester · everything unlocked</span>' : ''}<h2>Sprocket Squadron</h2><div class="sub">Hold the groove and your craft fires on the beat. It flies itself: pick a flank, and it hits what's there.</div>`
      + `<div class="sq-grow">Arsenal grows to tier ${s.crafts[s.craft].arsenalCap} each ride</div><div class="sq-crafts">${CRAFTS.map(card).join('')}</div>`
      + `<div class="sq-launch"><button class="btn primary" data-action="launch">Launch squadron</button><p class="hint">${countdown}</p></div></div>`;
  }
}
/** Full-screen PERFECT only for the first in a run of perfects and at streak milestones; the rest pop by the lock pips. */
export const bigPerfect = (streak: number) => streak <= 1 || streak === 3 || streak % 5 === 0;
const escapeHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
