// District looks for the painter: ramps (dark → light), sky stops, light colours, weather. Pure data, no DOM.
// v4 cyber-metal (orchestrator brief): a rainy neon megacity scavenging a dead machine god. Each district has one
// dominant, and the four cult districts wear their suit's (v8: Maglev Kennels = Volt cyan, Night Market = Blood red,
// Bone Foundry = Maw amber, Scrapyard = Siren violet; Antenna Roofs teal, The Heart crimson/violet biomech). Red belongs to the hero, blood and danger: no district but
// the Heart uses it, and there only in the god's own flesh. Internal keys keep their v3 names (bellyard = Antenna
// Roofs, kennel = Maglev Kennels, market = Night Market, foundry = Bone Foundry, ossuary = Scrapyard,
// cathedral = The Heart, daybreak = the escape at dawn).

export type DistrictKey = 'bellyard' | 'kennel' | 'market' | 'foundry' | 'ossuary' | 'cathedral' | 'daybreak';
export const DISTRICTS: readonly DistrictKey[] = ['bellyard', 'kennel', 'market', 'foundry', 'ossuary', 'cathedral', 'daybreak'];
/** Player-facing district names (the sim's labels may still carry the v3 names this round). */
export const DISTRICT_NAME: Record<DistrictKey, string> = {
  bellyard: 'Antenna Roofs',
  kennel: 'Maglev Kennels',
  market: 'Night Market',
  foundry: 'Bone Foundry',
  ossuary: 'Scrapyard',
  cathedral: 'The Heart',
  daybreak: 'Daybreak',
};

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
  /** Neon sign colours (and, in the Heart only, the temple's stained glass). */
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
  /** Bone tones for the dead god, dark → light. */
  bone: readonly string[];
  /** Hot light: molten channels in the foundry, the district's neon tube elsewhere (dark → light). */
  hot?: readonly string[];
  /** Paper lanterns on the near layer's strings (dark → light), when they are not the `hot` neon: the Night Market's
   *  red lanterns (v6: warm reds a step under the hero's). */
  lantern?: readonly string[];
};

export const LOOKS: Record<DistrictKey, Look> = {
  // Antenna Roofs: teal rain over the rooftops, sodium lamps, a few amber and cyan signs
  bellyard: {
    key: 'bellyard',
    outdoor: true,
    sky: ['#040b0e', '#09181d', '#102a30', '#1a4046', '#2e5e60', '#6a9a90'],
    cloud: ['#0b1e22', '#22444a', '#86bcb0'],
    far: ['#5a8a86', '#3e6a6a', '#2a4e50'],
    mid: ['#050e11', '#0b1a1f', '#13272e', '#1d3940', '#2c5054'],
    lit: ['#ffc46a', '#5ef0dc', '#ffe8b8'],
    glass: ['#30f0d8', '#ffb040', '#5ab8ff', '#e048c8', '#a8ff70'],
    stone: ['#04080a', '#0a1316', '#111e23', '#1b2d33', '#2a4145', '#405c5a'],
    trim: ['#262a28', '#555a50', '#a2a48c', '#e4e2c6'],
    moss: ['#121d1a', '#1e322d', '#304c45'],
    wood: ['#121818', '#232c2a', '#3a4642'],
    cloth: ['#0d5652', '#26c4ac'],
    glow: '#ffbe5a',
    fog: '#3c7874',
    abyss: '#020506',
    weather: 'rain',
    grade: '#2ea898',
    bone: ['#2a3838', '#667a76', '#b4c2ba', '#e6ece2'],
    hot: ['#1aa898', '#30f0d8', '#c8fff4'],
  },
  // Maglev Kennels: steel-blue night in the rain, cyan signal lamps along the freight lines
  kennel: {
    key: 'kennel',
    outdoor: true,
    sky: ['#03060f', '#081428', '#122848', '#20406a', '#3a6290', '#7aa0c4'],
    cloud: ['#0a1628', '#1e3454', '#6c90bc'],
    far: ['#30507a', '#244066', '#1a3050'],
    mid: ['#070d1a', '#0e182c', '#162640', '#22385a', '#324e76'],
    lit: ['#7ae8ff', '#ffd08a', '#d8f6ff'],
    glass: ['#45f0ff', '#7ab8ff', '#ffd060', '#e0f0ff', '#8a6aff'],
    stone: ['#04070e', '#0a1120', '#121c32', '#1e2c48', '#2e4264', '#465e86'],
    trim: ['#1e2a3a', '#4a5a70', '#9aaabc', '#dce6f0'],
    moss: ['#14262a', '#1e3a40', '#30585e'],
    wood: ['#141418', '#28282e', '#44424a'],
    cloth: ['#1a4a7a', '#45b8ff'],
    glow: '#8ae6ff',
    fog: '#3e5a86',
    abyss: '#02040a',
    weather: 'rain',
    grade: '#5a90ff',
    bone: ['#2a3450', '#6a7490', '#b8c0d4', '#e8ecf4'],
    hot: ['#1a7ab0', '#45f0ff', '#e0fcff'],
  },
  // Night Market, Blood turf: lantern red and ember over a wine-dark street (reds a step under the hero's), rain on the
  // awnings; no magenta (it would read as the Siren's)
  market: {
    key: 'market',
    outdoor: true,
    sky: ['#0a0407', '#1a070d', '#340d17', '#561420', '#8c2430', '#d06058'],
    cloud: ['#1e080f', '#4a101c', '#f08070'],
    far: ['#6a202a', '#4e161f', '#360e16'],
    mid: ['#0e0407', '#1a070c', '#2a0c14', '#3e121c', '#561c28'],
    lit: ['#ffb34a', '#ff7a3a', '#ffe8c8'],
    glass: ['#b41e2c', '#ffb040', '#30d8e0', '#ff8a4a', '#ffd890'],
    stone: ['#090407', '#13080c', '#200c13', '#31131c', '#481d28', '#64303a'],
    trim: ['#342622', '#705650', '#c09c90', '#f2e0d4'],
    moss: ['#201210', '#341e1a', '#4e302a'],
    wood: ['#1c0c0a', '#361816', '#582a24'],
    cloth: ['#6e0e18', '#b81c2a'],
    glow: '#f0785a',
    fog: '#6a1e2a',
    abyss: '#060203',
    weather: 'rain',
    grade: '#b82c40',
    bone: ['#40282a', '#806058', '#d0b4a6', '#f4e4d8'],
    hot: ['#7a0e1a', '#ba1f2e', '#ffb8a0'],
    lantern: ['#a8200e', '#e0481a', '#ffb070'],
  },
  // Bone Foundry: black iron and sodium-vapour orange, molten channels rendering the god's bones
  foundry: {
    key: 'foundry',
    outdoor: true,
    sky: ['#060403', '#160c06', '#34180a', '#6a2e0e', '#b25a16', '#f0a040'],
    cloud: ['#1c0e06', '#40200c', '#ff9a38'],
    far: ['#5a2a10', '#401e0c', '#2c1408'],
    mid: ['#0c0604', '#170c07', '#24120a', '#361c0e', '#4e2a14'],
    lit: ['#ffd35a', '#ff9a2c', '#fff0b0'],
    glass: ['#ffb030', '#ff8a1c', '#ffd860', '#e8a040', '#ffe8a0'],
    stone: ['#060404', '#0e0907', '#18100c', '#261a12', '#382618', '#503826'],
    trim: ['#3a2a18', '#6e5634', '#c8a26a', '#f4e0b4'],
    moss: ['#1e1208', '#34220e', '#544016'],
    wood: ['#160a06', '#2c180c', '#4c2c16'],
    cloth: ['#6a3a10', '#e08a1c'],
    glow: '#ffa030',
    fog: '#7a4018',
    abyss: '#040202',
    weather: 'embers',
    grade: '#ff8a20',
    bone: ['#4a3420', '#8a6a48', '#e0c49a', '#fbecc8'],
    hot: ['#b84a0c', '#ff8a1c', '#ffc040', '#fff0a0'],
  },
  // Scrapyard, Siren turf: violet floodlights over near-black broadcast junk, cold white and a little amber
  ossuary: {
    key: 'ossuary',
    outdoor: true,
    sky: ['#06040f', '#100a22', '#1e1440', '#33226a', '#523a98', '#9a84d8'],
    cloud: ['#120c28', '#2a1e54', '#a88cff'],
    far: ['#5a4a9a', '#43367a', '#2e2558'],
    mid: ['#08060f', '#100c1e', '#1a1432', '#282048', '#3a3064'],
    lit: ['#c890ff', '#ffc878', '#f0e8ff'],
    glass: ['#b45cff', '#8a7aff', '#d8b0ff', '#7a50ff', '#ffc060'],
    stone: ['#06050b', '#0d0a16', '#161226', '#221c38', '#322a50', '#4a4070'],
    trim: ['#2a2638', '#565068', '#a49cc0', '#e8e2f8'],
    moss: ['#16142a', '#242044', '#3a3466'],
    wood: ['#121018', '#242030', '#3e384e'],
    cloth: ['#4a2496', '#a860ff'],
    glow: '#c080ff',
    fog: '#4c3c8c',
    abyss: '#030208',
    weather: 'ash',
    grade: '#8a5aff',
    bone: ['#2e2a42', '#6a6486', '#bcb4d4', '#ece8f8'],
    hot: ['#6a2ad0', '#b45cff', '#ecd8ff'],
  },
  // The Heart: inside the god's chest. Violet bioluminescence, crimson flesh-cable, chrome vertebrae, and the
  // cult's war-temple grown into the ribs (the one place stained glass survives)
  cathedral: {
    key: 'cathedral',
    outdoor: false,
    sky: ['#070209', '#110416', '#1c0824', '#290d34', '#371342', '#44184e'],
    cloud: ['#1c0824', '#371342', '#c060e0'],
    far: ['#561c5a', '#421548', '#2e0e36'],
    mid: ['#0d040d', '#170818', '#240d26', '#331537', '#461d4a'],
    lit: ['#b45cff', '#ff4a7a', '#f0d0ff'],
    glass: ['#b45cff', '#d81c56', '#ff60a8', '#7a30d0', '#40d8ff', '#e0a040'],
    stone: ['#080308', '#130713', '#1f0d1f', '#2f152d', '#421f3e', '#5c2c56'],
    trim: ['#2a2830', '#5a5868', '#a8a8bc', '#e8e8f4'],
    moss: ['#2a0a1c', '#481230', '#741f48'],
    wood: ['#1a0c14', '#321824', '#4e2a36'],
    cloth: ['#5a1050', '#c03ab0'],
    glow: '#c070ff',
    fog: '#682a78',
    abyss: '#040104',
    weather: 'motes',
    grade: '#a040e0',
    bone: ['#3a2a3a', '#7a6a78', '#c8bcc0', '#f0e8e4'],
    hot: ['#8a1e9a', '#c070ff', '#f4dcff'],
  },
  // Daybreak: out of the god at dawn, a pale smog sunrise over the roofs, the lightest key of the ride
  daybreak: {
    key: 'daybreak',
    outdoor: true,
    sky: ['#26303e', '#46566a', '#788a96', '#bcb8a2', '#ecd6a8', '#fff0d0'],
    cloud: ['#5a6474', '#b8ac98', '#fff2d2'],
    far: ['#a2a8a4', '#848c8e', '#68707a'],
    mid: ['#1c2028', '#2a3038', '#3c424a', '#525a60', '#6e7476'],
    lit: ['#ffe29a', '#7ae8e0', '#fff8e0'],
    glass: ['#ffd060', '#5ae0e0', '#9a8aff', '#ffb070', '#c8f0ff'],
    stone: ['#121418', '#1c2024', '#282c32', '#383e44', '#4e5458', '#6c7274'],
    trim: ['#3a3a34', '#6e6c60', '#c0bca4', '#f4f0dc'],
    moss: ['#26342e', '#3a4e44', '#58705e'],
    wood: ['#24201c', '#3e362e', '#5e5244'],
    cloth: ['#3a6a7a', '#7ad0d8'],
    glow: '#ffe29a',
    fog: '#b4b0a0',
    abyss: '#0c0e12',
    weather: 'ash',
    grade: '#ffd890',
    bone: ['#5a5a68', '#9a98a4', '#e0dcd4', '#fff8ec'],
  },
};

// Order matters: "Bone Foundry" is the foundry, "Bell yard" the roofs; the Heart claims every old cathedral word.
const RULES: Array<[RegExp, DistrictKey]> = [
  [/daybreak|escape|dawn|viaduct/i, 'daybreak'],
  [/foundry|forge|abbot|foreman/i, 'foundry'],
  [/maglev|kennel|counterweight|train/i, 'kennel'],
  [/night|market|red quarter|quarter|broker|saint/i, 'market'],
  [/scrap|ossuary|mirror|queen|ferry/i, 'ossuary'],
  [/heart|cathedral|archbishop|temple|nave|organ|choir|censer|procession/i, 'cathedral'],
  [/antenna|roof|bell|yard|entry|clockwork|shield/i, 'bellyard'],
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
