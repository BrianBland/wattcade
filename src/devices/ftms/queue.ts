// Serialized control-point writer: one outstanding write, the next one waits for it (the trainer awaits each send).
import { parseControlPointResponse } from './codec';
import { withTimeout } from './steps';

interface CpResult { ok: boolean; result: number; timeout?: boolean; error?: string }
interface Pending { bytes: Uint8Array; resolve: (r: CpResult) => void }

export class ControlPointQueue {
  private waiting: Pending | null = null;
  private inflight: { opcode: number; resolve: (r: CpResult) => void; timer: ReturnType<typeof setTimeout> } | null = null;
  private pumping = false;
  constructor(private write: (b: Uint8Array) => Promise<void>, private timeoutMs = 3000) {}

  send(bytes: Uint8Array): Promise<CpResult> {
    return new Promise(resolve => {
      this.waiting?.resolve({ ok: false, result: -1, error: 'superseded' });
      this.waiting = { bytes, resolve };
      void this.pump();
    });
  }

  /** Feed every control-point indication here. */
  onIndication(data: DataView | Uint8Array): void {
    const r = parseControlPointResponse(data);
    if (!r || !this.inflight || this.inflight.opcode !== r.requestOpcode) return;
    const f = this.inflight; this.inflight = null; clearTimeout(f.timer);
    f.resolve({ ok: r.ok, result: r.result });
    void this.pump();
  }

  /** Fail everything (e.g. on disconnect). */
  reset(error = 'reset'): void {
    if (this.inflight) { clearTimeout(this.inflight.timer); this.inflight.resolve({ ok: false, result: -1, error }); this.inflight = null; }
    this.waiting?.resolve({ ok: false, result: -1, error }); this.waiting = null;
  }

  private async pump(): Promise<void> {
    if (this.pumping || this.inflight) return;
    this.pumping = true;
    try {
      while (!this.inflight && this.waiting) {
        const p: Pending = this.waiting; this.waiting = null; const op = p.bytes[0];
        const timer = setTimeout(() => {
          if (this.inflight?.opcode === op) { this.inflight = null; p.resolve({ ok: false, result: -1, timeout: true }); void this.pump(); }
        }, this.timeoutMs);
        this.inflight = { opcode: op, resolve: p.resolve, timer };
        // A write that never settles must not hold up the ones after it. The answer has the same time limit (above).
        try { await withTimeout(this.write(p.bytes), this.timeoutMs, 'control point write'); }
        catch (e) {
          if (this.inflight?.opcode === op) { clearTimeout(timer); this.inflight = null; p.resolve({ ok: false, result: -1, error: String(e) }); }
        }
      }
    } finally { this.pumping = false; }
  }
}
