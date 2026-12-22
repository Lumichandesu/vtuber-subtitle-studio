import EventEmitter from 'events';
import type { TranslationConfig, SubtitlePayload } from '../types/schema';
import { stateStore, CONFIG_FILE_PATH } from './state-store';
import { openTranslationCache, type TranslationDiskCache } from './translation-cache';
import { offlineLexicon } from './offline-lexicon';
import { toRomaji } from './romaji';
import { applyTerms, applyToTranslation, termsFor } from './glossary';
import { EngineError, PROVIDERS, isProviderId, type EngineErrorCode, type ProviderId, type TranslateJob } from './engines';
import { LocalBridge } from './local-bridge';
import { keyStore } from './keys';

/**
 * Captions, from what was heard to what is shown.
 *
 * 1. The spoken line goes on screen at once, before anything is translated.
 * 2. The translation joins it when it is ready: from the phrase list, from the cache, from the
 *    translator built into the browser (no key), or from the service the user put a key in for.
 * 3. While someone is still talking, at most one translation of the unfinished line is under way,
 *    and an answer to an older version of a line never replaces a newer one.
 */

interface CacheEntry {
  text: string;
}

interface Utterance {
  id: string;
  seq: number;
  text: string;
  sourceLang: string;
  startedAt: number;
  isFinal: boolean;
  translations: Record<string, string>;
  /** The version of the line that the shown translation belongs to. */
  shownSeq: number;
  romaji?: string;
  clientTime?: number;
  busy?: AbortController;
  lastSentAt: number;
  lastSentText: string;
  timer?: ReturnType<typeof setTimeout>;
}

export interface EngineStatus {
  engine: TranslationConfig['aiEngine'];
  ok: boolean;
  code?: EngineErrorCode;
  /** How long the last translation took, in ms. */
  ms?: number;
  /** The engine that stood in when the chosen one failed. */
  fallback?: 'built-in';
}

export interface ChunkOptions {
  id?: string;
  seq?: number;
  clientTime?: number;
  /** Translations already known (phrase buttons), so no engine is asked. */
  translations?: Record<string, string>;
}

/** An unfinished line is sent to a paid or rate-limited service only this often, and only once it has grown. */
const KEY_ENGINE_GAP_MS = 1200;
const KEY_ENGINE_MIN_GROWTH = 6;
/** After "too many requests", unfinished lines wait this long; finished lines still go out. */
const RATE_LIMIT_PAUSE_MS = 60_000;
/** An idle connection is opened again when someone starts talking, so the finished line does not wait for it. */
const WARM_AGAIN_MS = 25_000;
const MAX_LIVE_UTTERANCES = 50;

export class Translator extends EventEmitter {
  readonly local = new LocalBridge();
  /** Least recently used first: a hit moves its entry to the end. */
  private cache = new Map<string, CacheEntry>();
  /** The disk cache holds the rest, so memory keeps only the phrases in use. */
  private readonly maxCacheSize = 20000;
  private disk: TranslationDiskCache | null = openTranslationCache(CONFIG_FILE_PATH);
  private utterances = new Map<string, Utterance>();
  private status: EngineStatus = { engine: 'built-in', ok: true };
  private pausedUntil = 0;
  private lastContact = new Map<ProviderId, number>();

  constructor() {
    super();
    if (this.disk) process.on('exit', () => this.disk?.close());
  }

  // ---- cache -------------------------------------------------------------------------------

  private lookup(key: string): string | undefined {
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit.text;
    }
    const text = this.disk?.get(key)?.translations.t;
    if (text) this.keepInMemory(key, text);
    return text;
  }

  private keepInMemory(key: string, text: string) {
    this.cache.delete(key);
    while (this.cache.size >= this.maxCacheSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
    this.cache.set(key, { text });
  }

  private remember(key: string, text: string) {
    this.keepInMemory(key, text);
    this.disk?.set(key, { translations: { t: text } });
  }

  /** Writes queued disk entries now (used by tests and on exit). */
  public flushDiskCache() {
    this.disk?.flush();
  }

  /** Replaces the disk cache (tests). */
  public useDiskCache(disk: TranslationDiskCache | null) {
    this.disk?.close();
    this.disk = disk;
  }

  /** Empties the memory cache, as a restart would (tests and benches). */
  public clearMemoryCache() {
    this.cache.clear();
  }

  // ---- engines -----------------------------------------------------------------------------

  public getStatus(): EngineStatus {
    return this.status;
  }

  private setStatus(next: EngineStatus) {
    const was = this.status;
    this.status = next;
    if (was.engine !== next.engine || was.ok !== next.ok || was.code !== next.code || was.ms !== next.ms || was.fallback !== next.fallback) {
      this.emit('engine_status', next);
    }
  }

  /** Forgets the last error, for when the engine or its key was changed. */
  public resetStatus() {
    this.pausedUntil = 0;
    this.setStatus({ engine: stateStore.getLanguage().aiEngine, ok: true });
  }

  private modelFor(id: ProviderId, config: TranslationConfig): string | undefined {
    const chosen = id === 'gemini' ? config.geminiModel : id === 'openai' ? config.openaiModel : undefined;
    return chosen?.trim() || PROVIDERS[id].defaultModel;
  }

  /** Opens the connection to the service in use ahead of the first line. Sends no key and no text. */
  public warmUp() {
    const { aiEngine } = stateStore.getLanguage();
    if (!isProviderId(aiEngine) || !keyStore.get(aiEngine)) return;
    if (Date.now() - (this.lastContact.get(aiEngine) ?? 0) < WARM_AGAIN_MS) return;
    this.lastContact.set(aiEngine, Date.now());
    try {
      fetch.preconnect?.(PROVIDERS[aiEngine].host);
    } catch {}
  }

  private async callProvider(id: ProviderId, job: TranslateJob, config: TranslationConfig, key = keyStore.get(id)) {
    if (!key) throw new EngineError('no_key');
    this.lastContact.set(id, Date.now());
    return PROVIDERS[id].translate(job, key, this.modelFor(id, config));
  }

  /** Translates one short line with a key, to show that the key works. Throws an EngineError when it does not. */
  public async testKey(id: ProviderId, key: string | undefined): Promise<{ ms: number; text: string; target: string }> {
    const config = stateStore.getLanguage();
    const source = config.sourceLang === 'auto' ? 'ja' : config.sourceLang;
    const target = config.targetLangs.find((t) => t !== source) ?? (source === 'en' ? 'th' : 'en');
    const text = { th: 'สวัสดีทุกคน วันนี้มาเล่นเกมกัน', ja: '皆さん、今日は一緒にゲームをしましょう', en: "Hi everyone, let's play a game today" }[source as 'th'];
    const started = performance.now();
    const out = await this.callProvider(id, { text, source, targets: [target], textFor: { [target]: text }, terms: [] }, config, key);
    return { ms: Math.round(performance.now() - started), text: out[target] ?? '', target };
  }

  /** What is known about a line without asking anyone: glossary, phrase list, cache. */
  private known(text: string, source: string, targets: string[], engine: string): { out: Record<string, string>; missing: string[]; job: Omit<TranslateJob, 'signal' | 'onPart'>; romaji?: string } {
    const glossary = stateStore.getGlossary();
    const terms = termsFor(text, targets, glossary);
    const textFor: Record<string, string> = {};
    const out: Record<string, string> = {};
    const phrase = offlineLexicon.lookup(text, source, targets);
    for (const target of targets) {
      if (target === source) {
        out[target] = text;
        continue;
      }
      const line = applyTerms(text, target, terms);
      textFor[target] = line.text;
      if (line.whole) out[target] = line.text;
      else if (phrase?.translations[target]) out[target] = applyToTranslation(phrase.translations[target], target, glossary);
      else {
        const cached = this.lookup(this.cacheKey(engine, source, target, line.text));
        if (cached) out[target] = applyToTranslation(cached, target, glossary);
      }
    }
    const missing = targets.filter((t) => !out[t]);
    return { out, missing, job: { text, source, targets: missing, textFor, terms }, romaji: phrase?.romaji };
  }

  private cacheKey(engine: string, source: string, target: string, text: string) {
    return `2:${engine}:${source}>${target}:${text}`;
  }

  private engineLabel(config: TranslationConfig): string {
    return isProviderId(config.aiEngine) ? `${config.aiEngine}/${this.modelFor(config.aiEngine, config) ?? ''}` : 'built-in';
  }

  /** Asks the chosen engine, and the built-in one when the chosen one fails. */
  private async ask(job: TranslateJob, config: TranslationConfig): Promise<{ out: Record<string, string>; engine: string }> {
    const engine = isProviderId(config.aiEngine) ? config.aiEngine : 'built-in';
    const started = performance.now();
    const elapsed = () => Math.max(1, Math.round(performance.now() - started));
    try {
      const out = engine === 'built-in' ? await this.local.translate(job) : await this.callProvider(engine, job, config);
      this.setStatus({ engine, ok: true, ms: elapsed() });
      return { out, engine: this.engineLabel(config) };
    } catch (err) {
      if (job.signal?.aborted) throw err;
      const code = err instanceof EngineError ? err.code : 'server';
      if (code === 'rate_limited') {
        this.pausedUntil = Date.now() + ((err as EngineError).retryAfterMs ?? RATE_LIMIT_PAUSE_MS);
      }
      if (engine !== 'built-in' && this.local.state === 'ready') {
        this.setStatus({ engine, ok: false, code, fallback: 'built-in' });
        return { out: await this.local.translate(job), engine: 'built-in' };
      }
      this.setStatus({ engine, ok: false, code });
      throw err;
    }
  }

  /** Translates one line into every target. Languages that could not be translated are left out, never made up. */
  public async translate(
    rawText: string,
    sourceLang: string,
    targetLangs: string[],
    config: TranslationConfig,
    opts: { signal?: AbortSignal; onPart?: (target: string, text: string) => void; keep?: boolean } = {},
  ): Promise<{ translations: Record<string, string>; romaji?: string; latencyMs: number; processedText: string }> {
    const started = performance.now();
    const text = rawText.trim();
    if (!text) return { translations: {}, latencyMs: 0, processedText: '' };
    const source = sourceLang === 'auto' ? detectLanguage(text) : sourceLang;
    const label = this.engineLabel(config);
    const { out, missing, job, romaji } = this.known(text, source, targetLangs, label);
    if (missing.length) {
      const glossary = stateStore.getGlossary();
      const finish = (target: string, t: string) => applyToTranslation(t, target, glossary);
      const answer = await this.ask({
        ...job,
        signal: opts.signal,
        onPart: opts.onPart && ((target, t) => opts.onPart!(target, finish(target, t))),
      }, config);
      for (const target of missing) {
        const t = answer.out[target];
        if (!t) continue;
        out[target] = finish(target, t);
        if (opts.keep !== false) this.remember(this.cacheKey(answer.engine, source, target, job.textFor[target]), t);
      }
    }
    // In the order the user picked the languages.
    const translations = Object.fromEntries(targetLangs.filter((t) => out[t]).map((t) => [t, out[t]]));
    return {
      translations,
      romaji: romaji ?? (source === 'ja' ? toRomaji(text) : undefined),
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
      processedText: text,
    };
  }

  // ---- live captions -----------------------------------------------------------------------

  private show(u: Utterance, latencyMs?: number): SubtitlePayload {
    const { targetLangs } = stateStore.getLanguage();
    const payload: SubtitlePayload = {
      id: u.id,
      seq: u.seq,
      translatedSeq: u.shownSeq,
      timestamp: u.startedAt,
      endedAt: u.isFinal ? Date.now() : undefined,
      sourceLang: u.sourceLang,
      targetLangs,
      rawText: u.text,
      translations: Object.fromEntries(targetLangs.filter((t) => u.translations[t]).map((t) => [t, u.translations[t]])),
      romaji: u.romaji,
      isFinal: u.isFinal,
      pending: u.isFinal && u.shownSeq < u.seq,
      latencyMs,
    };
    stateStore.pushSubtitle(payload);
    return payload;
  }

  /** Shows a heard or typed line at once and its translation when ready. Resolves with the last thing shown. */
  public async handleTranscriptChunk(text: string, isFinal = true, options: ChunkOptions = {}): Promise<SubtitlePayload> {
    const config = stateStore.getLanguage();
    const id = options.id || `line_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = Date.now();
    let u = this.utterances.get(id);
    if (!u) {
      u = {
        id, seq: 0, text: '', sourceLang: '', startedAt: now, isFinal: false, translations: {}, shownSeq: -1, lastSentAt: 0, lastSentText: '',
      };
      this.utterances.set(id, u);
      if (this.utterances.size > MAX_LIVE_UTTERANCES) this.utterances.delete(this.utterances.keys().next().value!);
      this.warmUp();
    }
    const seq = options.seq ?? u.seq + 1;
    if (seq <= u.seq) return this.show(u);
    const trimmed = text.trim();
    u.seq = seq;
    u.text = trimmed;
    u.isFinal = isFinal;
    u.clientTime = options.clientTime;
    u.sourceLang = config.sourceLang === 'auto' ? detectLanguage(trimmed) : config.sourceLang;
    clearTimeout(u.timer);

    if (options.translations) {
      u.translations = { ...options.translations };
      u.shownSeq = seq;
      return this.show(u, 1);
    }

    const { out, missing, romaji } = this.known(trimmed, u.sourceLang, config.targetLangs, this.engineLabel(config));
    u.romaji = romaji ?? (u.sourceLang === 'ja' ? toRomaji(trimmed) : undefined);
    if (missing.length === 0) {
      u.busy?.abort();
      u.translations = out;
      u.shownSeq = seq;
      return this.show(u, 1);
    }

    // The spoken line first; the translation of the unfinished line so far stays under it.
    const shown = this.show(u);
    if (isFinal) {
      u.busy?.abort();
      return this.translateUtterance(u, config);
    }
    if (config.streamLiveTranslation) this.scheduleLive(u, config);
    return shown;
  }

  /** Decides when to translate a line that is still being spoken. */
  private scheduleLive(u: Utterance, config: TranslationConfig) {
    if (u.busy) return; // the newest text goes out when this one is back
    if (isProviderId(config.aiEngine)) {
      if (Date.now() < this.pausedUntil) return;
      if (Math.abs(u.text.length - u.lastSentText.length) < KEY_ENGINE_MIN_GROWTH && u.lastSentText) return;
      const wait = u.lastSentAt + KEY_ENGINE_GAP_MS - Date.now();
      if (wait > 0) {
        u.timer = setTimeout(() => this.scheduleLive(u, config), wait);
        return;
      }
    }
    void this.translateUtterance(u, config);
  }

  private async translateUtterance(u: Utterance, config: TranslationConfig): Promise<SubtitlePayload> {
    const seq = u.seq;
    const text = u.text;
    const started = u.clientTime ?? Date.now();
    const busy = new AbortController();
    u.busy = busy;
    u.lastSentAt = Date.now();
    u.lastSentText = text;
    const isNewest = () => u.shownSeq <= seq && !busy.signal.aborted;
    const latency = () => Math.max(1, Date.now() - started);
    let last: SubtitlePayload | undefined;
    try {
      const { translations } = await this.translate(text, u.sourceLang, config.targetLangs, config, {
        signal: busy.signal,
        keep: u.isFinal,
        onPart: (target, t) => {
          if (!isNewest() || config.targetLangs.length < 2) return;
          u.translations = { ...u.translations, [target]: t };
          last = this.show(u, latency());
        },
      });
      if (isNewest()) {
        u.translations = translations;
        u.shownSeq = seq;
        last = this.show(u, latency());
      }
    } catch {
      // The spoken line is already on screen; engine_status tells the studio what went wrong.
      if (u.isFinal && seq === u.seq && !busy.signal.aborted) {
        u.shownSeq = seq;
        last = this.show(u);
      }
    } finally {
      if (u.busy === busy) u.busy = undefined;
    }
    if (!u.isFinal && u.seq > seq && !u.busy) this.scheduleLive(u, stateStore.getLanguage());
    return last ?? this.show(u);
  }
}

export function detectLanguage(text: string): 'ja' | 'th' | 'en' {
  if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(text)) return 'ja';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  return 'en';
}

export const aiTranslator = new Translator();
