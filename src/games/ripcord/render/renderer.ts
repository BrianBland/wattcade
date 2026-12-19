import { NO_INSETS, type GameRenderer, type Insets } from '../../../contracts';
import { motionScale } from '../../../core/feel';
import type { State } from '../sim/game';
import { layout, tapAction, type Layout } from './layout';
import { ink, ivory } from './art';
import { RipAudio } from './audio';
import { terrain } from './terrain';
import { world } from './world';
import { hero, foe, bishop } from './cast';
import { effects } from './effects';
import { JuiceCamera } from './juice';
import { overlay, offerOf, bannerOf, type HudState } from './hud';
import { createCoach, type Coach } from './coach';
import { drawLobby, inside as inRect, type LobbyLayout } from './lobby';
import type { LobbyView } from '../sim/lobby';
import { buildName } from '../sim/meta';
import { drawBuildCard } from '../card';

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
  }
  setInsets(i: Insets) {
    this.insets = i;
  }
  unmount() {
    this.audio.dispose();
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
    if (l.x || l.y || this.insets.bottom || this.insets.right) {
      g.fillStyle = ink;
      if (l.x) g.fillRect(0, 0, l.x, h);
      if (l.y) g.fillRect(0, 0, w, l.y);
      if (this.insets.bottom) g.fillRect(0, h - this.insets.bottom, w, this.insets.bottom);
      if (this.insets.right) g.fillRect(w - this.insets.right, 0, this.insets.right, h);
    }
    g.translate(l.x, l.y);
    g.scale(l.scale, l.scale);
    const { W } = l;
    // Hitstop holds the render clock on the impact frame; the sim never pauses.
    const j = this.juice.frame({ t: state.t + fraction / 30, fx: state.fx }, this.motion, performance.now() / 1000);
    const dt = fraction / 30 - j.hold;
    const s = {
      ...state,
      t: state.t + dt,
      rev: state.rev + (state.cue.moving ? (state.cue.rpm * dt) / 60 : 0),
      travel: state.travel + dt * state.velocity,
    };
    // The world keeps its own virtual height (see layout.world) and draws only between the strip and the deck.
    const wl: Layout = { ...l, H: l.world.H };
    const track = terrain(s, wl, this.motion);
    g.save();
    g.beginPath();
    g.rect(0, l.world.top, W, l.world.bottom - l.world.top);
    g.clip();
    if (j.dx || j.dy) {
      g.fillStyle = ink;
      g.fillRect(0, l.world.top, W, l.world.bottom - l.world.top);
      g.translate(j.dx, j.dy);
    }
    world(g, s, wl, this.motion, track);
    const y = track.floor(0.19),
      k = Math.min(1.32, (track.top - 99) / 212);
    const cast = s.fx.find((f) => f.kind === 'shadow' && s.t - f.at < 1.36);
    if (cast) {
      g.save();
      g.globalAlpha = 0.82 * Math.min(1, (1.36 - s.t + cast.at) * 3);
      hero(g, s, 0.36 * W, track.floor(0.36), Math.min(2.3, (track.floor(0.36) - 95) / 175), true);
      g.restore();
    }
    if (s.stage.piece === 'mirror') hero(g, s, W * 0.55, track.floor(0.55), 0.88 * k, false, track.jump(0.55));
    const dying = s.fx.find((f) => f.kind === 'boss' && s.t - f.at < 1.2);
    if (s.stage.boss && (!s.dead || dying)) {
      const by = track.floor(0.81);
      bishop(g, W * 0.81, by, s, Math.min(1.35, (by - 154) / 305), this.motion);
    }
    for (const e of s.enemies) {
      const pos = e.x - dt * s.velocity * (e.kind === 'hound' ? 1.18 : 1);
      const flight = e.kind === 'wraith' ? 52 + 18 * Math.sin(s.t * 4 + e.id) : 0;
      foe(g, s, e, pos * W, track.floor(pos) - flight, k, track.jump(pos), this.motion);
    }
    hero(g, s, W * 0.19, y, k, false, track.jump(0.19));
    effects(g, s, wl, this.motion, track);
    if (j.flash) {
      g.fillStyle = ivory;
      g.globalAlpha = 0.45 * j.flash;
      g.fillRect(-j.dx, l.world.top - j.dy, W, l.world.bottom - l.world.top);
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
