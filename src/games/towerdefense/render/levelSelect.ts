// The ride select's tiles and map previews (HTML strings for the HUD layer; pure, so they test in Node). The pictures
// are the levels' real art (render/levelArt.ts), looked up through `art`; a close-up of the outpost covers new map generation.
import { BAKED_LEVELS } from '../sim/baked';
import type { TdLevel } from '../sim/level';
import type { GarageRow, GarageView, LevelTile } from '../sim/types';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const STYLE_NAME: Record<string, string> = {
  lasso: 'Lasso', ring: 'Ring', zigzag: 'Zigzag', trident: 'Trident', switchback: 'Switchback', crossover: 'Crossover', fork: 'Fork', merge: 'Merge',
};
export const styleName = (s: string) => STYLE_NAME[s] ?? s;
const starText = (n: number) => `${'★'.repeat(n)}${'☆'.repeat(3 - n)}`;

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
    : `<button class="td-step prev" data-command="garageStep" data-index="${i}" data-step="-1" aria-label="Shorter ride">‹</button>`
      + `<button class="td-step next" data-command="garageStep" data-index="${i}" data-step="1" aria-label="Longer ride">›</button>`
      + `<button class="td-reroll" data-command="quickReroll" aria-label="New map">⟳ New map</button>`;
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
    `<button class="td-tile ${t.index === gv.levelSel ? 'selected' : ''} ${t.locked ? 'locked' : ''} ${t.index === gv.open ? 'next' : ''}" data-command="levelTile" data-index="${t.index}" aria-label="${esc(t.name)}${t.locked ? ' (locked)' : ''}">${tilePreview(t, art)}<b>${esc(t.name.split(' ').slice(1).join(' '))}</b><i>${t.locked ? '🔒' : t.stars ? starText(t.stars) : 'new'}</i></button>`).join('')}</div>`).join('');
  const status = sel.locked ? `Locked · clear ${gv.levels[sel.index - 1]?.name ?? 'the level before'} first` : sel.stars ? `Best ${starText(sel.stars)} · ride again for more stars` : 'Not cleared yet';
  // the tiles pick levels by tap; a swipe on the big picture steps the level, like the controller's ◀ ▶
  const preview = `<div class="td-preview"><div class="td-preview-pic" data-swipe="levelTile" data-index="${sel.index}" data-max="${gv.levels.length - 1}">${tilePreview(sel, art)}</div><div class="td-preview-text"><h3>${esc(sel.name)}</h3><p>${esc(facts(sel))}</p><p>${esc(status)}</p>`
    + `<div class="td-preview-actions"><button class="btn" data-command="levelStart" ${sel.locked ? 'disabled' : ''}>A · Ride</button><button class="btn" data-command="levelBack">B · Back</button></div></div></div>`;
  return `<div class="td-levels">${preview}<div class="td-grid">${grid}</div></div>`;
}
