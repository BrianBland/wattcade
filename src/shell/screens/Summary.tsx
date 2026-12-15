import { PixelIcon } from '../chrome/PixelIcon';
import '../chrome/chrome.css';
import { ChromeHints } from '../chrome/ChromeHints';
import { unitsFor } from '../../units';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Profile, SessionRecord } from '../../contracts';
import { item } from '../../cosmetics/catalog';
import { riderLook } from '../../cosmetics/unlocks';
import type { Slot } from '../../cosmetics/types';
import { ItemArt } from '../components/RiderAvatar';
import type { AwardView } from '../types';
import { UiPanel, UiProgress } from '../../ui';
import { Btn, Stat, ZoneBar } from '../components/Bits';
import { CountUp } from '../components/ui';
import { downsample, formatDuration } from '../format';
import { summaryRows, type SummaryDisplay } from '../summaryDisplay';
import { gameDetail } from '../gameDetail';
import { GameDetailSection } from '../game/GameDetailView';
import { levelView } from '../services';
import { durationLabel, powerCurve } from '../../progression/powerProfile';
import { getGame } from '../../games/registry';
import { ZONE_COLORS } from '../hud/zoneMath';
import { play } from '../../audio/sfx';
import { onMenuPress } from '../menuInput';
import { useMenuNav } from '../useMenuNav';

const N = 120;
/** New achievements listed one by one; the rest are summed up. */
const MAX_ACH = 6;
/** Power bars coloured by zone + HR line over the ride. */
function RideChart({ record, ftp }: { record: SessionRecord; ftp: number }) {
  const pw = downsample(record.samples.map((s) => s.power), N) as Array<number | null>;
  const hr = downsample(record.samples.map((s) => s.hr), N);
  if (pw.length < 2) return null;
  const maxP = Math.max(1.6 * ftp, ...pw.map((p) => p ?? 0));
  const hs = hr.filter((h): h is number => h != null), lo = Math.min(...hs, 200) - 5, hi = Math.max(...hs, 60) + 5;
  const w = 100 / pw.length;
  const zone = (p: number) => { const f = p / ftp; return f < 0.55 ? 0 : f < 0.75 ? 1 : f < 0.9 ? 2 : f < 1.05 ? 3 : 4; };
  const hrPts = hr.map((h, i) => (h == null ? null : `${(i + 0.5) * w},${40 - ((h - lo) / (hi - lo)) * 38}`)).filter(Boolean).join(' ');
  return (
    <svg class="ride-chart" viewBox="0 0 100 40" preserveAspectRatio="none">
      {pw.map((p, i) => p == null ? null : <rect x={i * w} y={40 - (p / maxP) * 40} width={w * 0.85} height={(p / maxP) * 40} fill={ZONE_COLORS[zone(p)]} />)}
      {hrPts && <polyline points={hrPts} fill="none" stroke="#fff" stroke-width="1.6" vector-effect="non-scaling-stroke" />}
    </svg>
  );
}

/** Staged reveal: stats -> chart & zones -> rewards (XP count-up, bar fill, level-up, achievements). */
export function Summary({ record, award, xpAfter, ftp, profile, onDone }: { record: SessionRecord; award: AwardView; xpAfter: number; ftp: number; profile?: Profile | null; onDone: () => void }) {
  useMenuNav(1, 1, onDone, onDone);
  const scroller=useRef<HTMLDivElement>(null);
  useEffect(()=>onMenuPress(p=>{const el=scroller.current;if(!el)return;if(p.has('down'))el.scrollBy({top:el.clientHeight*.6,behavior:'smooth'});if(p.has('up'))el.scrollBy({top:-el.clientHeight*.6,behavior:'smooth'});}),[]);
  const s = record.stats;
  const units = unitsFor(profile);
  const game = getGame(record.gameId);
  const gameRows = summaryRows(record.gameSummary, (game as { summaryDisplay?: SummaryDisplay } | undefined)?.summaryDisplay, units);
  // The game's own detail panel (e.g. Spin-Fu's Studio Wall), from the save as the ride ended, under the stats.
  const detail = gameDetail(game);
  const warm = record.gameId === 'warmup';
  const leveled = award.levelAfter > award.levelBefore;
  const before = levelView(Math.max(0, xpAfter - award.xpGained)), after = levelView(xpAfter);
  const [bar, setBar] = useState(leveled ? 0 : before.progress);
  const shownAch = award.newAchievements.slice(0, MAX_ACH), moreAch = award.newAchievements.length - shownAch.length;
  const gearAt = 2800 + shownAch.length * 500;
  useEffect(() => {
    const ts = [
      setTimeout(() => { play('reward'); setBar(after.progress); }, 1300),
      leveled ? setTimeout(() => play('levelup'), 2300) : 0,
      ...award.newAchievements.slice(0, MAX_ACH).map((_a, i) => setTimeout(() => play('unique'), 2600 + i * 500)),
    ];
    return () => ts.forEach((t) => t && clearTimeout(t));
  }, []);
  const est = profile ? powerCurve(profile).ftpEstimate : null;
  const ftpHint = profile && est && est > profile.ftp ? `Your 20 min best suggests an FTP of ${est} W (you have ${profile.ftp} W). Update it in Rider settings.` : '';
  const stats: Array<[string, number, (n: number) => string]> = [
    ['Duration', record.durationS, formatDuration], ['Avg power', s.avgPower, (n) => `${Math.round(n)} W`],
    ['Max power', s.maxPower, (n) => `${Math.round(n)} W`], ['Energy', s.kj, (n) => `${Math.round(n)} kJ`],
    ['Avg HR', s.avgHr ?? NaN, (n) => (Number.isFinite(n) ? `${Math.round(n)} bpm` : '--')], ['Sprints', s.sprints, (n) => String(Math.round(n))],
  ];
  return (
    <div class="screen chrome-ui summary" ref={scroller}>
      <div class="screen-head chrome-head">
        <div><div class="chrome-eyebrow">YOUR RIDE / COMPLETE</div><h1>{warm ? 'Warm-up done' : 'Ride complete'}</h1><div class="sub">{game?.title ?? record.gameId}</div></div>
        <span class="spacer" />
        <Btn primary focused onClick={onDone}>{award.newItems.length ? 'View new gear →' : award.picks > 0 ? 'Choose reward →' : 'Continue →'}</Btn>
      </div>
      <div class="summary-grid">
        <UiPanel class="panel summary-ride">
          <div class="stats">{stats.map(([l, v, f], i) => <Stat label={l} value={<CountUp to={v} format={f} delayMs={i * 80} />} delayMs={i * 80} />)}</div>
          <h2 class="gap-top">Your ride</h2>
          <div class="reveal" style={{ animationDelay: '500ms' }}><RideChart record={record} ftp={ftp} /><ZoneBar zoneSeconds={s.zoneSeconds} /></div>
          {(award.powerBests?.length ?? 0) > 0 && <>
            <h2 class="gap-top">New power bests</h2>
            <div class="stats compact power-bests">{award.powerBests!.map((b, i) => <Stat label={`${b.allTime ? 'Best ever' : 'Best lately'} · ${durationLabel(b.durationS)}`} value={b.prevW > 0 ? `${b.w} W (+${b.w - b.prevW})` : `${b.w} W`} delayMs={650 + i * 60} />)}</div>
            {ftpHint && <div class="dim small">{ftpHint}</div>}
          </>}
          {gameRows.length > 0 && <>
            <h2 class="gap-top">{warm ? 'Route' : 'Game'}</h2>
            <div class="stats compact">{gameRows.map((r, i) => <Stat label={r.label} value={r.value} delayMs={700 + i * 60} />)}</div>
          </>}
        </UiPanel>
        <UiPanel class="panel rewards reveal" style={{ animationDelay: '1100ms' }}>
          <h2>Rewards</h2>
          <div class="xp-gain">+<CountUp to={award.xpGained} delayMs={1300} ms={1100} tick /> XP</div>
          <div class="row"><b>Level {after.level}</b><span class="spacer" /><span class="dim">{Math.round(after.xp)} / {after.nextXp}</span></div>
          <UiProgress class="bar big" value={bar} label="Level progress"/>
          {leveled && <div class="levelup reveal" style={{ animationDelay: '2300ms' }}>LEVEL UP! {award.levelBefore} → {award.levelAfter}</div>}
          {shownAch.map((a, i) => <div class="badge on reveal" style={{ animationDelay: `${2600 + i * 500}ms` }}><span class="medal"><PixelIcon kind="trophy"/></span><b>{a.name}</b></div>)}
          {moreAch > 0 && <div class="dim reveal" style={{ animationDelay: `${2600 + shownAch.length * 500}ms` }}>+{moreAch} more achievements</div>}
          {award.newItems.length > 0 && <div class="new-gear reveal" style={{ animationDelay: `${gearAt}ms` }}>
            <h2>New gear</h2>
            <div class="gear-row">{award.newItems.slice(0, 8).map((g) => {
              const it = item(g.slot as Slot, g.id);
              return <div class="gear">{it && it.slot !== 'title' && profile ? <ItemArt it={it} base={riderLook(profile)} size="thumb" still road={false} /> : <div class="title-tile">{g.name}</div>}<small>{g.name}</small></div>;
            })}</div>
            {award.newItems.length > 8 && <div class="dim small">+{award.newItems.length - 8} more in your Locker</div>}
          </div>}
          {award.picks > 0 && <div class="levelup reveal" style={{ animationDelay: `${gearAt + 300}ms` }}>A reward pick is waiting.</div>}
        </UiPanel>
      </div>
      {detail && game && <GameDetailSection game={game} detail={detail} gameData={profile?.gameData?.[game.id]} ride={record} delayMs={900} />}
      <ChromeHints hints={[['a', 'Continue']]} />
    </div>
  );
}
