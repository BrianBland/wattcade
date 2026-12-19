// District looks for the painter: ramps (dark → light), sky stops, light colours, weather. Pure data, no DOM.
// Canon (NORTH_STAR.md): violet grounds, magenta/rose dusk, cream #fff1ce, dirty gold #ffbf61, vermilion #ff3054.

export type DistrictKey = 'bellyard' | 'kennel' | 'market' | 'foundry' | 'ossuary' | 'cathedral' | 'daybreak';
export const DISTRICTS: readonly DistrictKey[] = [
  'bellyard',
  'kennel',
  'market',
  'foundry',
  'ossuary',
  'cathedral',
  'daybreak',
];

export type Weather = 'ash' | 'rain' | 'embers' | 'motes' | 'petals';

export type Look = {
  key: DistrictKey;
  /** Open sky with the dead god on the horizon; else an interior back wall. */
  outdoor: boolean;
  /** Sky (or interior back wall) from the top of the frame to the horizon. */
  sky: readonly string[];
  /** Cloud shadow, cloud body, cloud rim. */
  cloud: readonly [string, string, string];
  /** Distant skyline, from the haze-most to the nearest far tone. */
  far: readonly string[];
  /** Mid buildings, dark → light. */
  mid: readonly string[];
  /** Lit windows (warm first). */
  lit: readonly string[];
  /** Stained-glass shards. */
  glass: readonly string[];
  /** Level stone, dark → light (6). */
  stone: readonly string[];
  /** Metal / trim, dark → light (4). */
  trim: readonly string[];
  /** Moss or grime that hangs off tops, dark → light. */
  moss: readonly string[];
  /** Wood for scaffolds, crates, carts, dark → light (3). */
  wood: readonly string[];
  /** Banner cloth. */
  cloth: readonly [string, string];
  /** Light colour of torches and lamps. */
  glow: string;
  /** Haze between layers and the fog banks. */
  fog: string;
  /** The darkest colour: the abyss under everything. */
  abyss: string;
  weather: Weather;
  /** Soft-light tint of the final grade. */
  grade: string;
  /** Bone tones for the dead god and ossuary walls, dark → light. */
  bone: readonly string[];
  /** Molten channels (foundry) or lantern glass. */
  hot?: readonly string[];
};

const bone = ['#4a3a52', '#8a7a8c', '#cdbfb8', '#f3ead2'];

export const LOOKS: Record<DistrictKey, Look> = {
  bellyard: {
    key: 'bellyard',
    outdoor: true,
    sky: ['#1a0d30', '#3a1650', '#7a2462', '#c4416e', '#f07a78', '#ffc07e'],
    cloud: ['#4a1a4e', '#8a2e60', '#ff9c7a'],
    far: ['#a0457a', '#7a3466', '#5a2758'],
    mid: ['#1b1030', '#271642', '#362054', '#4a2c68', '#634086'],
    lit: ['#ffbf61', '#ff8a4a', '#ffe6a0'],
    glass: ['#ff3054', '#ffbf61', '#dca4ff', '#75f5fa', '#c0233f'],
    stone: ['#100a1a', '#1b1230', '#291b42', '#3a2856', '#523b70', '#735a90'],
    trim: ['#4a2e14', '#94622a', '#ffbf61', '#ffe6a0'],
    moss: ['#1e3a3c', '#2f5a50', '#4f8264'],
    wood: ['#2a1410', '#4c2a1c', '#7a4a2a'],
    cloth: ['#8a1230', '#d2304a'],
    glow: '#ffbf61',
    fog: '#b0527e',
    abyss: '#0a0612',
    weather: 'ash',
    grade: '#ff6a8a',
    bone,
  },
  kennel: {
    key: 'kennel',
    outdoor: true,
    sky: ['#04081a', '#0a1430', '#142650', '#26427a', '#4a6ea0', '#8fb0cc'],
    cloud: ['#0e1a36', '#22385e', '#7fa0c8'],
    far: ['#3a5a86', '#2a4670', '#1e3458'],
    mid: ['#0a1124', '#111c36', '#1a2a4a', '#263c62', '#36527e'],
    lit: ['#ffcf6a', '#9fe8f0', '#ffe9b0'],
    glass: ['#9fe8f0', '#ffcf6a', '#5a7aff', '#dca4ff', '#ff3054'],
    stone: ['#060a14', '#0e1526', '#17213a', '#233251', '#34486c', '#4c648c'],
    trim: ['#3a2814', '#7a5a2a', '#c8963c', '#f0d080'],
    moss: ['#14302e', '#22484a', '#3a6a66'],
    wood: ['#1a1418', '#32282a', '#54443c'],
    cloth: ['#7a1028', '#c0233f'],
    glow: '#ffcf6a',
    fog: '#5b6fa8',
    abyss: '#03050c',
    weather: 'rain',
    grade: '#6a8aff',
    bone: ['#2a3450', '#6a7490', '#b8c0d4', '#e8ecf4'],
  },
  market: {
    key: 'market',
    outdoor: true,
    sky: ['#14040f', '#3a0b26', '#76163a', '#c02a46', '#ec5a4a', '#ffae5e'],
    cloud: ['#3a0a24', '#7a1a36', '#ffa070'],
    far: ['#8a2a4a', '#6b1d3c', '#4e1430'],
    mid: ['#1c0716', '#2c0c22', '#401430', '#5a1e40', '#782c52'],
    lit: ['#ffb347', '#ff6a3c', '#ffe08a'],
    glass: ['#ff3054', '#ffb347', '#ffe08a', '#dca4ff', '#c0133f'],
    stone: ['#10050c', '#1d0916', '#2e1024', '#441a34', '#5e2c48', '#80465e'],
    trim: ['#5a2a10', '#a8601c', '#ffb347', '#ffe0a0'],
    moss: ['#2e1a16', '#4a2c20', '#6a4430'],
    wood: ['#2a0e0e', '#4e1e18', '#7a3a24'],
    cloth: ['#a8142e', '#ff3054'],
    glow: '#ff9a3c',
    fog: '#c23a4e',
    abyss: '#090207',
    weather: 'embers',
    grade: '#ff5040',
    bone: ['#4a2a3a', '#8a5a6a', '#d8b0a8', '#f6dccc'],
    hot: ['#c0133f', '#ff6a3c', '#ffe08a'],
  },
  foundry: {
    key: 'foundry',
    outdoor: true,
    sky: ['#0e0305', '#2c080a', '#5c140e', '#a42e14', '#e45e1c', '#ffb44a'],
    cloud: ['#2a0a08', '#5a1a10', '#ff9a3a'],
    far: ['#6a2414', '#4e1a10', '#38120c'],
    mid: ['#140607', '#22090a', '#34110f', '#4c1c14', '#682c1a'],
    lit: ['#ffd35a', '#ff7a1c', '#fff0b0'],
    glass: ['#ffd35a', '#ff7a1c', '#ff3054', '#fff0b0', '#c04a10'],
    stone: ['#0b0606', '#170c0a', '#25140f', '#382016', '#503020', '#6e4a32'],
    trim: ['#5a3810', '#a8701c', '#ffd35a', '#fff0b0'],
    moss: ['#2a1a0c', '#443014', '#6a4c1c'],
    wood: ['#1e0e08', '#3a2010', '#64381c'],
    cloth: ['#8a1a10', '#e04a1c'],
    glow: '#ffa030',
    fog: '#e08a3a',
    abyss: '#070303',
    weather: 'embers',
    grade: '#ff8a2a',
    bone: ['#4a2a1a', '#8a6040', '#e0bc8c', '#fbe6b8'],
    hot: ['#c02a0c', '#ff6a1c', '#ffb83a', '#fff0a0'],
  },
  ossuary: {
    key: 'ossuary',
    outdoor: false,
    sky: ['#06050c', '#0c0a18', '#141026', '#1e1838', '#28204a', '#30285a'],
    cloud: ['#141026', '#28204a', '#6a5a9a'],
    far: ['#3a3260', '#2c2650', '#201c3e'],
    mid: ['#0c0a16', '#151124', '#1f1a34', '#2c2448', '#3c3260'],
    lit: ['#ffd9a0', '#b6eeff', '#fff1ce'],
    glass: ['#b6eeff', '#dca4ff', '#ffffff', '#75f5fa', '#8a7aff'],
    stone: ['#07060c', '#100d1a', '#1a1528', '#272040', '#383058', '#504878'],
    trim: ['#3a3a54', '#7a7a9a', '#c0c0dc', '#f0f0ff'],
    moss: ['#1a2a36', '#2a4250', '#46687a'],
    wood: ['#1a1218', '#30242a', '#4c3a3c'],
    cloth: ['#4a2a7a', '#8a5ac0'],
    glow: '#ffd9a0',
    fog: '#7a6ab0',
    abyss: '#040308',
    weather: 'motes',
    grade: '#9a8aff',
    bone: ['#3a3448', '#7a7488', '#c8c0c4', '#f0e8dc'],
  },
  cathedral: {
    key: 'cathedral',
    outdoor: false,
    sky: ['#08030f', '#12061e', '#1c0b2e', '#2a1244', '#381a58', '#44206a'],
    cloud: ['#1c0b2e', '#381a58', '#a070d0'],
    far: ['#4a2a72', '#3a2060', '#2c184c'],
    mid: ['#0e0618', '#170b26', '#221236', '#301c4a', '#422862'],
    lit: ['#ffbf61', '#ff8a4a', '#fff1ce'],
    glass: ['#ff3054', '#ffbf61', '#75f5fa', '#dca4ff', '#4a6aff', '#ffe6a0'],
    stone: ['#090510', '#140b20', '#201432', '#2f2048', '#433062', '#5e4882'],
    trim: ['#5a3a10', '#a8721e', '#ffbf61', '#fff1ce'],
    moss: ['#1a2e34', '#2a4a4a', '#46705e'],
    wood: ['#1e1014', '#3a2024', '#5e3a34'],
    cloth: ['#8a1230', '#ff3054'],
    glow: '#ffbf61',
    fog: '#b89ad8',
    abyss: '#05020a',
    weather: 'motes',
    grade: '#c07aff',
    bone,
  },
  daybreak: {
    key: 'daybreak',
    outdoor: true,
    sky: ['#26265a', '#4a3a7a', '#8a5a92', '#d07a8a', '#ffae86', '#ffe6a0'],
    cloud: ['#5a4a86', '#c07a96', '#fff0c0'],
    far: ['#b08aa8', '#93628f', '#764e7e'],
    mid: ['#2a2148', '#3a2b5c', '#4c3a70', '#614480', '#7a5a96'],
    lit: ['#ffe29a', '#ffbf61', '#fff8e0'],
    glass: ['#ffe29a', '#ff8a8a', '#dca4ff', '#9fe8f0', '#ffbf61'],
    stone: ['#161028', '#221a3c', '#302652', '#40346a', '#584a86', '#7a6aa6'],
    trim: ['#5a3a1a', '#a8742c', '#ffd38a', '#fff1ce'],
    moss: ['#2a4a46', '#3e6a5a', '#62946e'],
    wood: ['#2a1a1e', '#4a3030', '#74503e'],
    cloth: ['#c0405a', '#ff8a8a'],
    glow: '#ffe29a',
    fog: '#f0907a',
    abyss: '#120c20',
    weather: 'petals',
    grade: '#ffb090',
    bone: ['#6a5a7a', '#a894a8', '#e8d8d0', '#fff6e8'],
  },
};

const RULES: Array<[RegExp, DistrictKey]> = [
  [/daybreak|escape|dawn/i, 'daybreak'],
  [/kennel|counterweight|train/i, 'kennel'],
  [/red|market|ferry|quarter/i, 'market'],
  [/foundry|forge|abbot/i, 'foundry'],
  [/ossuary|mirror|queen|bone/i, 'ossuary'],
  [/cathedral|archbishop|nave|organ|choir|censer/i, 'cathedral'],
  [/bell|yard|entry|clockwork|procession|rooftop|shield/i, 'bellyard'],
];
/** The painter district for a level chunk's district string, a district name or a stage theme. */
export function districtOf(...names: Array<string | undefined | null>): DistrictKey {
  for (const n of names) {
    if (!n) continue;
    if ((DISTRICTS as readonly string[]).includes(n)) return n as DistrictKey;
    for (const [re, k] of RULES) if (re.test(n)) return k;
  }
  return 'bellyard';
}
