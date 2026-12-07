// Names change when a generated map starts a run. The same geometry can use the
// prepared battlefield and preview across the menu, live sessions and retries.
import workerUrl from '../render3d/preview.worker?worker&url';
import { openWorker } from './worker';
import { OPENING_MAPS } from '../sim/baked';
import type { TdLevel } from '../sim/level';
const keys = new WeakMap<TdLevel, string>();
export function battlefieldKey(level: TdLevel): string {
  let key = keys.get(level);
  if (key === undefined) {
    const { name, ...map } = level;
    key = JSON.stringify(map);
    keys.set(level, key);
  }
  return key;
}

const pictures = new Map(Object.values(OPENING_MAPS).map(l => [battlefieldKey(l), l.id]));
export function bakedPicture(level: TdLevel) {
  const id = pictures.get(battlefieldKey(level));
  return id ? `${import.meta.env.BASE_URL}td/previews/${id}.webp` : null;
}

export class LevelArt {
  private urls = new Map<string, string>();
  private worker: Worker | null = null;
  private busy = '';
  private wanted: TdLevel[] = [];
  private available = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

  url(level: TdLevel) { return bakedPicture(level) ?? this.urls.get(battlefieldKey(level)) ?? null; }

  want(levels: TdLevel[]) {
    this.wanted = levels;
    if (!this.available || this.busy) return;
    const level = levels.find(l => !this.url(l));
    if (!level) return;
    this.busy = battlefieldKey(level);
    try {
      this.worker ??= openWorker(workerUrl);
      this.worker.onerror = () => this.failed();
      this.worker.onmessage = ({ data }: MessageEvent<Blob | { error: string }>) => {
        if (!(data instanceof Blob)) { this.failed(); return; }
        if (this.wanted.some(l => battlefieldKey(l) === this.busy)) {
          if (this.urls.size >= 4) {
            const oldest = this.urls.keys().next().value!;
            URL.revokeObjectURL(this.urls.get(oldest)!); this.urls.delete(oldest);
          }
          this.urls.set(this.busy, URL.createObjectURL(data));
        }
        this.busy = '';
        this.want(this.wanted);
      };
      this.worker.postMessage({ level });
    } catch { this.failed(); }
  }

  private failed() { this.available = false; this.pause(); }
  pause() {
    this.worker?.terminate(); this.worker = null; this.wanted = []; this.busy = '';
  }
  stop() {
    this.pause();
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }
}
