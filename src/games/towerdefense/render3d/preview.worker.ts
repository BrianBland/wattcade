import * as THREE from 'three';
import type { TdLevel } from '../sim/level';
import { drawPreview } from './preview';

let renderer: THREE.WebGLRenderer | undefined;
self.onmessage = async ({ data }: MessageEvent<{ level: TdLevel; outpostCover?: boolean }>) => {
  try {
    const canvas = (renderer?.domElement as unknown as OffscreenCanvas | undefined) ?? new OffscreenCanvas(560, 350);
    renderer ??= new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    drawPreview(renderer, data.level, data.outpostCover);
    self.postMessage(await canvas.convertToBlob({ type: 'image/webp', quality: 0.83 }));
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
