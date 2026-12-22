/**
 * The translator built into Chrome (138 and later) and, on some PCs, Edge. It runs on this
 * computer, needs no key and costs nothing. Each language pair is downloaded once by the browser.
 * Docs: https://developer.chrome.com/docs/ai/translator-api
 */

type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface BrowserTranslator {
  translate(text: string): Promise<string>;
  destroy?(): void;
}

interface TranslatorFactory {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Availability>;
  create(o: { sourceLanguage: string; targetLanguage: string; monitor?: (m: EventTarget) => void }): Promise<BrowserTranslator>;
}

const factory = (): TranslatorFactory | undefined => (globalThis as any).Translator;

export type LocalStatus =
  | { state: 'checking' }
  | { state: 'unsupported' }
  | { state: 'needs_download' }
  | { state: 'downloading'; percent: number }
  | { state: 'failed' }
  | { state: 'ready' };

export class LocalTranslator {
  private made = new Map<string, BrowserTranslator>();
  private making = new Map<string, Promise<BrowserTranslator>>();
  private listeners = new Set<() => void>();
  private status: LocalStatus = { state: 'checking' };
  private pairs: [string, string][] = [];
  private checkNo = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getStatus = () => this.status;

  private set(status: LocalStatus) {
    this.status = status;
    for (const fn of this.listeners) fn();
  }

  /** Looks at what the chosen languages need. What is already downloaded is made ready at once. */
  async use(source: string, targets: string[]): Promise<void> {
    const no = ++this.checkNo;
    // "auto" is settled per line by the server, so every language it can turn out to be is made ready.
    const sources = source === 'auto' ? ['ja', 'th', 'en'] : [source];
    this.pairs = sources.flatMap((s) => targets.filter((t) => t !== s).map((t): [string, string] => [s, t]));
    const api = factory();
    if (!api) return this.set({ state: 'unsupported' });
    if (this.pairs.every(([s, t]) => this.made.has(`${s}>${t}`))) return this.set({ state: 'ready' });
    this.set({ state: 'checking' });
    try {
      const states = await Promise.all(this.pairs.map(([sourceLanguage, targetLanguage]) => api.availability({ sourceLanguage, targetLanguage })));
      if (no !== this.checkNo) return;
      if (states.includes('unavailable')) return this.set({ state: 'unsupported' });
      if (states.every((s) => s === 'available')) {
        await Promise.all(this.pairs.map(([s, t]) => this.make(s, t)));
        if (no === this.checkNo) this.set({ state: 'ready' });
        return;
      }
      this.set({ state: 'needs_download' });
    } catch {
      if (no === this.checkNo) this.set({ state: 'needs_download' });
    }
  }

  /** Downloads what is missing. Browsers allow this only from a click. */
  async prepare(): Promise<boolean> {
    if (this.status.state === 'ready') return true;
    if (!factory() || this.status.state === 'unsupported') return false;
    const no = this.checkNo;
    const progress = this.pairs.map(() => 0);
    this.set({ state: 'downloading', percent: 0 });
    try {
      await Promise.all(this.pairs.map(([s, t], i) => this.make(s, t, (part) => {
        progress[i] = part;
        if (no === this.checkNo) this.set({ state: 'downloading', percent: Math.round((progress.reduce((a, b) => a + b, 0) / progress.length) * 100) });
      })));
      if (no === this.checkNo) this.set({ state: 'ready' });
      return true;
    } catch {
      if (no === this.checkNo) this.set({ state: 'failed' });
      return false;
    }
  }

  private make(source: string, target: string, onProgress?: (part: number) => void): Promise<BrowserTranslator> {
    const key = `${source}>${target}`;
    const ready = this.made.get(key);
    if (ready) return Promise.resolve(ready);
    let pending = this.making.get(key);
    if (!pending) {
      pending = factory()!
        .create({
          sourceLanguage: source,
          targetLanguage: target,
          monitor: (m) => m.addEventListener('downloadprogress', (e) => onProgress?.((e as ProgressEvent).loaded)),
        })
        .then((translator) => {
          this.made.set(key, translator);
          return translator;
        })
        .finally(() => this.making.delete(key));
      this.making.set(key, pending);
    }
    return pending;
  }

  async translate(source: string, target: string, text: string): Promise<string> {
    return (await this.make(source, target)).translate(text);
  }
}

export const localTranslator = new LocalTranslator();
