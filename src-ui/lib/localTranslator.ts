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
  create(o: { sourceLanguage: string; targetLanguage: string; signal?: AbortSignal; monitor?: (m: EventTarget) => void }): Promise<BrowserTranslator>;
}

const factory = (): TranslatorFactory | undefined => (globalThis as any).Translator;

export type LocalStatus =
  | { state: 'checking' }
  | { state: 'unsupported' }
  /** `left` of the chosen languages still need a click. */
  | { state: 'needs_download'; left: number; of: number }
  | { state: 'downloading'; percent: number }
  | { state: 'failed' }
  | { state: 'ready' };

type Pair = [source: string, target: string];
const keyOf = ([source, target]: Pair) => `${source}>${target}`;

/** Going between Thai and Japanese passes through English, so that pair brings what the others need and goes first. */
export function downloadOrder(pairs: Pair[]): Pair[] {
  return [...pairs].sort((a, b) => Number(a.includes('en')) - Number(b.includes('en')));
}

/** A download that has not moved for this long is given up, so the button comes back. */
const STUCK_MS = 90_000;
/**
 * True while the page is being left. Chrome 159 crashes, and the page that comes next with it, when a translator is
 * asked for just before the page goes, as it can be when the window is loaded again right after a change of language.
 */
let leaving = false;
globalThis.window?.addEventListener('beforeunload', () => {
  leaving = true;
  // A download looks like leaving at first, and then the page stays.
  setTimeout(() => { leaving = false; }, 3000);
});

/** How long to wait before a line is tried again, each time. */
const AGAIN_MS = [0, 250, 750];
/** Set once the user asked for the translator, so a language picked later is fetched without asking again. */
const ASKED_KEY = 'vtuber_translator_asked';

/**
 * Chrome lets a page download one language pair per click. So the first click fetches the first
 * pair, and whatever is still missing is fetched with the next clicks, wherever they are.
 */
export class LocalTranslator {
  private made = new Map<string, BrowserTranslator>();
  /** Downloaded, whether started or not. */
  private there = new Set<string>();
  private making = new Map<string, { promise: Promise<BrowserTranslator>; part: number }>();
  private listeners = new Set<() => void>();
  private status: LocalStatus = { state: 'checking' };
  private pairs: Pair[] = [];
  private checkNo = 0;
  private failed = false;
  private waitingForClick = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getStatus = () => this.status;

  /** At least one of the chosen languages can be translated now. */
  get usable(): boolean {
    return this.pairs.some((p) => this.there.has(keyOf(p)));
  }

  private set(status: LocalStatus) {
    if (JSON.stringify(status) === JSON.stringify(this.status)) return;
    this.status = status;
    for (const fn of this.listeners) fn();
  }

  private get missing(): Pair[] {
    return this.pairs.filter((p) => !this.there.has(keyOf(p)));
  }

  private refresh() {
    const left = this.missing.length;
    if (left === 0) return this.set({ state: 'ready' });
    if (this.missing.some((p) => this.making.has(keyOf(p)))) {
      const done = this.pairs.reduce((sum, p) => sum + (this.there.has(keyOf(p)) ? 1 : this.making.get(keyOf(p))?.part ?? 0), 0);
      return this.set({ state: 'downloading', percent: Math.min(99, Math.round((done / this.pairs.length) * 100)) });
    }
    this.set(this.failed ? { state: 'failed' } : { state: 'needs_download', left, of: this.pairs.length });
  }

  /**
   * Looks at what the chosen languages need. What is already downloaded is started at once, or with
   * `onlyIfNeeded` when the first line comes; what no chosen language needs any more is closed.
   */
  async use(source: string, targets: string[], onlyIfNeeded = false): Promise<void> {
    const no = ++this.checkNo;
    // "auto" is settled per line by the server, so every language it can turn out to be is made ready.
    const sources = source === 'auto' ? ['ja', 'th', 'en'] : [source];
    this.pairs = downloadOrder(sources.flatMap((s) => targets.filter((t) => t !== s).map((t): Pair => [s, t])));
    this.failed = false;
    const wanted = new Set(onlyIfNeeded ? [] : this.pairs.map(keyOf));
    for (const [key, translator] of this.made) {
      if (wanted.has(key)) continue;
      this.made.delete(key);
      translator.destroy?.();
    }
    const api = factory();
    if (!api) return this.set({ state: 'unsupported' });
    const idle = this.pairs.filter((p) => !this.there.has(keyOf(p)) || (!onlyIfNeeded && !this.made.has(keyOf(p))));
    if (idle.length === 0) return this.refresh();
    if (this.missing.length) this.set({ state: 'checking' });
    const states = await Promise.all(idle.map(async (pair) => {
      const state = await api.availability({ sourceLanguage: pair[0], targetLanguage: pair[1] }).catch(() => 'downloadable' as const);
      if (state === 'available') {
        if (onlyIfNeeded) this.there.add(keyOf(pair));
        else await this.make(pair).catch(() => {});
      }
      return state;
    }));
    if (no !== this.checkNo) return;
    if (states.includes('unavailable')) return this.set({ state: 'unsupported' });
    this.refresh();
    // Picking a language is a click too, and it may still count.
    if (this.missing.length && localStorage.getItem(ASKED_KEY)) this.prepare();
  }

  /** Fetches what is missing. Call it from a click. */
  prepare(): void {
    if (!factory() || this.status.state === 'unsupported') return;
    localStorage.setItem(ASKED_KEY, '1');
    this.failed = false;
    this.fetchNext();
    if (this.waitingForClick || !this.missing.some((p) => !this.making.has(keyOf(p)))) return;
    this.waitingForClick = true;
    const next = () => {
      this.fetchNext();
      if (this.missing.some((p) => !this.making.has(keyOf(p)))) return;
      this.waitingForClick = false;
      window.removeEventListener('click', next);
      window.removeEventListener('keydown', next);
    };
    window.addEventListener('click', next);
    window.addEventListener('keydown', next);
  }

  private fetchNext() {
    const pair = this.missing.find((p) => !this.making.has(keyOf(p)));
    if (!pair) return;
    this.make(pair).catch((err) => {
      // The click was already used up or too long ago: the next one does it.
      if ((err as DOMException)?.name !== 'NotAllowedError') this.failed = true;
      this.refresh();
    });
    this.refresh();
  }

  private make(pair: Pair): Promise<BrowserTranslator> {
    const key = keyOf(pair);
    const ready = this.made.get(key);
    if (ready) return Promise.resolve(ready);
    const running = this.making.get(key);
    if (running) return running.promise;
    if (leaving) return Promise.reject(new Error('the page is being left'));

    const limit = new AbortController();
    let timer = setTimeout(() => limit.abort(), STUCK_MS);
    const entry = { part: 0, promise: undefined as unknown as Promise<BrowserTranslator> };
    entry.promise = factory()!
      .create({
        sourceLanguage: pair[0],
        targetLanguage: pair[1],
        signal: limit.signal,
        monitor: (m) => m.addEventListener('downloadprogress', (e) => {
          entry.part = (e as ProgressEvent).loaded;
          clearTimeout(timer);
          timer = setTimeout(() => limit.abort(), STUCK_MS);
          this.refresh();
        }),
      })
      .then((translator) => {
        this.made.set(key, translator);
        this.there.add(key);
        return translator;
      })
      .finally(() => {
        clearTimeout(timer);
        this.making.delete(key);
        if (this.made.has(key)) this.refresh();
      });
    this.making.set(key, entry);
    return entry.promise;
  }

  /** Never waits for a download: a language that is not ready yet is simply missing from the line. */
  async translate(source: string, target: string, text: string): Promise<string> {
    const pair: Pair = [source, target];
    const key = keyOf(pair);
    // One that is downloaded and only being started again is there in a moment.
    if (this.making.has(key) && !this.there.has(key)) throw new Error('not ready');
    for (let turn = 0; ; turn++) {
      const translator = await this.make(pair);
      try {
        return await translator.translate(text);
      } catch (err) {
        // The browser can close a translator, or hand one out a moment before its files are in place. A new one works.
        if (this.made.get(key) === translator) this.made.delete(key);
        if (turn === AGAIN_MS.length) throw err;
        console.warn(`[Translator] ${key}: ${err}. Trying again.`);
        await new Promise((resolve) => setTimeout(resolve, AGAIN_MS[turn]));
      }
    }
  }
}

export const localTranslator = new LocalTranslator();
