import { vi } from 'vitest';

const param = () => ({ value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
const node = () => {
  const n = {
    type: '', gain: param(), frequency: param(), Q: param(), delayTime: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
    connect: vi.fn(() => n), disconnect: vi.fn(),
  };
  return n;
};
const source = () => ({ ...node(), buffer: null, loop: false, onended: () => {}, start: vi.fn(), stop: vi.fn() });

/** A silent AudioContext for tests; set `currentTime` and `state`, and read the made nodes from the create* mocks. */
export const fakeAudioContext = () => ({
  state: 'running', currentTime: 0, sampleRate: 44100, baseLatency: 0, destination: node(),
  createGain: vi.fn(node), createBiquadFilter: vi.fn(node), createDelay: vi.fn(node), createDynamicsCompressor: vi.fn(node),
  createOscillator: vi.fn(source), createBufferSource: vi.fn(source),
  createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
  decodeAudioData: vi.fn(async () => ({})), resume: vi.fn(async () => {}), close: vi.fn(async () => {}),
});
