// Media core (SPEC §5.6). Pure parts run anywhere; library/player/decode are browser-only (nothing runs on import).
export * from './types';
export { planMix, type MixItem, type MixPlan } from './mix/plan';
export { buildTimeline } from './mix/timeline';
export { MediaLibrary, matchesQuery, paletteFromImageBlob, type SongMeta } from './library/library';
export { IdbStorage } from './library/store';
export { MixEngine } from './player/engine';
export { decodeMono } from './player/decode';
export { analyzeInWorker, analyzeWindowInWorker, renderSynthWav } from './analysis/client';
export { rateQueue } from './rating';

export { searchOnline, type OnlineProvider } from './online/client';

export { mediaServerConfig, saveMediaServerConfig, subscribeMediaServer } from './online/config';
export { checkMediaServer, loadAudioWindow } from './online/client';

export { RollingQueue, estimatedAnalysis, type SeedWindow } from './online/rolling';
export { PreviewPrefetch, type PartialPreview } from './online/prefetch';
export { STREAM_BUFFER_OPTIONS } from './online/buffer';
