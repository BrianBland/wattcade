// Spin-Fu achievements (kept off until promoted from wipGames to games).
import type { AchievementDef } from '../../contracts';
import { feat, num, tally } from '../../progression/kit';

const G = 'spinfu';

export const achievements: AchievementDef[] = [
  feat(G, {
    id: 'sf_first_act',
    name: 'Prime Time!',
    desc: 'Clear 5 waves in a single Spin-Fu show',
    bonusXp: 50,
    check: (r) => num(r, 'waves') >= 5,
  }),
  feat(G, {
    id: 'sf_s_rank',
    name: 'Studio Legend',
    desc: 'Earn 3 S-Rank waves in a single Spin-Fu show',
    bonusXp: 80,
    check: (r) => num(r, 'sRanks') >= 3,
  }),
  feat(G, {
    id: 'sf_combo_50',
    name: 'Human Blender',
    desc: 'Hit a 50x combo in Spin-Fu',
    bonusXp: 70,
    check: (r) => num(r, 'bestCombo') >= 50,
  }),
  feat(G, {
    id: 'sf_boss_ko',
    name: 'Quack Down!',
    desc: 'Knock out a Spin-Fu boss before the buzzer',
    bonusXp: 90,
    check: (r) => num(r, 'bosses') >= 1,
  }),
  tally(G, 'kos', (r) => num(r, 'kos'))({
    id: 'sf_500_kos',
    name: 'Toybox Tornado',
    desc: 'Send 500 silly attackers flying in Spin-Fu',
    bonusXp: 100,
    goal: 500,
    unit: ' KOs',
  }),
];
