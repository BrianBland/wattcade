/**
 * The finished games' ids, most polished first (the picker sorts by the rider's recent plays; this breaks ties).
 * Kept apart from the registry so code that only needs to know which games exist does not load all of them.
 */
export const ARCADE_IDS = ['cadenza', 'hamster', 'watershed', 'dungeon', 'lighthouse', 'towerdefense', 'starfighter', 'fullsend', 'spinfu'] as const;
