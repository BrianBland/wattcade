// Per-locale look development for Spin-Fu: sky dome art, stage lighting and ambient motes.
// Pure data (no Three.js, no DOM) so tests can check every locale stays readable.
//
// The art direction is a candy toybox diorama under a game-show rig: bright sun-and-sky key light on
// outdoor stages, coloured studio light on night/indoor stages, purple-family shadows everywhere, and a
// crisp cel rim tinted with each locale's accent. Night stages get moodier colour, never darker gameplay.
import type { LocaleId } from '../sim/types';

/** What the painted sky dome shows above the horizon. */
export type SkyArt = 'clouds' | 'stars' | 'studio' | 'interior';
/** A faint far silhouette painted just above the horizon line. */
export type FarArt = 'hills' | 'skyline' | 'pines' | 'none';
/** The ambient particle each locale drifts through the shot. */
export type MoteKind =
  | 'confetti'
  | 'paper'
  | 'petal'
  | 'leaf'
  | 'feather'
  | 'sawdust'
  | 'snow'
  | 'bubble'
  | 'steam'
  | 'pixel'
  | 'ember'
  | 'dust'
  | 'sparkle'
  | 'firefly';

export type MoteMotion = 'fall' | 'rise' | 'hover';

export interface LocaleLook {
  /** Top of the sky dome. Below it the locale's candy sky colour, then a thin fog strip at the seam. */
  zenith: string;
  art: SkyArt;
  far: FarArt;
  /** Colour of the far silhouette before it is hazed toward the fog colour. */
  farColor: string;
  /** Paint the high row of clouds (default true). Off where the camera looks up and clips their undersides. */
  highClouds?: boolean;
  /** Accent glows for studio/interior skies, and the moon/sun tint for others. */
  glow: string;
  sun: { color: string; intensity: number };
  fill: { sky: string; ground: string; intensity: number };
  /** Back rim light colour; also tints the cel rim band in the toon shader. */
  rim: { color: string; intensity: number };
  exposure: number;
  motes: { kind: MoteKind; colors: readonly [string, string, string] };
  /** Flat ground colour under linear stages whose floor art does not tile to the horizon. */
  apron: string;
}

const DAY_SUN = { color: '#fff3dd', intensity: 1.5 };
const DAY_FILL = { sky: '#f2f8ff', ground: '#5c428a', intensity: 1.12 };

export const LOCALE_LOOK: Record<LocaleId, LocaleLook> = {
  carnival: {
    zenith: '#2f9cf0', art: 'clouds', far: 'hills', farColor: '#5cbf63', glow: '#fff4c2',
    sun: DAY_SUN, fill: DAY_FILL, rim: { color: '#ffb0cf', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'confetti', colors: ['#ffd836', '#ff3b7d', '#4de6ff'] }, apron: '#59c964',
  },
  cityscape: {
    zenith: '#3a9ae8', art: 'clouds', far: 'skyline', farColor: '#7d8fb8', glow: '#fff4c2',
    sun: DAY_SUN, fill: DAY_FILL, rim: { color: '#c9dcff', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'leaf', colors: ['#9be15d', '#ffd23f', '#ff9f43'] }, apron: '#c4bfb4',
  },
  kitchen: {
    zenith: '#f2c79a', art: 'interior', far: 'none', farColor: '#e8b98a', glow: '#fff6d8',
    sun: { color: '#fff1da', intensity: 1.42 }, fill: { sky: '#fff6ea', ground: '#6a4a7a', intensity: 1.15 },
    rim: { color: '#ffc9a8', intensity: 0.48 }, exposure: 1.12,
    motes: { kind: 'steam', colors: ['#ffffff', '#fff6e8', '#f2fbff'] }, apron: '#e9d8bf',
  },
  courtyard: {
    zenith: '#3fa6f2', art: 'clouds', far: 'hills', farColor: '#62bb68', glow: '#fff4c2',
    sun: DAY_SUN, fill: DAY_FILL, rim: { color: '#ffc4dc', intensity: 0.52 }, exposure: 1.12,
    motes: { kind: 'petal', colors: ['#ffb7d5', '#ffd6e7', '#ff8fbf'] }, apron: '#78c464',
  },
  poolside: {
    zenith: '#1aa8f5', art: 'clouds', far: 'none', farColor: '#5fd0ff', glow: '#fff8cc',
    sun: { color: '#fff6e0', intensity: 1.55 }, fill: { sky: '#eafcff', ground: '#4e4a96', intensity: 1.12 },
    rim: { color: '#9ef0ff', intensity: 0.55 }, exposure: 1.1,
    motes: { kind: 'bubble', colors: ['#d8fbff', '#b8f4ff', '#ffffff'] }, apron: '#3fbdf5',
  },
  alley: {
    zenith: '#07041a', art: 'stars', far: 'skyline', farColor: '#2c1a63', glow: '#ff4da6',
    sun: { color: '#dfe4ff', intensity: 1.7 }, fill: { sky: '#c4b8ff', ground: '#2c1652', intensity: 1.2 },
    rim: { color: '#00e5ff', intensity: 0.95 }, exposure: 1.16,
    motes: { kind: 'sparkle', colors: ['#00e5ff', '#ff4da6', '#c75bff'] }, apron: '#2a1752',
  },
  harbor: {
    zenith: '#2d97ea', art: 'clouds', far: 'none', farColor: '#3f8fd0', glow: '#fff4c2',
    sun: DAY_SUN, fill: { sky: '#eef8ff', ground: '#4e4a8f', intensity: 1.12 },
    rim: { color: '#ffd2a8', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'feather', colors: ['#ffffff', '#f2f6ff', '#e6eefc'] }, apron: '#3aa6e8',
  },
  living_room: {
    zenith: '#e0b585', art: 'interior', far: 'none', farColor: '#d9a874', glow: '#ffe9b8',
    sun: { color: '#ffeccc', intensity: 1.42 }, fill: { sky: '#fff2de', ground: '#6b4670', intensity: 1.12 },
    rim: { color: '#ffd29a', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'dust', colors: ['#fff2cc', '#ffe6a8', '#ffffff'] }, apron: '#c48d56',
  },
  gameshow: {
    zenith: '#12052a', art: 'studio', far: 'none', farColor: '#3a1570', glow: '#ff4da6',
    sun: { color: '#fff0fa', intensity: 1.45 }, fill: { sky: '#ffd6f2', ground: '#3a1570', intensity: 1.1 },
    rim: { color: '#ff4da6', intensity: 0.9 }, exposure: 1.14,
    motes: { kind: 'confetti', colors: ['#ff4da6', '#ffd836', '#4de6ff'] }, apron: '#1a0936',
  },
  sawmill: {
    zenith: '#3e9eea', art: 'clouds', far: 'pines', farColor: '#3d7a52', glow: '#fff4c2',
    sun: { color: '#fff0d4', intensity: 1.5 }, fill: DAY_FILL, rim: { color: '#ffcf9e', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'sawdust', colors: ['#f5cc7a', '#e3a85a', '#ffe2a8'] }, apron: '#b9925e',
  },
  office: {
    zenith: '#a9c6ea', art: 'interior', far: 'none', farColor: '#bcd2ee', glow: '#eaf6ff',
    sun: { color: '#f4f8ff', intensity: 1.38 }, fill: { sky: '#f2f7ff', ground: '#4f5a8a', intensity: 1.15 },
    rim: { color: '#bfe0ff', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'paper', colors: ['#ffffff', '#eaf3ff', '#fff6cc'] }, apron: '#9fb0cc',
  },
  swamp: {
    zenith: '#3fbfa6', art: 'clouds', far: 'pines', farColor: '#2f7a55', glow: '#f7ffcc',
    sun: { color: '#f7ffdc', intensity: 1.45 }, fill: { sky: '#effff6', ground: '#3f4a78', intensity: 1.12 },
    rim: { color: '#d6ff8a', intensity: 0.55 }, exposure: 1.12,
    motes: { kind: 'firefly', colors: ['#e8ff7a', '#fff599', '#b6ff66'] }, apron: '#4f8f5a',
  },
  loading_screen: {
    zenith: '#03061a', art: 'stars', far: 'none', farColor: '#162459', glow: '#00f0ff',
    sun: { color: '#e2f7ff', intensity: 1.5 }, fill: { sky: '#b8f5ff', ground: '#1b1f5c', intensity: 1.15 },
    rim: { color: '#00f0ff', intensity: 0.95 }, exposure: 1.15,
    motes: { kind: 'pixel', colors: ['#00f0ff', '#ff3bd4', '#39ff7a'] }, apron: '#141f4f',
  },
  laundry: {
    zenith: '#8ee2f7', art: 'interior', far: 'none', farColor: '#bdf0ff', glow: '#ffffff',
    sun: { color: '#f6fdff', intensity: 1.4 }, fill: { sky: '#effcff', ground: '#4e5a94', intensity: 1.15 },
    rim: { color: '#9ef0ff', intensity: 0.52 }, exposure: 1.12,
    motes: { kind: 'bubble', colors: ['#e8fdff', '#c8f6ff', '#ffe0f4'] }, apron: '#cdeff7',
  },
  lounge: {
    zenith: '#130820', art: 'studio', far: 'none', farColor: '#3b1e54', glow: '#ff4da6',
    sun: { color: '#ffe2c4', intensity: 1.5 }, fill: { sky: '#ffcde9', ground: '#2b1240', intensity: 1.12 },
    rim: { color: '#ff4da6', intensity: 0.85 }, exposure: 1.15,
    motes: { kind: 'sparkle', colors: ['#ffd836', '#ff66b2', '#ffffff'] }, apron: '#3a2030',
  },
  factory: {
    zenith: '#121624', art: 'interior', far: 'none', farColor: '#343f5c', glow: '#ffb347',
    sun: { color: '#fff0d8', intensity: 1.45 }, fill: { sky: '#dfe8ff', ground: '#2a2f45', intensity: 1.1 },
    rim: { color: '#ffb347', intensity: 0.75 }, exposure: 1.14,
    motes: { kind: 'ember', colors: ['#ffd836', '#ff8a2a', '#fff2b0'] }, apron: '#3a4256',
  },
  bigtop: {
    zenith: '#1e0518', art: 'studio', far: 'none', farColor: '#5c1444', glow: '#ffd836',
    sun: { color: '#ffeac0', intensity: 1.48 }, fill: { sky: '#ffdcb8', ground: '#4a1230', intensity: 1.08 },
    rim: { color: '#ffd836', intensity: 0.72 }, exposure: 1.14,
    motes: { kind: 'confetti', colors: ['#ffd836', '#ff3b5c', '#ffffff'] }, apron: '#6b2a3a',
  },
  range: {
    zenith: '#2e9ff0', art: 'clouds', far: 'hills', farColor: '#66c064', glow: '#fff4c2',
    sun: DAY_SUN, fill: DAY_FILL, rim: { color: '#ffb8c4', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'confetti', colors: ['#ff3b5c', '#ffd836', '#ffffff'] }, apron: '#6bbf5a',
  },
  tower: {
    zenith: '#3497e8', art: 'clouds', far: 'skyline', farColor: '#8aa3cc', glow: '#fff4c2',
    sun: DAY_SUN, fill: DAY_FILL, rim: { color: '#ffe6a0', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'paper', colors: ['#ffffff', '#ffd836', '#4de6ff'] }, apron: '#9aa3b4',
  },
  alpine: {
    zenith: '#4aa8f2', art: 'clouds', far: 'none', farColor: '#9fbfe0', glow: '#ffffff', highClouds: false,
    sun: { color: '#fffaf0', intensity: 1.5 }, fill: { sky: '#f4fbff', ground: '#5a5a9a', intensity: 1.15 },
    rim: { color: '#dff2ff', intensity: 0.55 }, exposure: 1.1,
    motes: { kind: 'snow', colors: ['#ffffff', '#f2f8ff', '#e8f2ff'] }, apron: '#e9f4fb',
  },
  fair: {
    zenith: '#3aa4f0', art: 'clouds', far: 'none', farColor: '#7cc65a', glow: '#fff4c2',
    sun: { color: '#fff1d6', intensity: 1.5 }, fill: DAY_FILL, rim: { color: '#ffc9a0', intensity: 0.5 }, exposure: 1.12,
    motes: { kind: 'sawdust', colors: ['#f2c94c', '#ffe08a', '#d9a441'] }, apron: '#72c95a',
  },
};

/** How a mote kind moves: falling flakes, rising bubbles or hovering glints. */
export function moteMotion(kind: MoteKind): MoteMotion {
  switch (kind) {
    case 'bubble':
    case 'steam':
    case 'pixel':
    case 'ember':
      return 'rise';
    case 'dust':
    case 'sparkle':
    case 'firefly':
      return 'hover';
    default:
      return 'fall';
  }
}

/** Relative luminance of a #rrggbb colour (sRGB, 0..1). */
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/**
 * Light reaching a lit, upward-facing surface: direct key plus the sky half of the hemisphere fill.
 * Used by tests to keep night stages as readable as day ones.
 */
export function stageIllumination(look: LocaleLook): number {
  return look.exposure * (look.sun.intensity * luminance(look.sun.color) + look.fill.intensity * luminance(look.fill.sky));
}
