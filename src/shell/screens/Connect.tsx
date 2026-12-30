import '../chrome/chrome.css';
import { ChromeHints } from '../chrome/ChromeHints';
import { PixelIcon } from '../chrome/PixelIcon';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DeviceKind, DeviceUiStatus } from '../types';
import { Btn, Dot } from '../components/Bits';
import { UiSpinner } from '../../ui';
import { retryControllers, connectDevice, controllerSetup, controllerInfo, disconnectDevice, getDeviceStatus, getFake, downloadBluetoothLog, input, liveDevices, setFake, subscribeDevices, savedHrWatches, selectSavedHrWatch } from '../services';
import { MediaServerConnection } from '../components/MediaServerConnection';
import { PaddleCalibration } from './PaddleCalibration';
import { shellCommit } from '../commitGuard';
import { useMenuNav } from '../useMenuNav';

const ITEMS: Array<{ kind: DeviceKind; label: string; note: string }> = [
  { kind: 'trainer', label: 'Trainer', note: 'Close Zwift on this iPad first. Pedal to wake your KICKR CORE.' },
  { kind: 'controller', label: 'Controller', note: 'Choose one “Zwift SF2” at a time. Press the D-pad, then Y to identify the sides. Check each paddle with a full pull.' },
  { kind: 'hr', label: 'Heart rate', note: 'Enable Broadcast Heart Rate on your Garmin and record an Indoor Bike activity.' },
];

function live(kind: DeviceKind) {
  if (kind === 'controller') {
    const { paddleL, paddleR } = input.raw();
    return `Raw pull · L ${Math.abs(paddleL)} · R ${Math.abs(paddleR)}`;
  }
  const b = liveDevices();
  if (kind === 'trainer') return `${Math.round(b.raw.power)} W · ${Math.round(b.raw.cadence)} rpm`;
  return b.raw.hr == null ? '-- bpm' : `${Math.round(b.raw.hr)} bpm`;
}

type Sides = ReturnType<typeof controllerSetup>['sides'];
function ControllerSides({ sides, busy }: { sides: Sides; busy?: boolean }) {
  if (sides.length === 2 && sides[0].side && sides[0].side === sides[1].side) {
    return <div class="ride-sides" role="status">
      <span class="identify">Press the D-pad, then Y to identify each side.</span>
    </div>;
  }
  const unknown = sides.some(s => !s.side);
  return (
    <div class="ride-sides" role="status">
      {(['left', 'right'] as const).map(side => {
        const member = sides.find(s => s.side === side);
        if (!member && unknown) return null;
        return <span key={side} class={member ? 'ready' : 'missing'}>
          <Dot on={!!member} />{side === 'left' ? 'Left' : 'Right'} {member ? 'connected' : busy ? 'pending' : 'missing'}
          {member?.battery != null && ` · ${member.battery}%`}
        </span>;
      })}
      {unknown && <span class="identify">Press the D-pad, then Y to identify each side.</span>}
    </div>
  );
}

function deviceState(kind: DeviceKind, s: DeviceUiStatus, partial: boolean) {
  if (s.busy) return s.detail || 'Connecting…';
  if (partial) return 'One side connected';
  if (s.connected) {
    if (kind === 'controller') return 'Two controllers connected';
    return s.detail ? `Connected · ${s.detail}` : 'Connected';
  }
  if (s.error) return 'Connection failed';
  return kind === 'trainer' ? 'Not connected · connect your bike' : 'Not connected · optional';
}

export function Connect({ onDone }: { onDone: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const [, force] = useState(0);
  useEffect(() => subscribeDevices(() => force((n) => n + 1)), []);
  useEffect(() => { const id = setInterval(() => force((n) => n + 1), 250); return () => clearInterval(id); }, []); // live readings
  const st = getDeviceStatus();
  const { sides, canRetry } = controllerSetup();
  const [calibrating, setCalibrating] = useState(false);
  const canCalibrate = sides.length === 2 && !st.controller.busy;
  useEffect(() => { if (!canCalibrate) setCalibrating(false); }, [canCalibrate]);
  const oneSide = sides.length === 1;
  const missing = oneSide && sides[0].side ? (sides[0].side === 'left' ? 'right' : 'left') : undefined;
  const busy = ITEMS.some(it => st[it.kind].busy);
  const blocked = (i: number) => {
    const kind = ITEMS[i]?.kind;
    return kind && busy && !st[kind].busy && (!st[kind].connected || (kind === 'controller' && oneSide));
  };
  const act = (i: number) => {
    if (i < 3) {
      const k = ITEMS[i].kind;
      if (st[k].busy) void disconnectDevice(k);
      else if (k === 'controller' && canRetry) void retryControllers();
      else if (k === 'controller' && oneSide) void connectDevice(k);
      else void (st[k].connected ? disconnectDevice(k) : connectDevice(k));
    }
    else if (i === 3) list.current?.querySelector<HTMLElement>('.media-server-summary')?.click();
    else if (i === 4) onDone();
    else if (i === 5) setFake(!getFake());
    else if (i === 6) downloadBluetoothLog();
    else if (canCalibrate) setCalibrating(true);
  };
  const anyOn = ITEMS.some((it) => st[it.kind].connected);
  const [idx, setIdx] = useMenuNav(canCalibrate ? 8 : 7, [1, 1, 2, 2, canCalibrate ? 2 : 1], act, onDone, !calibrating, { initial: 4, isDisabled: blocked }); // default to Ride/Continue so a stray controller press can't disconnect a device
  useLayoutEffect(() => { list.current?.querySelector<HTMLElement>('.focused')?.scrollIntoView?.({ block: 'nearest' }); }, [idx]);
  if (calibrating && canCalibrate) return <PaddleCalibration close={() => setCalibrating(false)} />;
  return (
    <div class="screen chrome-ui connect-screen">
      <div class="screen-head chrome-head">
        <div><div class="chrome-eyebrow">WATTCADE / YOUR SETUP</div><h1>{busy ? 'Connecting devices…' : 'Ready to ride.'}</h1><div class="sub">{busy ? 'Devices connect one at a time. You can continue while setup finishes.' : anyOn ? 'Connected devices ride with you through every game.' : 'Your saved setup connects automatically. Tap a device to choose it, or continue for a demo ride.'}</div></div>
      </div>
      <div class="connection-layout" ref={list}><div class="device-row">
        {ITEMS.map((it, i) => {
          const s = st[it.kind];
          const ride = it.kind === 'controller';
          const partial = ride && oneSide;
          const state = s.queued ? 'queued' : s.busy ? 'busy' : partial ? 'partial' : s.connected ? 'connected' : s.error ? 'error' : 'disconnected';
          const action = s.queued ? 'Skip' : s.busy ? 'Cancel'
            : ride && canRetry ? (missing ? `Retry ${missing}` : 'Retry')
            : partial ? `Add ${missing ?? 'other side'}` : s.connected ? 'Disconnect' : 'Connect';
          return (
            <section key={it.kind} data-connection={state} data-required={it.kind === 'trainer' || undefined} class={`card tile device${idx === i ? ' focused' : ''}${s.connected ? ' on' : ''}`}>
              <button type="button" class="device-connect" aria-label={`${action} ${it.label}`} aria-describedby={`state-${it.kind}`} disabled={blocked(i)} onClick={() => { if (shellCommit()) { setIdx(4); act(i); } }}>
                <span class="device-symbol"><PixelIcon kind={it.kind} /></span>
                <span class="device-heading">
                  <strong>{it.label}</strong>
                  <span id={`state-${it.kind}`} class="device-state">{deviceState(it.kind, s, partial)}</span>
                  {s.connected && <span class="device-live">{live(it.kind)}</span>}
                </span>
                <span class="device-status" aria-hidden="true">{s.busy && !s.queued ? <UiSpinner /> : <Dot on={s.connected} />}{action}</span>
              </button>
              {ride && s.connected && <ControllerSides sides={sides} busy={s.busy} />}
              {it.kind === 'hr' && !s.connected && !s.busy && s.detail && <div class="dim small">{s.detail}</div>}
              {it.kind === 'hr' && (s.connected || s.error || savedHrWatches().length > 0) && (
                <div class="row" onClick={(e) => e.stopPropagation()}>
                  {savedHrWatches().map((watch) => (
                    <button key={watch.id} class="btn small" disabled={busy || watch.selected} onClick={(e) => { e.stopPropagation(); void selectSavedHrWatch(watch.id); }}>
                      {s.busy ? 'Wait for connection:' : watch.selected ? 'Using' : 'Use'} {watch.name} · {watch.id.slice(-6)}
                    </button>
                  ))}
                  <button class="btn small" disabled={busy} onClick={(e) => { e.stopPropagation(); void connectDevice('hr'); }}>{s.error ? 'Select watch again' : '+ Add watch'}</button>
                </div>
              )}
              {!s.busy && s.detail && ride && <div class="dim small">{s.detail}</div>}
              {s.error && <div class="warn" role="alert">{s.error}</div>}
              {ride && s.connected && controllerInfo.firmware && <div class="dim small">Firmware {controllerInfo.firmware}</div>}
              {ride && !s.busy && (partial || canRetry) && (
                <div class="row">
                  {canRetry && <Btn small disabled={busy} onClick={() => void connectDevice('controller')}>Choose controller</Btn>}
                  {partial && <Btn small onClick={() => void disconnectDevice('controller')}>Disconnect</Btn>}
                </div>
              )}
              {controllerInfo.warning && it.kind === 'controller' && <div class="warn">{controllerInfo.warning}</div>}
            </section>
          );
        })}
        <div class="row">
          <Btn class="connection-log" focused={idx === 6} onClick={downloadBluetoothLog}>Download Bluetooth log</Btn>
          {canCalibrate && <Btn small focused={idx === 7} onClick={() => setCalibrating(true)}>Calibrate paddles</Btn>}
        </div>
      </div>
      <aside class="connection-extras">
        <div class="chrome-eyebrow">MORE WAYS TO RIDE</div>
        <MediaServerConnection focused={idx === 3} onFocus={() => setIdx(3)} />
        <div class="device-help">
          <div class="chrome-eyebrow">SETUP HELP</div>
          {ITEMS.map(it => <p key={it.kind}><strong>{it.label}</strong> {it.note}</p>)}
        </div>
      </aside></div>
      <div class="row connection-actions">
        <Btn primary focused={idx === 4} onClick={onDone}>Continue →</Btn>
        <Btn focused={idx === 5} onClick={() => act(5)}>{getFake() ? 'Demo bike: on' : 'Try a demo ride'}</Btn>
      </div>
      <ChromeHints hints={[['dpad', 'Move'], ['a', 'Connect / select'], ['b', 'Continue']]} />
    </div>
  );
}
