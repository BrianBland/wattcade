import type { Profile } from '../contracts';
import { COSMETICS_VERSION, ITEMS } from './catalog';
import { loadout } from './unlocks';
import { SLOTS, type Slot } from './types';

/** Reward picks replaced in Oct 2026: old id → new id. Keep for profiles last opened before then. */
const RENAMED_PICKS: Record<string, string> = {
  bowler: 'cowboy', santa: 'w_canvas_high_tops', deely: 'w_smoked_workshop_goggles', duck: 'w_duck_slippers', tiara: 'w_opera_gloves',
  football: 'w_retro_ski_goggles', argyle: 'w_racerback_tank', tiedye: 'w_tie_dye_hoodie', leopard: 'w_leopard_booty_shorts',
  bee: 'w_striped_bikini_top', pajamas: 'w_pyjama_pants', circuit: 'w_glitter_bikini_top', neon: 'w_aurora_tights', marble: 'w_disco_flares',
};

/** Translate old reward choices, and drop retired equipment. */
export function migrateCosmetics<T extends Pick<Profile, 'level' | 'achievements' | 'cosmetics'>>(p: T): T {
  const { cosmetics } = p;
  if ((cosmetics?.rotation ?? 0) >= COSMETICS_VERSION) return p;
  const pickIds = new Set(ITEMS.filter(it => 'pick' in it.source).map(it => it.id));
  const picks = Object.fromEntries(Object.entries(cosmetics?.picks ?? {}).map(([level, id]) => [level, RENAMED_PICKS[id] ?? id]).filter(([, id]) => pickIds.has(id)));
  const next = { ...p, cosmetics: { ...cosmetics, rotation: COSMETICS_VERSION, picks } };
  const worn = loadout({ ...next, color: '' });
  next.cosmetics.loadout = Object.fromEntries(Object.entries(cosmetics?.loadout ?? {}).filter(([slot, id]) =>
    slot === 'ship' || (SLOTS as readonly string[]).includes(slot) && worn[slot as Slot] === id,
  ));
  return next;
}
