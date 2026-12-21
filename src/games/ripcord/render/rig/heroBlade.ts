// RIPCORD v4 soul-glow blade (owner: Blade). The hand's form picks the sword the hero carries (the cleaver at
// rest; Maw jaws, the Blood saw, the Volt lance, the Siren hammer; a compound takes one parent's body and both parents'
// effects) and its glow souls colour the blade's emissive parts (the painted glow masks): you read the active
// soul from the sword, not the HUD. A form change plays a transform beat: the old blade burns white from hilt to tip,
// shudders, swaps with a burst of the new colours and cools into its glow. Timing and state only:
// heroMj.ts paints the glow from it, and heroDraw calls `overlay` for the form's idle effects.

/** The painted sword bodies (hero-mj.json parts; the Maw's jaws closed, opening, biting). */
export type SwordPart = 'sword' | 'swordMaw0' | 'swordMaw1' | 'swordMaw2' | 'swordBlood' | 'swordVolt' | 'swordSiren';
export type Soul = 'Maw' | 'Blood' | 'Volt' | 'Siren';
export type Compound = 'Frenzy' | 'Grinder' | 'Banshee' | 'Feedback';
export type Rune = Soul | Compound;
type RGB = readonly [number, number, number];

/** Soul colours (brief: Maw amber, Blood crimson, Volt cyan, Siren violet). */
export const SOUL_RGB: Record<Soul, RGB> = { Maw: [255, 166, 48], Blood: [232, 32, 58], Volt: [69, 240, 255], Siren: [180, 92, 255] };
export const PARENTS: Record<Compound, readonly [Soul, Soul]> = {
  Frenzy: ['Maw', 'Blood'],
  Grinder: ['Maw', 'Volt'],
  Banshee: ['Blood', 'Siren'],
  Feedback: ['Volt', 'Siren'],
};
export const isSoul = (r: unknown): r is Soul => r === 'Maw' || r === 'Blood' || r === 'Volt' || r === 'Siren';
export const isRune = (r: unknown): r is Rune => isSoul(r) || r === 'Frenzy' || r === 'Grinder' || r === 'Banshee' || r === 'Feedback';
/** The souls a rune is made of (a soul is its own parent). */
export const soulsOf = (r: Rune): readonly Soul[] => (isSoul(r) ? [r] : PARENTS[r]);

type Body = 'maw' | 'blood' | 'volt' | 'siren';
/** Which sword body a rune wields: a compound takes its first parent's body (Frenzy and Grinder the jaws, Banshee the
 *  saw, Feedback the hammer) and adds the other parent's effect on top. */
const BODY: Record<Rune, Body> = { Maw: 'maw', Blood: 'blood', Volt: 'volt', Siren: 'siren', Frenzy: 'maw', Grinder: 'maw', Banshee: 'blood', Feedback: 'siren' };
export type BladeFx = 'chomp' | 'drip' | 'arc' | 'ring';
const FX: Record<Rune, readonly BladeFx[]> = {
  Maw: ['chomp'],
  Blood: ['drip'],
  Volt: ['arc'],
  Siren: ['ring'],
  Frenzy: ['chomp', 'drip'],
  Grinder: ['chomp', 'arc'],
  Banshee: ['drip', 'ring'],
  Feedback: ['ring', 'arc'],
};
export const bladeFx = (r: Rune | null): readonly BladeFx[] => (r ? FX[r] : []);

/** What the renderer feeds the rig each frame (set from the sim snapshot by `setBladeFrom`). */
export const bladeInput: { form: Rune | null; glow: readonly Soul[] } = { form: null, glow: [] };

type HandLike = { form?: unknown; glow?: unknown; lead?: unknown; partner?: unknown; count?: number; name?: string };
/**
 * The hand's form and glow from a snapshot. The Souls seam (`hand.form`, `hand.glow`) wins; until it lands the lead
 * soul of a Pair or better is the form and the lead (+ partner) glow, so the blade already changes with the reels.
 */
export function bladeOf(state: { hand?: HandLike | null }): { form: Rune | null; glow: Soul[] } {
  const h = state.hand;
  if (!h) return { form: null, glow: [] };
  if ('form' in h || 'glow' in h) {
    const form = isRune(h.form) ? h.form : null;
    const glow = Array.isArray(h.glow) ? (h.glow as unknown[]).filter(isSoul).slice(0, 2) : form ? [...soulsOf(form)] : [];
    return { form, glow };
  }
  const strong = (h.count ?? 0) >= 2 && h.name !== 'Rainbow';
  const lead = isSoul(h.lead) ? h.lead : null;
  if (!strong || !lead) return { form: null, glow: [] };
  return { form: lead, glow: isSoul(h.partner) && h.partner !== lead ? [lead, h.partner] : [lead] };
}
export function setBladeFrom(state: { hand?: HandLike | null }) {
  const b = bladeOf(state);
  bladeInput.form = b.form;
  bladeInput.glow = b.glow;
}

/** Transform beat: the old blade burns white for BURN_S, swaps, and the new one cools over the rest of BEAT_S. */
export const BEAT_S = 0.44;
const BURN_S = 0.17;
/** Glow segments along the blade (a compound alternates its parents' colours by segment; the deck's ticks light one). */
const SEGS = 6;
/** Seconds a deck tick lights its segment. */
const TICK_S = 0.12;
/** The Maw's idle chomp: every CHOMP_S the jaws open, then snap shut. */
const CHOMP_S = 2.4;

/** A colour packed as one number for the pixel FX. */
export const pack = (r: number, g: number, b: number) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
const mixRGB = (a: RGB, b: RGB, k: number): [number, number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** A soul's four glow tones, dark to hot (the marker ramp's bands map onto them). */
export function glowRamp(c: RGB): [RGB, RGB, RGB, RGB] {
  return [mixRGB([0, 0, 0], c, 0.42), mixRGB([0, 0, 0], c, 0.72), c, mixRGB(c, [255, 255, 255], 0.6)];
}
const RAMP_CACHE = new Map<string, [RGB, RGB, RGB, RGB]>();
const rampOf = (s: Soul) => {
  let r = RAMP_CACHE.get(s);
  if (!r) RAMP_CACHE.set(s, (r = glowRamp(SOUL_RGB[s])));
  return r;
};
/** Deterministic hash noise in [0, 1). */
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Frame-to-frame state of the blade: which form it shows, the transform beat, the glow's ease. Clock = the rig's
 *  shown time (stops in hitstop). */
export class BladeAnim {
  /** The form drawn now (lags the input through the burn half of a beat). */
  form: Rune | null = null;
  glow: readonly Soul[] = [];
  private target: Rune | null = null;
  private beatAt = -1;
  private from: Rune | null = null;
  private fromGlow: readonly Soul[] = [];
  /** 0..1 eased glow strength (a blade with no glow cools to bare steel over ~0.3 s). */
  k = 0;
  private last = -1;
  private tickAt = -1;
  private tickN = 0;
  /** Set when the beat swaps forms this frame (heroDraw throws the burst). */
  swapped = false;

  reset() {
    this.form = this.target = this.from = null;
    this.glow = this.fromGlow = [];
    this.beatAt = this.last = this.tickAt = -1;
    this.k = 0;
    this.swapped = false;
  }

  step(now: number, input: { form: Rune | null; glow: readonly Soul[] }) {
    const dt = this.last < 0 ? 0 : Math.max(0, Math.min(0.1, now - this.last));
    this.last = now;
    this.swapped = false;
    if (input.form !== this.target) {
      // A new form: burn the old one, then swap. A beat already burning just retargets.
      if (this.beatAt < 0 || now - this.beatAt >= BURN_S) {
        this.from = this.form;
        this.fromGlow = this.glow;
        this.beatAt = now;
      }
      this.target = input.form;
    }
    const b = this.beat(now);
    if (b >= 0 && now - this.beatAt < BURN_S) {
      this.form = this.from;
      this.glow = this.fromGlow;
    } else {
      if (this.form !== this.target) this.swapped = this.beatAt >= 0;
      this.form = this.target;
      this.glow = input.glow;
    }
    if (b < 0) this.beatAt = -1;
    const want = this.glow.length ? 1 : 0;
    this.k += (want - this.k) * Math.min(1, dt * (want ? 9 : 4));
  }
  /** 0..1 through the transform beat, -1 when none is playing. */
  beat(now: number): number {
    if (this.beatAt < 0) return -1;
    const k = (now - this.beatAt) / BEAT_S;
    return k >= 1 ? -1 : k;
  }
  /** Burn (0..1): the blade's glow pushed toward white, highest at the swap. */
  burn(now: number): number {
    const b = this.beat(now);
    if (b < 0) return 0;
    const s = BURN_S / BEAT_S;
    return b < s ? b / s : 1 - (b - s) / (1 - s);
  }
  tick(now: number) {
    this.tickAt = now;
    this.tickN++;
  }
  /** The glow segment (0..SEGS-1) a deck tick is lighting now, else -1 (the painted hero's blade, heroMj.ts). */
  tickSeg(now: number): number {
    return this.tickAt >= 0 && now - this.tickAt < TICK_S ? this.tickN % SEGS : -1;
  }

  /** The sword sprite for this frame: the form's body, the Maw's jaws opening on the wind-up and biting through the
   *  contact (and an idle chomp now and then). `phase` is the strike part, if any. */
  part(now: number, phase: { part: 'wind' | 'follow' | 'recover'; k: number } | null): SwordPart {
    const f = this.form;
    if (!f) return 'sword';
    const body = BODY[f];
    if (body === 'blood') return 'swordBlood';
    if (body === 'volt') return 'swordVolt';
    if (body === 'siren') return 'swordSiren';
    if (phase) {
      if (phase.part === 'wind') return phase.k < 0.35 ? 'swordMaw0' : 'swordMaw1';
      if (phase.part === 'follow') return 'swordMaw2';
      return phase.k < 0.4 ? 'swordMaw2' : 'swordMaw0';
    }
    const c = (now % CHOMP_S) / CHOMP_S;
    return c > 0.86 ? 'swordMaw1' : c < 0.05 ? 'swordMaw2' : 'swordMaw0';
  }

  /**
   * The form's idle effects on the blade, in rig buffer px (`plot`): Volt arcs crackling along it, Siren rings off the
   * tip (forward arcs only, like sound), Blood drips (returned as world drops for the spark pool). Compounds play both
   * parents'. `motion` 0 keeps them still (no crackle, rings drawn faint and static).
   */
  overlay(
    plot: (x: number, y: number, c: number) => void,
    grip: readonly [number, number],
    angle: number,
    L: number,
    now: number,
    motion: number,
    drop: (along: number) => void,
  ) {
    const f = this.form;
    if (!f || this.k < 0.3) return;
    const ca = Math.cos(angle),
      sa = Math.sin(angle);
    const at = (a: number, off: number): [number, number] => [grip[0] + ca * a * L - sa * off, grip[1] + sa * a * L + ca * off];
    const souls = soulsOf(f);
    const colourOf = (s: Soul, b: number) => {
      const r = rampOf(s)[b];
      return pack(r[0] | 0, r[1] | 0, r[2] | 0);
    };
    for (const fx of FX[f]) {
      const s: Soul = fx === 'arc' ? 'Volt' : fx === 'ring' ? 'Siren' : fx === 'drip' ? 'Blood' : 'Maw';
      const soul = souls.includes(s) ? s : souls[0];
      if (fx === 'arc') {
        // Two jagged arcs, re-rolled every 0.07 s (static under reduced motion).
        const seed = motion > 0 ? Math.floor(now / 0.07) : 0;
        for (let n = 0; n < 2; n++) {
          const a0 = 0.25 + hash(seed * 3.1 + n) * 0.5,
            a1 = a0 + 0.12 + hash(seed * 1.7 + n * 5) * 0.18;
          let [px, py] = at(a0, 0);
          const steps = 6;
          for (let j = 1; j <= steps; j++) {
            const a = a0 + ((a1 - a0) * j) / steps;
            const off = j === steps ? 0 : (hash(seed * 9.3 + n * 13 + j) - 0.5) * 7;
            const [qx, qy] = at(a, off);
            line(plot, px, py, qx, qy, j % 2 ? colourOf(soul, 3) : colourOf(soul, 2));
            px = qx;
            py = qy;
          }
        }
      } else if (fx === 'ring') {
        // A sonic ring off the tip every 0.7 s: forward arcs widening to ~0.3 of the blade.
        const per = 0.7;
        const age = motion > 0 ? (now % per) / per : 0.5;
        const R = 2 + age * L * 0.3;
        const [tx, ty] = at(1.0, 0);
        const c = colourOf(soul, age < 0.5 ? 3 : 2);
        const spread = 1.1;
        const n = Math.ceil(R * spread * 2);
        for (let j = 0; j <= n; j++) {
          const th = angle - spread + (2 * spread * j) / n;
          plot(Math.round(tx + Math.cos(th) * R), Math.round(ty + Math.sin(th) * R), c);
        }
      } else if (fx === 'drip') {
        if (motion > 0 && hash(Math.floor(now / 0.11)) < 0.55) drop(0.3 + hash(Math.floor(now / 0.11) + 7) * 0.65);
      }
    }
  }
}

function line(plot: (x: number, y: number, c: number) => void, x0: number, y0: number, x1: number, y1: number, c: number) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) plot(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), c);
}
