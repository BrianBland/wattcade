import { chainRecovery } from '../sim/chain';
import { pursuitPhases } from '../sim/pursuit';
import type { RaceView } from '../sim/race';

const links = '<span class="sj-links" aria-hidden="true"><i></i><i></i><i></i></span>';

// The rack and the incoming warning share the same silhouette. A/B stay on
// the rack so a rider can translate the side of the warning into a counter.
export class ChainHud {
  private readonly rack = document.createElement('div');
  private readonly threat = document.createElement('div');
  private readonly pickup = document.createElement('small');
  private last = '';
  private firstArmedAt: number | null = null;

  constructor(dash: HTMLElement) {
    this.rack.className = 'sj-combat';
    this.rack.setAttribute('role', 'img');
    this.rack.innerHTML = '<kbd>A</kbd>' + links + '<kbd>B</kbd><span class="sj-rearm"><i></i></span>';
    this.rack.append(this.pickup);
    this.threat.className = 'sj-threat';
    this.threat.setAttribute('role', 'img');
    this.threat.innerHTML = links + '<b aria-hidden="true">❯</b>';
    dash.append(this.rack, this.threat);
  }

  update(s: RaceView) {
    const neutral = s.pursuit && pursuitPhases[s.pursuit.phase].rival < 0;
    const stowed = !!(s.menu || s.finished || neutral || s.fall || s.flight);
    const danger = !stowed && s.rivals.find((r) => r.windup > 0);
    const side = danger ? (danger.x < s.x ? 'left' : 'right') : '';
    const wind = danger ? Math.round(100 * (1 - danger.windup / 1.15)) : 0;
    const charge = Math.round(100 * (1 - s.reload / chainRecovery));
    const ready = s.reload <= 0;
    if (s.menu) this.firstArmedAt = null;
    if (!stowed && this.firstArmedAt === null) this.firstArmedAt = s.time;
    const teaching = this.firstArmedAt !== null && s.time - this.firstArmedAt < 4;
    const pickup = s.shield ? 'Scrap armour' : s.tow ? 'Tow · ' + Math.ceil(s.tow) + 's' : '';
    const key = [stowed, side, wind, charge, ready, pickup, teaching].join('|');
    if (key === this.last) return;
    this.last = key;
    this.rack.hidden = stowed;
    this.rack.classList.toggle('ready', ready);
    this.rack.style.setProperty('--rearm', charge + '%');
    this.rack.setAttribute(
      'aria-label',
      (ready ? 'Chain ready. A sweeps left, B sweeps right.' : 'Chain rearming.') +
        (pickup ? ' ' + pickup : ''),
    );
    this.pickup.textContent = pickup || (teaching ? 'Chain sweep' : '');
    this.threat.hidden = !danger;
    if (danger) {
      this.threat.dataset.side = side;
      this.threat.setAttribute('aria-label', 'Incoming chain from the ' + side);
      this.threat.style.setProperty('--wind', wind + '%');
    }
  }
}
