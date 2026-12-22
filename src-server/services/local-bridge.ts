import { EngineError, type TranslateJob } from './engines/types';

/**
 * The free translator needs no key: it is the one built into Chrome and Edge, which runs on this
 * PC. Only a page can use it, so the server hands the line to the open studio window and gets the
 * translation back over the same WebSocket (well under a millisecond each way).
 */

export interface StudioClient {
  send(message: unknown): void;
}

/** What the studio window says about its built-in translator. */
export type LocalState = 'ready' | 'needs_download' | 'unsupported';

interface Waiting {
  client: StudioClient;
  left: Set<string>;
  out: Record<string, string>;
  resolve: (v: Record<string, string>) => void;
  reject: (e: Error) => void;
  onPart?: (target: string, text: string) => void;
}

const TIMEOUT_MS = 8000;

export class LocalBridge {
  private clients = new Map<StudioClient, LocalState>();
  private waiting = new Map<number, Waiting>();
  private nextId = 1;

  /** The window that spoke last is asked first. */
  report(client: StudioClient, state: LocalState) {
    this.clients.delete(client);
    this.clients.set(client, state);
  }

  leave(client: StudioClient) {
    this.clients.delete(client);
    for (const [id, w] of this.waiting) {
      if (w.client !== client) continue;
      this.waiting.delete(id);
      w.reject(new EngineError('no_local_translator'));
    }
  }

  get state(): LocalState | 'no_studio' {
    const states = [...this.clients.values()];
    if (states.includes('ready')) return 'ready';
    if (states.includes('needs_download')) return 'needs_download';
    return states.length ? 'unsupported' : 'no_studio';
  }

  translate(job: TranslateJob): Promise<Record<string, string>> {
    const client = [...this.clients].reverse().find(([, s]) => s === 'ready')?.[0];
    if (!client) {
      return Promise.reject(new EngineError(this.state === 'needs_download' ? 'local_not_ready' : 'no_local_translator'));
    }
    const requestId = this.nextId++;
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        this.waiting.delete(requestId);
      };
      const timer = setTimeout(() => {
        done();
        reject(new EngineError('timeout'));
      }, TIMEOUT_MS);
      job.signal?.addEventListener('abort', () => {
        done();
        reject(job.signal!.reason);
      }, { once: true });
      this.waiting.set(requestId, {
        client,
        left: new Set(job.targets),
        out: {},
        onPart: job.onPart,
        resolve: (v) => { done(); resolve(v); },
        reject: (e) => { done(); reject(e); },
      });
      client.send({
        type: 'translate_request',
        requestId,
        source: job.source,
        items: job.targets.map((target) => ({ target, text: job.textFor[target] ?? job.text })),
      });
    });
  }

  /** One language of an answer from the studio window. */
  answer(requestId: unknown, target: unknown, text: unknown) {
    const w = this.waiting.get(requestId as number);
    if (!w || typeof target !== 'string' || !w.left.delete(target)) return;
    if (typeof text === 'string' && text.trim()) {
      w.out[target] = text.trim();
      w.onPart?.(target, w.out[target]);
    }
    if (w.left.size > 0) return;
    if (Object.keys(w.out).length) w.resolve(w.out);
    else w.reject(new EngineError('bad_reply'));
  }
}
