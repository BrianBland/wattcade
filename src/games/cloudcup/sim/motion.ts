import { rises, supported, type chassis } from './deck';
import { courses, WIDTH, winchCut } from './track';

// Keep the pose from the start of each physics step, including catch-up steps
// between display frames. Each bike owns its previous pose by value.
export type BikePose = {
  at: number;
  x: number;
  lean: number;
  lift: number;
  heading: number;
  pitch: number;
  heave: number;
};
export function bikePose({ at, x, lean, lift, heading, pitch, heave }: BikePose): BikePose {
  return { at, x, lean, lift, heading, pitch, heave };
}

// Exact critically damped response over a tick with a constant target roll.
// Keeping angular velocity lets the chassis ease through a paddle reversal.
export function bankBike(bike: { lean: number; rollRate: number }, target: number, dt: number) {
  const frequency = 18;
  const offset = bike.lean - target;
  const travel = (bike.rollRate + frequency * offset) * dt;
  const decay = Math.exp(-frequency * dt);
  bike.lean = target + (offset + travel) * decay;
  bike.rollRate = (bike.rollRate - frequency * travel) * decay;
}

type Chassis = ReturnType<typeof chassis> & { at: number; x: number; cut: boolean };
const limit = (n: number, bound: number) => Math.min(bound, Math.max(-bound, n));

export function moveChassis(b: Chassis, prev: BikePose, course: number, steeringSpeed: number, dt: number) {
  if (b.fall) {
    b.heading *= Math.exp(-6 * dt);
    b.pitch *= Math.exp(-6 * dt);
    b.heave = b.heaveSpeed = b.verticalSpeed = 0;
    return;
  }
  const road = course === 4 && b.cut ? winchCut : courses[course];
  // Fore and aft hover pads. At the lip use the last supported point on that
  // deck; the far side of a gap cannot pull the nose down or hold it up.
  const halfSpan = 1.8;
  const rearAt = b.at - halfSpan,
    frontAt = b.at + halfSpan;
  const rear = road.world(rearAt, b.x),
    front = road.world(frontAt, b.x);
  const span = Math.hypot(front.x - rear.x, front.z - rear.z);
  const forward = (((b.at - prev.at) / dt) * span) / (2 * halfSpan);
  const side = WIDTH * steeringSpeed * (b.flight ? 0.32 : 1);
  // A shove displaces the tail while the pilot countersteers. Low forward
  // speed limits the steering angle while starting or being recovered.
  const aim = limit(Math.atan2(side, Math.max(5, forward)) - b.shove * 0.13, 0.48);
  b.heading += (aim - b.heading) * (1 - Math.exp(-dt * 12));

  let rise = front.y - rear.y;
  if (course === 0 && b.x > 0 && !b.flight) {
    const ahead = supported(frontAt, b.x) ? frontAt : b.at;
    const behind = supported(rearAt, b.x) ? rearAt : b.at;
    if (ahead > behind) rise += ((rises(ahead) - rises(behind)) * (2 * halfSpan)) / (ahead - behind);
  }
  const slope = rise / Math.max(0.01, span);
  const climbSpeed = slope * forward;
  b.deckPitch = Math.atan(slope);
  const airSpeed = b.flight ? (b.lift - prev.lift) / dt : 0;
  const vertical = climbSpeed + airSpeed;
  const tilt = b.flight ? limit(Math.atan2(vertical, Math.max(5, forward)), 0.4) : b.deckPitch;
  b.pitch += (tilt - b.pitch) * (1 - Math.exp(-dt * 12));

  // Changes in vertical velocity load the hover spring. On landing its
  // incoming downward momentum supplies the compression and rebound.
  if (!b.flight) b.heaveSpeed += limit((b.verticalSpeed - vertical) * 0.55, 6);
  b.verticalSpeed = vertical;
  // Closed-form underdamped spring, 9/s decay and 12 rad/s oscillation.
  const damping = 9,
    frequency = 12;
  const decay = Math.exp(-damping * dt),
    phase = frequency * dt;
  const height = b.heave,
    velocity = b.heaveSpeed;
  const cosine = Math.cos(phase),
    sine = Math.sin(phase) / frequency;
  b.heave = decay * (height * cosine + (velocity + damping * height) * sine);
  b.heaveSpeed =
    decay * (velocity * cosine - (damping * velocity + (damping ** 2 + frequency ** 2) * height) * sine);
}
