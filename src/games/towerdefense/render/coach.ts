// Teaching by riding (game-feel item 3): short prompts in the objective card / event banner that appear only when the
// rider needs them and go away once they've done the thing.
//  - intro: while the camera introduces an alien kind (render3d/camera.ts Director), name it and its counter weapon;
//  - tower: no tower yet at a calm moment with scrap for one: say how to build; stops after the first tower ever.
// The wrong-weapon prompt lives in the shell's Coach now (sim/coach.ts `td.weapon-match`, one nudge under its budget).
// What the rider has learned persists per device (localStorage td.coach). Pure apart from that store.
import { ELEMENT_NAME, ELEMENT_WEAPON, KINDS, TOWERS, WEAPON_NAME, type Element, type Kind, type Weapon } from '../sim/defs';
import type { TdSnapshot } from '../sim/types';

export interface CoachTip { key: string; title: string; target: string; detail: string }
/** older saves also hold per-colour counts from the retired wrong-weapon prompt; they are ignored */
export type Learned = Partial<Record<Element | 'tower', number>>;
/** the Ride's buttons for each weapon (touch riders tap its icon on the weapon card) */
export const WEAPON_KEY: Record<Weapon, string> = { gatling: 'Y', flame: 'B', rail: 'Z' };

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const cheapest = Math.min(...Object.values(TOWERS).map((t) => t.cost));

export interface CoachStore { load(): Learned; save(l: Learned): void }
export const localStore: CoachStore = {
  load() { try { return JSON.parse(localStorage.getItem('td.coach') ?? '{}') as Learned; } catch { return {}; } },
  save(l) { try { localStorage.setItem('td.coach', JSON.stringify(l)); } catch { /* storage unavailable */ } },
};

export class Coach {
  learned: Learned;
  constructor(private store: CoachStore = localStore) { this.learned = store.load(); }

  private learn(k: 'tower') { this.learned[k] = (this.learned[k] ?? 0) + 1; this.store.save(this.learned); }

  /** the tip to show now (null: none). `intro`: the alien kind the camera is introducing, if any */
  tip(s: TdSnapshot, intro: { kind: Kind; element: Element } | null = null): CoachTip | null {
    if (s.phase !== 'run' || s.over || s.loading || s.workshop) return null;
    // learning happens whether or not a tip showed
    if (s.towers.length && !this.learned.tower) this.learn('tower');
    if (intro && intro.kind !== 'boss') {
      const def = KINDS[intro.kind], w = ELEMENT_WEAPON[intro.element];
      const what = def.color === 'prism' ? 'Shifts colour · follow it' : `${cap(ELEMENT_NAME[intro.element])} brood`;
      return { key: `intro:${intro.kind}`, title: def.name, target: `${what} · ${WEAPON_NAME[w]} hits it hardest`, detail: `Mount it with ${WEAPON_KEY[w]} or its button` };
    }
    // the first tower
    const calm = s.lull > 0 || s.flow?.stage === 'warm-up' || s.flow?.stage === 'trough';
    if (!this.learned.tower && !s.towers.length && calm && s.scrap >= cheapest) return { key: 'tower', title: 'Build a tower', target: 'D-pad to a pad · A to build', detail: 'Or tap a pad · towers fire on their own' };
    return null;
  }
}
