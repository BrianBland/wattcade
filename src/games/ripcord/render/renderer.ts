import { NO_INSETS, type GameRenderer, type Insets } from '../../../contracts';
import { motionScale } from '../../../core/feel';
import type { State } from '../sim/game';
import { layout, tapAction, type Layout } from './layout';
import { RipAudio } from './audio';
import { JuiceCamera } from './juice';
import { createFlashGuard } from './guard';
import { overlay, offerOf, bannerOf, disposeHud, teaseHalo, type HudState } from './hud';
import { createCoach, type Coach } from './coach';
import { drawLobby, inside as inRect, type LobbyLayout } from './lobby';
import type { LobbyView } from '../sim/lobby';
import { buildName } from '../sim/meta';
import { drawBuildCard } from './buildCard';
import { createPainter, createPixelStage, type Painter, type PixelStage } from './paint';
import { bossGait, bossPoseOf, drawBossRig, drawFoe, drawFoeFx, drawHero, heroFocus, heroReady, loadFoeArt, releaseFoes, resetHero, rigOptions, setBossMotion, setFoeMotion, type BossLook } from './rig';
import { createDirector, heldBoss, juiceBeats, type DirFrame, type Director } from './run/director';
import { actorClip, baseU, type CamView } from './run/camera';
import { drawYanks } from './run/yank';
import { drawCrash } from './run/crash';
import { drawSlam } from './run/slam';
import { drawCord, drawDark, Silhouette } from './run/death';
import { heroU, PX } from './run/tune';
import { createFineLayer, fineOn, type FineLayer } from './run/sprites';
import type { HeroPose, SpriteLayer, Strike } from './run/types';
import { createRite, type Rite } from './rite';
import { isRitePose } from './rite/afterimage';
import { decidingOf } from './reels';
import { drawFarTemple, FAR_ENDING_DELAY, farFoot, farShows, releaseFarTemple, type Ending, type FarTemple } from './rig/templeFar';
import { horizonOf } from './paint/hires';
import { drawFinaleSky, drawFinaleWorld, finaleHolds, finaleLight, finaleOf, finalePose, templeLook } from './run/finale';
import { playH } from './paint/stage';

export class Renderer implements GameRenderer {
  private canvas!: HTMLCanvasElement;
  private audio!: RipAudio;
  private insets = NO_INSETS;
  private motion = 1;
  private juice = new JuiceCamera();
  private guard = createFlashGuard();
  private send?: (a: unknown) => void;
  private view?: Layout;
  /** Options on the open offer (0 = none). */
  private choosing = 0;
  private hasCapture = false;
  private tutor: Coach = createCoach();
  private lobby?: LobbyLayout;
  private endAt = 0;
  private stage?: PixelStage;
  private painter?: Painter;
  private director: Director = createDirector();
  private lastFrame?: DirFrame;
  /** The boss's sim view as of the last moving frame: a hitstop holds its heart, armour and slump too (the sim runs
   *  on through the freeze, and its heart filled in on frozen frames at 1520 s). */
  private bossHeld?: NonNullable<State['boss']>;
  private rite: Rite = createRite();
  private silhouette = new Silhouette();
  private respawning = false;
  /** The v6 fine sprite layer when on (`fineOn()`), and the CSS px per px of the context the hero was last drawn in. */
  private fine?: FineLayer;
  private focusPx = PX;
  private tap = (e: PointerEvent) => {
    if (this.lobby) {
      const b = this.canvas.getBoundingClientRect(),
        x = e.clientX - b.left,
        y = e.clientY - b.top,
        lb = this.lobby;
      const bell = lb.bells.findIndex((r) => inRect(r, x, y));
      if (bell >= 0) this.send?.({ bell });
      else if (inRect(lb.plate, x, y)) this.send?.({ oath: true });
      else if (inRect(lb.meter, x, y)) this.send?.({ start: true });
      return;
    }
    const l = this.view;
    if (!l) return;
    const b = this.canvas.getBoundingClientRect();
    const action = tapAction(
      l,
      (e.clientX - b.left - l.x) / l.scale,
      (e.clientY - b.top - l.y) / l.scale,
      this.choosing,
      this.hasCapture,
    );
    if (action) this.send?.(action);
  };
  mount(host: HTMLElement, ctx: Parameters<GameRenderer['mount']>[1]) {
    this.audio = new RipAudio();
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
    this.send = ctx.send;
    this.motion = motionScale(ctx.profile);
    this.insets = ctx.insets ?? NO_INSETS;
    this.tutor = createCoach();
    host.appendChild(this.canvas);
    this.canvas.addEventListener('pointerdown', this.tap);
    this.stage = createPixelStage();
    this.painter = createPainter({ motion: this.motion });
    this.director = createDirector();
    this.fine = fineOn() ? createFineLayer() : undefined;
    this.rite = createRite();
    this.rite.setMotion(this.motion);
    setFoeMotion(this.motion);
    setBossMotion(this.motion);
    rigOptions.motion = this.motion;
    resetHero();
  }
  async ready() {
    // The hero's sprites are warmed at the zoom the run camera will use, so the first frame already shows him.
    const w = this.canvas.clientWidth || 1180,
      h = this.canvas.clientHeight || 820;
    const u = baseU(this.camView(layout(w, h, this.insets), w, h)) * (this.fine ? PX : 1);
    await Promise.all([this.painter?.ready(), loadFoeArt(), heroReady(heroU(u)), this.rite.ready()]);
  }
  /** The first frame's district plates (the painter loads them per district; a ride usually starts on the roofs). */
  async prepare(snapshot: unknown) {
    const s = snapshot as State;
    if ((snapshot as { phase?: string })?.phase !== 'lobby' && s?.stage) await this.painter?.prepare?.(s);
  }
  /** The play band for the run camera: under the timeline strip, above the deck and the shell's inset; a boss's head
   *  stays under the objective panel. */
  private camView(l: Layout, w: number, h: number): CamView {
    return {
      w,
      h,
      top: l.y + l.world.top * l.scale,
      bottom: Math.min(h - this.insets.bottom, l.y + l.world.bottom * l.scale),
      px: PX,
      clearTop: l.y + (l.objective.y + l.objective.h) * l.scale + 4,
    };
  }
  setInsets(i: Insets) {
    this.insets = i;
  }
  unmount() {
    this.audio.dispose();
    this.painter?.dispose();
    this.stage?.dispose();
    this.fine?.dispose();
    this.fine = undefined;
    this.painter = undefined;
    this.stage = undefined;
    this.lastFrame = undefined;
    this.rite.dispose();
    this.guard.dispose();
    releaseFoes();
    releaseFarTemple();
    disposeHud();
    this.canvas.removeEventListener('pointerdown', this.tap);
    this.canvas.remove();
    this.canvas.width = 0;
    this.send = undefined;
    this.view = undefined;
    this.lobby = undefined;
  }
  ending() {
    this.endAt = performance.now();
    return 9;
  }
  /** Pixel stage: painter back (Rite's Afterimage between the far plate and the mid skyline) → gore decals → Rite back
   *  (scorch, the kill chain) → boss, foes, hero (clipped above the deck) → gore → Rite front (strikes, the Rip, the
   *  cut) → Rite light → painter front. Nothing the viewer watches is drawn at screen resolution. */
  /** The War Temple on the horizon (rig/templeFar.ts): its stripped layers, and its ending beat at daybreak. */
  private farTemple(g: CanvasRenderingContext2D, depth: 'sky' | 'wall', openSky: boolean, state: State, frame: DirFrame, u: number) {
    const st = this.stage;
    const k = state.stakes as { temple?: FarTemple; ending?: Ending | null; endedAt?: number | null; last?: { state: string; at: number } | null } | undefined;
    if (!st || !k?.temple || k.temple.max <= 0) return;
    const ending = k.ending ?? null;
    // behind the city on the skyline; once its fate is decided (daybreak), in front of the dawn city
    const near = !!ending;
    if (near ? depth !== 'wall' : depth !== 'sky' || !openSky) return;
    const e = ending ? state.t - (k.endedAt ?? state.t) - FAR_ENDING_DELAY : -1;
    if (!farShows(state.boss?.id === 'archbishop', ending, e)) return;
    const s = st.stage,
      ph = playH(s),
      hz = horizonOf(ph, frame.framing);
    drawFarTemple(g, s.w, ph, farFoot(hz.horizon, hz.ground, ph, near), (frame.framing?.bandTop ?? 0) + 2, u, k.temple, ending, e, frame.t, this.motion, near, k.last?.state === 'cleared' ? state.t - k.last.at : -1);
  }
  private drawWorld(target: CanvasRenderingContext2D, state: State, frame: DirFrame, view: CamView, dpr: number) {
    const st = this.stage,
      painter = this.painter;
    if (!st || !painter) return;
    if (st.resize(view.w, view.h, view.px, view.h - view.bottom)) painter.resize(st.stage);
    const g = st.begin();
    const v = st.view(frame.camera);
    const rite = this.rite;
    rite.begin(g, v, st.stage, frame, frame.t);
    painter.back(g, frame, state, v.toScreen, (pg, depth, openSky) => {
      this.farTemple(pg, depth, openSky, state, frame, v.u);
      rite.plate(pg, depth, openSky);
    });
    const frontFrame = frame.swings === frame.strikes ? frame : { ...frame, strikes: frame.swings };
    // v6 sprite layer (run/sprites.ts): the level stays on the PX stage; the stage (graded) goes into the fine layer
    // and every actor, the gore and the rite draw there, the hero at 1 CSS px per art px. `ag` is the actor tier's
    // context in stage px (the fine layer through a ×k transform, or the stage itself).
    let L: SpriteLayer | undefined;
    let ag = g;
    if (this.fine) {
      painter.front(g, frontFrame, state, v.toScreen, 'grade');
      L = this.fine.begin(st.canvas, st.stage, v);
      ag = L.g;
      ag.save();
      ag.setTransform(L.k, 0, 0, L.k, 0, 0);
      ag.imageSmoothingEnabled = false;
      rite.begin(ag, v, st.stage, frame, frame.t);
    }
    // Bestiary splits the rite's victims along the cut that killed them.
    const foeFrame = rite.foeFrame(frame);
    // Bestiary (v6): on the fine layer foes, bosses and gore draw at its density (fine u, fine px)
    const foeFx = (layer: 'back' | 'front', fx?: State['fx']) => {
      if (!L) return drawFoeFx(ag, foeFrame, v.u, v.toScreen, layer, fx);
      ag.save();
      ag.setTransform(1, 0, 0, 1, 0, 0);
      drawFoeFx(ag, foeFrame, L.u, L.toScreen, layer, fx);
      ag.restore();
    };
    const fineAt = (x: number, y: number, draw: (g: CanvasRenderingContext2D, u: number) => void) =>
      L ? L.drawSprite(x, y, (lg) => draw(lg, L.u)) : at(x, y, () => draw(g, v.u));
    foeFx('back', state.fx);
    rite.back();
    const clip = actorClip(view);
    ag.save();
    ag.beginPath();
    ag.rect(clip.x, clip.y, clip.w, clip.h);
    ag.clip();
    const at = (x: number, y: number, draw: () => void) => {
      if (L) return L.drawSprite(x, y, draw, { coarse: true });
      const [sx, sy] = v.toScreen(x, y);
      if (sx < -v.u * 6 || sx > st.stage.w + v.u * 6) return;
      g.save();
      g.translate(Math.round(sx), Math.round(sy));
      draw();
      g.restore();
    };
    const boss = (this.bossHeld = heldBoss(this.bossHeld, state.boss, frame.freeze > 0));
    const dying = state.fx.some((f) => f.kind === 'boss' && state.t - f.at < 2.6);
    // v6 (run/finale.ts): the War Temple carries the layers the ride kept, and stays on the road to play its fate
    const fin = finaleOf(state, frame.t);
    if (frame.boss && boss && (!state.dead || dying || finaleHolds(state, frame.t))) {
      const b = frame.boss;
      // the idle/telegraph/toll loop runs on the show clock and its blows age on it from the presented contact (the
      // director's `hit`), so a hitstop holds the whole giant; the legs step with its world x
      const pose = bossPoseOf(boss, frame.t, -1, -1, frame.show);
      pose.hitS = b.hit;
      if (boss.id === 'archbishop') Object.assign(pose, templeLook(state.stakes, pose), fin && boss.fate ? finalePose(fin.ending, fin.e) : {});
      pose.gait = bossGait.update(b.x, frame.show, pose.facing);
      fineAt(b.x, b.y, (bg, bu) => drawBossRig(bg, boss.id as BossLook, pose, bu));
    } else bossGait.reset();
    // A boss attack's telegraph on the floor and its slam, under the bodies.
    if (frame.slam) drawSlam(ag, frame.slam, v.u, v.toScreen, this.motion);
    for (const f of frame.foes) fineAt(f.x, f.y, (fg, fu) => drawFoe(fg, f, foeFrame, fu));
    drawYanks(ag, frame, v.u, v.toScreen, clip);
    if (frame.crash) drawCrash(ag, frame.crash, frame.show, v.u, v.toScreen, this.motion);
    ag.restore();
    foeFx('front');
    // The hero over every foe and every dying body (v3-iter4 #1: he vanished behind the brute), clipped above the deck.
    // He performs only the swings with a body at the blade (no cuts at the air).
    const clipped = (draw: () => void) => {
      ag.save();
      ag.beginPath();
      ag.rect(clip.x, clip.y, clip.w, clip.h);
      ag.clip();
      draw();
      ag.restore();
    };
    // On the fine layer he is drawn at its density (heroU of the fine u: ~2× the stage's art px).
    const hu = L ? heroU(L.u) : heroU(v.u);
    const hero = (h: HeroPose, swings: readonly Strike[]) => {
      if (L) L.drawSprite(h.x, h.y, (lg) => drawHero(lg, h, swings, frame, hu));
      else at(h.x, h.y, () => drawHero(g, h, swings, frame, hu));
    };
    const death = frame.death;
    // The respawn cuts under the closed iris: the rig's coat, chain and puffs start over where he drops in.
    const respawning = death?.phase === 'respawn';
    if (respawning && !this.respawning) resetHero();
    this.respawning = respawning;
    if (!death) clipped(() => hero(frame.hero, frame.swings));
    rite.front();
    rite.light();
    painter.front(ag, frontFrame, state, v.toScreen, L ? 'over' : undefined);
    if (death) {
      // The hanged beat: the stage irises to near-black, his own crimson cord, and him as a silhouette over the dark.
      drawDark(ag, death, v.toScreen, v.u, st.stage.w, st.stage.h);
      clipped(() => {
        drawCord(ag, death, v.toScreen);
        if (death.silhouette <= 0.01) hero(frame.hero, []);
        else {
          // (the silhouette buffer copies the context's transform: on the fine layer, identity in fine px)
          const fine = L;
          if (fine) ag.setTransform(1, 0, 0, 1, 0, 0);
          this.silhouette.draw(ag, death.silhouette, (h) => {
            const [sx, sy] = fine ? fine.toScreen(frame.hero.x, frame.hero.y) : v.toScreen(frame.hero.x, frame.hero.y);
            h.translate(Math.round(sx), Math.round(sy));
            drawHero(h, frame.hero, [], frame, hu);
          });
        }
      });
    }
    if (L) ag.restore();
    // heroFocus is in the context's px: fine px are CSS px.
    this.focusPx = L ? 1 : st.stage.px;
    // Nearest-neighbour upscale with shake, and a zoom punch around the hero on heavy hits. The painter's backdrop
    // (sky, god, far and mid plates) draws at full resolution under the stage, in the same shake, roll and punch.
    target.setTransform(dpr, 0, 0, dpr, 0, 0);
    const layers = {
      under: (g: CanvasRenderingContext2D) => {
        painter.under?.(g);
        // the War Temple's fate takes the sky: a bright dawn, a dim one, or a city that stays dark (run/finale.ts)
        const k = fin ? finaleLight(fin.ending, fin.e, this.motion) : 0;
        if (fin && k > 0) {
          const ph = playH(st.stage);
          const sunX = frame.boss ? v.toScreen(frame.boss.x, frame.boss.y)[0] : st.stage.w * 0.72;
          drawFinaleSky(g, fin.ending, k, st.stage.w, ph, horizonOf(ph, frame.framing).horizon, sunX);
        }
      },
      top: L ? this.fine?.canvas : undefined,
    };
    // (and the reel tease's slow push on him)
    if (frame.punch + frame.push > 0.002) {
      const [hx, hy] = v.toScreen(frame.hero.x, frame.hero.y + 0.6);
      const k = 1 + frame.punch + frame.push;
      const cx = hx * st.stage.px,
        cy = hy * st.stage.px;
      target.save();
      target.translate(cx, cy);
      target.scale(k, k);
      target.translate(-cx, -cy);
      st.present(target, 0, 0, view.w, view.h, frame.camera, layers);
      target.restore();
    } else st.present(target, 0, 0, view.w, view.h, frame.camera, layers);
  }
  render(
    raw: unknown,
    bike: Parameters<GameRenderer['render']>[1],
    _input: Parameters<GameRenderer['render']>[2],
    fraction = 0,
  ) {
    const state = raw as State;
    const c = this.canvas,
      w = c.clientWidth,
      h = c.clientHeight,
      // the iPad's own density (2): the hi-res backdrop, sigils and HUD are crisp, not enlarged 1.33x from 1.5
      dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    if ((raw as { phase?: string }).phase === 'lobby') {
      const g = c.getContext('2d', { alpha: false })!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.lobby = drawLobby(g, raw as LobbyView, w, h, this.insets, this.motion);
      return;
    }
    this.lobby = undefined;
    const l = (this.view = layout(w, h, this.insets));
    const offer = offerOf(state as HudState);
    this.choosing = offer ? offer.options.length : 0;
    this.hasCapture = !!state.capture;
    const g = c.getContext('2d', { alpha: false })!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The world: the run director places the hero, foes and camera; the painter and rigs draw into the pixel stage.
    const ft = fraction / 30;
    const t = state.t + ft;
    // Shake lands on the presented contacts (the sim's kill time is the wind-up's start).
    // (the Afterimage's frozen poses are not hits: no beats for them)
    const j = this.juice.frame({ t, fx: juiceBeats(state.fx, (this.lastFrame?.swings ?? []).filter((st) => !isRitePose(st))) }, this.motion, performance.now() / 1000);
    const view = this.camView(l, w, h);
    const s = {
      ...state,
      t,
      rev: state.rev + (state.cue.moving ? (state.cue.rpm * ft) / 60 : 0),
      travel: state.travel + ft * state.velocity,
      // Foes move with the ground between sim ticks (hounds a little faster).
      enemies: state.enemies.map((e) => ({ ...e, x: e.x - ft * state.velocity * (e.kind === 'hound' ? 1.18 : 1) })),
    };
    // The rite names its victims' deaths before the director places them.
    this.rite.plan(s, t, this.lastFrame);
    // (the Afterimage holds the world and moves the hero itself; Blood spikes lift their victims: rite.override)
    const frame = (this.lastFrame = this.rite.override(this.director.frame(s, t, {
      dt: ft,
      motion: this.motion,
      view,
      shakeX: j.dx * l.scale,
      shakeY: j.dy * l.scale,
      deathAt: this.rite.deathAt,
      // Deck's deciding reel: the world slows and the camera leans in on the hero while it crawls.
      tease: decidingOf(s)?.d ?? 0,
      hold: this.rite.holding(t),
    })));
    // Deck's tease lives on the hero's halo (soul tint, a notch per rune, a flash on the landing).
    teaseHalo(rigOptions, state, t, this.motion);
    this.drawWorld(g, state, frame, view, dpr);
    // (the fate's light reaches the road too, lighter than the sky)
    const fin = finaleOf(state, t);
    if (fin) drawFinaleWorld(g, fin.ending, finaleLight(fin.ending, fin.e, this.motion), 0, 0, view.w, view.h);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.translate(l.x, l.y);
    g.scale(l.scale, l.scale);
    const hs = state as HudState;
    const chip = this.tutor.next({
      ...state,
      coach: hs.coach,
      // Warnings, pushes, trials and offers have the rider's attention: chips wait.
      busy: !!offer || !!bannerOf(hs),
    });
    // The deck's tease and payoff reach into the world: it needs the render time and where the hero's hood is.
    const spx = this.focusPx;
    const hero = heroFocus.r > 0 ? { x: (heroFocus.x * spx) / l.scale, y: (heroFocus.y * spx) / l.scale, r: (heroFocus.r * spx) / l.scale } : null;
    overlay(g, state, l, bike.power3s, this.motion, chip, { t, hero });
    if (this.endAt) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const k = this.motion ? Math.min(1, (performance.now() - this.endAt) / 600) : 1;
      drawBuildCard(
        g,
        w,
        h,
        this.insets.bottom,
        {
          name: buildName(state.mods, state.hand),
          slots: state.slots,
          hand: state.hand.name,
          mods: state.mods,
          kills: state.kills,
          score: state.score,
          slain: state.dead,
          oath: state.oath,
          minutes: state.minutes,
          ...(hs.stakes ? { runs: hs.stakes.run, deaths: hs.stakes.deaths, blinds: (hs.stakes as { cleared?: number }).cleared } : {}),
        },
        k,
      );
    }
    // The photosensitivity guard holds the presented frame (world and HUD) to its luma limits.
    this.guard.apply(c, g, [view.top * dpr, view.bottom * dpr], performance.now() / 1000);
    this.audio.tick(state);
  }
}
