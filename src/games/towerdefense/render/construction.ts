// Big, inset-aware touch targets; the controller operates the very same WorkshopView.
import type { RowStat, TdSnapshot } from '../sim/types';
import type { Box, TdLayout } from './layout';
import { geoOf } from '../sim/level';
import { toScreen } from './fieldView';
import { drawActionButton, effortFlourish, effortTint } from '../../kit/actionButton';
import type { Hit } from './panels';
import { TD, TOWER_TINT } from './theme';

/** A riveted gunmetal plate with a bronze rim (theme.ts), shared by the workshop body and the fallback dock. */
export function plate(g: CanvasRenderingContext2D, b: Box, r: number, rivets = true) {
  const fill = g.createLinearGradient(0, b.y, 0, b.y + b.h);
  fill.addColorStop(0, TD.plateHi); fill.addColorStop(0.4, TD.plate); fill.addColorStop(1, TD.plateLo);
  g.save(); g.shadowColor = '#000a'; g.shadowBlur = 18; g.shadowOffsetY = 6;
  g.fillStyle = fill; g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, r); g.fill(); g.restore();
  g.strokeStyle = TD.edge; g.lineWidth = 1; g.beginPath(); g.roundRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, r); g.stroke();
  g.strokeStyle = '#c99a4e22'; g.beginPath(); g.roundRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8, Math.max(1, r - 3)); g.stroke();
  if (!rivets) return;
  for (const [x, y] of [[b.x + 8, b.y + 8], [b.x + b.w - 8, b.y + 8], [b.x + 8, b.y + b.h - 8], [b.x + b.w - 8, b.y + b.h - 8]]) {
    const rv = g.createRadialGradient(x - 0.6, y - 0.6, 0, x, y, 2.6);
    rv.addColorStop(0, TD.brassHi); rv.addColorStop(0.55, TD.brassLo); rv.addColorStop(1, '#0000');
    g.fillStyle = rv; g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill();
  }
}

import type { TowerKind } from '../sim/defs';

/** Crisp procedural tower silhouette icons inside workshop build buttons. */
function drawTowerGlyph(g: CanvasRenderingContext2D, kind: TowerKind, cx: number, cy: number, color: string) {
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.6; g.lineCap = 'round'; g.lineJoin = 'round';
  if (kind === 'tesla') {
    // Coil spire + plasma orb + spark
    g.beginPath(); g.arc(0, -6, 3.6, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(0, -2.5); g.lineTo(0, 7); g.moveTo(-4, 0.5); g.lineTo(4, 0.5); g.moveTo(-5, 3.5); g.lineTo(5, 3.5); g.moveTo(-6, 7); g.lineTo(6, 7); g.stroke();
    g.beginPath(); g.moveTo(-7, -7); g.lineTo(-4.5, -5.5); g.moveTo(7, -7); g.lineTo(4.5, -5.5); g.stroke();
  } else if (kind === 'flamer') {
    // Roaring multi-tongue flame with bright inner core (unmistakably fire, not a droplet)
    g.beginPath();
    g.moveTo(0, 7.5);
    g.bezierCurveTo(-4.8, 7.5, -7.2, 3.6, -6.4, -0.4);
    g.quadraticCurveTo(-5.8, -3.2, -4.4, -4.6);
    g.quadraticCurveTo(-4.2, -2.0, -2.5, -1.5);
    g.bezierCurveTo(-2.8, -5.2, -0.4, -7.6, 1.2, -8.8);
    g.bezierCurveTo(0.8, -5.6, 3.0, -4.2, 2.7, -1.8);
    g.quadraticCurveTo(4.2, -2.5, 5.2, -4.2);
    g.bezierCurveTo(7.2, -1.2, 6.8, 3.8, 4.2, 6.2);
    g.quadraticCurveTo(2.4, 7.5, 0, 7.5);
    g.closePath();
    g.fill();
    // Bright hot inner flame tongue
    g.fillStyle = '#ffe08a';
    g.beginPath();
    g.moveTo(0, 6.2);
    g.bezierCurveTo(-2.8, 6.0, -3.6, 3.0, -2.4, 0.2);
    g.quadraticCurveTo(-1.4, 1.4, -0.6, 1.0);
    g.quadraticCurveTo(-0.4, -1.8, 0.9, -3.4);
    g.bezierCurveTo(1.8, -0.8, 3.6, 1.8, 2.6, 4.4);
    g.quadraticCurveTo(1.8, 6.0, 0, 6.2);
    g.closePath();
    g.fill();
  } else if (kind === 'lens') {
    // Faceted prism diamond + halo
    g.beginPath(); g.moveTo(0, -8.5); g.lineTo(5.5, 0); g.lineTo(0, 8.5); g.lineTo(-5.5, 0); g.closePath(); g.stroke();
    g.beginPath(); g.moveTo(0, -4.5); g.lineTo(2.8, 0); g.lineTo(0, 4.5); g.lineTo(-2.8, 0); g.closePath(); g.fill();
  } else {
    // Angled mortar barrel + base carriage
    g.beginPath(); g.moveTo(-6, 6.5); g.lineTo(6, 6.5); g.stroke();
    g.save(); g.translate(-1, 3); g.rotate(-0.72);
    g.fillRect(-3.2, -9.5, 6.4, 10.5);
    g.restore();
    g.beginPath(); g.arc(-2.5, 4.5, 2.4, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

/**
 * A workshop plate. `tint` colour-codes a tower's rows: a lit lamp strip down the left edge, a wash of that colour
 * behind the label, a tinted rim, a crisp tower icon and a tinted name, so each tower reads by silhouette and colour.
 */
function button(g: CanvasRenderingContext2D, b: Box, label: string, sub: string, selected = false, enabled = true, tint?: string, tower?: TowerKind) {
  const font = getComputedStyle(g.canvas).fontFamily;
  g.save();
  const fill = g.createLinearGradient(0, b.y, 0, b.y + b.h);
  fill.addColorStop(0, selected ? '#3a2d18' : enabled ? '#231e17' : '#181410'); fill.addColorStop(1, TD.plateLo);
  if (selected) { g.shadowColor = tint ? tint + '99' : '#e8b24a88'; g.shadowBlur = 14; }
  g.fillStyle = fill; g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 5); g.fill(); g.shadowBlur = 0;
  const lamp = tint ? 5 : 0;
  if (tint) {
    g.save(); g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 5); g.clip();
    const wash = g.createLinearGradient(b.x, 0, b.x + b.w, 0);
    wash.addColorStop(0, tint + (selected ? '44' : enabled ? '2c' : '1a')); wash.addColorStop(0.75, tint + '00');
    g.fillStyle = wash; g.fillRect(b.x, b.y, b.w, b.h);
    const bar = g.createLinearGradient(0, b.y, 0, b.y + b.h);
    bar.addColorStop(0, enabled ? tint : tint + '88'); bar.addColorStop(1, enabled ? tint + 'aa' : tint + '44');
    if (enabled) { g.shadowColor = tint; g.shadowBlur = 8; }
    g.fillStyle = bar; g.fillRect(b.x, b.y, lamp, b.h);
    g.restore();
  }
  g.strokeStyle = selected ? TD.brassHi : tint ? tint + (enabled ? '88' : '44') : TD.edgeDim; g.lineWidth = selected ? 2 : 1;
  g.beginPath(); g.roundRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 5); g.stroke();
  g.strokeStyle = '#ffdca018'; g.lineWidth = 1; g.beginPath(); g.moveTo(b.x + 5 + lamp, b.y + 1.5); g.lineTo(b.x + b.w - 5, b.y + 1.5); g.stroke();
  let leftPad = lamp + 8;
  if (tower) {
    g.globalAlpha = enabled ? 1 : 0.72;
    drawTowerGlyph(g, tower, b.x + lamp + 17, b.y + b.h / 2, tint ?? TD.brass);
    leftPad = lamp + 32;
  }
  g.textBaseline = 'middle';
  g.textAlign = tower ? 'left' : 'center';
  const tx = tower ? b.x + leftPad : b.x + (b.w + lamp) / 2;
  const room = tower ? b.w - leftPad - 8 : b.w - 12 - lamp;
  g.globalAlpha = enabled ? 1 : 0.82;
  g.font = `bold 13px ${font}`; g.fillStyle = enabled ? (tint ?? (selected ? TD.brassHi : TD.text)) : TD.text;
  if (tint) { g.shadowColor = '#000'; g.shadowOffsetY = 1; }
  g.fillText(label, tx, b.y + b.h * (sub ? 0.35 : 0.5), room); g.shadowColor = '#0000'; g.shadowOffsetY = 0;
  if (sub) {
    g.globalAlpha = enabled ? 1 : 0.72;
    g.font = `11px ${font}`; g.fillStyle = selected ? TD.text : TD.dim;
    g.fillText(sub, tx, b.y + b.h * 0.72, room);
  }
  g.restore();
}

const WEAPON_KEYS = [['Y', 'gatling', 'Gatling', '#3cb8e8'], ['Z', 'flame', 'Fireball', '#ff7040'], ['B', 'rail', 'Railgun', '#ec4cb0']] as const;

export function drawDock(g: CanvasRenderingContext2D, s: TdSnapshot, L: TdLayout, powerZone: number): Hit[] {
  const hits: Hit[] = [], d = L.dock;
  button(g, d.construct, 'A · Construction', `${s.scrap} scrap · build · upgrade · repair`, false, !s.workshop && !s.over);
  hits.push({ ...d.construct, action: s.workshop || s.over ? null : { type: 'construct', epoch: s.inputEpoch } });
  button(g, d.workshop, s.workshop ? 'Exit' : 'Workshop', s.workshop ? 'Close the build menu' : 'Build · upgrade · repair', !!s.workshop, !s.over);
  hits.push({ ...d.workshop, action: s.over ? null : { type: s.workshop ? 'close' : 'pad', pad: -1, epoch: s.inputEpoch } });
  // Y / B / Z mount the turret's weapons: the mounted one is lit, and fills while it mounts.
  WEAPON_KEYS.forEach(([glyph, w, label, color], i) => {
    const b = d.actions[i], on = s.weapon === w, fill = on && s.swapLeft > 0 ? 1 - s.swapLeft / s.swapS : 1;
    drawActionButton(g, { ...b, label: on ? (fill < 1 ? `${label} · mounting` : `${label} · mounted`) : label,
      glyph, fill: on ? fill : 1, ready: on && fill >= 1, usable: !s.over, readyColor: color,
      effortTint: effortTint(powerZone), flourish: effortFlourish(powerZone), t: s.t, scale: Math.min(1, b.h / 60) });
    hits.push({ ...b, action: s.over || on ? null : { type: 'weapon', weapon: w, epoch: s.inputEpoch } });
  });
  return hits;
}

/** Height of the upgrade detail strip (before/after stars) under the options. */
export const DETAIL_H = 58;
export function radialLayout(W: number, UH: number, anchor: { x: number; y: number }, count: number, detail = false): { body: Box; options: Box[]; close: Box; detail: Box | null } {
  const gap = 8, w = Math.min(154, (W - 3 * gap) / 2), h = 48;
  // A two-column grid the D-pad walks (the four towers read as a 2x2), with Exit across the bottom. A lone option
  // on the last row is centred. A tower's menu adds a strip under the options for the upgrade's before/after stars.
  const rows = Math.ceil(count / 2), bw = w * 2 + gap, plain = 48 + rows * (h + gap) + 48;
  if (detail && plain + DETAIL_H + gap > UH - 2 * gap) detail = false; // short screens keep the plain menu
  const bh = plain + (detail ? DETAIL_H + gap : 0);
  // Offset the popover beside or above/below the pad so the pad itself and its range ring stay visible while choosing
  const padGap = 44;
  let wantX = anchor.x - bw / 2, wantY = anchor.y - bh / 2;
  if (anchor.y - padGap - bh >= gap) wantY = anchor.y - padGap - bh;
  else if (anchor.y + padGap + bh <= UH - gap) wantY = anchor.y + padGap;
  else if (anchor.x + padGap + bw <= W - gap) wantX = anchor.x + padGap;
  else if (anchor.x - padGap - bw >= gap) wantX = anchor.x - padGap - bw;
  const body = { x: Math.max(gap, Math.min(W - gap - bw, wantX)), y: Math.max(gap, Math.min(UH - gap - bh, wantY)), w: bw, h: bh };
  const options = Array.from({ length: count }, (_, i) => ({
    x: body.x + (i === count - 1 && count % 2 ? (w + gap) / 2 : (i % 2) * (w + gap)),
    y: body.y + 48 + Math.floor(i / 2) * (h + gap), w, h,
  }));
  const strip = detail ? { x: body.x, y: body.y + 48 + rows * (h + gap), w: bw, h: DETAIL_H } : null;
  return { body, options, close: { x: body.x, y: body.y + bh - 44, w: bw, h: 44 }, detail: strip };
}

/** `at`: where a field point is on screen (the 3D battlefield's projection), else the 2D field's */
export function drawConstruction(g: CanvasRenderingContext2D, s: TdSnapshot, L: TdLayout, W: number, at?: (p: { x: number; y: number }) => { x: number; y: number }): Hit[] {
  const ws = s.workshop!;
  const geo = geoOf(s), p = ws.pad < geo.basePad ? geo.pads[ws.pad] : { ...geo.base, name: 'Base' };
  const stats = ws.rows.find((row) => row.stats)?.stats ?? null;
  const r = radialLayout(W, L.UH, (at ? at(p) : toScreen(L.field, p)), ws.rows.length, !!stats);
  const font = getComputedStyle(g.canvas).fontFamily, cx = r.body.x + r.body.w / 2;
  g.save(); plate(g, { x: r.body.x - 4, y: r.body.y - 4, w: r.body.w + 8, h: r.body.h + 8 }, 7);
  g.fillStyle = TD.brass; g.font = `800 13px ${font}`; g.textAlign = 'center';
  g.fillText(`${p.name.toUpperCase()} · ${s.scrap} SCRAP`, cx, r.body.y + 19, r.body.w - 24);
  g.strokeStyle = TD.edgeDim; g.beginPath(); g.moveTo(r.body.x + 14, r.body.y + 25.5); g.lineTo(r.body.x + r.body.w - 14, r.body.y + 25.5); g.stroke();
  g.font = `11px ${font}`; g.fillStyle = TD.dim; g.fillText('D-pad choose · A confirm', cx, r.body.y + 38);
  // Swallow the body before adding actionable targets; hits are searched front-to-back.
  const hits: Hit[] = [{ ...r.body, action: null }];
  ws.rows.forEach((row, i) => {
    button(g, r.options[i], row.label, row.cost ? `${row.cost} scrap${row.affordable ? '' : ' · need more'}` : row.desc, ws.row === i, row.affordable, row.tower && TOWER_TINT[row.tower], row.tower);
    hits.push({ ...r.options[i], action: row.affordable ? { type: 'row', row: i, pad: ws.pad, revision: ws.revision, epoch: s.inputEpoch } : null });
  });
  if (r.detail && stats) drawStats(g, r.detail, stats, ws.rows[ws.row]?.kind === 'upgrade', font);
  button(g, r.close, 'Exit', 'Back to the field', ws.row >= ws.rows.length);
  hits.push({ ...r.close, action: { type: 'close', epoch: s.inputEpoch } });
  g.restore(); return hits;
}

/**
 * The upgrade's before/after: per attribute, the stars it has now (filled brass) and the star the upgrade adds
 * (lit while the upgrade row is selected, outlined otherwise), then the change in words.
 */
function drawStats(g: CanvasRenderingContext2D, b: Box, stats: readonly RowStat[], selected: boolean, font: string) {
  g.save();
  g.fillStyle = '#0006'; g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 5); g.fill();
  const rowH = b.h / stats.length, starW = Math.min(16, (b.w - 150) / 5);
  stats.forEach((st, i) => {
    const y = b.y + rowH * (i + 0.5);
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `700 12px ${font}`; g.fillStyle = TD.dim;
    g.fillText(st.name, b.x + 10, y);
    for (let k = 0; k < st.max; k++) {
      const x = b.x + 70 + k * starW + starW / 2, now = k < st.from, next = !now && k < st.to;
      g.font = `${Math.round(starW)}px ${font}`; g.textAlign = 'center';
      if (next && selected) { g.shadowColor = '#9be27a'; g.shadowBlur = 8; }
      g.fillStyle = now ? TD.brassHi : next ? (selected ? '#9be27a' : '#9be27a88') : '#ffffff22';
      g.fillText(now || next ? '★' : '☆', x, y + 1); g.shadowBlur = 0;
    }
    g.textAlign = 'right'; g.font = `800 12px ${font}`; g.fillStyle = selected ? '#9be27a' : TD.dim;
    g.fillText(st.change, b.x + b.w - 10, y);
  });
  g.restore();
}
