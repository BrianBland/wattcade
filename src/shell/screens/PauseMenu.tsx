import '../chrome/chrome.css';
import { ChromeHints } from '../chrome/ChromeHints';
import type { GameMenuAction, TipsLevel } from '../../contracts';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Btn } from '../components/Bits';
import { Choice, Field, Stepper, Toggle } from '../components/ui';
import type { HudLayout } from '../hud/layout';
import { debugActions, getDifficulty } from '../services';
import { FakeBikeHelp } from '../hud/FakeBikeHelp';
import { useMenuNav } from '../useMenuNav';
import { setSoundEnabled, soundEnabled } from '../../audio/sfx';
import './pause.css';
import { PaddleSettings, PADDLE_KEYS, type PaddleTuning } from './PaddleSettings';

const clampDiff = (v: number) => Math.min(1.5, Math.max(0.5, +v.toFixed(2)));
const TIPS: readonly TipsLevel[] = ['on', 'fewer', 'off'];
const TIPS_OPTS: ReadonlyArray<{ value: TipsLevel; label: string }> = [{ value: 'on', label: 'On' }, { value: 'fewer', label: 'Fewer' }, { value: 'off', label: 'Off' }];
/** Focus index of the first utility button (Controls), after Resume, End ride, Difficulty, layout, Sound and Tips (when shown). */
export const pauseTailStart = (tips: boolean) => (tips ? 6 : 5);

export function PauseMenu({ onResume, onQuit, onHelp, onRestart, layout, onLayout, initial = 0, fake = false, onHistory, onVersions, extensions = [], onExtension, quitLabel = 'End ride', tuning, tips = 'on', onTips }: {
  /** The rider's in-game tips (the shell's Coach), the same setting as the profile editor's. Shown when onTips is given. */
  tips?: TipsLevel; onTips?: (v: TipsLevel) => void;
  tuning?: PaddleTuning; onVersions?: () => void; extensions?: readonly GameMenuAction[]; onExtension: (action: unknown) => void; initial?: number; fake?: boolean; onHistory?: () => void; quitLabel?: string; layout: HudLayout; onLayout: (v: HudLayout) => void; onResume: () => void; onQuit: () => void; onHelp: () => void; onRestart: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const [diff, setDiff] = useState(getDifficulty);
  const setD = (v: number) => { const c = clampDiff(v); setDiff(c); debugActions.setDifficulty(c); };
  const [sound, setSound] = useState(soundEnabled());
  const toggleSound = () => { setSoundEnabled(!sound); setSound(!sound); };
  const [steering, setSteering] = useState(false);
  const hasPaddles = tuning && PADDLE_KEYS.every(k => tuning.get(`cadenza.${k}`) !== undefined);
  const tail = [{ label: 'Controls', run: onHelp }, ...(onHistory ? [{ label: 'History', run: onHistory }] : []), { label: '↻ Restart', run: onRestart }, ...(onVersions ? [{ label: 'Versions', run: onVersions }] : [])];
  const layouts = ['auto', 'touch', 'controller'] as const;
  const cycleLayout = (d: number) => onLayout(layouts[(layouts.indexOf(layout) + d + layouts.length) % layouts.length]);
  const cycleTips = (d: number) => onTips?.(TIPS[(TIPS.indexOf(tips) + d + TIPS.length) % TIPS.length]);
  const t0 = pauseTailStart(!!onTips);
  const actions = [onResume, onQuit, () => setD(diff + 0.05), () => cycleLayout(1), toggleSound, ...(onTips ? [() => cycleTips(1)] : []), ...tail.map(a => a.run), ...extensions.map(entry => () => onExtension(entry.action)), ...(hasPaddles ? [() => setSteering(true)] : [])];
  const [idx, setIdx] = useMenuNav(actions.length, [2, ...actions.slice(2).map(() => 1)], (i) => actions[i](), onResume, !steering, {
    initial,
    onAdjust: (i, d) => {
      if (i === 2) { setD(diff + d * 0.05); return true; }
      if (i === 3) { cycleLayout(d); return true; }
      if (i === 4) { toggleSound(); return true; }
      if (i === 5 && onTips) { cycleTips(d); return true; }
      return false;
    },
  });
  useLayoutEffect(() => { card.current?.querySelector<HTMLElement>('.focused')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [idx, steering]);
  if (steering && tuning) return <PaddleSettings tuning={tuning} onBack={() => setSteering(false)} onResume={onResume} />;
  return (
    <div class="overlay-modal chrome-ui chrome-pause">
      <div class="modal pause" ref={card} role="dialog" aria-modal="true" aria-labelledby="pause-title">
        <div class="chrome-eyebrow">TAKE A BREATHER</div><h2 id="pause-title">Paused.</h2><p class="pause-caption">Your ride will be here.</p>
        <div class="pause-ride-actions">
          <Btn primary focused={idx === 0} onClick={onResume}>Resume ride →</Btn>
          <Btn focused={idx === 1} onClick={onQuit}>{quitLabel}</Btn>
        </div>
        <div class="fields">
          <Field label="Difficulty" focused={idx === 2} hint="Scales hills and ERG targets" onClick={() => setIdx(2)}>
            <Stepper value={diff} step={0.05} min={0.5} max={1.5} digits={2} onChange={setD} />
          </Field>
          <Field label="Control layout" focused={idx === 3} hint="Auto follows controller connection" onClick={() => setIdx(3)}><Choice value={layout} onChange={onLayout} options={[{ value: 'auto', label: 'Auto' }, { value: 'touch', label: 'Touch' }, { value: 'controller', label: 'Controller' }]} /></Field>
          <Field label="Sound" focused={idx === 4} onClick={() => setIdx(4)}><Toggle on={sound} onChange={() => toggleSound()} /></Field>
          {onTips && <Field label="Tips" focused={idx === 5} hint="Nudges when a game sees you repeat a mistake; Fewer keeps only the urgent ones" onClick={() => setIdx(5)}>
            <Choice value={tips} onChange={onTips} options={TIPS_OPTS} />
          </Field>}
        </div>
        <div class="row pause-actions">
          {tail.map((a, i) => <Btn key={a.label} focused={idx === i + t0} onClick={a.run}>{a.label}</Btn>)}
        </div>
        {extensions.map((entry, i) => <Btn key={entry.id} focused={idx === t0 + tail.length + i} onClick={() => onExtension(entry.action)}>{entry.label}</Btn>)}
        {hasPaddles && <Btn focused={idx === t0 + tail.length + extensions.length} onClick={() => { setIdx(t0 + tail.length + extensions.length); setSteering(true); }}>Paddle steering</Btn>}
        {fake && <FakeBikeHelp />}
        <ChromeHints hints={[['dpad', 'Move'], ['lr', 'Change'], ['a', 'Select'], ['b', 'Resume']]} />
      </div>
    </div>
  );
}
