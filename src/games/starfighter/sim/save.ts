import type { CraftId, SfSave } from './types';
import { UPGRADES, upgradeCost } from './meta';
import { craftLevel, ESCORT_UNLOCK_LEVEL, GUNSHIP_UNLOCK_LEVEL, STRIKER_UNLOCK } from './progression';
export function migrateSave(raw?: Record<string, unknown>): SfSave {
  if (raw?.v === 3) {
    const save = raw as unknown as SfSave;
    // Saves from before the Striker and the Gunship have no hours for them.
    return { ...save, totals: { ...save.totals }, craftS: { ...save.craftS, gunship: save.craftS.gunship ?? 0, striker: save.craftS.striker ?? 0 }, unlocked: [...save.unlocked] };
  }
  const levels = raw?.upgrades as Record<string, number> | undefined;
  let invested = 0;
  for (const def of UPGRADES) for (let i = 0; i < Math.min(def.max, Math.max(0, levels?.[def.id] ?? 0)); i++) invested += upgradeCost(def, i);
  const oldTotals = raw?.totals as { kills?: number; bosses?: number; bossesDefeated?: number } | undefined;
  return { v: 3, best: 0, legacyBest: Number(raw?.best ?? 0), runs: Number(raw?.runs ?? 0), onTargetS: 0,
    unlockCredit: Math.max(0, Number(raw?.bank ?? 0)) + invested, craft: 'cruiser',
    totals: { kills: oldTotals?.kills ?? 0, bosses: oldTotals?.bossesDefeated ?? oldTotals?.bosses ?? 0 }, ...(raw ? { legacy: structuredClone(raw) } : {}),
    craftS: { cruiser: 0, gunship: 0, escort: 0, striker: 0 }, unlocked: ['cruiser'] };
}
/** New riders start with the Cruiser; the Escort unlocks at Cruiser level 3 (or with converted legacy credit). */
export const escortAvailable = (save: SfSave) => save.unlocked.includes('escort') || save.unlockCredit >= 1000 || craftLevel(save.craftS.cruiser).level >= ESCORT_UNLOCK_LEVEL;
/** The Tempo Striker unlocks at Cruiser level 5 or Escort level 3, and stays unlocked. */
export const strikerAvailable = (save: SfSave) => save.unlocked.includes('striker') || craftLevel(save.craftS.cruiser).level >= STRIKER_UNLOCK.cruiser
  || craftLevel(save.craftS.escort).level >= STRIKER_UNLOCK.escort;
/** The Staccato Gunship (spin craft) unlocks at Cruiser level 2, and stays unlocked. */
export const gunshipAvailable = (save: SfSave) => save.unlocked.includes('gunship') || craftLevel(save.craftS.cruiser).level >= GUNSHIP_UNLOCK_LEVEL;
export const craftName = (craft: CraftId) => craft === 'escort' ? 'Resonance Escort' : craft === 'striker' ? 'Tempo Striker' : craft === 'gunship' ? 'Staccato Gunship' : 'Cadence Cruiser';
