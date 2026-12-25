import type { AchievementDef, Profile, SessionRecord } from '../contracts';
import { ACHIEVEMENTS } from './achievements';
import { awardFrom, type AwardResult } from './awardFrom';

/** What `record` earns `profile`, out of every achievement in the app. */
export const awardSession = (profile: Profile, record: SessionRecord, list: readonly AchievementDef[] = ACHIEVEMENTS): AwardResult =>
  awardFrom(profile, record, list);
