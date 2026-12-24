// Hangar meta-progression: scrap is banked across runs and spent on permanent ship upgrades.
export type UpgradeId = 'plating' | 'capacitor' | 'cannons' | 'autoloader' | 'magnet' | 'overdrive' | 'salvage' | 'armory' | 'wingman' | 'pod' | 'warp';
export interface UpgradeDef { id: UpgradeId; name: string; desc: string; max: number; base: number; growth: number }

export const UPGRADES: UpgradeDef[] = [
  { id: 'cannons',    name: 'Cannons',       desc: '+8% shot damage',                          max: 25, base: 240,  growth: 1.32 },
  { id: 'plating',    name: 'Hull Plating',  desc: '+10% hull',                                max: 20, base: 240,  growth: 1.32 },
  { id: 'capacitor',  name: 'Shield Cap',    desc: '+10% shield, +8% regen',                   max: 20, base: 300,  growth: 1.32 },
  { id: 'autoloader', name: 'Autoloader',    desc: '+6% fire rate per crank rev',              max: 15, base: 400,  growth: 1.4 },
  { id: 'magnet',     name: 'Scrap Magnet',  desc: '+20% pickup range',                        max: 10, base: 300,  growth: 1.4 },
  { id: 'overdrive',  name: 'Overdrive Coil',desc: '+15% sprint beam damage, wider beam',      max: 15, base: 440,  growth: 1.38 },
  { id: 'salvage',    name: 'Salvage Rig',   desc: '+10% scrap',                               max: 20, base: 400,  growth: 1.38 },
  { id: 'armory',     name: 'Armory',        desc: 'Start each run with +1 gun level',         max: 2,  base: 1800,  growth: 3 },
  { id: 'wingman',    name: 'Wing Bay',      desc: 'Permanent wingman drone (+1 per level)',   max: 2,  base: 3000, growth: 3 },
  { id: 'pod',        name: 'Escape Pod',    desc: '+1 spare ship per run',                    max: 2,  base: 2400, growth: 3 },
  { id: 'warp',       name: 'Warp Drive',    desc: 'Start 1 sector deeper (up to best - 1)',   max: 12, base: 1200,  growth: 1.5 },
];

export function upgradeCost(def: UpgradeDef, level: number): number { return Math.round(def.base * Math.pow(def.growth, level)); }
