import { useEffect, useState } from 'preact/hooks';
import { Btn } from '../components/Bits';
import { input, measurePaddles, paddleRange, setPaddleRange } from '../services';
import { validRange } from '../savedSetup';
import { useMenuNav } from '../useMenuNav';
import './pause.css';

/** Explicit capture only. Ordinary play must never turn a light pull into full steering. */
export function PaddleCalibration({ close }: { close: () => void }) {
  const [peak, setPeak] = useState({ left: 0, right: 0 });
  useEffect(() => measurePaddles((left, right) => setPeak(p =>
    left > p.left || right > p.right ? { left: Math.max(left, p.left), right: Math.max(right, p.right) } : p
  )), []);
  const raw = input.raw();
  const current = paddleRange();
  const released = Math.abs(raw.paddleL) <= 1 && Math.abs(raw.paddleR) <= 1;
  const ready = validRange(peak) && released;
  const act = (i: number) => {
    if (i === 0 && !ready) return;
    if (i === 0) setPaddleRange(peak);
    if (i === 1) setPaddleRange({ left: 100, right: 100 });
    close();
  };
  const [idx] = useMenuNav(3, 1, act, close);
  return <div class="overlay-modal chrome-ui chrome-pause">
    <div class="modal pause paddle-calibration" role="dialog" aria-modal="true" aria-labelledby="calibration-title">
      <h2 id="calibration-title">Paddle range</h2>
      <p class="pause-caption">Fully squeeze and release each paddle twice. Save only if each side gives a consistent reading and returns to zero.</p>
      <table>
        <thead><tr><th>Paddle</th><th>Live</th><th>Peak</th><th>Saved</th></tr></thead>
        <tbody>
          <tr><th scope="row">Left</th><td>{Math.abs(raw.paddleL)}</td><td>{peak.left}</td><td>{current.left}</td></tr>
          <tr><th scope="row">Right</th><td>{Math.abs(raw.paddleR)}</td><td>{peak.right}</td><td>{current.right}</td></tr>
        </tbody>
      </table>
      <p class="pause-caption" role="status">{!validRange(peak) ? 'Each peak needs to reach at least 8 out of 100.' :
        !released ? 'Release both paddles to save.' : 'These peaks will be full steering in every game on this device.'}</p>
      <Btn primary focused={idx === 0} disabled={!ready} onClick={() => act(0)}>Save range</Btn>
      <div class="row pause-actions">
        <Btn focused={idx === 1} onClick={() => act(1)}>Reset both to 100</Btn>
        <Btn focused={idx === 2} onClick={close}>Cancel</Btn>
      </div>
    </div>
  </div>;
}
