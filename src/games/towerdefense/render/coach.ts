// Teaching by riding (game-feel item 3): short prompts in the objective card / event banner that appear only when the
// rider needs them and go away once they've done the thing.
//  - intro: while the camera introduces an alien kind (render3d/camera.ts Director), name it and its counter weapon;
//  - counter: a wave's brood is on the field, the mounted weapon is the wrong one and has stayed wrong for a few
//    seconds: say which weapon and which button; it stops once the rider has mounted the counter three times for that
//    colour (across rides), prompted or not;
//  - tower: no tower yet at a calm moment with scrap for one: say how to build; stops after the first tower ever.
// What the rider has learned persists per device (localStorage td.coach). Pure apart from that store.
import { ELEMENT_WEAPON, KINDS, TOWERS, WEAPON_NAME, type Element, type Kind, type Weapon } from '../sim/defs';
import type { TdSnapshot } from '../sim/types';

export interface CoachTip { key: string; title: string; target: string; detail: string }
export type Learned = Partial<Record<Element | 'tower', number>>;
/** the Ride's buttons for each weapon (touch riders tap its icon on the weapon card) */
export const WEAPON_KEY: Record<Weapon, string> = { gatling: 'Y', flame: 'B', rail: 'Z' };
/** a colour is learned after the rider has mounted its counter this many times (once per ride) */
export const LEARN_AFTER = 3;
/** seconds the wrong weapon must stay mounted before the counter prompt; how long it shows; quiet time after */
export const WRONG_S = 3, SHOW_S = 14, REST_S = 25;

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const cheapest = Math.min(...Object.values(TOWERS).map((t) => t.cost));

export interface CoachStore { load(): Learned; save(l: Learned): void }
export const localStore: CoachStore = {
  load() { try { return JSON.parse(localStorage.getItem('td.coach') ?? '{}') as Learned; } catch { return {}; } },
  save(l) { try { localStorage.setItem('td.coach', JSON.stringify(l)); } catch { /* storage unavailable */ } },
};

export class Coach {
  learned: Learned;
  private wrongSince = -1; private shownAt = -99; private shownKey = '';
  /** colours whose counter was mounted this ride (each counts once per ride) */
  private rideCounted = new Set<string>();
  private run = '';
  constructor(private store: CoachStore = localStore) { this.learned = store.load(); }

  private learn(k: Element | 'tower') { this.learned[k] = (this.learned[k] ?? 0) + 1; this.store.save(this.learned); }

  /** the tip to show now (null: none). `intro`: the alien kind the camera is introducing, if any */
  tip(s: TdSnapshot, intro: { kind: Kind; element: Element } | null = null): CoachTip | null {
    const runKey = s.run ? `${s.run.id}` : 'endless';
    if (s.phase !== 'run') { this.run = ''; return null; }
    if (runKey !== this.run || s.t < this.shownAt) { this.run = runKey; this.rideCounted.clear(); this.wrongSince = -1; this.shownAt = -99; }
    if (s.over || s.loading || s.workshop) return null;
    const t = s.t;
    // learning happens whether or not a tip showed
    if (s.towers.length && !this.learned.tower) this.learn('tower');
    const color = s.brood.color, counter = ELEMENT_WEAPON[color], waveOn = s.lull <= 0 && s.brood.countdownS <= 0;
    if (waveOn && s.weapon === counter && s.swapLeft <= 0 && !this.rideCounted.has(color)) { this.rideCounted.add(color); this.learn(color); }

    if (intro && intro.kind !== 'boss') {
      const def = KINDS[intro.kind], w = ELEMENT_WEAPON[intro.element];
      const what = def.color === 'prism' ? 'Shifts colour · follow it' : `${cap(intro.element)} brood`;
      return { key: `intro:${intro.kind}`, title: def.name, target: `${what} · ${WEAPON_NAME[w]} hits it hardest`, detail: `Mount it with ${WEAPON_KEY[w]} or its button` };
    }
    // the counter weapon for this wave's colour
    const wrong = waveOn && s.flow?.stage !== 'boss' && s.weapon !== counter && s.swapLeft <= 0 && (this.learned[color] ?? 0) < LEARN_AFTER;
    if (!wrong) this.wrongSince = -1;
    else if (this.wrongSince < 0) this.wrongSince = t;
    const key = `counter:${color}`;
    if (wrong && t - this.wrongSince >= WRONG_S) {
      const fresh = this.shownKey !== key || t - this.shownAt > SHOW_S + REST_S;
      if (fresh) { this.shownKey = key; this.shownAt = t; }
      if (t - this.shownAt < SHOW_S) return { key, title: `${cap(color)} brood`, target: `${WEAPON_NAME[counter]} hits them hardest · press ${WEAPON_KEY[counter]}`, detail: `${WEAPON_NAME[s.weapon]} does less to ${color} · or tap its button` };
    }
    // the first tower
    const calm = s.lull > 0 || s.flow?.stage === 'warm-up' || s.flow?.stage === 'trough';
    if (!this.learned.tower && !s.towers.length && calm && s.scrap >= cheapest) return { key: 'tower', title: 'Build a tower', target: 'D-pad to a pad · A to build', detail: 'Or tap a pad · towers fire on their own' };
    return null;
  }
}
