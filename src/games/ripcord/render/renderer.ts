import { NO_INSETS, type GameRenderer, type Insets } from '../../../contracts';
import { motionScale } from '../../../core/feel';
import type { State } from '../sim/game';
import { layout, tapAction, type Layout } from './layout';
import { ivory } from './art';
import { RipAudio } from './audio';
import { effects } from './effects';
import { JuiceCamera } from './juice';
import { drawFinisher } from './finishers';
import { overlay, offerOf, bannerOf, disposeHud, type HudState } from './hud';
import { createCoach, type Coach } from './coach';
import { drawLobby, inside as inRect, type LobbyLayout } from './lobby';
import type { LobbyView } from '../sim/lobby';
import { buildName } from '../sim/meta';
import { drawBuildCard } from '../card';
import { createPainter, createPixelStage, type Painter, type PixelStage } from './paint';
import { bossPoseOf, drawBossRig, drawFoe, drawFoeFx, drawHero, heroReady, loadFoeArt, releaseFoes, resetHero, rigOptions, setBossMotion, setFoeMotion, type BossLook } from './rig';
import { createDirector, type DirFrame, type Director } from './run/director';
import { actorClip, baseU, type CamView } from './run/camera';
import { drawYanks } from './run/yank';
import { drawCrash } from './run/crash';
import { overlayMap } from './run/overlay';
import { PX } from './run/tune';

type Fx = State['fx'][number];
/** Effects the world now presents itself (Blade's swings, Bestiary's gore, the hero's own knock and roll). */
const WORLD_FX = new Set(['slash', 'knock', 'roll']);
/** The fx the 2D overlays still draw: spells, pickups, finishers and the victims they own. */
function overlayFx(fx: readonly Fx[]): Fx[] {
  const finishers = new Set<number>();
  for (const f of fx) if (f.kind === 'rip' || f.kind === 'shadow') finishers.add(f.at);
  return fx.filter((f) => {
    if (WORLD_FX.has(f.kind)) return false;
    if (f.kind === 'kill' || f.kind === 'break') return finishers.has(f.at) || (f as { order?: number }).order !== undefined;
    return true;
  });
}

export class Renderer implements GameRenderer {
  private canvas!: HTMLCanvasElement;
  private audio!: RipAudio;
  private insets = NO_INSETS;
  private motion = 1;
  private juice = new JuiceCamera();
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
    setFoeMotion(this.motion);
    setBossMotion(this.motion);
    rigOptions.motion = this.motion;
    resetHero();
  }
  async ready() {
    // The hero's sprites are warmed at the zoom the run camera will use, so the first frame already shows him.
    const w = this.canvas.clientWidth || 1180,
      h = this.canvas.clientHeight || 820;
    await Promise.all([this.painter?.ready(), loadFoeArt(), heroReady(baseU(this.camView(layout(w, h, this.insets), w, h)))]);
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
    this.painter = undefined;
    this.stage = undefined;
    this.lastFrame = undefined;
    releaseFoes();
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
  /** Pixel stage: painter back → gore decals → boss, foes, hero (clipped above the deck) → gore → painter front. */
  private drawWorld(target: CanvasRenderingContext2D, state: State, frame: DirFrame, view: CamView, dpr: number) {
    const st = this.stage,
      painter = this.painter;
    if (!st || !painter) return;
    if (st.resize(view.w, view.h, view.px, view.h - view.bottom)) painter.resize(st.stage);
    const g = st.begin();
    const v = st.view(frame.camera);
    painter.back(g, frame, state, v.toScreen);
    drawFoeFx(g, frame, v.u, v.toScreen, 'back');
    const clip = actorClip(view);
    g.save();
    g.beginPath();
    g.rect(clip.x, clip.y, clip.w, clip.h);
    g.clip();
    const at = (x: number, y: number, draw: () => void) => {
      const [sx, sy] = v.toScreen(x, y);
      if (sx < -v.u * 6 || sx > st.stage.w + v.u * 6) return;
      g.save();
      g.translate(Math.round(sx), Math.round(sy));
      draw();
      g.restore();
    };
    const boss = state.boss;
    const dying = state.fx.some((f) => f.kind === 'boss' && state.t - f.at < 2.6);
    if (frame.boss && boss && (!state.dead || dying)) {
      let hitAt = -1;
      for (let i = state.fx.length - 1; i >= 0 && i >= state.fx.length - 8; i--) {
        const f = state.fx[i];
        if ((f.kind === 'boss' || ((f.kind === 'kill' || f.kind === 'spell') && f.x >= 0.6)) && f.at <= frame.t) {
          hitAt = f.at;
          break;
        }
      }
      const b = frame.boss;
      at(b.x, b.y, () => drawBossRig(g, boss.id as BossLook, bossPoseOf(boss, frame.t, hitAt, -1), v.u));
    }
    for (const f of frame.foes) at(f.x, f.y, () => drawFoe(g, f, frame, v.u));
    at(frame.hero.x, frame.hero.y, () => drawHero(g, frame.hero, frame.strikes, frame, v.u));
    drawYanks(g, frame, v.u, v.toScreen);
    if (frame.crash) drawCrash(g, frame.crash, frame.show, v.u, v.toScreen, this.motion);
    g.restore();
    drawFoeFx(g, frame, v.u, v.toScreen, 'front');
    painter.front(g, frame, state, v.toScreen);
    // Nearest-neighbour upscale with shake, and a zoom punch around the hero on heavy hits.
    target.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (frame.punch > 0.002) {
      const [hx, hy] = v.toScreen(frame.hero.x, frame.hero.y + 0.6);
      const k = 1 + frame.punch;
      const cx = hx * st.stage.px,
        cy = hy * st.stage.px;
      target.save();
      target.translate(cx, cy);
      target.scale(k, k);
      target.translate(-cx, -cy);
      st.present(target, 0, 0, view.w, view.h, frame.camera);
      target.restore();
    } else st.present(target, 0, 0, view.w, view.h, frame.camera);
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
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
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
    const { W } = l;
    // The world: the run director places the hero, foes and camera; the painter and rigs draw into the pixel stage.
    const ft = fraction / 30;
    const t = state.t + ft;
    const j = this.juice.frame({ t, fx: state.fx }, this.motion, performance.now() / 1000);
    const view = this.camView(l, w, h);
    const s = {
      ...state,
      t,
      rev: state.rev + (state.cue.moving ? (state.cue.rpm * ft) / 60 : 0),
      travel: state.travel + ft * state.velocity,
      // Foes move with the ground between sim ticks (hounds a little faster).
      enemies: state.enemies.map((e) => ({ ...e, x: e.x - ft * state.velocity * (e.kind === 'hound' ? 1.18 : 1) })),
    };
    const frame = (this.lastFrame = this.director.frame(s, t, {
      dt: ft,
      motion: this.motion,
      view,
      shakeX: j.dx * l.scale,
      shakeY: j.dy * l.scale,
    }));
    this.drawWorld(g, state, frame, view, dpr);
    // 2D overlays (spells, finishers, the sacrifice) in design units, mapped onto the world camera.
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.translate(l.x, l.y);
    g.scale(l.scale, l.scale);
    const wl: Layout = { ...l, H: l.world.H };
    const ov = overlayMap(frame, s.travel, view, l);
    const sFx = { ...s, fx: overlayFx(s.fx) };
    g.save();
    g.beginPath();
    g.rect(0, l.world.top, W, l.world.bottom - l.world.top);
    g.clip();
    g.save();
    g.translate(ov.b + j.dx, j.dy);
    g.scale(ov.a, ov.a);
    drawFinisher(g, sFx, wl, this.motion, ov.track, 'back');
    effects(g, sFx, wl, this.motion, ov.track);
    drawFinisher(g, sFx, wl, this.motion, ov.track, 'front');
    g.restore();
    if (j.flash) {
      g.fillStyle = ivory;
      g.globalAlpha = 0.45 * j.flash;
      g.fillRect(0, l.world.top, W, l.world.bottom - l.world.top);
      g.globalAlpha = 1;
    }
    g.restore();
    const hs = state as HudState;
    const chip = this.tutor.next({
      ...state,
      coach: hs.coach,
      // Warnings, pushes, trials and offers have the rider's attention: chips wait.
      busy: !!offer || !!bannerOf(hs),
    });
    overlay(g, state, l, bike.power3s, this.motion, chip);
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
        },
        k,
      );
    }
    this.audio.tick(state);
  }
}
