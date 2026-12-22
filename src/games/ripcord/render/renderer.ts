import { NO_INSETS, type GameRenderer, type Insets } from '../../../contracts';
import { motionScale } from '../../../core/feel';
import type { State } from '../sim/game';
import { layout, leanLayout, tapAction, type Layout, type LeanLayout } from './layout';
import { RipAudio } from './audio';
import { JuiceCamera } from './juice';
import { createFlashGuard } from './guard';
import { overlay, offerOf, bannerOf, disposeHud, teaseHalo, type HudState } from './hud';
import { disposeLean, leanOverlay } from './leanHud';
import { drawV8Debug } from './v8Debug';
import { v8Of } from './v8View';
import { createCoach, type Coach } from './coach';
import { drawLobby, inside as inRect, type LobbyLayout } from './lobby';
import type { LobbyView } from '../sim/lobby';
import { buildName } from '../sim/meta';
import { drawBuildCard } from './buildCard';
import { createPainter, createPixelStage, type Painter, type PixelStage } from './paint';
import { bossGait, bossPoseOf, drawBossRig, drawFoe, drawFoeFx, drawHero, heroFocus, heroReady, heroRimFor, loadFoeArt, mirrorFoes, mirrorHero, releaseFoes, resetHero, roomFoes, rigOptions, setBossMotion, setFoeMotion, type BossLook } from './rig';
import { createDirector, heldBoss, juiceBeats, type DirFrame, type Director } from './run/director';
import { actorClip, baseU, type CamView } from './run/camera';
import { drawYanks } from './run/yank';
import { drawGrapple } from './run/grapple';
import { bladeInput } from './rig/heroBlade';
import { drawCrash } from './run/crash';
import { drawSlam } from './run/slam';
import { drawStand, releaseStand } from './run/standDraw';
import { PLATE_SCALE } from './run/arena';
import { drawRoom, drawRoomBursts, releaseArena } from './run/arenaDraw';
import { drawCord, drawDark, Silhouette } from './run/death';
import { heroU, LEAN, PX } from './run/tune';
import { fineLayer } from './run/sprites';
import type { HeroPose, SpriteLayer, Strike } from './run/types';
import { createRite, type Rite } from './rite';
import { isRitePose } from './rite/afterimage';
import { decidingOf } from './reels';
import { drawFarTemple, FAR_ENDING_DELAY, farFoot, farShows, releaseFarTemple, type Ending, type FarTemple } from './rig/templeFar';
import { horizonOf } from './paint/hires';
import { drawFinaleSky, drawFinaleWorld, finaleHolds, finaleLight, finaleOf, finalePose, templeLook } from './run/finale';
import { districtOf, giantHaze, LOOKS } from './paint/palette';
import { drawDoors } from './paint/tower';
import { playH, pullAt } from './paint/stage';

/** A boss room's (or a tower floor's) frame as the world sees it: its actors and camera reflected about x `c` (the painter lights and
 *  scrolls by them; the level itself is never mirrored). */
function mirrored(f: DirFrame, c: number): DirFrame {
  const m = (x: number) => 2 * c - x;
  return {
    ...f,
    hero: { ...f.hero, x: m(f.hero.x), vx: -f.hero.vx },
    foes: f.foes.map((q) => ({ ...q, x: m(q.x), facing: -q.facing as 1 | -1 })),
    camera: { ...f.camera, x: m(f.camera.x) },
    ...(f.boss ? { boss: { ...f.boss, x: m(f.boss.x) } } : {}),
  };
}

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
  private v8 = false;
  private debugStats = false;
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
  /** Which way he ran last frame, in a boss room or a tower (its middle, and whether it was mirrored). */
  private turned: { cx: number; flip: boolean } | null = null;
  private silhouette = new Silhouette();
  private respawning = false;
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
      this.v8,
    );
    if (action) this.send?.(action);
  };
  mount(host: HTMLElement, ctx: Parameters<GameRenderer['mount']>[1]) {
    this.audio = new RipAudio();
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
    this.send = ctx.send;
    this.motion = motionScale(ctx.profile);
    this.debugStats = !!ctx.profile.settings?.debugStats;
    this.insets = ctx.insets ?? NO_INSETS;
    this.tutor = createCoach();
    host.appendChild(this.canvas);
    this.canvas.addEventListener('pointerdown', this.tap);
    this.stage = createPixelStage();
    this.painter = createPainter({ motion: this.motion });
    this.director = createDirector();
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
    // (at the sprite layer's density: PX fine px per stage px)
    const u = baseU(this.camView(layout(w, h, this.insets), w, h)) * PX;
    await Promise.all([this.painter?.ready(), loadFoeArt(), heroReady(), this.rite.ready()]);
  }
  /** The first frame's district plates (the painter loads them per district; a ride usually starts on the roofs). */
  async prepare(snapshot: unknown) {
    const s = snapshot as State;
    if ((snapshot as { phase?: string })?.phase !== 'lobby' && s?.stage) await this.painter?.prepare?.(s);
  }
  /** The play band for the run camera: under the timeline strip, above the deck and the shell's inset; a boss's head
   *  stays under the objective panel. */
  private camView(l: Layout | LeanLayout, w: number, h: number): CamView {
    // v8: the world runs to the screen's edge under the reels; the road stays above them.
    if ('lean' in l)
      return {
        w,
        h,
        top: l.y + (l.ask.y + l.ask.h) * l.scale,
        bottom: h - this.insets.bottom,
        px: PX,
        clearTop: l.y + l.clearTop * l.scale,
        foot: l.y + (l.foot.y - 4) * l.scale,
        ...LEAN,
      };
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
    this.painter = undefined;
    this.stage = undefined;
    this.lastFrame = undefined;
    this.rite.dispose();
    this.guard.dispose();
    releaseFoes();
    releaseStand();
    releaseArena();
    releaseFarTemple();
    disposeHud();
    disposeLean();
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
    drawFarTemple(g, s.w, ph, farFoot(hz.horizon, hz.ground, ph, near), (frame.framing?.bandTop ?? 0) + 2, u, k.temple, ending, e, frame.t, this.motion, near, k.last?.state === 'cleared' ? state.t - k.last.at : -1, giantHaze(state.stage?.districtName));
  }
  private drawWorld(target: CanvasRenderingContext2D, state: State, painted: DirFrame, view: CamView, dpr: number) {
    const st = this.stage,
      painter = this.painter;
    if (!st || !painter) return;
    if (st.resize(view.w, view.h, view.px, view.h - view.bottom)) painter.resize(st.stage);
    const g = st.begin();
    const v = st.view(painted.camera);
    // v8 (run/arena.ts, run/tower.ts): a boss room or a tower's floor that runs left is played in its mirror image. The
    // world is painted as it is; the actors draw in their own space, reflected about the middle of the screen.
    const room = painted.room,
      turn = painted.turn;
    const flip = !!turn?.flip;
    if (turn && this.turned && this.turned.cx === turn.cx && this.turned.flip !== flip) {
      mirrorHero(turn.cx);
      mirrorFoes(turn.cx);
      this.rite.mirror(turn.cx);
    }
    this.turned = turn ? { cx: turn.cx, flip } : null;
    roomFoes(room && room.doors[0] > 0.5 && room.doors[1] > 0.5 ? room : painted.walls ? { ...painted.walls, walls: true } : null);
    const world = flip ? mirrored(painted, turn!.cx) : painted;
    // (the actors stand on the level as they see it)
    const frame = painted.ground ? { ...painted, level: painted.ground } : painted;
    const wv = flip ? st.view(world.camera) : v;
    const facing = <G extends CanvasRenderingContext2D>(ag: G, draw: () => void) => {
      if (!flip) return draw();
      ag.save();
      ag.translate(st.stage.w, 0);
      ag.scale(-1, 1);
      draw();
      ag.restore();
    };
    const rite = this.rite;
    rite.begin(g, v, st.stage, frame, frame.t);
    painter.back(g, world, state, wv.toScreen, (pg, depth, openSky) => {
      this.farTemple(pg, depth, openSky, state, frame, v.u);
      facing(pg, () => rite.plate(pg, depth, openSky));
    });
    // Bestiary splits the rite's victims along the cut that killed them.
    const foeFrame = rite.foeFrame(painted.stage ? { ...frame, level: painted.stage } : frame);
    facing(g, () => rite.back());
    const clip = actorClip(view);
    // v6 sprite layer (run/sprites.ts): the level, its fog, weather and foreground stay on the PX stage; the actors,
    // the gore and the rite's strikes draw after it straight onto the full-resolution canvas (present's `over`), at
    // the layer's density (the hero at 1 CSS px per art px).
    painter.front(g, frame.swings === frame.strikes ? world : { ...world, strikes: frame.swings }, state, wv.toScreen);
    // v6 (run/finale.ts): the War Temple carries the layers the ride kept, and stays on the road to play its fate
    const fin = finaleOf(state, frame.t);
    /** Draw in world space from inside the actors' mirror (the room's doors, the district's gate in one of them). */
    const inWorld = (ag: CanvasRenderingContext2D, draw: (R: SpriteLayer) => void) => {
      ag.save();
      if (flip) {
        ag.translate(st.stage.w, 0);
        ag.scale(-1, 1);
      }
      draw(fineLayer(ag, st.stage, wv));
      ag.restore();
    };
    const actors = (ag: CanvasRenderingContext2D, L: SpriteLayer) => {
      rite.begin(ag, v, st.stage, frame, frame.t);
      // Bestiary: gore draws in fine px (L.toScreen) through present's transform
      const foeFx = (layer: 'back' | 'front', fx?: State['fx']) => {
        ag.save();
        ag.scale(1 / L.k, 1 / L.k);
        drawFoeFx(ag, foeFrame, L.u, L.toScreen, layer, fx);
        ag.restore();
      };
      if (room)
        inWorld(ag, (R) => {
          ag.scale(1 / R.k, 1 / R.k);
          drawRoom(ag, room, R, frame.show, this.motion);
        });
      if (painted.doors) inWorld(ag, () => drawDoors(ag, painted.doors!, v.u, wv.toScreen, LOOKS[districtOf(painted.level.span(painted.doors![0].x, painted.doors![0].x)[0]?.district)]));
      const fineAt = (x: number, y: number, draw: (g: CanvasRenderingContext2D, u: number) => void) => L.drawSprite(x, y, (lg) => draw(lg, L.u));
      foeFx('back', state.fx);
      ag.save();
      ag.beginPath();
      ag.rect(clip.x, clip.y, clip.w, clip.h);
      ag.clip();
      // (a boss that falls or gets away in its room outlives the sim's fight: its last view plays the end)
      const gone = !state.boss && frame.boss?.scale !== undefined;
      const boss = gone ? this.bossHeld : (this.bossHeld = heldBoss(this.bossHeld, state.boss, frame.freeze > 0));
      const dying = state.fx.some((f) => f.kind === 'boss' && state.t - f.at < 2.6);
      if (frame.boss && boss && (!state.dead || dying || gone || finaleHolds(state, frame.t))) {
        const b = frame.boss;
        // the idle/telegraph/toll loop runs on the show clock and its blows age on it from the presented contact (the
        // director's `hit`), so a hitstop holds the whole giant; the legs step with its world x
        const pose = bossPoseOf(boss, frame.t, -1, -1, frame.show);
        pose.hitS = b.hit;
        if (boss.id === 'archbishop') Object.assign(pose, templeLook(state.stakes, pose), fin && boss.fate ? finalePose(fin.ending, fin.e) : {});
        if (b.scale !== undefined) {
          // v8: beaten into the door it goes down; in the air or on its knees it does not swing
          pose.down = b.down ?? 0;
          pose.slump = Math.max(pose.slump, pose.down);
          if (b.air || pose.down > 0.3 || (b.fell ?? -1) >= 0) pose.attack = undefined;
          // (its room says when an elite falls: one killed in the air lands first; the Temple's end is its fate's)
          if (boss.id !== 'archbishop') pose.dying = b.fell ?? -1;
        }
        pose.gait = bossGait.update(b.x, frame.show, pose.facing);
        fineAt(b.x, b.y, (bg, bu) => drawBossRig(bg, boss.id as BossLook, pose, bu * (b.scale ?? 1)));
      } else bossGait.reset();
      // v8: the plate it holds up, and the dust it raises.
      if (room?.shield) {
        ag.save();
        ag.scale(1 / L.k, 1 / L.k);
        drawStand(ag, room.shield, { u: L.u * PLATE_SCALE, toScreen: L.toScreen, w: Infinity, bottom: clip.h * L.k, mirrored: flip }, frame.show, this.motion, 9);
        ag.restore();
      }
      if (room)
        inWorld(ag, (R) => {
          ag.scale(1 / R.k, 1 / R.k);
          drawRoomBursts(ag, room, R, frame.boss ? (flip ? 2 * room.cx - frame.boss.x : frame.boss.x) : null, this.motion);
        });
      // A boss attack's telegraph on the floor and its slam, under the bodies.
      if (frame.slam) drawSlam(ag, frame.slam, v.u, v.toScreen, this.motion);
      for (const f of frame.foes) fineAt(f.x, f.y, (fg, fu) => drawFoe(fg, f, foeFrame, fu));
      // v8: the heavy's shield, over its body and under the hero's blade.
      if (frame.stand) {
        const body = frame.foes.find((f) => f.id === frame.stand!.id);
        ag.save();
        if (frame.stand.turned) {
          // (on a tower's other floor it faces the other way)
          const [sx] = v.toScreen(frame.stand.x, frame.stand.y);
          ag.translate(2 * sx, 0);
          ag.scale(-1, 1);
        }
        ag.scale(1 / L.k, 1 / L.k);
        drawStand(ag, frame.stand, { u: L.u, toScreen: L.toScreen, w: L.w, bottom: clip.h * L.k }, frame.show, this.motion, body?.reaction === 'attack' ? body.reactionS : 9);
        ag.restore();
      }
      drawYanks(ag, frame, v.u, v.toScreen, clip);
      if (frame.crash) inWorld(ag, () => drawCrash(ag, frame.crash!, frame.show, v.u, wv.toScreen, this.motion));
      ag.restore();
      foeFx('front');
      // The hero over every foe and every dying body (v3-iter4 #1: he vanished behind the brute), clipped above the
      // deck. He performs only the swings with a body at the blade (no cuts at the air).
      const clipped = (draw: () => void) => {
        ag.save();
        ag.beginPath();
        ag.rect(clip.x, clip.y, clip.w, clip.h);
        ag.clip();
        draw();
        ag.restore();
      };
      // He is drawn at the layer's density (heroU of the fine u: ~2× the stage's art px).
      const hu = heroU(L.u);
      const hero = (h: HeroPose, swings: readonly Strike[]) => L.drawSprite(h.x, h.y, (lg) => drawHero(lg, h, swings, frame, hu));
      const death = frame.death;
      // The respawn cuts under the closed iris: the rig's coat, chain and puffs start over where he drops in.
      const respawning = death?.phase === 'respawn';
      if (respawning && !this.respawning) resetHero();
      this.respawning = respawning;
      if (!death)
        clipped(() => {
          if (frame.hero.cord) {
            ag.save();
            ag.scale(1 / L.k, 1 / L.k);
            drawGrapple(ag, frame.hero, bladeInput.glow, frame.show, L.u, L.toScreen);
            ag.restore();
          }
          hero(frame.hero, frame.swings);
        });
      rite.front();
      rite.light();
      if (death) {
        // The hanged beat: the stage irises to near-black, his own crimson cord, and him as a silhouette over the dark.
        drawDark(ag, death, v.toScreen, v.u, st.stage.w, st.stage.h);
        clipped(() => {
          drawCord(ag, death, v.toScreen);
          if (death.silhouette <= 0.01) hero(frame.hero, []);
          else
            this.silhouette.draw(ag, death.silhouette, (h) => {
              // (the buffer copies the context's transform: stage px through present's transform)
              const [sx, sy] = L.toScreen(frame.hero.x, frame.hero.y);
              h.translate(Math.round(sx) / L.k, Math.round(sy) / L.k);
              h.scale(1 / L.k, 1 / L.k);
              drawHero(h, frame.hero, [], frame, hu);
            });
        });
      }
    };
    // Nearest-neighbour upscale with shake, and a zoom punch around the hero on heavy hits. The painter's backdrop
    // (sky, god, far and mid plates) draws at full resolution under the stage, in the same shake, roll and punch.
    target.setTransform(dpr, 0, 0, dpr, 0, 0);
    const layers = {
      under: (g: CanvasRenderingContext2D) => {
        // (the backdrop does not take part in a change of zoom)
        const [hx, hy] = pullAt(world, wv.toScreen);
        const back = (1 + frame.punch + frame.push) / (1 + frame.punch + frame.push + frame.pull - 1);
        if (back !== 1) {
          g.translate(hx, hy);
          g.scale(back, back);
          g.translate(-hx, -hy);
        }
        painter.under?.(g);
        // the War Temple's fate takes the sky: a bright dawn, a dim one, or a city that stays dark (run/finale.ts)
        const k = fin ? finaleLight(fin.ending, fin.e, this.motion) : 0;
        if (fin && k > 0) {
          const ph = playH(st.stage);
          const sunX = world.boss ? wv.toScreen(world.boss.x, world.boss.y)[0] : st.stage.w * 0.72;
          drawFinaleSky(g, fin.ending, k, st.stage.w, ph, horizonOf(ph, frame.framing).horizon, sunX);
        }
      },
      over: (g: CanvasRenderingContext2D) => facing(g, () => actors(g, fineLayer(g, st.stage, v))),
    };
    // (and the reel tease's slow push on him)
    if (frame.punch + frame.push + frame.pull - 1 > 0.002) {
      const [hx, hy] = pullAt(world, wv.toScreen);
      const k = frame.punch + frame.push + frame.pull;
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
    this.v8 = !!v8Of(state);
    const lean = this.v8 ? leanLayout(w, h, this.insets) : null;
    const l = (this.view = lean ?? layout(w, h, this.insets));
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
    // His rim light is the complement of the district's key (v6, review #9).
    rigOptions.rim = heroRimFor(districtOf(state.stage?.districtName));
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
    // (heroFocus is in device px: he draws on the full-resolution canvas)
    const spx = 1 / dpr;
    const hero = heroFocus.r > 0 ? { x: (heroFocus.x * spx) / l.scale, y: (heroFocus.y * spx) / l.scale, r: (heroFocus.r * spx) / l.scale } : null;
    if (lean) leanOverlay(g, state, lean, bike.power3s, this.motion, chip, { t, hero });
    else overlay(g, state, l, bike.power3s, this.motion, chip, { t, hero });
    // v8's raw numbers as text, for tuning rides (the profile's debug stats).
    const v8 = v8Of(state);
    if (v8 && this.debugStats) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawV8Debug(g, v8, state.t, w);
    }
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
