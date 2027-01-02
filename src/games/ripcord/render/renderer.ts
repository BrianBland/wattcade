import { NO_INSETS, type GameRenderer, type Insets } from '../../../contracts';
import { motionScale } from '../../../core/feel';
import type { State } from '../sim/game';
import { layout, playBand, tapAction, type Layout } from './layout';
import { RipAudio } from './audio';
import { JuiceCamera } from './juice';
import { createFlashGuard } from './guard';
import { offerOf, bannerOf, teaseHalo, type HudState } from './hud';
import { disposeOverlay, overlay } from './leanHud';
import { drawV8Debug } from './v8Debug';
import { createCoach, type Coach } from './coach';
import { Ahead, OPENING, paintOpening } from './opening';
import { drawLobby, lobbyCounts, lobbyLayout, lobbyTap, type LobbyLayout } from './lobby';
import type { LobbyView } from '../sim/lobby';
import { buildName } from '../sim/meta';
import { CARD_S, drawBuildCard } from './buildCard';
import { createPainter, createPixelStage, type Painter, type PixelStage } from './paint';
import { bossGait, bossPoseOf, chestOf, drawBossRig, drawFoe, drawFoeFx, drawHero, heroFocus, heroReady, heroRimFor, loadFoeArt, mirrorFoes, mirrorHero, releaseFoes, resetHero, roomFoes, rigOptions, setBossMotion, setFoeMotion, warmBoss, type BossLook } from './rig';
import { createDirector, juiceBeats, type DirFrame, type Director } from './run/director';
import { bossScale, roomView } from './run/arena';
import { actorClip, baseU, type CamView } from './run/camera';
import { drawYanks } from './run/yank';
import { drawGrapple } from './run/grapple';
import { bladeInput } from './rig/heroBlade';
import { drawGateShutter, drawGateTower, releaseGate } from './run/gateDraw';
import { drawBlow, drawWarning } from './run/slam';
import { drawWard } from './run/ward';
import { drawStand, releaseStand } from './run/standDraw';
import { createHits } from './hits';
import { loadProps } from './run/props';
import { drawRoom, drawRoomBursts } from './run/arenaDraw';
import { drawCord, drawDark, Silhouette } from './run/death';
import { heroU } from './run/tune';
import { drawMist, releaseMist } from './run/mist';
import { fineLayer } from './run/sprites';
import type { HeroPose, SpriteLayer, Strike } from './run/types';
import { createRite, type Rite } from './rite';
import { isRitePose } from './rite/afterimage';
import { decidingOf } from './reels';
import { horizonOf } from './paint/hires';
import { drawFinaleSky, drawFinaleWorld, finaleHolds, finaleLight, finaleOf, finalePose, templeLook } from './run/finale';
import { districtOf, LOOKS } from './paint/palette';
import { drawDoors } from './paint/tower';
import { AIR } from './paint/values';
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

/** Seconds before a boss's stage that its cutout is cut to size. */
const WARM_S = 9,
  /** Seconds between two of its cutouts. */
  WARM_GAP = 0.45;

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
  /** The build sheet is up: a tap over it puts it away. */
  private sheet = false;
  private debugStats = false;
  private tutor: Coach = createCoach();
  private lobby?: LobbyLayout;
  private endAt = 0;
  private stage?: PixelStage;
  private painter?: Painter;
  private director: Director = createDirector();
  private lastFrame?: DirFrame;
  private hits = createHits();
  private mark: { x: number; y: number } | null = null;
  /** The boss's sim view as last seen: one that falls or gets away in its room outlives the sim's fight. */
  private bossHeld?: NonNullable<State['boss']>;
  private rite: Rite = createRite();
  /** How many of the next boss's looks are cut. */
  private warmed = 0;
  /** What the ride opens on, painted while the rider is in the lobby. */
  private ahead = new Ahead();
  /** CSS px the lobby lifts the opening shot by, so he stands clear of its panel; eased away as the ride starts. */
  private lift = 0;
  /** Which way he ran last frame, in a boss room or a tower (its middle, and whether it was mirrored). */
  private turned: { cx: number; flip: boolean } | null = null;
  private silhouette = new Silhouette();
  private respawning = false;
  private tap = (e: PointerEvent) => {
    if (this.lobby) {
      const b = this.canvas.getBoundingClientRect(),
        hit = lobbyTap(this.lobby, e.clientX - b.left, e.clientY - b.top);
      if (hit) this.send?.(hit);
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
      this.sheet,
    );
    if (action) this.send?.(action);
  };
  readonly still = 'paused';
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
    await Promise.all([this.painter?.ready(), loadFoeArt(), loadProps(), heroReady(), this.rite.ready()]);
  }
  /** The first frame's district plates (the painter loads them per district; a ride usually starts on the roofs). */
  async prepare(snapshot: unknown) {
    const s = snapshot as State;
    if ((snapshot as { phase?: string })?.phase !== 'lobby' && s?.stage) await this.painter?.prepare?.(s);
  }
  setInsets(i: Insets) {
    this.insets = i;
  }
  unmount() {
    this.audio.dispose();
    this.ahead.stop();
    this.painter?.dispose();
    this.stage?.dispose();
    this.painter = undefined;
    this.stage = undefined;
    this.lastFrame = undefined;
    this.rite.dispose();
    this.guard.dispose();
    releaseFoes();
    releaseStand();
    releaseGate();
    releaseMist();
    disposeOverlay();
    this.canvas.removeEventListener('pointerdown', this.tap);
    this.canvas.remove();
    this.canvas.width = 0;
    this.send = undefined;
    this.view = undefined;
    this.lobby = undefined;
  }
  ending() {
    this.endAt = performance.now();
    return CARD_S;
  }
  /** The level draws into the pixel stage: painter back (Rite's Afterimage between the far plate and the mid skyline),
   *  gore decals, Rite back (scorch, the kill chain), painter front. The actors, gore and Rite front go over it at full
   *  resolution (`over`). */
  private drawWorld(target: CanvasRenderingContext2D, state: State, painted: DirFrame, view: CamView, dpr: number) {
    const st = this.stage,
      painter = this.painter;
    if (!st || !painter) return;
    if (st.resize(view.w, view.h, view.px, view.h - view.bottom)) painter.resize(st.stage);
    const g = st.begin();
    const v = st.view(painted.camera);
    // (run/arena.ts, run/tower.ts) A boss room or a tower's floor that runs left is played in its mirror image. The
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
    painter.back(g, world, state, wv.toScreen, (pg, depth, openSky) => facing(pg, () => rite.plate(pg, depth, openSky)));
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
      if (frame.crash)
        inWorld(ag, (R) => {
          ag.scale(1 / R.k, 1 / R.k);
          drawGateTower(ag, frame.crash!, frame.show, R, this.motion);
        });
      if (painted.doors) inWorld(ag, () => drawDoors(ag, painted.doors!, v.u, wv.toScreen, LOOKS[districtOf(painted.level.span(painted.doors![0].x, painted.doors![0].x)[0]?.district)]));
      /** In the sprite layer's own px (`L.u`, `L.toScreen`). */
      const fine = (draw: () => void) => {
        ag.save();
        ag.scale(1 / L.k, 1 / L.k);
        draw();
        ag.restore();
      };
      const fineAt = (x: number, y: number, draw: (g: CanvasRenderingContext2D, u: number) => void) => L.drawSprite(x, y, (lg) => draw(lg, L.u));
      foeFx('back', state.fx);
      // Where the foe he is fighting stands, in device px (the HUD's numbers fly off it).
      this.mark = null;
      const markAt = (at: SpriteLayer, x: number, y: number) => {
        const m = ag.getTransform(),
          [sx, sy] = at.toScreen(x, y);
        this.mark = { x: m.e + (m.a * sx) / at.k, y: m.f + (m.d * sy) / at.k };
      };
      ag.save();
      ag.beginPath();
      ag.rect(clip.x, clip.y, clip.w, clip.h);
      ag.clip();
      // (a boss that falls or gets away in its room outlives the sim's fight: its last view plays the end)
      const gone = !state.boss && frame.boss?.scale !== undefined;
      const boss = gone ? this.bossHeld : (this.bossHeld = state.boss ?? undefined);
      const dying = state.fx.some((f) => f.kind === 'boss' && state.t - f.at < 2.6);
      // (the next stage's boss is cut to size on the road to it, a look a frame)
      const next = state.stage?.nextBoss;
      if (!next) this.warmed = 0;
      else if (this.warmed >= 0 && state.stage.len - state.sec < WARM_S - this.warmed * WARM_GAP) {
        const big = baseU({ ...view, ...roomView(next) }) * L.k * bossScale(next);
        this.warmed = warmBoss(next as BossLook, big, this.warmed) ? this.warmed + 1 : -1;
      }
      if (frame.boss && boss && (!state.dead || dying || gone || finaleHolds(state, frame.t))) {
        const b = frame.boss;
        // the idle/telegraph/toll loop runs on the show clock and its blows age on it from the presented contact (the
        // director's `hit`), so a hitstop holds the whole giant; the legs step with its world x
        const pose = bossPoseOf(boss, frame.t, -1, frame.show);
        pose.hitS = b.hit;
        if (boss.id === 'archbishop') Object.assign(pose, templeLook(state.stakes, pose), fin && boss.fate ? finalePose(fin.ending, fin.e) : {});
        if (b.scale !== undefined) {
          // beaten into the door it goes down; in the air or on its knees it does not swing
          pose.down = b.down ?? 0;
          pose.slump = Math.max(pose.slump, pose.down);
          if (b.air || pose.down > 0.3 || (b.fell ?? -1) >= 0) pose.attack = undefined;
          // (its room says when an elite falls: one killed in the air lands first; the Temple's end is its fate's)
          if (boss.id !== 'archbishop') pose.dying = b.fell ?? -1;
        }
        pose.gait = bossGait.update(b.x, frame.show, pose.facing);
        const size = b.scale ?? 1;
        pose.walk = { d: bossGait.dist / size, v: (bossGait.vx * pose.facing) / size };
        if (room) {
          pose.air = Math.max(0, Math.min(1, (b.y - room.y) / 1.6));
          pose.rise = Math.max(0, b.y - room.y) / size;
          pose.landS = room.land;
          if (frame.slam) pose.ahead = (b.x - frame.slam.x1) / size;
        }
        fineAt(b.x, b.y, (bg, bu) => drawBossRig(bg, boss.id as BossLook, pose, bu * size));
        markAt(L, b.x, b.y + 1.5 * size);
        // The plate it wears, on its chest wherever its body goes.
        const chest = room?.ward && chestOf(boss.id as BossLook, pose);
        if (chest) {
          const [wx, wy] = L.toScreen(b.x - chest.x * size, b.y + chest.y * size);
          fine(() => drawWard(ag, room!.ward!, wx, wy, chest.r * size * L.u, frame.show, this.motion, flip));
        }
      } else bossGait.reset();
      if (room)
        inWorld(ag, (R) => {
          ag.scale(1 / R.k, 1 / R.k);
          drawRoomBursts(ag, room, R, frame.boss ? (flip ? 2 * room.cx - frame.boss.x : frame.boss.x) : null, this.motion);
        });
      // Its blow: the floor it will take, under the bodies; then the blow, under the hero only.
      if (frame.slam) fine(() => drawWarning(ag, frame.slam!, L.u, L.toScreen));
      drawMist(ag, frame, v.u, v.toScreen, AIR[districtOf(state.stage?.districtName)].far);
      for (const f of frame.foes) fineAt(f.x, f.y, (fg, fu) => drawFoe(fg, f, foeFrame, fu));
      // The heavy's shield, over its body and under the hero's blade.
      if (frame.stand) {
        const body = frame.foes.find((f) => f.id === frame.stand!.id);
        ag.save();
        if (frame.stand.turned) {
          // (on a tower's other floor it faces the other way)
          const [sx] = v.toScreen(frame.stand.x, frame.stand.y);
          ag.translate(2 * sx, 0);
          ag.scale(-1, 1);
        }
        if (frame.stand.phase === 'hold') markAt(L, frame.stand.x - 0.6, frame.stand.y + 2.9);
        ag.scale(1 / L.k, 1 / L.k);
        drawStand(ag, frame.stand, { u: L.u, toScreen: L.toScreen, w: L.w, bottom: clip.h * L.k }, frame.show, this.motion, body?.reaction === 'attack' ? body.reactionS : 9);
        ag.restore();
      }
      if (frame.slam) fine(() => drawBlow(ag, frame.slam!, L.u, L.toScreen, this.motion));
      drawYanks(ag, frame, v.u, v.toScreen, clip);
      if (frame.crash)
        inWorld(ag, (R) => {
          ag.scale(1 / R.k, 1 / R.k);
          drawGateShutter(ag, frame.crash!, frame.show, R, this.motion);
        });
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
        g.save();
        if (back !== 1) {
          g.translate(hx, hy);
          g.scale(back, back);
          g.translate(-hx, -hy);
        }
        painter.under?.(g);
        // the War Temple's fate takes the sky: a bright dawn, a dim one, or a city that stays dark (run/finale.ts)
        const k = fin ? finaleLight(fin.ending, fin.e) : 0;
        if (fin && k > 0) {
          const ph = playH(st.stage);
          const sunX = world.boss ? wv.toScreen(world.boss.x, world.boss.y)[0] : st.stage.w * 0.72;
          drawFinaleSky(g, fin.ending, k, st.stage.w, ph, horizonOf(ph, frame.framing).horizon, sunX, st.stage.h);
        }
        g.restore();
        // (the walls do: they are the level's own)
        painter.walls?.(g);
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
      st.present(target, 0, 0, frame.camera, layers);
      target.restore();
    } else st.present(target, 0, 0, frame.camera, layers);
  }
  /** Slide what is drawn up by `lift` (the strip left under it is behind the lobby's panel, or gone in half a second). */
  private raise(g: CanvasRenderingContext2D, c: HTMLCanvasElement) {
    const d = Math.round((this.lift * c.height) / Math.max(1, c.clientHeight));
    if (d <= 0) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(c, 0, d, c.width, c.height - d, 0, 0, c.width, c.height - d);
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
      const s = raw as LobbyView,
        view = playBand(layout(w, h, this.insets), w, h, this.insets);
      this.ahead.step([w, h, dpr, ...Object.values(this.insets)].join(), () => paintOpening(this.stage!, this.painter!, view, dpr, this.motion));
      if (this.ahead.done) {
        // The ride's own first shot: he waits on the roof he will leap from.
        const opening = { ...OPENING, t: s.t },
          frame = this.director.frame(opening, s.t, { dt: 1 / 60, motion: this.motion, view });
        rigOptions.rim = heroRimFor('Bell yard');
        this.drawWorld(g, opening, frame, view, dpr);
        const feet = heroFocus.y / dpr + 60,
          foot = lobbyLayout(w, h, this.insets, lobbyCounts(s)).foot;
        this.lift = Math.max(0, feet - foot);
        this.raise(g, c);
      } else {
        g.fillStyle = '#07090d';
        g.fillRect(0, 0, w, h);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.lobby = drawLobby(g, s, w, h, this.insets, this.motion);
      return;
    }
    if (this.lobby) {
      this.ahead.stop();
      this.director = createDirector();
    }
    this.lobby = undefined;
    const l = (this.view = layout(w, h, this.insets));
    const offer = offerOf(state as HudState);
    this.choosing = offer ? offer.options.length : 0;
    this.sheet = !!(state as HudState).sheet;
    const g = c.getContext('2d', { alpha: false })!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The world: the run director places the hero, foes and camera; the painter and rigs draw into the pixel stage.
    const ft = fraction / 30;
    const t = state.t + ft;
    // Shake lands on the presented contacts (the sim's kill time is the wind-up's start).
    // (the Afterimage's frozen poses are not hits: no beats for them)
    const j = this.juice.frame({ t, fx: juiceBeats(state.fx, (this.lastFrame?.swings ?? []).filter((st) => !isRitePose(st))) }, this.motion, performance.now() / 1000);
    const view = playBand(l, w, h, this.insets);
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
    if (this.lift > 0.5) {
      this.raise(g, c);
      this.lift *= this.motion ? 0.9 : 0;
    }
    // (the fate's light reaches the road too, lighter than the sky)
    const fin = finaleOf(state, t);
    if (fin) drawFinaleWorld(g, fin.ending, finaleLight(fin.ending, fin.e), 0, 0, view.w, view.h);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.translate(l.x, l.y);
    g.scale(l.scale, l.scale);
    const hs = state as HudState;
    const chip = this.tutor.next({
      ...state,
      // Warnings, pushes and offers have the rider's attention: chips wait.
      busy: !!offer || !!bannerOf(hs),
    });
    // The deck's tease and payoff reach into the world: it needs the render time and where the hero's hood is.
    // (heroFocus is in device px: he draws on the full-resolution canvas)
    const spx = 1 / dpr;
    const hero = heroFocus.r > 0 ? { x: (heroFocus.x * spx) / l.scale, y: (heroFocus.y * spx) / l.scale, r: (heroFocus.r * spx) / l.scale } : null;
    this.hits.read(state.v8, t, s.rev);
    if (!offer && !state.stakes.dying) this.hits.draw(g, state.v8, t, this.mark && { x: (this.mark.x * spx - l.x) / l.scale, y: (this.mark.y * spx - l.y) / l.scale }, this.motion);
    overlay(g, state, l, bike.power3s, this.motion, chip, { t, hero });
    // Raw numbers as text, for tuning rides (the profile's debug stats).
    if (this.debugStats) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawV8Debug(g, state.v8, state.t, w);
    }
    if (this.endAt) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const run = (state as HudState).run;
      if (run)
        drawBuildCard(g, w, h, this.insets.bottom, {
          ending: hs.stakes.ending,
          name: buildName(state.mods, state.hand),
          slots: state.slots,
          minutes: state.minutes,
          kills: state.kills,
          gates: hs.stakes.cleared + '/' + hs.stakes.gates,
          vaults: state.vaults,
          deaths: hs.stakes.deaths,
          run,
        }, (performance.now() - this.endAt) / 1000, this.motion);
    }
    // The photosensitivity guard holds the presented frame (world and HUD) to its luma limits.
    this.guard.apply(c, g, [view.top * dpr, view.bottom * dpr], performance.now() / 1000);
    this.audio.tick(state);
  }
}
