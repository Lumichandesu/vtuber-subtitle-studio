import EventEmitter from 'events';
import type { OverlayStatus } from '../types/schema';

/** Knows which overlay pages are open, so the studio can say "OBS is showing your subtitles" from fact. */
class Overlays extends EventEmitter {
  private open = new Map<object, boolean>();

  join(client: object, inObs: boolean) {
    if (this.open.get(client) === inObs) return;
    this.open.set(client, inObs);
    this.emit('status', this.status());
  }

  leave(client: object) {
    if (this.open.delete(client)) this.emit('status', this.status());
  }

  status(): OverlayStatus {
    return { overlays: this.open.size, obs: [...this.open.values()].filter(Boolean).length };
  }

  /** The studio's own picture reports only while no real overlay is open. */
  shown(report: { id?: unknown; seq?: unknown; translated?: unknown; at?: unknown }, fromPreview = false) {
    if (fromPreview && this.open.size > 0) return;
    if (typeof report.id !== 'string' || typeof report.seq !== 'number' || typeof report.at !== 'number') return;
    this.emit('shown', { id: report.id.slice(0, 100), seq: report.seq, translated: report.translated === true, at: report.at });
  }
}

export const overlays = new Overlays();
