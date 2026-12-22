// DOM foreground: the shell's font with the game's own riveted-plate theme (theme.ts). World-space markers are drawn over the WebGL battlefield.
import { knownLevel } from '../sim/levelCache';
import { BOSS_ESCALATION } from '../sim/boss';
import { ELEMENT_NAME, WEAPONS, WEAPON_ELEMENT, WEAPON_NAME, type Element, type Weapon } from '../sim/defs';
import type { RadarBlip, RadarView, TdSnapshot } from '../sim/types';
import { powerState, roman, tierGain } from '../sim/tiers';
import type { Box, TdLayout } from './layout';
import { STAGE_NAME, flowLabel, rideObjective } from './objectives';
import { levelImage, levelSelectHtml, modesHtml, styleName, type ArtLookup } from './levelSelect';
import { THEME_CSS } from './theme';
import type { CoachTip } from './coach';

/** Live bike telemetry drawn inside the game-owned cockpit & top-right ride pill when default shell chrome is hidden. */
export interface HudBike { watts: number; rpm: number; hr: number | null; elapsedS: number }
/** what the renderer adds to the HUD beyond the snapshot: a coaching tip, the tier-shift flash (1 → 0), live bike telemetry, the results' frame report */
export interface HudExtras { tip?: CoachTip | null; shiftK?: number; perf?: string; bike?: HudBike }

export interface Hit extends Box { action: unknown }
/** Below this width the HUD goes narrow: one column of ride-select cards, with landscape-shaped pictures. */
export const NARROW_W = 560;
/** The loading card's live parts: how far the level's art is (0..1) and its picture. */
export interface LoadingView { progress: number; failed?: boolean }

const CSS = `
.td-hud { position:absolute; inset:0; pointer-events:none; color:var(--fg); font:inherit; }
.td-hud [hidden] { display:none!important; }
.td-box { position:absolute; box-sizing:border-box; }
.td-hud .panel { padding:8px 14px; }
/* Top-left floating status pill & top-right ride telemetry pill */
.td-status, .td-ride { display:flex; align-items:center; gap:10px; padding:0 12px!important; line-height:1; white-space:nowrap; }
.td-ride { justify-content:center; }
.td-div { width:1px; height:18px; background:rgba(232,178,74,.28); flex:none; }
.td-hud small { color:var(--dim); font-size:11px; letter-spacing:.08em; text-transform:uppercase; }
.td-stat { display:flex; align-items:baseline; gap:6px; min-width:0; }
.td-stat b { font-size:15px; font-weight:900; font-style:italic; font-variant-numeric:tabular-nums; letter-spacing:.02em; }
.td-stat small { margin:0; font-size:10px; }
.td-hp { display:flex; align-items:center; gap:7px; }
.td-hp b { font-style:normal; color:var(--lime); }
.td-hp.low b { color:var(--bad); }
.td-hp .bar { width:48px; height:6px; margin:0; flex:none; }
.td-hud .bar > i { transition:none; }
.td-hp .bar > i { background:var(--lime); }
.td-hp.low .bar > i { background:var(--bad); }
.td-scrap { color:var(--warn); margin-left:auto; }
.td-scrap b { color:var(--warn); font-style:normal; }
.td-ride-vals { display:flex; align-items:center; gap:10px; min-width:0; font-variant-numeric:tabular-nums; }
.td-hr { display:inline-flex; align-items:baseline; gap:4px; color:#ff745c; font-weight:900; font-size:14px; }
.td-hr small { color:#ff745caa; font-size:10px; }
.td-time { font-weight:800; font-size:14px; color:var(--td-text); }
.td-hud[data-short=true] .td-status, .td-hud[data-short=true] .td-ride { gap:7px; padding:0 10px!important; }
.td-hud[data-short=true] .td-stat b, .td-hud[data-short=true] .td-hr, .td-hud[data-short=true] .td-time { font-size:13px; }
.td-hud[data-short=true] .td-hp .bar { width:36px; }
/* Unified bottom brass cockpit: 3 bays locked to identical 2-row baselines (--row-head + --row-track) */
.td-current { --row-head:20px; --row-track:38px; --row-gap:6px;
  display:grid; grid-template-columns:auto minmax(0,1.35fr) minmax(0,1fr); align-items:stretch; gap:0; padding:8px 14px!important; pointer-events:auto; }
.td-hud[data-short=true] .td-current { --row-head:16px; --row-track:32px; --row-gap:4px; padding:6px 12px!important; }
.td-bay { display:grid; grid-template-rows:var(--row-head) var(--row-track); row-gap:var(--row-gap); align-items:stretch; min-width:0; }
.td-bay-arms { padding-right:14px; border-right:1px solid rgba(232,178,74,.24); }
.td-bay-power { padding:0 14px; border-right:1px solid rgba(232,178,74,.24); --v:var(--td-text); }
.td-bay-power[data-verdict="under"] { --v:#ff9a6c; } .td-bay-power[data-verdict="on"] { --v:#9be27a; } .td-bay-power[data-verdict="over"] { --v:var(--td-brassHi); } .td-bay-power[data-verdict="mount"] { --v:var(--td-dim); }
.td-bay-radar { padding-left:14px; }
.td-bay-head { display:flex; align-items:center; justify-content:space-between; gap:8px; height:var(--row-head); line-height:1; min-width:0; }
.td-bay-track { display:flex; align-items:stretch; gap:6px; height:var(--row-track); min-width:0; }
.td-brood { display:contents; }
.td-brood b { color:var(--brood); font-size:13px; font-weight:900; font-style:italic; text-transform:uppercase; letter-spacing:.04em; white-space:nowrap; }
.td-brood small { margin:0; font-size:10px; letter-spacing:.06em; white-space:nowrap; }
.td-brood small.ready { color:#ffa4e4; font-weight:800; }
.td-arms { display:flex; align-items:stretch; gap:6px; height:100%; pointer-events:auto; }
.td-arm { position:relative; flex:none; width:48px; height:100%; display:grid; place-items:center; padding:0 0 4px; box-sizing:border-box; border:1px solid #000; border-radius:5px; cursor:pointer; overflow:hidden; color:color-mix(in srgb, var(--td-text) 80%, transparent);
  background:linear-gradient(180deg, #ffffff12, transparent 45%), var(--td-plateHi); box-shadow:inset 0 1px 0 #ffdca026, inset 0 -2px 0 #0007, 0 2px 0 #000; touch-action:manipulation; }
.td-arm svg { position:relative; width:24px; height:20px; }
.td-arm .td-arm-key { position:absolute; top:2px; left:4px; font-size:9px; font-weight:900; line-height:1; opacity:.72; pointer-events:none; }
.td-arm::after { content:""; position:absolute; left:6px; right:6px; bottom:3px; height:3px; border-radius:2px; background:var(--arm); opacity:.9; }
.td-arm > i { position:absolute; left:0; bottom:0; top:0; background:color-mix(in srgb, var(--arm) 34%, transparent); pointer-events:none; }
.td-arm.on { color:#0d0906; border-color:color-mix(in srgb, var(--arm) 75%, #fff); background:linear-gradient(180deg, color-mix(in srgb, var(--arm) 42%, #fff), var(--arm) 52%, color-mix(in srgb, var(--arm) 62%, #000)); box-shadow:0 0 12px color-mix(in srgb, var(--arm) 58%, transparent), inset 0 1px 0 #fff8, inset 0 -2px 0 #0005, 0 2px 0 #000; }
.td-arm.on::after { background:#0d0906; opacity:.45; }
.td-arm:active { transform:translateY(1px); }
.td-arm.coach { color:var(--arm); border-color:var(--arm); box-shadow:0 0 0 2px var(--arm), 0 0 12px 3px var(--arm); }
.td-hud[data-short=true] .td-arm { width:42px; } .td-hud[data-short=true] .td-arm svg { width:20px; height:17px; }
/* Power & Tier bay */
.td-metrics { display:flex; align-items:baseline; gap:8px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.td-watts { font-size:16px; font-weight:900; color:var(--td-brassHi); }
.td-rpm { font-size:12px; font-weight:800; color:var(--dim); }
.td-rpm.ok { color:#9be27a; }
.td-tier-meta { display:flex; align-items:baseline; gap:6px; min-width:0; white-space:nowrap; overflow:hidden; }
.td-tier-name { --shift:0; display:inline-block; font-size:12px; font-weight:900; letter-spacing:.06em; text-transform:uppercase; color:var(--td-brassHi);
  transform:scale(calc(1 + .24 * var(--shift))); text-shadow:0 0 calc(14px * var(--shift)) var(--td-brassHi, #ffd24a); }
.td-hud .td-verdict { font-size:12px; font-weight:900; color:var(--v); text-transform:uppercase; letter-spacing:.04em; overflow:hidden; text-overflow:ellipsis; text-shadow:0 1px 2px #000; }
.td-key { flex:none; width:36px; height:100%; display:grid; place-items:center; padding:0 0 2px; border:1px solid #000; border-radius:4px; cursor:pointer; color:var(--td-brass); font:900 20px/1 system-ui, sans-serif;
  background:linear-gradient(180deg, #ffffff10, transparent 45%), var(--td-plateHi); box-shadow:inset 0 1px 0 #ffdca026, inset 0 -2px 0 #0007, 0 2px 0 #000; touch-action:manipulation; }
.td-hud[data-short=true] .td-key { width:32px; font-size:18px; }
.td-key:active { transform:translateY(1px); box-shadow:inset 0 2px 4px #000; }
.td-key.cue { color:var(--td-ink); background:linear-gradient(180deg, var(--td-brassHi), var(--td-brass) 50%, var(--td-brassLo)); box-shadow:inset 0 1px 0 #fff8, inset 0 -2px 0 #0005, 0 2px 0 #000, 0 0 12px #e8b24a99; animation:td-cue 1.2s ease-in-out infinite; }
@keyframes td-cue { 50% { box-shadow:inset 0 1px 0 #fff8, inset 0 -2px 0 #0005, 0 2px 0 #000, 0 0 18px 2px #ffdb8ecc; } }
.td-ladder { position:relative; flex:1 1 auto; height:100%; border-radius:4px; background:#0b0806; border:1px solid #000; box-shadow:inset 0 1px 3px #000; box-sizing:border-box; }
.td-ladder > span { position:absolute; top:3px; bottom:3px; display:grid; place-items:center; box-sizing:border-box; border-left:2px solid #0b0806; font-size:12px; font-weight:800; color:#a8916a; background:linear-gradient(180deg, #2e2418, #1d160f); }
.td-ladder > span.on { color:var(--td-ink); background:linear-gradient(180deg, var(--td-brassHi), var(--td-brass) 55%, var(--td-brassLo)); box-shadow:0 0 10px #e8b24a66; z-index:1; }
.td-ladder > span.call:not(.on) { outline:2px solid var(--td-copper); outline-offset:-2px; color:#e59a62; }
.td-ladder > .td-needle { position:absolute; top:-3px; bottom:-3px; width:3px; margin-left:-1.5px; z-index:2; background:var(--v); box-shadow:0 0 0 1px #000, 0 0 8px var(--v); border-radius:1px; }
/* Standalone exported helpers (tierHtml / guideHtml) keep clean styling for tests & cards */
.td-tier { display:flex; flex-direction:column; gap:6px; --v:var(--td-text); }
.td-tier.under { --v:#ff9a6c; } .td-tier.on { --v:#9be27a; } .td-tier.over { --v:var(--td-brassHi); } .td-tier.mount { --v:var(--td-dim); }
.td-tier-head { display:flex; align-items:center; gap:8px; }
.td-tier-foot { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
.td-guide { display:flex; flex-direction:column; gap:4px; }
.td-gain { margin:0; font-size:12px; color:var(--td-dim); }
.td-charge { position:relative; height:16px; border-radius:2px; background:#240e1f; overflow:hidden; }
.td-charge > i { position:absolute; left:0; top:0; bottom:0; background:linear-gradient(180deg, #ffa4e4, #d34ab6); }
.td-charge.ready > i { box-shadow:0 0 10px #ffa4e4; }
.td-perf { display:block; margin-top:6px; opacity:.7; font-size:12px; font-variant-numeric:tabular-nums; }
@media (prefers-reduced-motion: reduce) { .td-tier-name { transform:none; } }
/* Radar bay: locked to the exact same 2-row head+track geometry as weapons and power ladder */
.td-next { display:contents; }
.td-bay-radar .td-radar.h { display:grid; grid-template-rows:var(--row-head) var(--row-track); row-gap:var(--row-gap); column-gap:0; height:100%; }
.td-bay-radar .td-radar.h .td-radar-head { height:var(--row-head); align-items:center; }
.td-bay-radar .td-radar.h .td-radar-head small { font-size:10px; }
.td-bay-radar .td-radar.h .td-radar-head b { font-size:11px; }
.td-bay-radar .td-radar.h .td-radar-well { height:var(--row-track); box-sizing:border-box; }
.td-countdown-well { flex:1; height:100%; display:flex; align-items:center; justify-content:center; gap:8px; border-radius:4px; border:1px solid #000;
  background:radial-gradient(ellipse at 50% 50%, color-mix(in srgb, var(--brood) 22%, #14100c), #0b0806); box-shadow:inset 0 2px 6px #000, inset 0 0 0 1px #e8b24a28; }
.td-count { color:var(--brood); font-size:20px; font-weight:900; font-variant-numeric:tabular-nums; line-height:1; }
.td-event { display:flex; flex-direction:column; justify-content:center; gap:6px; text-align:center; text-shadow:0 2px 6px #000; overflow:auto; }
.td-event b { font-size:clamp(22px,3.2vw,34px); color:var(--neon); text-transform:uppercase; }
.td-event span { font-size:16px; }
/* Narrow portrait (<680px): clean 2-row cockpit (weapons + radar aligned on top, power ladder full-width below) */
.td-hud[data-column=false] .td-current { --row-head:16px; --row-track:32px; --row-gap:4px;
  grid-template-columns:auto minmax(0,1fr); grid-template-rows:auto auto; row-gap:6px; padding:7px 10px!important; }
.td-hud[data-column=false] .td-bay-arms { padding-right:10px; border-right:1px solid rgba(232,178,74,.24); }
.td-hud[data-column=false] .td-bay-radar { padding-left:10px; }
.td-hud[data-column=false] .td-bay-power { grid-column:1 / -1; grid-row:2; padding:6px 0 0; border-right:0; border-top:1px solid rgba(232,178,74,.22); }
.td-hud[data-column=false] .td-arm { width:40px; } .td-hud[data-column=false] .td-arm svg { width:20px; height:17px; }
.td-hud[data-column=false] .td-watts { font-size:14px; } .td-hud[data-column=false] .td-key { width:32px; font-size:17px; }
.td-hud[data-narrow=true] .td-hp .bar, .td-hud[data-narrow=true] .td-scrap small { display:none; } .td-hud[data-narrow=true] .td-status { gap:6px; padding:0 8px!important; }
.td-hud[data-narrow=true] .td-stat b { font-size:13px; }
.td-hud[data-narrow=true] .td-ride { gap:5px; padding:0 7px!important; }
.td-hud[data-narrow=true] .td-ride-vals { gap:6px; }
.td-hud[data-narrow=true] .td-hr, .td-hud[data-narrow=true] .td-time { font-size:12px; }
.td-objective { display:flex; flex-direction:column; gap:8px; overflow:auto; pointer-events:auto; overscroll-behavior:contain; padding:8px 12px!important; }
.td-objective-main { flex:1 1 auto; display:flex; flex-direction:column; justify-content:center; gap:6px; min-height:0; }
.td-objective h3 { margin:0; color:var(--neon); font-size:21px; line-height:1.1; font-style:italic; text-transform:uppercase; }
.td-objective p { margin:0; font-size:14px; line-height:1.35; overflow-wrap:anywhere; }
.td-objective-detail { color:var(--dim); font-size:13px; }
.td-objective .bar { height:5px; }
.td-crew { border-top:1px solid var(--line); padding-top:8px; }
/* Enemy radar: compact brass-and-CRT tactical time-to-reach scope. Round pings = swarms, rotated diamonds = heavies,
   directional chevrons = air/gliders, dashed gold reticle = boss. In-scope 30s/60s labels + warm imminent danger wash. */
.td-radar { position:relative; display:flex; flex-direction:column; gap:3px; min-width:0; }
.td-radar-head { display:flex; justify-content:space-between; align-items:center; gap:6px; }
.td-hud .td-radar-head small { margin:0; font-size:9px; letter-spacing:.09em; opacity:.85; }
.td-radar-head b { font-size:10px; color:var(--td-text); text-transform:uppercase; letter-spacing:.06em; }
/* Coach: the wrong-weapon nudge names the counter on the radar and rings the leading brood's blips (static: the radar re-renders 4x a second) */
.td-radar-head b.td-coach { color:#111; background:var(--coach); padding:1px 6px; border-radius:3px; box-shadow:0 0 10px var(--coach); white-space:nowrap; }
.td-radar .td-blip.coach { box-shadow:0 0 0 2px #fff, 0 0 10px 2px var(--coach)!important; }
.td-radar-well { position:relative; overflow:hidden;
  background:linear-gradient(0deg, #ff9a3c22 0%, #e8b24a0a 18%, transparent 32%), repeating-linear-gradient(0deg, #ffffff05 0 1px, transparent 1px 3px), radial-gradient(ellipse at 50% 50%, #15120e, #090705 90%);
  border:1px solid #000; border-radius:3px; box-shadow:inset 0 2px 7px #000, inset 0 0 0 1px #e8b24a2b; }
.td-radar.h { gap:2px; }
.td-bay-radar .td-radar.h { row-gap:var(--row-gap); column-gap:0; }
.td-radar.h .td-radar-well { height:24px;
  background:linear-gradient(90deg, #ff9a3c28 0%, #e8b24a0c 18%, transparent 34%), repeating-linear-gradient(90deg, #ffffff05 0 1px, transparent 1px 4px), radial-gradient(ellipse at 50% 50%, #15120e, #090705 90%); }
.td-radar.v .td-radar-well { height:clamp(80px, 13.5vh, 114px); flex:0 0 auto; }
.td-radar-well::before { content:''; position:absolute; inset:0; pointer-events:none; opacity:.45;
  background:linear-gradient(180deg, transparent 0%, #e8b24a20 48%, #ffdb8e44 50%, transparent 52%); background-size:100% 240%;
  animation:td-radar-sweep 4.5s linear infinite; }
.td-radar.h .td-radar-well::before { background:linear-gradient(90deg, transparent 0%, #e8b24a20 48%, #ffdb8e44 50%, transparent 52%); background-size:240% 100%; animation-name:td-radar-sweep-h; }
@keyframes td-radar-sweep { from { background-position:0 -120%; } to { background-position:0 120%; } }
@keyframes td-radar-sweep-h { from { background-position:120% 0; } to { background-position:-120% 0; } }
@media (prefers-reduced-motion: reduce) { .td-radar-well::before { animation:none; opacity:0; } }
[data-reduced-motion="true"] .td-radar-well::before { animation:none; opacity:0; }
.td-scope { position:absolute; inset:3px 4px; isolation:isolate; }
.td-radar.h .td-scope { inset:2px 4px 2px 6px; }
.td-rlane { position:absolute; background:#e8b24a0a; border:0 solid #e8b24a12; }
.td-radar.v .td-rlane { top:0; bottom:0; left:calc(var(--x) * 100% - var(--w) * 50%); width:calc(var(--w) * 100%); border-left-width:1px; border-right-width:1px; }
.td-radar.h .td-rlane { left:0; right:0; top:calc(var(--x) * 100% - var(--w) * 50%); height:calc(var(--w) * 100%); }
.td-rtick { position:absolute; border:0 dashed #e8b24a33; pointer-events:none; }
.td-rtick > em, .td-radar-axis small { font:700 8px/1 ui-monospace, monospace; font-style:normal; color:#c4a87899; letter-spacing:.02em; text-shadow:0 1px 2px #000; }
.td-rtick > em { position:absolute; }
.td-radar.v .td-rtick { left:0; right:0; bottom:calc(var(--p) * 100%); border-top-width:1px; }
.td-radar.v .td-rtick > em { right:2px; top:2px; }
.td-radar.v .td-radar-axis { position:absolute; top:1px; right:2px; pointer-events:none; line-height:1; }
.td-radar.h .td-rtick { top:0; bottom:0; left:calc(var(--p) * 100%); border-left-width:1px; }
.td-radar.h .td-rtick > em { display:none; }
.td-radar.v .td-scope::after, .td-radar.h .td-scope::after { content:''; position:absolute; background:linear-gradient(90deg, #e8b24a88, #ffd680, #e8b24a88); box-shadow:0 0 6px #e8b24a88; }
.td-radar.v .td-scope::after { left:0; right:0; bottom:0; height:2px; }
.td-radar.h .td-scope::after { top:0; bottom:0; left:-2px; width:2px; background:linear-gradient(180deg, #e8b24a88, #ffd680, #e8b24a88); }
.td-radar.h .td-scope::before { content:''; position:absolute; left:-5px; top:50%; margin-top:-3px; border:3px solid transparent; border-right:4px solid #ffd680; filter:drop-shadow(0 0 3px #e8b24a); }
.td-blip { --c:#4aa8ff; position:absolute; width:calc(var(--k) * var(--bmax)); aspect-ratio:1; border-radius:50%; box-sizing:border-box;
  border:1.5px solid #090705;
  background:radial-gradient(circle at 36% 32%, color-mix(in srgb, var(--c) 35%, #fff) 0 24%, var(--c) 34% 76%, color-mix(in srgb, var(--c) 62%, #000) 100%);
  box-shadow:0 0 5px color-mix(in srgb, var(--c) 80%, transparent); }
.td-radar.v .td-blip { --bmax:17px; left:calc(var(--x) * 100%); bottom:calc(var(--p) * 100%); transform:translate(-50%, 50%); }
.td-radar.h .td-blip { --bmax:12px; left:calc(var(--p) * 100%); top:calc(var(--x) * 100%); transform:translate(-50%, -50%); }
/* Heavy armored packs read as sharp chamfered diamonds instead of swarm dots */
.td-blip.heavy:not(.air):not(.boss) { border-radius:2px; border-color:#120d08; box-shadow:0 0 6px color-mix(in srgb, var(--c) 85%, transparent), inset 0 0 0 1px color-mix(in srgb, var(--c) 35%, #fff); }
.td-radar.v .td-blip.heavy:not(.air):not(.boss) { transform:translate(-50%, 50%) rotate(45deg) scale(.86); }
.td-radar.h .td-blip.heavy:not(.air):not(.boss) { transform:translate(-50%, -50%) rotate(45deg) scale(.86); }
/* the enemies' own body colours (sprites COL), not the lighter UI tints: orange and magenta match the Z and B keys */
.td-blip.red { --c:#f0602e; } .td-blip.purple { --c:#d83c9e; }
/* Stalkers rotate through the three colours, like the aliens themselves */
@property --c { syntax:'<color>'; inherits:false; initial-value:#4aa8ff; }
.td-blip.prism { animation:td-prism 12s linear infinite; }
@keyframes td-prism { 0%, 28% { --c:#4aa8ff; } 33%, 61% { --c:#f0602e; } 66%, 94% { --c:#d83c9e; } 100% { --c:#4aa8ff; } }
@media (prefers-reduced-motion: reduce) { .td-blip.prism { animation-duration:36s; } }
/* Flyers: crisp directional winged chevron pointing straight at the in-reach line (zero blurry orb background) */
.td-blip.air { border:0; background:none; box-shadow:none; width:13px; height:13px; }
.td-radar.h .td-blip.air { width:10px; height:10px; }
.td-blip.air::after { content:''; position:absolute; left:50%; top:50%; width:7px; height:7px; border:solid var(--c); border-width:2.2px 0 0 2.2px;
  filter:drop-shadow(0 0 3px var(--c)) drop-shadow(0 0 1px #fff); }
.td-radar.h .td-blip.air::after { width:5.5px; height:5.5px; border-width:2px 0 0 2px; }
.td-radar.v .td-blip.air::after { transform:translate(-50%, -62%) rotate(225deg); }
.td-radar.h .td-blip.air::after { transform:translate(-35%, -50%) rotate(-45deg); }
/* Boss: high-contrast gold dashed reticle ring around a glowing core */
.td-blip.boss { width:var(--bmax); border:1.5px dashed var(--td-gold, #ffd24a); box-shadow:0 0 8px #ffd24a88, inset 0 0 5px var(--c);
  background:radial-gradient(circle, #fff8e8 0 16%, var(--c) 24% 48%, color-mix(in srgb, var(--c) 26%, transparent) 64%, transparent 100%); }
.td-radar.v .td-blip.boss { --bmax:22px; } .td-radar.h .td-blip.boss { --bmax:15px; }
.td-radar-foot { display:flex; align-items:center; justify-content:space-between; gap:6px; }
.td-radar-lanes { flex:1 1 auto; display:flex; padding:0 4px; }
.td-radar-lanes small { flex:1 1 0; text-align:center; }
.td-radar-reach { margin-left:auto; color:var(--td-brass)!important; font-weight:700; }
.td-hud .td-radar-lanes small, .td-hud .td-radar-reach { margin:0; font-size:9px; letter-spacing:.06em; }
.td-objective .td-radar.v { flex:0 0 auto; }
.td-bossbar { --bb:var(--td-blue); display:flex; flex-direction:column; justify-content:center; gap:3px; padding:4px 10px 5px; pointer-events:none;
  background:linear-gradient(#0b0907e6, #0b0907b3); border:1px solid #000; border-bottom-color:color-mix(in srgb, var(--bb) 60%, #000); border-radius:4px; box-shadow:0 3px 10px #0009; }
.td-bossbar.red { --bb:var(--td-red); } .td-bossbar.purple { --bb:var(--td-purple); }
.td-bb-head { display:flex; align-items:baseline; justify-content:space-between; gap:10px; line-height:1; white-space:nowrap; overflow:hidden; }
.td-bb-head b { font-size:15px; letter-spacing:.06em; text-transform:uppercase; color:var(--bb); text-shadow:0 1px 0 #000; }
.td-hud .td-bb-head small { margin:0; font-size:11px; letter-spacing:.05em; color:var(--td-text); opacity:.85; overflow:hidden; text-overflow:ellipsis; }
.td-bb-track { position:relative; height:12px; background:var(--td-well); border:1px solid #000; border-radius:2px; box-shadow:inset 0 1px 3px #000; overflow:hidden; }
.td-bb-track > i { position:absolute; left:0; top:0; bottom:0; width:calc(var(--k) * 100%); background:linear-gradient(color-mix(in srgb, var(--bb) 70%, #fff), var(--bb) 45%, color-mix(in srgb, var(--bb) 60%, #000)); transition:width .25s; }
.td-bb-track > u { position:absolute; left:0; top:0; height:4px; width:calc(var(--k) * 100%); background:#e6d0ffcc; }
.td-bb-track > s { position:absolute; top:-1px; bottom:-1px; left:calc(var(--at) * 100%); width:2px; margin-left:-1px; background:#000; box-shadow:1px 0 0 #ffdca033; }
.td-bossbar.telegraph .td-bb-track { box-shadow:inset 0 1px 3px #000, 0 0 0 1px #ffd24a99; }
.td-bossbar.exposed { border-color:#ffd24a; animation:td-bb-flash .5s ease-in-out infinite alternate; }
.td-bossbar.exposed .td-bb-track > i { background:linear-gradient(#fff6c8, #ffd24a 45%, #b8861a); }
@keyframes td-bb-flash { from { box-shadow:0 0 6px #ffd24a66; } to { box-shadow:0 0 18px #ffd24acc; } }
@media (prefers-reduced-motion: reduce) { .td-bossbar.exposed { animation:none; box-shadow:0 0 14px #ffd24aaa; } }
.td-crew b { display:block; margin-bottom:5px; font-size:14px; }
.td-crew p { color:var(--dim); font-size:13px; }
.td-hud[data-objective-compact=true] .td-objective { gap:8px; }
.td-hud[data-objective-compact=true] .td-objective-main { gap:6px; }
.td-hud[data-objective-compact=true] .td-objective h3 { font-size:20px; }
.td-hud[data-objective-compact=true] .td-objective p { font-size:13px; }
.td-hud[data-objective-compact=true] .td-crew { padding-top:8px; }
.td-hud[data-objective-compact=true] .td-crew p { font-size:12px; }
.td-menu-stage { display:flex; align-items:center; justify-content:center; pointer-events:none; }
.td-menu { position:relative; width:100%; max-height:100%; box-sizing:border-box; pointer-events:auto; overflow:auto; display:flex; flex-direction:column; gap:10px; overscroll-behavior:contain; }
.td-menu.td-campaign { height:100%; }
.td-hud .td-menu.panel { padding:16px 20px; }
.td-menu header { display:flex; justify-content:space-between; align-items:center; gap:8px; }
.td-menu h2 { margin:0; color:var(--neon); font-size:28px; font-style:italic; }
.td-menu p { margin:0; color:var(--dim); }
.td-menu .btn { flex-shrink:0; width:100%; text-align:left; display:flex; justify-content:space-between; padding:10px 14px; font-size:16px; }
.td-menu .btn small { display:block; font-size:12px; text-transform:none; letter-spacing:0; }
.td-menu .selected { border-color:var(--neon); }
.td-ico { display:inline-block; width:14px; height:14px; flex:none; }
.td-ico-lock { width:13px; height:13px; opacity:.85; }
.td-map { display:block; width:100%; height:100%; border-radius:6px; object-fit:cover; }
.td-loading { display:grid; place-items:center; pointer-events:auto; }
.td-loading-card { width:min(440px, 100%); max-height:100%; box-sizing:border-box; display:flex; flex-direction:column; gap:10px; padding:14px; overflow:hidden; animation:td-rise .3s ease-out; }
.td-loading-art { position:relative; overflow:hidden; border-radius:10px; aspect-ratio:8 / 5; max-height:46vh; box-shadow:0 10px 30px rgba(0,0,0,.45), inset 0 0 0 1px var(--glass-line); }
.td-loading-art .td-map { position:absolute; inset:0; border-radius:0; animation:td-drift 9s ease-in-out infinite alternate; }
.td-loading-art::after { content:''; position:absolute; inset:0; background:linear-gradient(115deg, transparent 35%, rgba(130,240,255,.18) 50%, transparent 65%) 0 0 / 300% 100%; animation:td-sweep 2.2s ease-in-out infinite; }
.td-loading-card small { color:var(--dim); }
.td-loading-card h2 { margin:0; color:var(--neon); font-size:clamp(22px,3.2vw,30px); font-style:italic; line-height:1.1; }
.td-loading-card p { margin:0; color:var(--dim); font-size:14px; }
.td-loading-bar { position:relative; height:8px; border-radius:99px; background:rgba(255,255,255,.08); overflow:hidden; }
.td-loading-bar > i { position:absolute; inset:0 auto 0 0; border-radius:inherit; background:linear-gradient(90deg, var(--neon), #ffd24a); box-shadow:0 0 12px var(--neon); transition:width .25s ease-out; }
.td-loading-bar > i::after { content:''; position:absolute; inset:0; background:linear-gradient(90deg, transparent, rgba(255,255,255,.55), transparent) 0 0 / 40% 100% no-repeat; animation:td-glint 1.1s linear infinite; }
.td-loading-status { display:flex; justify-content:space-between; gap:8px; font-size:13px; color:var(--dim); }
.td-loading-status b { color:var(--fg); font-weight:700; }
@keyframes td-rise { from { opacity:0; transform:translateY(12px) scale(.98); } to { opacity:1; transform:none; } }
@keyframes td-drift { from { transform:scale(1.04); } to { transform:scale(1.12) translate(-1.5%, 1%); } }
@keyframes td-sweep { from { background-position:100% 0; } to { background-position:-100% 0; } }
@keyframes td-glint { from { background-position:-40% 0; } to { background-position:140% 0; } }
.td-hud[data-wide="true"] .td-loading-card { width:min(620px, 100%); display:grid; grid-template-columns:minmax(0,1.15fr) minmax(0,1fr); align-items:center; column-gap:16px; }
.td-hud[data-wide="true"] .td-loading-art { grid-row:span 6; max-height:none; }
@media (prefers-reduced-motion: reduce) { .td-loading-art .td-map, .td-loading-art::after, .td-loading-bar > i::after { animation:none; } }
.td-cards { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px; flex-shrink:0; }
.td-hud[data-narrow="true"] .td-cards { grid-template-columns:1fr; }
.td-menu .td-card { flex-direction:column; justify-content:flex-start; gap:8px; padding:8px; cursor:pointer; }
.td-card-pic, .td-preview-pic { position:relative; touch-action:pan-y; }
.td-card-pic { width:100%; }
.td-card-pic > .td-map { width:100%; }
.td-hud[data-narrow="true"] .td-card-pic > .td-map { aspect-ratio:8 / 5; }
.td-card[data-swipe] { touch-action:pan-y; }
.td-step { position:absolute; top:50%; width:38px; height:42px; margin-top:-21px; display:grid; place-items:center; padding:0; border-radius:6px; border:1px solid var(--glass-line); background:rgba(8,10,18,.68); color:var(--fg); cursor:pointer; backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); box-shadow:0 2px 8px rgba(0,0,0,.45); pointer-events:auto; }
.td-step .td-ico { width:18px; height:18px; }
.td-step.prev { left:6px; } .td-step.next { right:6px; }
.td-step:active { background:var(--neon); color:#05101a; }
.td-reroll { position:absolute; top:6px; right:6px; min-height:32px; padding:0 10px; display:inline-flex; align-items:center; gap:5px; border-radius:5px; border:1px solid var(--glass-line); background:rgba(8,10,18,.68); color:var(--fg); font:700 12px/1 inherit; letter-spacing:.03em; cursor:pointer; backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); }
.td-reroll:active { background:var(--neon); color:#05101a; }
.td-card .td-map { width:100%; aspect-ratio:8 / 5; height:auto; }
/* Campaign page: the selected level's picture and facts on top, the ground × level grid filling the rest. The tiles
   take the largest size that fits the grid's box (container units), so neither axis is left mostly empty. */
.td-menu.td-campaign { overflow:auto; }
.td-levels { flex:1 1 auto; min-height:420px; display:flex; flex-direction:column; gap:12px; container-type:size; }
.td-preview { flex:0 0 auto; height:clamp(150px, 36cqh, 460px); display:grid; grid-template-columns:auto minmax(0,1fr); grid-template-rows:minmax(0,1fr); gap:14px; align-items:stretch; }
.td-preview-pic { height:100%; min-height:0; aspect-ratio:8 / 5; max-width:58cqw; justify-self:start; overflow:hidden; border-radius:3px; }
.td-preview-pic > .td-map { width:100%; height:100%; }
.td-preview h3 { margin:0 0 4px; color:var(--neon); font-size:20px; }
.td-preview-text { display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden; }
.td-preview-text p { font-size:13px; margin:0 0 4px; }
.td-preview-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:auto; padding-top:8px; }
.td-menu .td-preview-actions .btn { width:auto; flex:0 1 150px; min-width:108px; justify-content:center; }
.td-grid { flex:1 1 0; min-height:0; display:flex; flex-direction:column; justify-content:center; gap:6px; container-type:size; }
.td-hud[data-wide="true"] .td-levels { flex-direction:row; align-items:stretch; }
.td-hud[data-wide="true"] .td-preview { order:2; flex:0 0 34%; height:auto; grid-template-columns:1fr; grid-template-rows:auto minmax(0,1fr); align-content:start; }
.td-hud[data-wide="true"] .td-preview-pic { width:100%; height:auto; max-width:none; }
.td-hud[data-wide="true"] .td-menu .td-preview-actions .btn { flex:1 1 0; }
.td-ground { --lab:84px; --gap:6px; display:grid; grid-template-columns:var(--lab) repeat(5, minmax(0,64px)); gap:var(--gap); align-items:center; justify-content:center; }
@supports (container-type:size) {
  .td-ground { grid-template-columns:var(--lab) repeat(5, min(calc((100cqw - var(--lab) - 5 * var(--gap)) / 5), calc(((100cqh - 5 * var(--gap)) / 6 - 8px) * 1.4))); }
}
.td-hud[data-narrow="true"] .td-ground { --lab:62px; --gap:4px; }
.td-hud[data-narrow="true"] .td-ground > span { font-size:9px; letter-spacing:0; }
.td-ground > span { font-size:11px; color:var(--dim); text-transform:uppercase; letter-spacing:.06em; }
.td-tile { position:relative; padding:3px; border-radius:8px; border:1px solid var(--glass-line); background:var(--panel-solid); color:var(--fg); font:inherit; cursor:pointer; min-height:44px; }
.td-tile .td-map { aspect-ratio:8 / 5; height:auto; }
.td-tile b { position:absolute; left:6px; top:5px; font-size:11px; text-shadow:0 1px 2px #000; }
.td-tile i { position:absolute; left:3px; right:3px; bottom:3px; padding:8px 0 3px; border-radius:0 0 3px 3px; background:linear-gradient(transparent, #000d); font-style:normal; font-size:11px; line-height:1; color:#ffd24a; display:flex; align-items:center; justify-content:center; pointer-events:none; }
.td-tile.selected { border-color:var(--neon); box-shadow:0 0 0 2px var(--neon); }
.td-tile.next:not(.selected) { border-color:#ffd24a; }
.td-tile.locked .td-map { opacity:.65; filter:saturate(.65); }
.td-tile.locked i { color:var(--dim); }
`;

const color = (e: Element) => `var(--td-${e})`;

type ScopeSize = { w: number; h: number };
/** The scope's inner size in CSS px when the HUD hasn't measured it yet (and in tests). */
export const SCOPE_DEFAULT: Record<'h' | 'v', ScopeSize> = { v: { w: 220, h: 94 }, h: { w: 260, h: 32 } };
const BLIP_MAX = { v: 17, h: 13 }, BOSS_SIZE = { v: 22, h: 16 };
export interface PlacedBlip { blip: RadarBlip; p: number; x: number; k: number }
/**
 * Lays the radar's blips out: `p` (0 = in reach, 1 = the far edge) comes from the arrival time and never moves;
 * across, each blip starts at a stable spot in its road's column and slides sideways, within the column, to the
 * nearest place where it doesn't overlap a blip already placed (the boss first, then older groups). When a column
 * is too crowded for that, it takes the spot with the most room.
 */
export function layoutRadar(r: RadarView, dir: 'h' | 'v', size: ScopeSize = SCOPE_DEFAULT[dir]): PlacedBlip[] {
  const cols = Math.max(1, r.roads), along = dir === 'v' ? size.h : size.w, across = dir === 'v' ? size.w : size.h;
  const colOf = (b: RadarBlip) => Math.min(b.lane < 0 ? b.key % cols : b.lane, cols - 1);
  const placed: Array<{ a: number; c: number; rad: number }> = [], out: PlacedBlip[] = [];
  const order = [...r.blips].sort((a, b) => Number(!!b.boss) - Number(!!a.boss) || a.key - b.key || a.lane - b.lane || a.etaS - b.etaS);
  for (const b of order) {
    const p = Math.min(1, Math.max(0, b.etaS / r.horizonS));
    const k = b.boss ? 1 : 0.3 + 0.7 * Math.sqrt(Math.min(1, b.hp / Math.max(1, r.scale)));
    const rad = (b.boss ? BOSS_SIZE[dir] * 0.55 : k * BLIP_MAX[dir] * 0.68), a = p * along;
    const col = colOf(b), lo = (col / cols) * across + Math.min(rad, across / cols / 2), hi = ((col + 1) / cols) * across - Math.min(rad, across / cols / 2);
    const jitter = b.boss ? 0 : (((b.key * 0.618034 + (b.lane + 1) * 0.37) % 1) - 0.5) * 0.6;
    const want = Math.min(hi, Math.max(lo, ((col + 0.5 + jitter) / cols) * across));
    const room = (c: number) => placed.reduce((m, q) => Math.min(m, Math.hypot(q.a - a, q.c - c) - q.rad - rad), Infinity);
    let best = want, bestRoom = room(want);
    if (bestRoom < 1) search: for (let d = 1; d <= hi - lo; d++) for (const c of [want - d, want + d]) {
      if (c < lo || c > hi) continue;
      const rm = room(c);
      if (rm >= 1) { best = c; break search; }
      if (rm > bestRoom) { best = c; bestRoom = rm; }
    }
    placed.push({ a, c: best, rad });
    out.push({ blip: b, p, x: across > 0 ? best / across : 0.5, k });
  }
  return out;
}

/**
 * The enemy radar (sim `radar`): one soft blip per spawn group, placed by when it comes into the turret's reach
 * (the base line) and across by which road it takes (Gliders share the road columns, with a chevron), sized by its
 * HP against the recent peak blip and laid out so blips don't overlap. A boss is a gold ringed blip; Stalkers cycle
 * colour. Every blip enters at the far edge.
 */
export function radarHtml(s: TdSnapshot, dir: 'h' | 'v', size?: ScopeSize, coach: Weapon | null = null): string {
  const r = s.radar;
  if (!r) return '';
  const lead = coachBrood(s), cue = coach && lead ? { el: lead, tint: color(lead) } : null;
  const horizon = r.horizonS, cols = Math.max(1, r.roads), cw = 1 / cols;
  const f3 = (n: number) => n.toFixed(3);
  const lanes = Array.from({ length: cols }, (_, i) => `<i class="td-rlane" style="--x:${f3((i + 0.5) * cw)};--w:${f3(cw * 0.8)}"></i>`).join('');
  const ticks = [30, 60].filter((x) => x < horizon).map((x) => `<i class="td-rtick" style="--p:${f3(x / horizon)}"><em>${x}s</em></i>`).join('');
  const blips = layoutRadar(r, dir, size).sort((a, b) => b.p - a.p).map(({ blip: b, p, x, k }) => {
    if (b.boss) return `<b class="td-blip boss ${b.color}" style="--p:${f3(p)};--x:${f3(x)}" title="Boss"></b>`;
    const heavy = b.lane >= 0 && (b.hp >= r.scale * 0.55 || (b.n <= 2 && b.hp >= r.scale * 0.35));
    return `<i class="td-blip ${b.color}${b.lane < 0 ? ' air' : ''}${heavy ? ' heavy' : ''}${cue && b.color === cue.el ? ' coach' : ''}" style="--p:${f3(p)};--x:${f3(x)};--k:${f3(k)}${cue && b.color === cue.el ? `;--coach:${cue.tint}` : ''}"></i>`;
  }).join('');
  const call = cue && coach ? `<b class="td-coach" style="--coach:${cue.tint}">${esc(coachCopy(cue.el, coach))}</b>`
    : `<b>${r.boss && r.boss.inS > 0 ? `Boss in ${Math.ceil(r.boss.inS)}s` : r.lead ? `${ELEMENT_NAME[r.lead]} leads` : 'Clear'}</b>`;
  const head = `<div class="td-radar-head"><small>${dir === 'h' ? `Incoming · ${horizon}s` : 'Incoming'}</small>${call}</div>`;
  const topAxis = `<span class="td-radar-axis"><small>+${horizon}s</small></span>`;
  const names = cols > 1 ? `<div class="td-radar-lanes">${Array.from({ length: cols }, (_, i) => `<small>Road ${i + 1}</small>`).join('')}</div>` : '';
  const foot = `<div class="td-radar-foot">${names}<small class="td-radar-reach">▼ in reach</small></div>`;
  return `<div class="td-radar ${dir}" role="img" aria-label="Enemy radar, next ${horizon} seconds, ${r.blips.length} groups incoming${r.lead ? `, ${ELEMENT_NAME[r.lead]} leads` : ''}">${head}`
    + `<div class="td-radar-well"><div class="td-scope">${lanes}${ticks}${dir === 'v' ? topAxis : ''}${blips}</div></div>${dir === 'v' ? foot : ''}</div>`;
}
// Snapshot strings are game-owned, but garage descriptions may contain a profile-derived value.
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Watts for a share of the rider's FTP, rounded to 5. */
const watts = (s: Pick<TdSnapshot, 'power'>, ftp: number) => Math.max(0, Math.round((ftp * s.power.ftpW) / 5) * 5);

/** Where the rider is against the selected tier, as one word to read at a glance plus its colour class. */
export function powerVerdict(s: TdSnapshot): { word: string; cls: 'under' | 'on' | 'over' | 'mount' } {
  if (s.swapLeft > 0) return { word: `Mounting ${Math.ceil(s.swapLeft)}s`, cls: 'mount' };
  const ps = powerState(s.power.nowFtp, s.tierFtp, s.power.cap);
  if (ps.state === 'under') return { word: `Push +${Math.max(5, watts(s, ps.gapFtp))} W`, cls: 'under' };
  if (ps.state === 'over' && s.tier < s.tierCount) return { word: 'Shift up', cls: 'over' };
  return { word: 'Full power', cls: 'on' };
}

/**
 * The power ladder: the five tiers as blocks along one watts bar (each block runs from its tier's rated watts to the
 * next tier's), the selected tier lit, the tier the wave calls for outlined in copper, and a needle at the rider's
 * watts. Keep the needle in the lit block: left of it the shots shrink, right of it you belong a tier up. The header
 * holds the − / + keys (the one toward the called tier glows), the tier and a one-word verdict.
 */
/** what each weapon counters (its button's underline) and its icon */
const ARM: Record<Weapon, { brood: Element; icon: string }> = {
  // Rotary minigun: receiver + sight + drum mag + 3 clamped barrels + staggered tracer burst (optically centred in 24×22)
  gatling: { brood: 'blue', icon: '<g transform="translate(.5 .4)"><path d="M2 6.8h4.2v6.4H2zM2.8 5.2h2.6v1.6H2.8z"/><circle cx="5" cy="15.1" r="2.4"/><rect x="6.8" y="5.8" width="11.2" height="1.7" rx=".6"/><rect x="6.8" y="9.1" width="11.6" height="1.7" rx=".6"/><rect x="6.8" y="12.4" width="11.2" height="1.7" rx=".6"/><rect x="10.4" y="4.9" width="1.6" height="10.1" rx=".6"/><rect x="15.1" y="4.9" width="1.6" height="10.1" rx=".6"/><rect x="19.4" y="6.6" width="2" height="1.4" rx=".6"/><rect x="19.1" y="9.3" width="2.9" height="1.5" rx=".6"/><rect x="19.4" y="12.1" width="2" height="1.4" rx=".6"/></g>' },
  // Lobbed fireball (↘): flaming orb leading down-right with glowing core cutout, sweeping flame tail, and ember sparks
  flame: { brood: 'red', icon: '<g transform="translate(24.9 1.2) scale(-1 1)"><path fill-rule="evenodd" d="M21.8 2.2c-3.4.4-6.5 1.7-9.1 3.7.6-1.3 1.4-2.5 2.7-3.5-3.6.3-6.9 2.1-8.9 5a5.9 5.9 0 0 0 .1 8.2 5.9 5.9 0 0 0 8.2.1c2.7-2 4.5-5.1 5-8.5-1 1.1-2.1 2-3.6 2.7 2-2.3 4.1-4.8 5.6-7.7zM8.4 14.2a2.5 2.5 0 1 1 3.6-3.6 2.5 2.5 0 0 1-3.6 3.6z"/><circle cx="20.2" cy="12.8" r="1.2"/><circle cx="6.2" cy="4.2" r="1"/></g>' },
  // Twin-rail accelerator: breech + coiled parallel rails + piercing high-velocity bolt
  rail: { brood: 'purple', icon: '<path d="M2 5.4h3.6v11.2H2z"/><rect x="6.2" y="5" width="10.4" height="2" rx=".6"/><rect x="6.2" y="15" width="10.4" height="2" rx=".6"/><rect x="8.4" y="4" width="1.5" height="3.4" rx=".5"/><rect x="12.2" y="4" width="1.5" height="3.4" rx=".5"/><rect x="8.4" y="14.6" width="1.5" height="3.4" rx=".5"/><rect x="12.2" y="14.6" width="1.5" height="3.4" rx=".5"/><path d="M6.2 10h11l-.8-2.1 5.6 3.1-5.6 3.1.8-2.1h-11z"/>' },
};
const ARM_KEY: Record<Weapon, string> = { gatling: 'Y', flame: 'Z', rail: 'B' };
/** the weapon icons: tap one to mount it (the mounted one lit, a mount in progress filling; `coach`: the counter the shell's Coach points at) */
export function armsHtml(s: TdSnapshot, coach: Weapon | null = null): string {
  return `<div class="td-arms" role="group" aria-label="Weapons">${WEAPONS.map((w) => {
    const on = s.weapon === w, mounting = on && s.swapLeft > 0, fill = mounting ? 1 - s.swapLeft / Math.max(1e-3, s.swapS) : (w === 'rail' && on && s.railProgress < 1 ? s.railProgress : 0);
    return `<button class="td-arm${on && !mounting ? ' on' : ''}${coach === w && !on ? ' coach' : ''}" style="--arm:${color(ARM[w].brood)}" data-command="weapon" data-weapon="${w}" aria-pressed="${on}" aria-label="${WEAPON_NAME[w]}, strong vs ${ELEMENT_NAME[ARM[w].brood]}${mounting ? ', mounting' : ''}">`
      + `${fill > 0.01 ? `<i style="width:${(fill * 100).toFixed(0)}%"></i>` : ''}<span class="td-arm-key" aria-hidden="true">${ARM_KEY[w]}</span><svg viewBox="0 0 24 22" fill="currentColor" aria-hidden="true">${ARM[w].icon}</svg></button>`;
  }).join('')}</div>`;
}
/** `shiftK`: 1 right after a shift, easing to 0 (the tier name flashes and pops so the shift reads before the trainer eases) */
export function tierHtml(s: TdSnapshot, shiftK = 0): string {
  const r = s.power.rated, cap = s.power.cap, call = s.suggestedTier, v = powerVerdict(s);
  const lo = r[0], hi = r[r.length - 1] * cap, span = hi - lo;
  const pct = (ftp: number) => `${(Math.min(1, Math.max(0, (ftp - lo) / span)) * 100).toFixed(1)}%`;
  const blocks = r.map((rated, i) => {
    const t = i + 1, end = i + 1 < r.length ? r[i + 1] : hi;
    const cls = `${t === s.tier ? 'on' : ''}${t === call ? ' call' : ''}`.trim();
    return `<span${cls ? ` class="${cls}"` : ''} style="left:${pct(rated)};width:calc(${pct(end)} - ${pct(rated)})">${roman(t)}</span>`;
  }).join('');
  const key = (step: -1 | 1) => `<button class="td-key${(step > 0 ? call > s.tier : call < s.tier) ? ' cue' : ''}" data-command="tier" data-step="${step}" aria-label="Tier ${step > 0 ? 'up' : 'down'}">${step > 0 ? '+' : '−'}</button>`;
  return `<div class="td-tier ${v.cls}" aria-label="Tier ${roman(s.tier)} of ${s.tierCount}: ${v.word}${call !== s.tier ? `, the wave calls for ${roman(call)}` : ''}">`
    + `<div class="td-tier-head">${key(-1)}<b class="td-tier-name"${shiftK > 0.01 ? ` style="--shift:${shiftK.toFixed(2)}"` : ''}>Tier ${roman(s.tier)}</b>${key(1)}</div>`
    + `<div class="td-ladder" role="meter" aria-label="Your watts on the tier ladder" aria-valuemin="${watts(s, lo)}" aria-valuemax="${watts(s, hi)}" aria-valuenow="${watts(s, s.power.nowFtp)}">${blocks}`
    + `<b class="td-needle" style="left:${pct(s.power.nowFtp)}"></b></div>`
    + `<div class="td-tier-foot"><strong class="td-verdict">${esc(v.word)}</strong><span>${watts(s, s.power.nowFtp)} W</span></div></div>`;
}

/**
 * Under the ladder: the selected tier's target (watts at the gearbox cadence) and what the next tier adds; the
 * Railgun adds its charge (one full piercing pulse each time it fills).
 */
export function guideHtml(s: TdSnapshot, full = true): string {
  const target = `${watts(s, s.tierFtp)}+ W · ${s.power.refRpm} rpm`;
  const next = s.tier < s.tierCount ? `${roman(s.tier + 1)}: ${tierGain(s.weapon, s.tier, s.tier + 1)}` : 'Top tier';
  const rail = s.weapon === 'rail'
    ? `<div class="td-charge${s.railProgress >= 1 ? ' ready' : ''}" title="The Railgun banks your watts and fires one full piercing pulse each time it is charged"><i style="width:${(s.railProgress * 100).toFixed(0)}%"></i><span>${s.railProgress >= 1 ? 'Pulse ready' : `Charging ${Math.floor(s.railProgress * 100)}%`}</span></div>`
    : '';
  return `<div class="td-guide">${rail}<p class="td-gain"><b>${esc(target)}</b>${full ? ` · ${esc(next)}` : ''}</p></div>`;
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
/**
 * The boss health bar along the top of the field: its name and phase, HP in its colour with a notch at each phase
 * gate, purple's plates as a thin band on top, a gold flash while it is Exposed, and how long until it breaks through.
 */
export function bossBarHtml(b: NonNullable<TdSnapshot['boss']>): string {
  const notches = Array.from({ length: b.phaseCount - 1 }, (_, i) => `<s style="--at:${((i + 1) / b.phaseCount).toFixed(3)}"></s>`).join('');
  const state = b.exposed ? `Exposed · ${Math.ceil(b.windowLeftS)}s · tier V` : b.telegraph ? `Opening in ${Math.ceil(b.windowLeftS)}s`
    : b.pending ? `Phase ${b.phase + 1} in ${Math.ceil(b.countdownS)}s` : `Phase ${b.phase}/${b.phaseCount}`;
  const escape = b.escapeS > 0 ? ` · breaks through in ${b.escapeS < 60 ? `${Math.ceil(b.escapeS)}s` : mmss(b.escapeS)}` : '';
  return `<div class="td-bb-head"><b>${esc(b.name)}</b><small>${esc(state + escape)}</small></div>`
    + `<div class="td-bb-track" role="progressbar" aria-label="${esc(b.name)} health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(b.hp * 100)}">`
    + `<i style="--k:${b.hp.toFixed(4)}"></i>${b.shield > 0 ? `<u style="--k:${b.shield.toFixed(3)}"></u>` : ''}${notches}</div>`;
}

export class TdHud {
  readonly root = document.createElement('div');
  private status = this.box('td-status panel');
  private ride = this.box('td-ride panel');
  private current = this.box('td-current panel');
  private event = this.box('td-event');
  private bossBar = this.box('td-bossbar');
  private objective = this.box('td-objective panel');
  private menuStage = this.box('td-menu-stage');
  private menu = (() => { const el = document.createElement('div'); el.className = 'td-menu panel'; this.menuStage.append(el); return el; })();
  private loadingCard = this.box('td-loading');
  /** Level pictures for the menus and the loading card (the renderer's LevelArt). */
  art?: ArtLookup;
  private markup = new WeakMap<HTMLElement, string>();
  /** The counter weapon while the shell's Coach shows the wrong-weapon nudge (TdRenderer.coach), else null. */
  coachWeapon: Weapon | null = null;
  /** the sim's input epoch at the last update (weapon presses carry it, as the shell's buttons did) */
  private epoch = 0;

  constructor(private send?: (a: unknown) => void, retry?: () => void) {
    this.root.className = 'td-hud';
    const style = document.createElement('style'); style.textContent = CSS + THEME_CSS; this.root.append(style);
    this.root.addEventListener('pointerdown', this.onSwipeStart);
    // live-HUD buttons act on press (watts/clock redraw often; a click could land on a replaced node)
    const fireLive = (b: HTMLElement) => {
      const cmd = b.dataset.command;
      if (cmd === 'weapon') this.send?.({ type: 'weapon', weapon: b.dataset.weapon, epoch: this.epoch });
      else if (cmd === 'tier') this.send?.({ type: Number(b.dataset.step) > 0 ? 'tierUp' : 'tierDown' });
    };
    this.root.addEventListener('pointerdown', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-command="weapon"], [data-command="tier"]');
      if (b) { e.preventDefault(); fireLive(b); }
    });
    this.root.addEventListener('keydown', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-command="weapon"], [data-command="tier"]');
      if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fireLive(b); }
    });
    this.root.addEventListener('pointerup', this.onSwipeEnd);
    this.root.addEventListener('pointercancel', () => { this.swipe = null; });
    this.root.addEventListener('keydown', e => { // the cards are role=button divs (they hold ◀ ▶ buttons)
      const el = e.target as HTMLElement;
      if ((e.key === 'Enter' || e.key === ' ') && el.getAttribute?.('role') === 'button') { e.preventDefault(); el.click(); }
    });
    this.root.addEventListener('click', e => {
      if (this.swiped) { this.swiped = false; e.preventDefault(); e.stopPropagation(); return; } // the click that ends a swipe
      const button = (e.target as HTMLElement).closest<HTMLElement>('[data-command]');
      if (!button || (button as HTMLButtonElement).disabled) return;
      const index = Number(button.dataset.index);
      if (button.dataset.command === 'retryLoad') retry?.();
      if (button.dataset.command === 'bail') this.send?.({ type: 'bail' });
      if (button.dataset.command === 'garageRow') this.send?.({ type: 'garageRow', row: index });
      if (button.dataset.command === 'quickReroll') this.send?.({ type: 'quickReroll' });
      if (button.dataset.command === 'garageStep') this.send?.({ type: 'garageStep', row: index, step: Number(button.dataset.step) });
      if (button.dataset.command === 'levelTile') this.send?.({ type: 'levelTile', index });
      if (button.dataset.command === 'levelStart') this.send?.({ type: 'levelStart' });
      if (button.dataset.command === 'levelBack') this.send?.({ type: 'levelBack' });
    });
  }

  private swipe: { id: number; x: number; y: number; el: HTMLElement } | null = null;
  private swiped = false;
  /** A sideways swipe on a card or the level picture steps it (left = next), like ◀ ▶. */
  private onSwipeStart = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-swipe]');
    this.swipe = el && !(e.target as HTMLElement).closest('.td-step') ? { id: e.pointerId, x: e.clientX, y: e.clientY, el } : null;
  };
  private onSwipeEnd = (e: PointerEvent) => {
    const sw = this.swipe; this.swipe = null;
    if (!sw || sw.id !== e.pointerId) return;
    const s = swipeStep(e.clientX - sw.x, e.clientY - sw.y);
    if (!s) return;
    this.swiped = true; setTimeout(() => { this.swiped = false; }, 400);
    const index = Number(sw.el.dataset.index);
    if (sw.el.dataset.swipe === 'garageStep') this.send?.({ type: 'garageStep', row: index, step: s });
    else if (sw.el.dataset.swipe === 'levelTile') {
      const to = index + s;
      if (to >= 0 && to <= Number(sw.el.dataset.max)) this.send?.({ type: 'levelTile', index: to });
    }
  };

  private box(className: string) {
    const el = document.createElement('div'); el.className = `td-box ${className}`; this.root.append(el); return el;
  }
  private place(el: HTMLElement, b: Box) {
    Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  }
  private scope: Partial<Record<'h' | 'v', ScopeSize>> = {};
  private html(el: HTMLElement, html: string) {
    if (this.markup.get(el) === html) return;
    const focused = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
    const scroll = el.scrollTop;
    el.innerHTML = html; this.markup.set(el, html);
    // the radar lays blips out in real pixels: remember its scope's size for the next frame
    for (const sc of el.querySelectorAll<HTMLElement>('.td-radar > .td-radar-well > .td-scope')) {
      const dir = sc.closest('.td-radar')!.classList.contains('v') ? 'v' : 'h';
      if (sc.clientWidth > 0 && sc.clientHeight > 0) this.scope[dir] = { w: sc.clientWidth, h: sc.clientHeight };
    }
    if (focused?.command) el.querySelector<HTMLElement>(`[data-command="${focused.command}"]${focused.index === undefined ? '' : `[data-index="${focused.index}"]`}`)?.focus({ preventScroll: true });
    el.scrollTop = scroll;
  }
  resize(L: TdLayout, W: number) {
    this.root.dataset.narrow = String(W < NARROW_W);
    this.root.dataset.wide = String(L.field.turned);
    this.root.dataset.column = String(L.column);
    this.root.dataset.short = String(L.short);
    this.root.dataset.compact = String(L.short);
    this.root.dataset.objectiveCompact = String(!!L.objective && L.objective.h < 280);
    for (const [el, box] of [[this.status, L.status], [this.ride, L.ride], [this.current, L.current], [this.event, L.brood], [this.bossBar, L.bossBar], [this.menuStage, L.garage], [this.loadingCard, L.garage]] as const) this.place(el, box);
    if (L.objective) this.place(this.objective, L.objective);
  }
  render(s: TdSnapshot, L: TdLayout, W: number, loading: LoadingView | null = null, extras: HudExtras = {}) {
    this.resize(L, W);
    const art = this.art;
    this.loadingCard.hidden = !loading;
    if (loading) {
      this.html(this.loadingCard, loading.failed
        ? `<div class="td-loading-card panel" role="alert"><p>The battlefield could not load.</p><button class="btn" data-command="retryLoad">Retry</button><button class="btn" data-command="bail">Back to ride select</button></div>`
        : loadingHtml(s, art));
      const p = Math.max(0, Math.min(1, loading.progress)), bar = this.loadingCard.querySelector<HTMLElement>('.td-loading-bar');
      if (bar) {
        bar.setAttribute('aria-valuenow', String(Math.round(p * 100)));
        (bar.firstElementChild as HTMLElement).style.width = `${Math.max(4, p * 100).toFixed(1)}%`;
        const status = this.loadingCard.querySelector('.td-loading-status')!;
        status.firstElementChild!.textContent = `${loadingStage(p)}…`; status.lastElementChild!.textContent = `${Math.round(p * 100)}%`;
      }
    }
    const run = s.phase === 'run' && !loading, bd = s.brood;
    this.epoch = s.inputEpoch;
    for (const el of [this.status, this.ride, this.current]) el.hidden = !run;
    const pct = (n: number) => `${Math.max(0, Math.min(100, n * 100))}%`;
    const f = s.flow;
    const roundLbl = f && f.stage !== 'warm-up' ? `ROUND ${f.set}${f.sets ? `<small>/${f.sets}</small>` : ''}` : 'WARM-UP';
    const roundSub = s.lull > 0 ? `${Math.ceil(s.lull)}s` : f ? `${Math.ceil(f.leftS)}s` : '';
    this.html(this.status,
      `<div class="td-stat"><b>${roundLbl}</b>${roundSub ? `<small>${roundSub}</small>` : ''}</div>`
      + `<i class="td-div" aria-hidden="true"></i>`
      + `<div class="td-stat td-hp ${s.baseHp / s.baseMaxHp < .25 ? 'low' : ''}"><b>${Math.ceil(s.baseHp)}</b><div class="bar"><i style="width:${pct(s.baseHp / s.baseMaxHp)}"></i></div></div>`
      + `<i class="td-div" aria-hidden="true"></i>`
      + `<div class="td-stat td-scrap"><b>${s.scrap}</b><small>Scrap</small></div>`);
    const bk = extras.bike ?? { watts: watts(s, s.power.nowFtp), rpm: Math.round(s.power.cadence), hr: null, elapsedS: s.t };
    const hrHtml = bk.hr != null && bk.hr > 0 ? `<span class="td-hr" aria-label="Heart rate ${Math.round(bk.hr)} bpm">${Math.round(bk.hr)}<small>♥</small></span><i class="td-div" aria-hidden="true"></i>` : '';
    this.html(this.ride, `<div class="td-ride-vals">${hrHtml}<span class="td-time" aria-label="Ride time">${mmss(Math.max(0, bk.elapsedS))}</span></div>`);

    this.current.style.setProperty('--brood', color(bd.color));
    const incoming = bd.countdownS > 0;
    this.current.classList.toggle('incoming', incoming);
    const counters = ELEMENT_NAME[WEAPON_ELEMENT[s.weapon]];
    const wSub = s.weapon === 'rail'
      ? (s.railProgress >= 1 ? '<small class="ready">Pulse ready</small>' : `<small>Charge ${Math.floor(s.railProgress * 100)}%</small>`)
      : `<small>vs ${counters}</small>`;
    const r = s.power.rated, cap = s.power.cap, call = s.suggestedTier, v = powerVerdict(s);
    const lo = r[0], hi = r[r.length - 1] * cap, span = hi - lo;
    const pPct = (ftp: number) => `${(Math.min(1, Math.max(0, (ftp - lo) / span)) * 100).toFixed(1)}%`;
    const blocks = r.map((rated, i) => {
      const t = i + 1, end = i + 1 < r.length ? r[i + 1] : hi;
      const cls = `${t === s.tier ? 'on' : ''}${t === call ? ' call' : ''}`.trim();
      return `<span${cls ? ` class="${cls}"` : ''} style="left:${pPct(rated)};width:calc(${pPct(end)} - ${pPct(rated)})">${roman(t)}</span>`;
    }).join('');
    const tKey = (step: -1 | 1) => `<button class="td-key${(step > 0 ? call > s.tier : call < s.tier) ? ' cue' : ''}" data-command="tier" data-step="${step}" aria-label="Tier ${step > 0 ? 'up' : 'down'}">${step > 0 ? '+' : '−'}</button>`;
    const rpmOk = bk.rpm >= Math.max(50, s.power.refRpm - 10) && bk.rpm <= s.power.refRpm + 20;
    const shiftK = extras.shiftK ?? 0;
    const radarBay = incoming
      ? `<div class="td-bay td-bay-radar"><div class="td-bay-head"><small>Next wave</small><b>${esc(flowLabel(s))}</b></div><div class="td-bay-track"><div class="td-countdown-well"><strong class="td-count">${Math.ceil(bd.countdownS)}s</strong><small>get ready</small></div></div></div>`
      : `<div class="td-bay td-bay-radar"><div class="td-next">${radarHtml(s, 'h', this.scope.h, this.coachWeapon)}</div></div>`;
    this.html(this.current,
      `<div class="td-bay td-bay-arms"><div class="td-brood"><div class="td-bay-head"><b>${WEAPON_NAME[s.weapon]}</b>${wSub}</div><div class="td-bay-track">${run ? armsHtml(s, this.coachWeapon) : ''}</div></div></div>`
      + `<div class="td-bay td-bay-power" data-verdict="${v.cls}" aria-label="Tier ${roman(s.tier)} of ${s.tierCount}: ${v.word}">`
      + `<div class="td-bay-head"><span class="td-metrics"><strong class="td-watts">${Math.round(bk.watts)} W</strong><span class="td-rpm${rpmOk ? ' ok' : ''}">${Math.round(bk.rpm)} rpm</span></span>`
      + `<span class="td-tier-meta"><b class="td-tier-name"${shiftK > 0.01 ? ` style="--shift:${shiftK.toFixed(2)}"` : ''}>Tier ${roman(s.tier)}</b><small aria-hidden="true">·</small><strong class="td-verdict">${esc(v.word)}</strong></span></div>`
      + `<div class="td-bay-track">${tKey(-1)}<div class="td-ladder" role="meter" aria-label="Your watts on the tier ladder" aria-valuemin="${watts(s, lo)}" aria-valuemax="${watts(s, hi)}" aria-valuenow="${watts(s, s.power.nowFtp)}">${blocks}<b class="td-needle" style="left:${pPct(s.power.nowFtp)}"></b></div>${tKey(1)}</div></div>`
      + radarBay);
    const boss = s.boss, bn = s.banner;
    let headline = '', sub = '';
    if (boss) {
      headline = boss.pending ? `Phase ${boss.phase + 1} in ${Math.ceil(boss.countdownS)}s` : boss.charge === 'warn' ? 'Emberglut charge incoming' : boss.charge === 'on' ? 'Emberglut charging' : boss.exposed ? `Exposed · ${Math.ceil(boss.windowLeftS)}s` : boss.telegraph ? `Sprint in ${Math.ceil(boss.windowLeftS)}s` : '';
      sub = boss.pending ? BOSS_ESCALATION[boss.color] : boss.charge ? 'Tier IV+ fire bogs the charge down' : 'Shift to V or sprint for ×1.5 damage';
    }
    const intro = s.fx.some((f) => f.kind === 'bossIntro' && s.t - f.t0 < f.life); // the canvas name card owns this moment
    this.bossBar.hidden = !run || !boss || boss.id === 0 || !!s.workshop;
    if (boss && boss.id) {
      this.bossBar.className = `td-box td-bossbar ${boss.color}${boss.exposed ? ' exposed' : boss.telegraph ? ' telegraph' : ''}`;
      this.html(this.bossBar, bossBarHtml(boss));
    }
    const tip = extras.tip && s.flow?.stage !== 'boss' ? extras.tip : null;
    if (!headline && tip) { headline = tip.title; sub = tip.target; }
    if (!headline && bn && s.t - bn.t0 < 4 && !intro) { headline = bn.text; sub = bn.sub; }
    this.event.hidden = !!L.objective || !run || incoming || !!s.workshop || !headline;
    this.html(this.event, `<b>${esc(headline)}</b><span>${esc(sub)}</span>`);
    this.objective.hidden = !L.objective || !run || !!s.workshop;
    if (L.objective) {
      const o = tip ? { label: 'Tip', title: tip.title, target: tip.target, detail: tip.detail, progress: undefined } : rideObjective(s);
      this.html(this.objective, `<div class="td-objective-main">${o.label ? `<small>${esc(o.label)}</small>` : ''}<h3>${esc(o.title)}</h3><p>${esc(o.target)}</p>${o.progress === undefined ? '' : `<div class="bar" role="progressbar" aria-label="Effort progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(o.progress * 100)}"><i style="width:${pct(o.progress)}"></i></div>`}<p class="td-objective-detail">${esc(o.detail)}</p></div>${radarHtml(s, 'v', this.scope.v, this.coachWeapon)}`);
    }
    this.menuStage.hidden = !s.garage;
    this.menu.hidden = !s.garage;
    if (s.garage) {
      const gv = s.garage;
      const sel = this.menu.querySelector<HTMLElement>('.selected');
      const previous = sel ? `${sel.dataset.command === 'levelTile' ? 'L' : ''}${sel.dataset.index}` : undefined;
      const auto = gv.breatherLeft > 0 ? `Take a breather · ${Math.ceil(gv.breatherLeft)}s` : `Pedal to start in ${Math.ceil(gv.autoLeft)}s`;
      const head = `<header><h2>${esc(gv.title)}</h2><b>${gv.stars}★</b></header><p>${esc(gv.subtitle)}</p>`;
      const results = gv.rows.some((r) => r.kind === 'next' || r.kind === 'finish');
      const body = gv.page === 'campaign'
        ? `<small><span data-countdown></span> · ◀▶▲▼ choose · A ride · B back</small>${levelSelectHtml(gv, art)}`
        : results
          ? `<small><span data-countdown></span> · ▲▼ choose · A select · B start</small>${gv.rows.map((r, i) => `<button class="btn ${i === gv.sel ? 'selected' : ''}" data-command="garageRow" data-index="${i}"><span>${esc(r.name)}<small>${esc(r.desc)}</small></span></button>`).join('')}${extras.perf ? `<small class="td-perf">${esc(extras.perf)}</small>` : ''}`
          : `<small><span data-countdown></span> · ▲▼ choose · A select · B start</small>${modesHtml(gv, { quick: s.nextMaps?.[0] && knownLevel(s.nextMaps[0]), endless: s.nextMaps?.[1] && knownLevel(s.nextMaps[1]) }, art)}`;
      this.menu.classList.toggle('td-campaign', gv.page === 'campaign');
      this.html(this.menu, head + body);
      const countdown = this.menu.querySelector('[data-countdown]')!;
      if (countdown.textContent !== auto) countdown.textContent = auto;
      const now = gv.page === 'campaign' ? `L${gv.levelSel}` : String(gv.sel);
      if (previous !== now) this.menu.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    }
  }
}

/** A finished drag as a step: a mostly sideways move of 40+ px; left = next (+1), right = previous (-1), else 0. */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  return Math.abs(dx) >= 40 && Math.abs(dx) > 1.5 * Math.abs(dy) ? (dx < 0 ? 1 : -1) : 0;
}

/** What the loading card says about where the work is. */
export function loadingStage(progress: number): string {
  return progress < 0.4 ? 'Preparing the terrain and aliens' : progress < 0.6 ? 'Raising the outpost' : progress < 1 ? 'Preparing weapons and lighting' : 'Waking the hive';
}
/** The card over the menu while a level's art is made: its picture, name, facts and a progress bar (set live by render). */
export function loadingHtml(s: TdSnapshot, art?: ArtLookup): string {
  const l = s.level, run = s.run;
  const kicker = run ? (run.kind === 'campaign' ? 'Campaign' : 'Quick Ride') : 'Endless';
  const facts = run ? `${run.minutes} min · ${run.waves} waves · ${l.pads.length} pads · ${styleName(l.roadStyle ?? '')} road`
    : `Sets forever · ${l.pads.length} pads${l.roadStyle ? ` · ${styleName(l.roadStyle)} road` : ''}`;
  const name = run?.name ?? l.name;
  return `<div class="td-loading-card panel" role="status" aria-live="polite"><div class="td-loading-art">${levelImage(l, art)}</div>`
    + `<small>${esc(kicker)} · next up</small><h2>${esc(name)}</h2><p>${esc(facts)}</p>`
    + `<div class="td-loading-bar" role="progressbar" aria-label="Preparing the level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:4%"></i></div>`
    + `<div class="td-loading-status"><b>${loadingStage(0)}…</b><span>0%</span></div><button class="btn" data-command="bail">Back to ride select</button></div>`;
}

/** The brood the turret should answer (the sim's wrong-weapon nudge uses the same rule): a live boss's colour, else the radar's lead. */
export function coachBrood(s: Pick<TdSnapshot, 'boss' | 'radar'>): Element | null {
  return s.boss && s.boss.id ? s.boss.color : s.radar?.lead ?? null;
}
/** The radar header while the wrong-weapon nudge shows: "ORANGE leads · FIREBALL ✓". */
export function coachCopy(el: Element, w: Weapon): string { return `${ELEMENT_NAME[el].toUpperCase()} leads · ${WEAPON_NAME[w].toUpperCase()} ✓`; }

export function matchupCopy(s: Pick<TdSnapshot, 'matchup'>, element: Element): string {
  const strong = WEAPONS.reduce((a, b) => s.matchup[b][element] > s.matchup[a][element] ? b : a);
  const resisted = WEAPONS.reduce((a, b) => s.matchup[b][element] < s.matchup[a][element] ? b : a);
  return `${ELEMENT_NAME[element].toUpperCase()} BROOD · ${WEAPON_NAME[strong].toUpperCase()} ✓ · ${WEAPON_NAME[resisted].toUpperCase()} ✗`;
}
