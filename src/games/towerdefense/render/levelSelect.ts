// The ride select's tiles and map previews (HTML strings for the HUD layer; pure, so they test in Node). The pictures
// are the levels' real art (render/levelArt.ts), looked up through `art`; a close-up of the outpost covers new map generation.
import { BAKED_LEVELS } from '../sim/baked';
import type { TdLevel } from '../sim/level';
import type { GarageRow, GarageView, LevelTile } from '../sim/types';

export const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const STYLE_NAME: Record<string, string> = {
  lasso: 'Lasso', ring: 'Ring', zigzag: 'Zigzag', trident: 'Trident', switchback: 'Switchback', crossover: 'Crossover', fork: 'Fork', merge: 'Merge',
};
export const styleName = (s: string) => STYLE_NAME[s] ?? s;
const starText = (n: number) => `${'★'.repeat(n)}${'☆'.repeat(3 - n)}`;
const LOCK_ICO = '<svg class="td-ico td-ico-lock" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 7V5a3 3 0 1 1 6 0v2h1.2c.5 0 .8.3.8.8v5.4c0 .5-.3.8-.8.8H3.8c-.5 0-.8-.3-.8-.8V7.8c0-.5.3-.8.8-.8H5zm1.6 0h2.8V5a1.4 1.4 0 1 0-2.8 0v2z"/></svg>';
const REFRESH_ICO = '<svg class="td-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.3-3.4"/><path d="M13 3.2v2.9h-2.9"/></svg>';
const CHEV_L = '<svg class="td-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>';
const CHEV_R = '<svg class="td-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';

/** The same 3D still is used at every display size. */
export type ArtLookup = (level: TdLevel) => string | null;

const cover = () => `<img class="td-map" src="${import.meta.env.BASE_URL}td/previews/outpost-cover.webp" alt="" draggable="false">`;

/** Show the outpost while a new seed's exact map is being rendered. */
export function levelImage(level: TdLevel, art?: ArtLookup): string {
  const url = art?.(level);
  if (url) return `<img class="td-map" src="${esc(url)}" alt="" draggable="false">`;
  return cover();
}
const tilePreview = (t: LevelTile, art?: ArtLookup) => {
  const l = BAKED_LEVELS[t.key];
  return l ? levelImage(l, art) : '';
};
const facts = (t: LevelTile) => `${t.minutes} min · ${t.waves} waves · ${t.bosses} boss${t.bosses === 1 ? '' : 'es'} · ${t.pads} pads · ${styleName(t.roadStyle)} road`;

/**
 * The ride select: Campaign, Quick Ride and Endless as cards; intensity and stars as rows. `maps` are the next Quick
 * Ride and Endless maps once the background workers have built them (placeholders until then); `art` finds pictures.
 */
export function modesHtml(gv: GarageView, maps: { quick?: TdLevel | null; endless?: TdLevel | null } = {}, art?: ArtLookup): string {
  // The Quick Ride card carries its own ◀ ▶ (length) over the picture, swipes the same way, and rerolls its map.
  // (The Campaign card opens the level grid, which picks levels, so it has none.)
  const steps = (r: GarageRow, i: number) => r.kind !== 'quick' ? ''
    : `<button class="td-step prev" data-command="garageStep" data-index="${i}" data-step="-1" aria-label="Shorter ride">${CHEV_L}</button>`
      + `<button class="td-step next" data-command="garageStep" data-index="${i}" data-step="1" aria-label="Longer ride">${CHEV_R}</button>`
      + `<button class="td-reroll" data-command="quickReroll" aria-label="New map">${REFRESH_ICO}<span>New map</span></button>`;
  const card = (r: GarageRow, i: number, art: string) => {
    const stepper = steps(r, i);
    return `<div class="btn td-card ${i === gv.sel ? 'selected' : ''}" role="button" tabindex="0" data-command="garageRow" data-index="${i}"${stepper ? ` data-swipe="garageStep"` : ''}>`
      + `<div class="td-card-pic">${art}${stepper}</div><span>${esc(r.name)}<small>${esc(r.desc)}</small></span></div>`;
  };
  const next = gv.levels[gv.campaignSel];
  const cards = gv.rows.map((r, i) => r.kind === 'campaign' ? card(r, i, next ? tilePreview(next, art) : '')
    : r.kind === 'quick' ? card(r, i, maps.quick ? levelImage(maps.quick, art) : cover())
    : r.kind === 'start' ? card(r, i, maps.endless ? levelImage(maps.endless, art) : cover()) : '').join('');
  const rows = gv.rows.map((r, i) => r.kind === 'campaign' || r.kind === 'quick' || r.kind === 'start' ? ''
    : `<button class="btn ${i === gv.sel ? 'selected' : ''}" data-command="garageRow" data-index="${i}"><span>${esc(r.name)}<small>${esc(r.desc)}</small></span></button>`).join('');
  return `<div class="td-cards">${cards}</div>${rows}`;
}

/**
 * The campaign page: one row of five tiles per ground, and a large preview of the selected level. The landscape stills fill a row of five in either orientation.
 */
export function levelSelectHtml(gv: GarageView, art?: ArtLookup): string {
  const sel = gv.levels[gv.levelSel];
  const grounds: LevelTile[][] = [];
  for (const t of gv.levels) (grounds[Math.floor(t.index / 5)] ??= []).push(t);
  const grid = grounds.map((row) => `<div class="td-ground"><span>${esc(row[0].name.split(' ')[0])}</span>${row.map((t) =>
    `<button class="td-tile ${t.index === gv.levelSel ? 'selected' : ''} ${t.locked ? 'locked' : ''} ${t.index === gv.open ? 'next' : ''}" data-command="levelTile" data-index="${t.index}" aria-label="${esc(t.name)}${t.locked ? ' (locked)' : ''}">${tilePreview(t, art)}<b>${esc(t.name.split(' ').slice(1).join(' '))}</b><i>${t.locked ? LOCK_ICO : t.stars ? starText(t.stars) : 'new'}</i></button>`).join('')}</div>`).join('');
  const status = sel.locked ? `Locked · clear ${gv.levels[sel.index - 1]?.name ?? 'the level before'} first` : sel.stars ? `Best ${starText(sel.stars)} · ride again for more stars` : 'Not cleared yet';
  // the tiles pick levels by tap; a swipe on the big picture steps the level, like the controller's ◀ ▶
  const preview = `<div class="td-preview"><div class="td-preview-pic" data-swipe="levelTile" data-index="${sel.index}" data-max="${gv.levels.length - 1}">${tilePreview(sel, art)}</div><div class="td-preview-text"><h3>${esc(sel.name)}</h3><p>${esc(facts(sel))}</p><p>${esc(status)}</p>`
    + `<div class="td-preview-actions"><button class="btn primary" data-command="levelStart" ${sel.locked ? 'disabled' : ''}>A · Ride</button><button class="btn" data-command="levelBack">B · Back</button></div></div></div>`;
  return `<div class="td-levels">${preview}<div class="td-grid">${grid}</div></div>`;
}
