// Boss attacks staged (v4): the sim's `boss.attack` winds up from `at`, slams at `hit` and leaves a punish window
// to `end`. The director turns it into a `SlamView` (where the danger lies on the hero's tier, what he does about
// it) and this file draws the telegraph and the slam: a crimson strip crawling along the floor toward him for the
// ground waves (stomp, sweep, slag, whip), shrinking reticles where a barrage, a loosed shot or a grab will land.
// On cue the hero answers at the slam (a hop over a wave, a roll under a volley); off cue the sim's `hurt` fx clips
// him (the director's knock). Pure geometry + Canvas 2D; no flashes: the telegraph ramps, the slam is a crest of
// dust and a short camera kick (none at reduced motion).

/** The sim's attack (sim/boss.ts `BossAttack`, structurally). */
export type Attack = { kind: AttackKind; n: number; at: number; hit: number; end: number };
export type AttackKind = 'stomp' | 'barrage' | 'sweep' | 'whip' | 'loose' | 'slag' | 'grab' | 'summon';
export type Dodge = 'hop' | 'roll';

/** The on-cue answer to each attack: hop a ground wave, roll under what falls or reaches; a summon is no slam. */
export const DODGE: Record<AttackKind, Dodge | null> = {
  stomp: 'hop',
  sweep: 'hop',
  slag: 'hop',
  whip: 'hop',
  barrage: 'roll',
  loose: 'roll',
  grab: 'roll',
  summon: null,
};
/** Seconds before the slam the answer starts (a hop peaks at the slam; a roll is low through it). */
export const DODGE_LEAD: Record<Dodge, number> = { hop: 0.27, roll: 0.16 };
/** The slam's camera kick (CSS px at motion 1) and how long it rings (s). */
export const SLAM_KICK = 5;
export const SLAM_RING = 0.32;
/** How long the slam's crest / impacts draw after `hit` (s). */
export const SLAM_SHOW = 0.45;

export type SlamView = {
  kind: AttackKind;
  n: number;
  phase: 'windup' | 'slam' | 'punish';
  /** windup: 0..1 to the slam; slam/punish: seconds since it. */
  k: number;
  /** The danger (world u): a ground wave's strip along the boss's floor from its front toward him; volleys land on
   *  `y` (his feet at the slam). */
  x0: number;
  x1: number;
  y: number;
  /** Where volleys and grabs land (world x on `y`). */
  marks: readonly number[];
  /** The hero's answer (on cue), or null (off cue: he is clipped; a summon: nothing to dodge). */
  dodge: Dodge | null;
};

/** The slam view for this frame, or null between attacks. `front`/`floor`: the boss's front edge and the ground it
 *  stands on (a wave runs along it); `heroX`: his feet now; `atHit`: where the plan puts his feet at the slam. */
export function slamView(a: Attack | null | undefined, t: number, front: number, floor: number, heroX: number, atHit: { x: number; y: number }, onCue: boolean): SlamView | null {
  if (!a || a.kind === 'summon' || t < a.at || t > a.end) return null;
  const phase: SlamView['phase'] = t < a.hit ? 'windup' : t - a.hit < SLAM_SHOW ? 'slam' : 'punish';
  const k = phase === 'windup' ? Math.min(1, (t - a.at) / Math.max(0.05, a.hit - a.at)) : t - a.hit;
  const d = DODGE[a.kind];
  const wave = d === 'hop';
  // A wave reaches from the boss to a stride behind him; a volley brackets where he will be at the slam.
  const x1 = Math.min(front - 0.4, heroX - 1.2);
  const hx = atHit.x;
  const marks = wave ? [] : a.kind === 'barrage' ? [hx - 0.9, hx + 0.1, hx + 1.1] : [hx + 0.2];
  return { kind: a.kind, n: a.n, phase, k, x0: front, x1, y: wave ? floor : atHit.y, marks, dodge: onCue ? d : null };
}

/** The slam's camera kick (CSS px), alternating and decaying over `SLAM_RING`. */
export function slamKick(v: SlamView | null | undefined, motion: number): number {
  if (!v || v.phase === 'windup' || motion <= 0 || v.k > SLAM_RING) return 0;
  const heavy = v.kind === 'stomp' || v.kind === 'slag' ? 1 : 0.6;
  return SLAM_KICK * heavy * motion * (1 - v.k / SLAM_RING) * (Math.floor(v.k * 36) % 2 ? -1 : 1);
}

const RED = '#e8203a',
  DEEP = '#7a0c1e',
  CREST = '#ffcf6a',
  DUST = '#8a6a4a';

/** Draw the telegraph or the slam (between the boss and the foes: on the floor, under the bodies). */
export function drawSlam(g: CanvasRenderingContext2D, v: SlamView, u: number, toScreen: (x: number, y: number) => [number, number], m: number) {
  const px = Math.max(1, Math.round(u / 11));
  const sq = (x: number, y: number, w: number, h: number) => g.fillRect(Math.round(x), Math.round(y), w, h);
  g.save();
  if (v.marks.length === 0) {
    // ---- a ground wave ----
    const [ax, ay] = toScreen(v.x1, v.y);
    const [bx] = toScreen(v.x0, v.y);
    const L = Math.min(ax, bx),
      R = Math.max(ax, bx);
    if (v.phase === 'windup') {
      // Dashes crawling from the boss toward him, deepening as the slam nears (a ramp, never a blink).
      const step = px * 6;
      const crawl = (v.k * 3 * step) % step;
      g.globalAlpha = 0.25 + 0.55 * v.k;
      for (let x = R - crawl; x > L; x -= step) {
        g.fillStyle = DEEP;
        sq(x - px * 4, ay - px, px * 4, px);
        g.fillStyle = RED;
        sq(x - px * 3, ay - px * 2, px * 2, px);
      }
    } else if (v.phase === 'slam') {
      // The crest runs from the boss to the strip's end in 0.22 s, dust kicked up behind it.
      const s = Math.min(1, v.k / 0.22);
      const cx = R - (R - L) * s;
      const fade = 1 - Math.max(0, v.k - 0.22) / (SLAM_SHOW - 0.22);
      g.globalAlpha = Math.max(0, fade);
      g.fillStyle = CREST;
      sq(cx - px * 3, ay - px * 3, px * 3, px * 3);
      g.fillStyle = DUST;
      for (let i = 1; i < 9; i++) {
        const x = cx + i * px * 5;
        if (x > R) break;
        const h = Math.max(1, Math.round((3 - i * 0.3) * (1 - v.k * 1.5))) * px;
        sq(x, ay - h - px * ((i * 7) % 3), px * 2, h);
      }
    }
  } else {
    // ---- volleys and grabs: reticles that close on the spot, then the impacts ----
    for (const mx of v.marks) {
      const [sx, sy] = toScreen(mx, v.y);
      if (v.phase === 'windup') {
        const r = Math.round((1 - v.k) * px * 8 + px * 3);
        g.globalAlpha = 0.3 + 0.5 * v.k;
        g.fillStyle = RED;
        for (const [dx, dy] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          sq(sx + dx * r - (dx > 0 ? px * 2 : 0), sy - px * 2 + dy * Math.round(r * 0.35), px * 3, px);
        }
        g.fillStyle = DEEP;
        sq(sx - px, sy - px, px * 2, px);
        // The shot is on its way in the last 0.12 s: a streak falling onto the mark.
        if (v.k > 0.83 && v.kind !== 'grab') {
          const f = (v.k - 0.83) / 0.17;
          g.globalAlpha = 0.9;
          g.fillStyle = CREST;
          sq(sx - px, sy - u * 2.4 * (1 - f) - px * 6, px * 2, px * 6);
        }
      } else if (v.phase === 'slam') {
        const fade = Math.max(0, 1 - v.k / SLAM_SHOW);
        g.globalAlpha = fade;
        g.fillStyle = CREST;
        const r = Math.round(px * (2 + v.k * 18 * m));
        sq(sx - r, sy - px, px * 2, px);
        sq(sx + r - px * 2, sy - px, px * 2, px);
        g.fillStyle = DUST;
        sq(sx - px, sy - px * Math.round(2 + v.k * 10 * m), px * 2, px * 2);
      }
    }
  }
  g.restore();
}
