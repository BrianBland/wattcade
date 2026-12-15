// Spin-Fu achievements (`fu_`, PROMOTION.md §5), live since the game left wipGames; rewards are the `fu_*` items in cosmetics/catalog.ts.
// They read the Phase 1 summary keys and events (docs/spinfu/PROMOTION.md §4); lifetime sets arrive as save-carried counts.
import type { AchievementDef, SessionRecord } from '../../contracts';
import { feat, hasEvent, num, tally } from '../../progression/kit';
import { activeSeconds } from '../../progression/rideStats';

const G = 'spinfu';
type Rec = Readonly<SessionRecord>;

/** Every Harbor Winch catch (WINCH_CATCH_CATALOG in sim/sim.ts): the 16 the Aquarium needs. The two rares (UFO,
 *  submarine) bite about 1 % of the time each, so a full tank takes weeks (tuned 2026-12-13). */
export const AQUARIUM = [
  'giant_boot', 'bluefin_tuna', 'king_crab', 'ship_anchor', 'shopping_cart', 'barnacle_tire',
  'treasure_chest', 'grand_piano', 'soggy_vending', 'scuba_duck', 'frozen_salmon', 'piranha_barrel', 'sunken_clock', 'tax_cabinet',
  'mystery_ufo', 'yellow_sub',
] as const;
/** Share of waves S-ranked, 0..1 (the sim reports sRankPct as a 0..100 integer). */
const sShare = (r: Rec): number => num(r, 'sRankPct') / 100;
const speciesBits = (r: Rec): number => r.events.reduce((m, e) => {
  if (e.type !== 'winch-catch') return m;
  const i = AQUARIUM.indexOf(String(e.data?.species) as (typeof AQUARIUM)[number]);
  return i < 0 ? m : (m | (1 << i)) >>> 0;
}, 0);

// Goals tuned 2026-12-13 against six-ride z2 checks and a follow-cue week (docs/spinfu/PROMOTION.md §5).
export const achievements: AchievementDef[] = [
  // easy
  feat(G, { id: 'fu_premiere', name: 'Premiere Night', desc: 'Clear 10 waves in one Spin-Fu show', bonusXp: 40, check: (r) => num(r, 'waves') >= 10 }),
  // medium
  feat(G, { id: 'fu_quack_down', name: 'Quack Down!', desc: 'KO a boss before the buzzer', bonusXp: 60, check: (r) => hasEvent(r, 'boss-defeated') }),
  tally(G, 'surgeKos', (r) => num(r, 'surgeKos'))({ id: 'fu_surge', name: 'Gold Rush Hour', desc: 'Catch 12 Golden Surge Runners', bonusXp: 60, goal: 12, unit: ' runners' }),
  tally(G, 'guardBreaks', (r) => num(r, 'guardBreaks'))({ id: 'fu_guard', name: 'Guard Breaker', desc: "Break the Factory Rival's guard 20 times", bonusXp: 60, goal: 20, unit: ' guards' }),
  tally(G, 'bossesBeaten', (r) => num(r, 'bossesBeatenCount'), 'max')({ id: 'fu_boss_rush', name: 'Boss Rush', desc: 'KO all four bosses: Duckzilla, Clutter King, Rival Mech and Gator King', bonusXp: 80, goal: 4, unit: ' bosses' }),
  // hard
  feat(G, { id: 'fu_heavyweight', name: 'Heavyweight', desc: 'S-rank 4 heavy waves in one show', bonusXp: 80, check: (r) => num(r, 'heavyS') >= 4 }),
  feat(G, { id: 'fu_spin_doctor', name: 'Spin Doctor', desc: 'S-rank 8 sprint or swarm waves in one show, 3 of them sprints', bonusXp: 80, check: (r) => num(r, 'spinS') >= 8 && num(r, 'sprintS') >= 3 }),
  feat(G, { id: 'fu_encore', name: 'Encore! Encore!', desc: 'Last 45 seconds in a Tightrope encore', bonusXp: 80, check: (r) => num(r, 'bestEncoreS') >= 45 }),
  feat(G, { id: 'fu_wrangler', name: 'Duckzilla Wrangler', desc: 'Out-pull the golden Duckzilla in Rope Tug-of-War', bonusXp: 80, check: (r) => num(r, 'tugBestFoe') >= 4 }),
  feat(G, { id: 'fu_prime_time', name: 'Prime Time', desc: 'Ride a 45+ minute show with S on 70% or more of the waves', bonusXp: 120, check: (r) => activeSeconds(r) >= 45 * 60 && sShare(r) >= 0.7 }),
  // playtime
  tally(G, 'species', speciesBits, 'bits')({ id: 'fu_aquarium', name: 'Full Aquarium', desc: 'Land all 16 Harbor Winch catches', bonusXp: 80, goal: AQUARIUM.length, unit: ' catches' }),
  tally(G, 'kos', (r) => num(r, 'kos'))({ id: 'fu_kos', name: 'Toybox Tornado', desc: 'Send 25,000 silly attackers flying', bonusXp: 80, goal: 25000, unit: ' KOs' }),
  tally(G, 'actsS2', (r) => num(r, 'actsS2Count'), 'max')({ id: 'fu_showstopper', name: 'Showstopper', desc: 'S-rank every one of the 36 acts on two different shows', bonusXp: 150, goal: 36, unit: ' acts' }),
  // secret
  feat(G, { id: 'fu_ufo', name: 'Close Encounter', desc: 'Reel in the Mystery UFO', bonusXp: 40, secret: true, check: (r) => hasEvent(r, 'winch-catch', (d) => d.species === 'mystery_ufo') }),
];
