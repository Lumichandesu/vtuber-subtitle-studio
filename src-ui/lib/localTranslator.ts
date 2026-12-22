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

/**
 * Chrome keeps one download per language beside English, and going from Thai to Japanese passes
 * through English. So a pair without English comes first: it brings everything the others need, and
 * the single click that a page is allowed to download with is enough for all of them.
 */
export function downloadOrder(pairs: [string, string][]): [string, string][] {
  const others = [...new Set(pairs.flat())].filter((l) => l !== 'en');
  const all = others.length > 1 ? [[others[0], others[1]] as [string, string], ...pairs] : pairs;
  const key = (p: [string, string]) => p.join('>');
  return all.filter((p, i) => all.findIndex((q) => key(q) === key(p)) === i);
}

export class LocalTranslator {
  private made = new Map<string, BrowserTranslator>();
  private making = new Map<string, Promise<BrowserTranslator>>();
  private listeners = new Set<() => void>();
  private status: LocalStatus = { state: 'checking' };
  private pairs: [string, string][] = [];
  private checkNo = 0;
  private preparing: Promise<boolean> | null = null;
  private wanted: [string, string[]] = ['ja', []];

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
    this.wanted = [source, targets];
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
  prepare(): Promise<boolean> {
    // The guide and the mic button may both ask; one download serves both.
    this.preparing ??= this.download().finally(() => {
      this.preparing = null;
      // Another language was picked meanwhile, so what was downloaded may already cover it.
      if (this.status.state === 'needs_download') void this.use(...this.wanted);
    });
    return this.preparing;
  }

  private async download(): Promise<boolean> {
    if (this.status.state === 'ready') return true;
    if (!factory() || this.status.state === 'unsupported') return false;
    const no = this.checkNo;
    const order = downloadOrder(this.pairs);
    const show = (part: number) => {
      if (no === this.checkNo) this.set({ state: 'downloading', percent: Math.min(99, Math.round(part * 100)) });
    };
    show(0);
    try {
      // One after another: Chrome can leave the second of two downloads started together hanging.
      for (const [i, [s, t]] of order.entries()) await this.make(s, t, (part) => show((i + part) / order.length));
      if (no === this.checkNo) this.set({ state: 'ready' });
      return true;
    } catch (err) {
      // The click was too long ago for the next language: the button comes back for one more press.
      const again = (err as DOMException)?.name === 'NotAllowedError';
      if (no === this.checkNo) this.set({ state: again ? 'needs_download' : 'failed' });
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
