import type { AchievementDef } from '../contracts';
import { allGames, isWip } from '../games/registry';
import { achievementList } from './achievementList';

/** Games whose achievements are live: under-construction games (`wipGames`) keep theirs off until they ship. */
const AWARDING = allGames.filter((g) => !isWip(g.id));

/** Every achievement, in display/check order: core, then each game's (arcade order, warm-up last), then the finale. */
export const ACHIEVEMENTS: AchievementDef[] = achievementList(AWARDING);

/** Which game an achievement belongs to (undefined = rides anywhere). */
export const ACHIEVEMENT_GAME: Readonly<Record<string, string>> = Object.fromEntries(
  AWARDING.flatMap((g) => (g.achievements ?? []).map((a) => [a.id, g.id] as const)),
);
