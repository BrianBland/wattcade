// District looks for the painter: ramps (dark → light), sky stops, light colours, weather. Pure data, no DOM.
// Canon (NORTH_STAR.md): cream #fff1ce, dirty gold #ffbf61, vermilion #ff3054 accents on dark grounds. Each district
// has its own key colour (iter-2 review #9: "every district is lilac"); the plates take it in values.ts.

export type DistrictKey = 'bellyard' | 'kennel' | 'market' | 'foundry' | 'ossuary' | 'cathedral' | 'rooftops' | 'daybreak';
export const DISTRICTS: readonly DistrictKey[] = [
  'bellyard',
  'kennel',
  'market',
  'foundry',
  'ossuary',
  'cathedral',
  'rooftops',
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
  // cold blue-grey dusk, warm bell gold
  bellyard: {
    key: 'bellyard',
    outdoor: true,
    sky: ['#0e1220', '#1c2638', '#34445c', '#5a6a80', '#a49a8a', '#ffd08a'],
    cloud: ['#1e2838', '#3e4c62', '#ffc87a'],
    far: ['#6a7a92', '#4e5e78', '#38465e'],
    mid: ['#101520', '#1a2230', '#283244', '#3a465a', '#525e74'],
    lit: ['#ffbf61', '#ff9a4a', '#ffe6a0'],
    glass: ['#d81c46', '#e8962a', '#8a3ad0', '#1fa8c0', '#9a1030'],
    stone: ['#0a0d14', '#141a24', '#202836', '#303a4a', '#465264', '#646e80'],
    trim: ['#4a2e14', '#94622a', '#ffbf61', '#ffe6a0'],
    moss: ['#1e2e2c', '#30463e', '#4c6650'],
    wood: ['#22160e', '#3e2a1c', '#644630'],
    cloth: ['#8a1230', '#d2304a'],
    glow: '#ffbf61',
    fog: '#6a7890',
    abyss: '#06080e',
    weather: 'ash',
    grade: '#7a90b8',
    bone: ['#3a404e', '#7a8090', '#c4c4bc', '#efe8d4'],
  },
  // steel-blue night in the rain, rose glass
  kennel: {
    key: 'kennel',
    outdoor: true,
    sky: ['#03060f', '#081428', '#122848', '#20406a', '#3a6290', '#7aa0c4'],
    cloud: ['#0a1628', '#1e3454', '#6c90bc'],
    far: ['#30507a', '#244066', '#1a3050'],
    mid: ['#070d1a', '#0e182c', '#162640', '#22385a', '#324e76'],
    lit: ['#ff7a9a', '#9fe0f0', '#ffd0dc'],
    glass: ['#e8406a', '#ff7a9a', '#c0204a', '#ffb0c8', '#8a3ad0'],
    stone: ['#04070e', '#0a1120', '#121c32', '#1e2c48', '#2e4264', '#465e86'],
    trim: ['#1e2a3a', '#4a5a70', '#9aaabc', '#dce6f0'],
    moss: ['#14262a', '#1e3a40', '#30585e'],
    wood: ['#141418', '#28282e', '#44424a'],
    cloth: ['#9a1840', '#e04870'],
    glow: '#ff9ab0',
    fog: '#3e5a86',
    abyss: '#02040a',
    weather: 'rain',
    grade: '#5a80ff',
    bone: ['#2a3450', '#6a7490', '#b8c0d4', '#e8ecf4'],
  },
  // deep crimson under lantern warmth
  market: {
    key: 'market',
    outdoor: true,
    sky: ['#120308', '#30070f', '#5c0e18', '#982222', '#d8502e', '#ffa050'],
    cloud: ['#300810', '#681418', '#ff9058'],
    far: ['#802630', '#621a26', '#46121c'],
    mid: ['#18050a', '#280910', '#3e1018', '#581a20', '#76282a'],
    lit: ['#ffb347', '#ff6a3c', '#ffe08a'],
    glass: ['#d81c46', '#e8902a', '#ffc040', '#ff5a30', '#9a0c30'],
    stone: ['#0e0407', '#1a080c', '#2a0e14', '#40161c', '#5a2428', '#7a3c38'],
    trim: ['#5a2a10', '#a8601c', '#ffb347', '#ffe0a0'],
    moss: ['#2a1610', '#46261a', '#64402a'],
    wood: ['#280c0a', '#4a1c14', '#743622'],
    cloth: ['#a8142e', '#ff3054'],
    glow: '#ff9a3c',
    fog: '#8a2228',
    abyss: '#080204',
    weather: 'embers',
    grade: '#ff4030',
    bone: ['#4a2a2e', '#8a5a58', '#d8b0a0', '#f6dcc8'],
    hot: ['#c0133f', '#ff6a3c', '#ffe08a'],
  },
  // black iron, molten orange
  foundry: {
    key: 'foundry',
    outdoor: true,
    sky: ['#060303', '#160806', '#36120a', '#701e0c', '#c04a14', '#ffa040'],
    cloud: ['#1c0a06', '#40160a', '#ff8a30'],
    far: ['#5a200e', '#40160a', '#2c0e08'],
    mid: ['#0c0504', '#170a07', '#24100a', '#36180e', '#4e2414'],
    lit: ['#ffd35a', '#ff7a1c', '#fff0b0'],
    glass: ['#f0b030', '#e86010', '#ff4a1c', '#ffd860', '#a83a08'],
    stone: ['#060404', '#0e0907', '#18100c', '#261a12', '#382618', '#503826'],
    trim: ['#4a2e10', '#8a5a1c', '#e8a040', '#ffe0a0'],
    moss: ['#1e1208', '#34220e', '#544016'],
    wood: ['#160a06', '#2c180c', '#4c2c16'],
    cloth: ['#8a1a10', '#e04a1c'],
    glow: '#ff8a20',
    fog: '#7a3a1a',
    abyss: '#040202',
    weather: 'embers',
    grade: '#ff7a20',
    bone: ['#4a2a1a', '#8a6040', '#e0bc8c', '#fbe6b8'],
    hot: ['#c02a0c', '#ff6a1c', '#ffb83a', '#fff0a0'],
  },
  // the bone ferry: teal-green underground, lilac lanterns
  ossuary: {
    key: 'ossuary',
    outdoor: false,
    sky: ['#020808', '#041210', '#081e1c', '#0e2c28', '#163c36', '#1e4a42'],
    cloud: ['#081e1c', '#163c36', '#5a9a88'],
    far: ['#2a5a50', '#1e4840', '#143630'],
    mid: ['#040c0c', '#081816', '#0e2422', '#163430', '#224a44'],
    lit: ['#c8a0ff', '#e4d0ff', '#fff1ce'],
    glass: ['#9a6ae0', '#c8a0ff', '#2ab8b0', '#6a4ad0', '#40d0b8'],
    stone: ['#030807', '#071211', '#0d1e1c', '#16302c', '#22443e', '#36605a'],
    trim: ['#2a3a3a', '#5a7a74', '#a8c8c0', '#e8f8f0'],
    moss: ['#0e2a22', '#1a4434', '#2e664c'],
    wood: ['#121616', '#242a28', '#3c4440'],
    cloth: ['#5a3a8a', '#9a6ad0'],
    glow: '#c8a0ff',
    fog: '#2e6a60',
    abyss: '#020605',
    weather: 'motes',
    grade: '#30c0a0',
    bone: ['#2e3e3a', '#6e8480', '#c0ccc4', '#eef2e4'],
  },
  // violet, gold light, jewel glass
  cathedral: {
    key: 'cathedral',
    outdoor: false,
    sky: ['#08030f', '#12061e', '#1c0b2e', '#2a1244', '#381a58', '#44206a'],
    cloud: ['#1c0b2e', '#381a58', '#a070d0'],
    far: ['#4a2a72', '#3a2060', '#2c184c'],
    mid: ['#0e0618', '#170b26', '#221236', '#301c4a', '#422862'],
    lit: ['#ffbf61', '#ff8a4a', '#fff1ce'],
    glass: ['#d81c46', '#e8962a', '#20b0c8', '#8a3ad0', '#2a40d8', '#d89a30'],
    stone: ['#090510', '#140b20', '#201432', '#2f2048', '#433062', '#5e4882'],
    trim: ['#5a3a10', '#a8721e', '#ffbf61', '#fff1ce'],
    moss: ['#1a2e34', '#2a4a4a', '#46705e'],
    wood: ['#1e1014', '#3a2024', '#5e3a34'],
    cloth: ['#8a1230', '#ff3054'],
    glow: '#ffbf61',
    fog: '#8a6ab8',
    abyss: '#05020a',
    weather: 'motes',
    grade: '#b070ff',
    bone,
  },
  // magenta-orange sunset over the roofs
  rooftops: {
    key: 'rooftops',
    outdoor: true,
    sky: ['#1a0620', '#3e0c3a', '#7a1650', '#c43450', '#f07040', '#ffb860'],
    cloud: ['#3a0c34', '#86204a', '#ffa058'],
    far: ['#9a3058', '#7a2248', '#5a1838'],
    mid: ['#16061a', '#260a28', '#3a1234', '#561c40', '#762a48'],
    lit: ['#ffb347', '#ff7a4a', '#ffe0a0'],
    glass: ['#ff3054', '#ff9a3a', '#c03ad0', '#ffc040', '#9a1040'],
    stone: ['#0e0410', '#1a0a1c', '#2a1028', '#3e1a36', '#582a46', '#784058'],
    trim: ['#5a2a14', '#a8602a', '#ffa050', '#ffe0a0'],
    moss: ['#2a1a20', '#44282c', '#644034'],
    wood: ['#2a1014', '#4a2020', '#743a2a'],
    cloth: ['#c0203e', '#ff5a5a'],
    glow: '#ffa04a',
    fog: '#7a2a50',
    abyss: '#0a030c',
    weather: 'ash',
    grade: '#ff6a50',
    bone: ['#4a2a3a', '#8a5a6a', '#e0b4a4', '#fbe0cc'],
  },
  // pale dawn gold: the lightest key of the ride
  daybreak: {
    key: 'daybreak',
    outdoor: true,
    sky: ['#3a3a58', '#6a6480', '#a8949a', '#e8c4a0', '#ffe4b4', '#fff6dc'],
    cloud: ['#6a6478', '#c8a898', '#fff4d4'],
    far: ['#b8a8a4', '#988a90', '#7a6e7c'],
    mid: ['#24202e', '#36303e', '#4a4250', '#625866', '#7e727a'],
    lit: ['#ffe29a', '#ffbf61', '#fff8e0'],
    glass: ['#f0b848', '#e85a6a', '#9a5ad8', '#40b0c8', '#e8962a'],
    stone: ['#14121c', '#201c28', '#2e2836', '#40384a', '#584e60', '#786c7c'],
    trim: ['#5a3a1a', '#a8742c', '#ffd38a', '#fff1ce'],
    moss: ['#2a4038', '#3e5e4c', '#628266'],
    wood: ['#2a1e1a', '#4a3428', '#74543a'],
    cloth: ['#c0405a', '#ff8a8a'],
    glow: '#ffe29a',
    fog: '#c8b49a',
    abyss: '#0e0c14',
    weather: 'petals',
    grade: '#ffd890',
    bone: ['#6a5a7a', '#a894a8', '#e8d8d0', '#fff6e8'],
  },
};

const RULES: Array<[RegExp, DistrictKey]> = [
  [/daybreak|escape|dawn/i, 'daybreak'],
  [/kennel|counterweight|train/i, 'kennel'],
  [/roof/i, 'rooftops'],
  [/ossuary|mirror|queen|bone|ferry/i, 'ossuary'],
  [/red|market|quarter/i, 'market'],
  [/foundry|forge|abbot/i, 'foundry'],
  [/cathedral|archbishop|nave|organ|choir|censer/i, 'cathedral'],
  [/bell|yard|entry|clockwork|procession|shield/i, 'bellyard'],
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
