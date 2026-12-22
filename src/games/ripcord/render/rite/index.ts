// RIPCORD v4 Rite (owner: the Rite workstream): the payoff of the rider's agency (the soul hand and the sacrifice),
// drawn inside the low-resolution pixel stage in world coordinates. There is no screen-space overlay pass any more.
//   - the kill chain on the hero's spine with its trophies, and the Rip that whips it through its victims (chain.ts)
//   - the four soul strikes cast off the blade against the real platforms and victims, compounds as both parents (spells.ts)
//   - the Afterimage: the world drains to ink, the hero flash-steps through every foe leaving ink-shadow afterimages,
//     kneels, and everything splits at once (afterimage.ts); it moves the hero through `heroOverride`
//   - small accents: pickup stars at the halo, the Archbishop's holy crack-up, a light pass for all of it: every light
//     a dithered pixel pool (pool.ts), a heavy contact's included
//
// Seams with Run and Bestiary: `plan()` runs BEFORE the director each frame and names the render time each Rip and
// sacrifice victim dies (`deathAt`, the placer keeps those foes on stage until then); `foeFrame()` adds synthetic
// strikes (kind + weight) for those deaths, so Bestiary's gore splits them along the cut that killed them. During a
// sacrifice `holding(t)` asks the run director to hold the world; `override(frame)` (right after the director) puts the
// hero (and the swing the rig poses him in) where the Afterimage needs him.
// Hitstop: every rite layer runs on its own clock (`clock`), which stops while the director's frame is frozen
// (`frame.freeze`) and catches up at twice speed after, so jaws, arcs, the saw, the chain and the light hold with the
// world on a heavy contact instead of running through it.
import { drawFx, fxAtlas } from '../rig/fxAtlas';
import { heroChainTip } from '../rig/heroDraw';
import { setBladeFrom } from '../rig/heroBlade';
import { deathAt as bladeDeathAt } from '../run/strikes';
import { heroFace, type Strike, type StrikeKind } from '../run/types';
import { animKick } from '../paint/solids';
import { HERO_DRAW } from '../run/tune';
import { playH, type View } from '../paint/stage';
import { Afterimage, FINISHER_S, cutDeath } from './afterimage';
import { inkAtlas } from './inkAtlas';
import { lightPool, releasePools } from './pool';
import { skyAtlas } from './skyAtlas';
import { KillChain, RIP_LEAD, RIP_STEP, TROPHY_OF, chainPixels, ripBurstAt, trophyFor, type Release, type RipNode, type Trophy } from './chain';
import { SirenSpell, BloodSpell, MawSpell, MendSpell, drawScorch, makeSpells, type Scorch, type Soul, type Spell } from './spells';
import { S, clamp01, hash, foeById, rise, type Ctx, type G, type RiteFrame } from './ctx';
import { line, px } from './pix';

/** The sim fields the rite reads (`State` satisfies it). */
export type RiteFx = { id: number; at: number; kind: string; x: number; power: number; soul?: string; foe?: string; order?: number; rune?: string };
export type RiteState = {
  t: number;
  fx: readonly RiteFx[];
  enemies: readonly { id: number; x: number; kind: string; hp?: number; ally?: boolean }[];
  chain: number;
  pending: boolean;
  /** A sacrifice spinning up (the Afterimage's plates bake during it, not on the cut's frame). */
  jackpot?: { strength: number; lead: string } | null;
  /** The hand: its form and glow souls drive the hero's blade (rig/heroBlade.ts `bladeOf`). */
  hand?: { form?: unknown; glow?: unknown; lead?: unknown; partner?: unknown; count?: number; name?: string } | null;
};
type Death = { at: number; strike: Strike };

const SOULS = new Set(['Maw', 'Blood', 'Volt', 'Siren']);
const KEEP = 3;

export interface Rite {
  /** Decode the FX atlas (the renderer's ready()). */
  ready(): Promise<void>;
  setMotion(m: number): void;
  /** Read this frame's sim state before the director runs (names Rip and sacrifice deaths). */
  plan(s: RiteState, t: number, last?: RiteFrame): void;
  /** Render time a sim foe dies by the rite (Rip, sacrifice), else undefined. */
  deathAt(id: number): number | undefined;
  /** True while a sacrifice freezes the world: the run director holds camera, foes and hero (`DirOpts.hold`). */
  holding(t: number): boolean;
  /** The director's frame with what the rite moves: the hero (and the swing the rig poses him in) during the
   *  Afterimage. The same frame when nothing is moved. Call right after
   *  `director.frame`, before anything draws. */
  override<F extends RiteFrame>(frame: F): F;
  /** The frame Bestiary should draw foes with (its strikes plus the rite's synthetic ones). */
  foeFrame<F extends RiteFrame>(frame: F): F;
  /** Start a frame: the stage context at identity, its view and size. */
  begin(g: G, v: View, stage: { w: number; h: number; px: number; insetBottom: number }, frame: RiteFrame, t: number): void;
  /** The painter's parallax hook: the Afterimage, behind the mid skyline under an open sky ('sky') and in front of
   *  the mid plate where that plate is a solid wall that would hide it ('wall'). */
  plate(g: G, depth?: 'sky' | 'wall', openSky?: boolean): void;
  /** Behind the actors: scorch marks and the kill chain. */
  back(): void;
  /** In front of the actors: the strikes, the Rip, the sacrifice's cut, accents. */
  front(): void;
  /** Additive light for all of it (before the painter's fog and grade). */
  light(): void;
  /** He turned round in a boss room or a tower (local x is reflected about `cx`): whatever is in flight stays put. */
  mirror(cx: number): void;
  reset(): void;
  dispose(): void;
  /** Debug: active spells, cached plates. */
  stats(): { spells: number; plates: number; deaths: number };
}

export function createRite(): Rite {
  const chain = new KillChain();
  const after = new Afterimage((s) => scorch(s));
  let spells: Spell[] = [];
  let scorches: Scorch[] = [];
  let trophies: Trophy[] = [];
  let releases: Release[] = [];
  let picks: number[] = [];
  let bosses: number[] = [];
  const deaths = new Map<number, Death>();
  /** Synthetic gore strikes for deaths the blade doesn't own (bleeds the saw ran through). */
  const extra = new Map<number, Strike>();
  let prev = new Map<number, { kind: string; x: number }>();
  let gone: Array<{ id: number; kind: string; x: number; t: number }> = [];
  let lastFx = -1;
  let lastT = -Infinity;
  let prevChain = 0;
  let pending = false;
  let serial = 0;
  let m = 1;
  let c: Ctx | null = null;
  let heroAt: [number, number] | null = null;
  /** The last foe Maw devoured (the heal streams out of it). */
  let devoured: { id: number; at: number; x: number; y: number } | null = null;
  let warm: { soul: string; quad: boolean } | null = null;
  /** The rite's clock (render time with hitstops held, then caught up) and the frame time it was last stepped at. */
  let rt = -Infinity;
  let rtAt = -Infinity;
  const CATCH_UP = 2;

  /** Step the rite's clock to this frame (once per frame time): held while frozen, then twice speed back to `t`. */
  function clock(frame: Pick<RiteFrame, 't' | 'freeze'>): number {
    const t = frame.t;
    if (t === rtAt) return rt;
    const dt = t - rtAt;
    if (!Number.isFinite(rt) || dt < 0 || dt > 1 || rt > t) rt = t;
    // (the Afterimage holds the world itself and plays on through any hitstop inside it)
    else if (!(frame.freeze > 0) || after.held(rt)) rt = Math.min(t, rt + dt * CATCH_UP);
    rtAt = t;
    return rt;
  }

  const kick = (x: number, y: number, t: number) => {
    let k = after.kick(x, y, t);
    for (const sp of spells) if (sp instanceof SirenSpell) k += sp.kick(x, y, t);
    return k;
  };
  animKick.fn = kick;

  function reset() {
    chain.reset();
    after.reset();
    spells = [];
    scorches = [];
    releases = [];
    picks = [];
    bosses = [];
    deaths.clear();
    extra.clear();
    prev = new Map();
    gone = [];
    lastFx = -1;
    prevChain = 0;
    heroAt = null;
    devoured = null;
    rt = rtAt = -Infinity;
  }

  function claim(kind: string | undefined, x: number): number | undefined {
    let best = -1,
      d = 0.15;
    for (let i = 0; i < gone.length; i++) {
      const e = gone[i];
      if (kind && e.kind !== kind) continue;
      const dx = Math.abs(e.x - x);
      if (dx < d) {
        d = dx;
        best = i;
      }
    }
    return best < 0 ? undefined : gone.splice(best, 1)[0].id;
  }

  function die(id: number, at: number, kind: StrikeKind, weight: 1 | 2 | 3, dir: number, sever = false) {
    const strike: Strike = { id: -++serial, kind, startAt: at - 0.05, contactAt: at, endAt: at + 0.3, weight, victims: [id], dead: [id], dir, reach: 0, ...(sever ? { sever } : {}) };
    deaths.set(id, { at, strike });
  }

  const scorch = (s: Scorch) => {
    scorches.push(s);
    if (scorches.length > 24) scorches.shift();
  };

  function group(list: readonly RiteFx[], last: RiteFrame | undefined) {
    const shadow = list.find((f) => f.kind === 'shadow');
    const rite = list.find((f) => f.kind === 'rite');
    const rip = list.find((f) => f.kind === 'rip');
    const placed = (id: number) => last?.foes.find((f) => f.id === id);
    if (shadow) {
      // The sacrifice: every foe it kills splits where it stands on the Afterimage's split (heavies too: `sever`).
      const kills = list.filter((f) => f.kind === 'kill').sort((a, b) => a.x - b.x);
      const ids: number[] = [];
      for (const k of kills) {
        const id = claim(k.foe, k.x);
        if (id !== undefined) ids.push(id);
      }
      ids.sort((a, b) => (placed(a)?.x ?? 0) - (placed(b)?.x ?? 0));
      const victims = ids.map((id, rank) => ({ id, at: cutDeath(shadow.at, rank) }));
      for (const v of victims) die(v.id, v.at, 'cleave', 3, -0.75, true);
      // each victim splits along the cut the hero gave it (named once the hops are planned)
      after.start(shadow.at, shadow.soul, shadow.power, victims, (id, kind, dir) => {
        const d = deaths.get(id);
        if (d) {
          d.strike.kind = kind;
          d.strike.dir = dir;
        }
      }, rite ? (rite.rune ?? rite.soul) : undefined);
    } else if (!rip && after.held(list[0]?.at ?? -Infinity)) {
      // The sacrifice's frenzy keeps killing while the world is held (foes that walk in): they come apart on the
      // iaido beat with the rest, where they stand (Run doesn't yank them in or swing at them during the hold).
      const h = after.held(list[0].at)!;
      for (const k of list) {
        if (k.kind !== 'kill' || k.order !== undefined) continue;
        const id = claim(k.foe, k.x);
        if (id !== undefined) die(id, Math.max(h.split + 0.02, k.at + 0.05), 'cleave', 3, -0.75, true);
      }
    } else if (rip) {
      // The Rip: threaded trophies detonate in order, then the foes the blast kills, left to right.
      const nodes: RipNode[] = [];
      const dets = list.filter((f) => f.kind === 'detonate').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      dets.forEach((d, i) => nodes.push({ order: d.order ?? i, trophy: trophies[i] ?? trophyFor(i), x: 0, y: 0 }));
      const kills = list.filter((f) => f.kind === 'kill' && f.order !== undefined).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      for (const k of kills) {
        const id = claim(k.foe, k.x);
        if (id === undefined) continue;
        nodes.push({ order: k.order!, id, x: placed(id)?.x ?? 0, y: (placed(id)?.y ?? 0) + 0.55 });
        die(id, ripBurstAt(rip.at, k.order!), 'thrust', k === kills[kills.length - 1] ? 3 : 2, 0);
      }
      releases.push({ at: rip.at, nodes });
      if (releases.length > 2) releases.shift();
    }
    for (const f of list) {
      if (f.kind === 'spell' && !shadow && SOULS.has(f.soul ?? '')) {
        // the blade's form is let loose (a compound: both its parents)
        spells.push(...makeSpells({ id: f.id, at: f.at, soul: f.soul as Soul, power: f.power, rune: f.rune }));
        while (spells.length > 12) spells.shift();
      } else if (f.kind === 'devour') {
        // Maw gorges on a foe: the jaws close on it (the sim foe nearest the fx's x of its kind), and the heal that
        // follows streams from it into him
        let id = -1,
          d = 1.5;
        for (const [eid, e] of prev) if ((!f.foe || e.kind === f.foe) && Math.abs(e.x - f.x) < d) (d = Math.abs(e.x - f.x)), (id = eid);
        for (const e of gone) if ((!f.foe || e.kind === f.foe) && Math.abs(e.x - f.x) < d) (d = Math.abs(e.x - f.x)), (id = e.id);
        const p = id >= 0 ? placed(id) : undefined;
        if (p) {
          devoured = { id, at: f.at, x: p.x, y: p.y + 0.5 };
          spells.push(new MawSpell({ id: f.id, at: f.at, soul: 'Maw', power: 2 }, [{ id, at: f.at + 0.12, x: p.x, y: p.y, dead: true }]));
        }
      } else if (f.kind === 'heal') {
        const from = devoured && f.at - devoured.at < 0.6 ? { id: devoured.id, x: devoured.x, y: devoured.y } : null;
        spells.push(new MendSpell({ id: f.id, at: f.at, soul: 'Blood', power: 1 }, from));
      } else if (f.kind === 'pick') picks.push(f.at);
      else if (f.kind === 'boss') bosses.push(f.at);
    }
  }

  function plan(s: RiteState, t: number, last?: RiteFrame) {
    const rewound = t < lastT - 0.05 || (s.fx.length > 0 && s.fx[s.fx.length - 1].id < lastFx) || t - lastT > 2;
    if (rewound) {
      reset();
      // A cold start mid-ride: the chain already holds kills we never saw threaded.
      trophies = Array.from({ length: Math.min(24, s.chain) }, (_, i) => trophyFor(i));
      prevChain = s.chain;
      lastFx = s.fx.length ? s.fx[s.fx.length - 1].id : -1;
      // fx already on the list still play (a capture lands mid-finisher)
      lastFx = s.fx.reduce((mx, f) => (t - f.at < FINISHER_S ? Math.min(mx, f.id - 1) : mx), lastFx);
    }
    lastT = t;
    // The blade wears the hand (Rite is the per-frame reader of the sim state the rig needs).
    setBladeFrom(s);
    // Foes that left the sim list wait briefly to be claimed by a kill fx.
    const cur = new Map<number, { kind: string; x: number }>();
    for (const e of s.enemies) if ((e.hp === undefined || e.hp > 0) && !e.ally) cur.set(e.id, { kind: e.kind, x: e.x });
    for (const [id, e] of prev) if (!cur.has(id)) gone.push({ id, kind: e.kind, x: e.x, t: s.t });
    prev = cur;
    gone = gone.filter((g) => s.t - g.t < 0.8);
    const fresh = s.fx.filter((f) => f.id > lastFx);
    if (fresh.length) {
      lastFx = fresh[fresh.length - 1].id;
      for (let i = 0; i < fresh.length; ) {
        let j = i;
        while (j < fresh.length && fresh[j].at === fresh[i].at) j++;
        group(fresh.slice(i, j), last);
        i = j;
      }
    }
    // Trophies: each new link takes the kind of the newest kills.
    if (s.chain > prevChain) {
      const kills = fresh.filter((f) => f.kind === 'kill' && f.order === undefined && f.foe);
      for (let k = prevChain; k < s.chain; k++) {
        const f = kills[kills.length - (s.chain - k)];
        trophies.push(f?.foe ? (TROPHY_OF[f.foe] ?? 'skull') : trophyFor(k));
      }
    } else if (s.chain < prevChain) trophies = trophies.slice(0, s.chain);
    if (trophies.length > 24) trophies = trophies.slice(0, 24);
    prevChain = s.chain;
    pending = s.pending;
    warm = s.jackpot ? { soul: s.jackpot.lead, quad: s.jackpot.strength >= 5 } : null;
    // Bled foes die on the blade's clock (Blade's lone deaths); one the saw has just run through splits along it.
    for (const sp of spells) {
      if (!(sp instanceof BloodSpell)) continue;
      for (const n of sp.nodes) {
        if (n.id < 0 || deaths.has(n.id) || extra.has(n.id)) continue;
        const d = bladeDeathAt(n.id);
        const at = sp.passAt(n.id);
        if (d !== undefined && at !== undefined && d >= at - 0.05 && d < at + 0.6)
          extra.set(n.id, { id: -++serial, kind: 'sweep', startAt: d - 0.05, contactAt: d, endAt: d + 0.3, weight: 2, victims: [n.id], dead: [n.id], dir: 0, reach: 0 });
      }
    }
    // Forget what is long over.
    for (const [id, d] of deaths) if (d.at < t - KEEP) deaths.delete(id);
    for (const [id, st] of extra) if (st.contactAt < t - KEEP) extra.delete(id);
    spells = spells.filter((sp) => t < sp.end + 0.1);
    scorches = scorches.filter((q) => t - q.at < 3);
    releases = releases.filter((r) => t - r.at < 3);
    picks = picks.filter((p) => t - p < 0.6);
    bosses = bosses.filter((b) => t - b < 2.6);
  }

  function anchor(cx: Ctx): [number, number] {
    const h = cx.frame.hero;
    const tip = heroChainTip();
    let a: [number, number];
    if (tip && heroAt && Math.hypot(tip[0] - heroAt[0], tip[1] - heroAt[1]) < 2.5) {
      // the rig solved last frame's tip: carry it with the hero's motion since then
      a = [tip[0] + (h.x - heroAt[0]), tip[1] + (h.y - heroAt[1])];
    } else {
      const sp = h.spin,
        ox = -0.42 * HERO_DRAW,
        oy = 0.2 * HERO_DRAW;
      a = [h.x + ox * Math.cos(sp) + oy * Math.sin(sp), h.y + 0.5 * HERO_DRAW - ox * Math.sin(sp) + oy * Math.cos(sp)];
    }
    heroAt = [h.x, h.y];
    return a;
  }

  const releasing = (t: number) => releases.some((r) => t >= r.at && t < ripEnd(r));
  const ripEnd = (r: Release) => r.at + (r.nodes.length ? RIP_LEAD + RIP_STEP * r.nodes[r.nodes.length - 1].order : RIP_LEAD) + 0.75;

  return {
    async ready() {
      await Promise.all([fxAtlas.load(), inkAtlas.load(), skyAtlas.load()]);
    },
    setMotion(v) {
      m = Math.max(0, Math.min(1, v));
    },
    plan,
    deathAt(id) {
      return deaths.get(id)?.at;
    },
    holding(t) {
      // (the frame clock or the rite's, if a hitstop left it behind)
      return after.holding(t) || (Number.isFinite(rt) && after.holding(rt));
    },
    override(frame) {
      let out = frame;
      const t = clock(frame);
      const o = after.heroOverride(frame, t, m);
      // Blade's swings stay for the foes' gore (not the ones landing while the world is held: those victims are the
      // rite's); the rite's swing goes last, so the rig poses the hero from it.
      if (o) {
        const h = after.held(t);
        const keep = (list: readonly Strike[]) => (h ? list.filter((st) => st.contactAt < h.at || st.contactAt >= h.release) : list);
        out = { ...out, hero: o.hero, strikes: [...keep(frame.strikes), ...o.strikes] };
        // (Run's director: the hero performs `swings`)
        const sw = (frame as { swings?: readonly Strike[] }).swings;
        if (sw) out = { ...out, swings: [...keep(sw), ...o.strikes] };
      }
      return out;
    },
    foeFrame(frame) {
      if (!deaths.size && !extra.size) return frame;
      const add: Strike[] = [];
      const t = frame.t;
      for (const d of deaths.values()) if (d.at > t - 1.5 && d.at < t + 3) add.push(d.strike);
      for (const st of extra.values()) if (st.contactAt > t - 1.5) add.push(st);
      return add.length ? { ...frame, strikes: [...frame.strikes, ...add] } : frame;
    },
    begin(g, v, stage, frame, t) {
      // every layer draws on the rite's clock: `t` less whatever the hitstops have held it back
      const lag = frame.t - clock(frame);
      c = { g, v, W: stage.w, H: stage.h, ph: playH(stage as Parameters<typeof playH>[0]), frame, t: t - lag, m };
    },
    plate(g, depth = 'sky', openSky = true) {
      if (!c || (depth === 'sky') !== openSky) return;
      if (warm) after.warm(c, warm.soul, warm.quad);
      after.drawPlate({ ...c, g });
    },
    back() {
      if (!c) return;
      for (const q of scorches) drawScorch(c, q);
      after.drawBack(c);
      // allies (the spectral hounds) run behind the hero's plane
      for (const sp of spells) sp.draw(c, 'back');
      const a = anchor(c);
      // the hanged beat (Run's `frame.death`): his own ripcord takes him; the kill chain is not drawn
      if ((c.frame as { death?: unknown }).death) {
        chain.reset();
        return;
      }
      if (after.stepping(c.t)) {
        // the hero is flash-stepping: the chain would whip across the stage; it re-hangs when he rises
        chain.reset();
        return;
      }
      chain.step(c.t, a[0], a[1], prevChain, c.frame);
      if (!releasing(c.t)) chain.draw(c, trophies, pending);
    },
    front() {
      if (!c) return;
      const cx = c;
      for (const sp of spells) sp.draw(cx, 'front');
      // The Rip: trophy nodes stand on an arc ahead of the hero, foes where they stand.
      for (const r of releases) {
        if (cx.t < r.at || cx.t > ripEnd(r)) continue;
        const h = cx.frame.hero;
        const n = r.nodes.filter((q) => q.trophy).length;
        const gap = Math.min(0.42, 5 / Math.max(1, n));
        let i = 0;
        for (const nd of r.nodes) {
          if (nd.trophy) {
            nd.x = h.x + 0.8 + gap * i;
            nd.y = h.y + 1.05 + 0.22 * Math.sin(i * 0.9);
            i++;
          } else if (nd.id !== undefined) {
            const p = cx.frame.foes.find((f) => f.id === nd.id);
            if (p) {
              nd.x = p.x;
              nd.y = p.y + 0.55;
            }
          }
        }
        const [ax, ay] = S(cx.v, chain.x[0], chain.y[0]);
        chain.drawRelease(cx, r, [ax, ay]);
      }
      after.drawFront(cx);
      // Pickups: a star pops at the halo.
      for (const p of picks) {
        const a = cx.t - p;
        if (a < 0 || a > 0.5) continue;
        const [hx, hy] = S(cx.v, cx.frame.hero.x, cx.frame.hero.y + 1.15 * HERO_DRAW);
        drawFx(cx.g, 'star', hx, hy, cx.v.u, { scale: 0.32 + 0.2 * a, alpha: 1 - a / 0.5 });
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * Math.PI * 2 + a * 6 * cx.m;
          const r0 = cx.v.u * (0.25 + 0.6 * a);
          px(cx.g, hx + Math.cos(ang) * r0, hy + Math.sin(ang) * r0 * 0.6, k % 2 ? '#ffbf61' : '#fff6dc');
        }
      }
      // The Archbishop's crack-up: holy light splits out of it, then a star burst.
      for (const b of bosses) {
        const a = cx.t - b;
        const bp = cx.frame.boss;
        if (!bp || a < 0 || a > 2.2) continue;
        const [bx, by] = S(cx.v, bp.x, bp.y + 2.6);
        if (a < 1.2) {
          const beams = Math.min(12, 3 + Math.floor(a * 9));
          for (let i = 0; i < beams; i++) {
            const ang = hash(b + i * 5) * Math.PI * 2;
            const len = cx.v.u * (1.5 + 3.5 * hash(i * 1.3)) * clamp01(a * 2 - i * 0.05);
            line(cx.g, bx, by, bx + Math.cos(ang) * len, by + Math.sin(ang) * len, i % 2 ? '#ffbf61' : '#fff6dc', i % 3 === 0 ? 2 : 1);
          }
        } else if (a < 1.6) drawFx(cx.g, 'star', bx, by, cx.v.u, { scale: 2.2 * (1 + (a - 1.2)), alpha: 1 - (a - 1.2) / 0.4 });
      }
    },
    light() {
      if (!c) return;
      const cx = c;
      const g = cx.g;
      const L: Array<[number, number, number, number, string]> = [];
      for (const sp of spells) L.push(...sp.lights(cx));
      L.push(...after.lights(cx));
      for (const b of bosses) {
        const a = cx.t - b;
        if (cx.frame.boss && a >= 0 && a < 1.6) L.push([cx.frame.boss.x, cx.frame.boss.y + 2.6, a < 1.2 ? 2 + a * 3 : 6, a < 1.2 ? 0.5 : 1 - (a - 1.2) / 0.4, '#ffe6a0']);
      }
      // A heavy contact lights a pool round its victim for a few frames, climbing in (Juice has no screen flash).
      const ft = cx.frame.t;
      for (const st of cx.frame.strikes) {
        if (st.weight < 3 || st.id < 0) continue;
        const q = ft - st.contactAt;
        if (q < 0 || q > 0.2) continue;
        const p = st.victims.length ? foeById(cx.frame, st.victims[0]) : undefined;
        const at = p ? [p.x, p.y + 0.6] : [cx.frame.hero.x + heroFace(cx.frame.hero) * 1.1, cx.frame.hero.y + 0.7];
        L.push([at[0], at[1], 1.4, 0.6 * Math.min(rise(q), 1 - q / 0.2), '#ffe6c0']);
      }
      const prevOp = g.globalCompositeOperation;
      g.globalCompositeOperation = 'lighter';
      for (const [x, y, r, k, col] of L) {
        if (k <= 0.02) continue;
        const R = Math.max(4, Math.round((r * cx.v.u) / 4) * 4);
        const tex = lightPool(col, R);
        if (!tex) continue;
        const [sx, sy] = S(cx.v, x, y);
        // strength in hard steps too, so a fading light doesn't smear between levels
        g.globalAlpha = (Math.ceil(Math.min(1, k) * 6) / 6) * (cx.m ? 1 : 0.6);
        g.drawImage(tex, sx - R, sy - R);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = prevOp;
    },
    mirror(cx) {
      chain.mirror(cx);
      for (const sp of spells) sp.mirror(cx);
      for (const q of scorches) q.x = 2 * cx - q.x;
      for (const r of releases) for (const n of r.nodes) n.x = 2 * cx - n.x;
      if (devoured) devoured = { ...devoured, x: 2 * cx - devoured.x };
      if (heroAt) heroAt = [2 * cx - heroAt[0], heroAt[1]];
    },
    reset,
    dispose() {
      reset();
      after.dispose();
      releasePools();
      skyAtlas.release();
      if (animKick.fn === kick) animKick.fn = null;
      fxAtlas.release();
      inkAtlas.release();
      c = null;
    },
    stats: () => ({ spells: spells.length, plates: after.cached, deaths: deaths.size }),
  };
}
export { chainPixels };
