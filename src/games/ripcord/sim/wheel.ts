export const souls = ['Wolf', 'Blood', 'Storm', 'Bell'] as const;
export type Soul = (typeof souls)[number];
export const mutations = {
  Kennel: 'Swap one Blood for Wolf',
  Copper: 'Storm also opens wounds',
  Litter: 'Wolf pairs add pups to cuts',
  Choir: 'Bell echoes two attacks',
  Fangs: 'Wolves strike twice',
  Conductor: 'Blood also calls lightning',
  'Black mass': 'Mixed rolls strike twice',
  'Pack lord': 'Each wolf calls a pack',
  'Moon howl': 'Wolf copies your last strike',
  'Thunder god': 'Storm repeats three times',
  Supercell: 'Storm also calls a pack',
} as const;
export type Mod = keyof typeof mutations;
export type Move = { soul: Soul; rank: number };
export function resolve(slots: Soul[]): Move {
  const [a, b, c] = slots;
  if (a === b && b === c) return { soul: a, rank: 3 };
  if (a === b || a === c) return { soul: a, rank: 2 };
  if (b === c) return { soul: b, rank: 2 };
  return { soul: c, rank: 1 };
}
export function bestThird(pair: Soul[], first: Soul, bonus?: Soul) {
  return bonus && resolve([...pair, bonus]).rank > resolve([...pair, first]).rank ? bonus : first;
}
export function strikes(draw: Soul, mods: Mod[], history: Soul[]): Soul[] {
  // Replay original attacks only. Echoes and cross-family triggers cannot recurse.
  const previous = history.at(-1);
  if (draw === 'Bell') return previous ? history.slice(mods.includes('Choir') ? -2 : -1).reverse() : ['Bell'];
  const hits = [draw] as Soul[];
  if (draw === 'Wolf') {
    if (mods.includes('Fangs')) hits.push('Wolf');
    if (mods.includes('Pack lord')) hits.push('Wolf', 'Wolf');
    if (mods.includes('Moon howl') && previous) hits.push(previous);
  }
  if (draw === 'Storm') {
    if (mods.includes('Thunder god')) hits.push('Storm', 'Storm');
    if (mods.includes('Supercell')) hits.push('Wolf', 'Wolf');
    if (mods.includes('Copper')) hits.push('Blood');
  }
  if (hits.includes('Blood') && mods.includes('Conductor')) hits.push('Storm');
  return hits;
}
