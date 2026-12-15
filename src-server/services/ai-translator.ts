import type { TranslationConfig, SubtitlePayload, GlossaryItem } from '../types/schema';
import { stateStore, CONFIG_FILE_PATH } from './state-store';
import { openTranslationCache, type TranslationDiskCache } from './translation-cache';
import { offlineLexicon } from './offline-lexicon';
import { toRomaji } from './romaji';

/**
 * Multi-Threaded Real-Time AI Translator Engine
 * Supports Long Sentences & Paragraphs without Truncation
 */

interface CacheEntry {
  translations: Record<string, string>;
  romaji?: string;
  timestamp: number;
}

class MultiThreadedTranslatorService {
  /** Least recently used first: a hit moves its entry to the end. */
  private cache = new Map<string, CacheEntry>();
  /** The disk cache holds the rest, so memory keeps only the phrases in use. */
  private readonly maxCacheSize = 20000;
  private disk: TranslationDiskCache | null = openTranslationCache(CONFIG_FILE_PATH);
  /** Counts answers made up offline, so a call that used one does not keep it as a translation. */
  private fallbacks = 0;
  private warmConnectionInitialized = false;

  constructor() {
    if (this.disk) process.on('exit', () => this.disk?.close());
  }

  /** Memory first, then disk. A disk hit is kept in memory too. */
  private lookup(key: string): CacheEntry | undefined {
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const stored = this.disk?.get(key);
    if (!stored) return undefined;
    const entry: CacheEntry = { translations: stored.translations, romaji: stored.romaji, timestamp: Date.now() };
    this.keepInMemory(key, entry);
    return entry;
  }

  private keepInMemory(key: string, entry: CacheEntry) {
    this.cache.delete(key);
    while (this.cache.size >= this.maxCacheSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
    this.cache.set(key, entry);
  }

  private remember(key: string, translations: Record<string, string>, romaji?: string) {
    this.keepInMemory(key, { translations: { ...translations }, romaji, timestamp: Date.now() });
    this.disk?.set(key, { translations: { ...translations }, romaji });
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

  /**
   * Opens connections to the translation services the settings use, so the first caption does
   * not pay for the handshake. Called once the server is listening, so it never delays the start.
   * Sends no API key: a bare request to the host is enough to open the connection.
   */
  public warmUp() {
    if (this.warmConnectionInitialized) return;
    this.warmConnectionInitialized = true;
    const config = stateStore.getLanguage();
    const hosts = ['https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=hi'];
    if (config.aiEngine === 'gemini' && config.geminiApiKey) hosts.push('https://generativelanguage.googleapis.com/');
    if (config.aiEngine === 'openai' && config.openaiApiKey) hosts.push('https://api.openai.com/');
    void Promise.allSettled(hosts.map((url) => fetch(url, { keepalive: true }).then((r) => r.body?.cancel())));
  }

  /**
   * Translates full text (including long continuous sentences) into all target languages simultaneously.
   */
  public async translateSimultaneous(
    rawText: string,
    sourceLang: string,
    targetLangs: string[],
    config: TranslationConfig
  ): Promise<{ translations: Record<string, string>; romaji?: string; latencyMs: number; processedText: string }> {
    const startTime = performance.now();
    const trimmed = rawText.trim();
    if (!trimmed) {
      return { translations: {}, latencyMs: 0, processedText: '' };
    }

    const detectedSource = sourceLang === 'auto' ? this.detectLanguage(trimmed) : sourceLang;
    // Sort a copy: sorting targetLangs itself reordered the user's saved target languages.
    const cacheKey = `${detectedSource}:${[...targetLangs].sort().join(',')}:${trimmed}:${config.aiEngine}`;
    const glossary = stateStore.getGlossary();

    // Layer 0: Check Preloaded Offline Lexicon (0ms instant match in RAM)
    const lexiconMatch = offlineLexicon.lookup(trimmed, detectedSource, targetLangs);
    if (lexiconMatch) {
      const latencyMs = Math.round(performance.now() - startTime);
      return {
        translations: this.applyGlossary(lexiconMatch.translations, glossary),
        romaji: lexiconMatch.romaji,
        latencyMs,
        processedText: trimmed,
      };
    }

    // Layer 1: memory, then the disk cache kept across restarts
    const cached = this.lookup(cacheKey);
    if (cached) {
      const latencyMs = Math.round(performance.now() - startTime);
      return { translations: this.applyGlossary(cached.translations, glossary), romaji: cached.romaji, latencyMs, processedText: trimmed };
    }

    // Layer 2: Romaji generation
    let romaji: string | undefined;
    if (detectedSource === 'ja') {
      romaji = this.toRomaji(trimmed);
    }

    // Layer 3: Multi-Threaded Parallel Execution across all target languages
    const translations: Record<string, string> = {};
    const fallbacksBefore = this.fallbacks;

    const usesAi = (config.aiEngine === 'gemini' && !!config.geminiApiKey) || (config.aiEngine === 'openai' && !!config.openaiApiKey);
    if (config.aiEngine === 'gemini' && config.geminiApiKey) {
      const geminiRes = await this.translateWithGemini(trimmed, detectedSource, targetLangs, config);
      Object.assign(translations, geminiRes);
    } else if (config.aiEngine === 'openai' && config.openaiApiKey) {
      const openAiRes = await this.translateWithOpenAI(trimmed, detectedSource, targetLangs, config);
      Object.assign(translations, openAiRes);
    } else {
      // Parallel Multi-Threaded Turbo Racing Engine (< 40ms)
      const tasks = targetLangs.map(async (target) => {
        if (target === detectedSource) {
          translations[target] = trimmed;
          return;
        }

        const singleKey = `${detectedSource}->${target}:${trimmed}`;
        const singleCached = this.lookup(singleKey);
        if (singleCached && singleCached.translations[target] && this.isValidScriptForLanguage(singleCached.translations[target], target, detectedSource)) {
          translations[target] = singleCached.translations[target];
          return;
        }

        const result = await this.turboRaceTranslation(trimmed, detectedSource, target);
        translations[target] = result;
      });

      await Promise.all(tasks);
    }

    // Strict script validation & auto force translation (all targets in parallel,
    // previously awaited one target after another)
    await Promise.all(targetLangs.map(async (target) => {
      if (target === detectedSource) {
        translations[target] = trimmed;
      } else if (!translations[target] || !this.isValidScriptForLanguage(translations[target], target, detectedSource)) {
        translations[target] = await this.forceTargetTranslation(trimmed, detectedSource, target);
      }
    }));

    if (!romaji && translations['ja']) {
      romaji = this.toRomaji(translations['ja']);
    }

    // The cache keeps translations before the glossary, so a glossary edit applies to phrases
    // that were already translated too. A result that used an offline stand-in (the service
    // could not be reached) is not kept, so the real translation is fetched next time.
    if (this.fallbacks === fallbacksBefore) {
      this.remember(cacheKey, translations, romaji);
      if (!usesAi) {
        // Each language on its own too, so changing the target languages reuses them.
        for (const target of targetLangs) {
          if (target !== detectedSource) this.remember(`${detectedSource}->${target}:${trimmed}`, { [target]: translations[target] });
        }
      }
    }

    // Layer 4: Glossary Replacement
    const finalizedTranslations = this.applyGlossary(translations, glossary);
    const latencyMs = Math.max(1, Math.round(performance.now() - startTime));

    return { translations: finalizedTranslations, romaji, latencyMs, processedText: trimmed };
  }

  private isValidScriptForLanguage(text: string, targetLang: string, sourceLang: string): boolean {
    if (!text || text.trim() === '') return false;
    const trimmed = text.trim();

    if (targetLang === 'ja') {
      const hasJapanese = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(trimmed);
      const hasThai = /[\u0e00-\u0e7f]/.test(trimmed);
      if (sourceLang === 'th' && (hasThai || !hasJapanese)) return false;
      return hasJapanese || /[A-Za-z0-9]/.test(trimmed);
    }

    if (targetLang === 'th') {
      const hasThai = /[\u0e00-\u0e7f]/.test(trimmed);
      const hasJapanese = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(trimmed);
      if (sourceLang === 'ja' && (hasJapanese || !hasThai)) return false;
      return hasThai;
    }

    if (targetLang === 'en') {
      const hasThai = /[\u0e00-\u0e7f]/.test(trimmed);
      const hasJapanese = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(trimmed);
      return !hasThai && !hasJapanese;
    }

    return true;
  }

  private async turboRaceTranslation(text: string, source: string, target: string): Promise<string> {
    const controller = new AbortController();
    const { signal } = controller;
    const s = source === 'auto' ? this.detectLanguage(text) : source;

    const worker1 = async (): Promise<string> => {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(s)}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
      const res = await fetch(url, { signal, keepalive: true });
      if (!res.ok) throw new Error('Cluster 1 error');
      const json = await res.json();
      if (Array.isArray(json) && Array.isArray(json[0])) {
        const result = json[0].map((item: any) => (item && item[0] ? item[0] : '')).join('').trim();
        if (result && this.isValidScriptForLanguage(result, target, s)) return result;
      }
      throw new Error('Invalid translation');
    };

    const worker2 = async (): Promise<string> => {
      const url = `https://translate.googleapis.com/translate_a/single?client=dict-chrome-ex&sl=${encodeURIComponent(s)}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
      const res = await fetch(url, { signal, keepalive: true });
      if (!res.ok) throw new Error('Cluster 2 error');
      const json = await res.json();
      if (Array.isArray(json) && Array.isArray(json[0])) {
        const result = json[0].map((item: any) => (item && item[0] ? item[0] : '')).join('').trim();
        if (result && this.isValidScriptForLanguage(result, target, s)) return result;
      }
      throw new Error('Invalid translation');
    };

    try {
      const fastestResult = await Promise.any([worker1(), worker2()]);
      controller.abort();
      return fastestResult;
    } catch (err) {
      return this.forceTargetTranslation(text, s, target);
    }
  }

  private async forceTargetTranslation(text: string, source: string, target: string): Promise<string> {
    const s = source === 'auto' ? this.detectLanguage(text) : source;

    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(s)}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
      const res = await fetch(url, { keepalive: true });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json) && Array.isArray(json[0])) {
          const out = json[0].map((item: any) => (item && item[0] ? item[0] : '')).join('').trim();
          if (out) return out;
        }
      }
    } catch (e) {}

    return this.basicFallback(text, s, target);
  }

  private async translateWithGemini(
    text: string,
    source: string,
    targets: string[],
    config: TranslationConfig
  ): Promise<Record<string, string>> {
    try {
      const model = config.modelName || 'gemini-2.5-flash';
      const targetKeys = targets.filter(t => t !== source);
      const schemaExample = targetKeys.map(k => `"${k}":"..."`).join(',');
      const prompt = `Translate ${source} speech into ${targetKeys.join(', ')} for live VTuber subtitles. Spoken: "${text}". Output JSON ONLY: {${schemaExample}}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1500);

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          // The key goes in a header, not the URL, so it never lands in proxy or error logs.
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiApiKey ?? '' },
          signal: controller.signal,
          keepalive: true,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.1,
            },
          }),
        }
      );
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (rawJson) {
          const parsed = JSON.parse(rawJson);
          const results: Record<string, string> = { ...parsed };
          for (const target of targets) {
            if (target === source) {
              results[target] = text;
            } else if (!results[target] || !this.isValidScriptForLanguage(results[target], target, source)) {
              results[target] = await this.turboRaceTranslation(text, source, target);
            }
          }
          return results;
        }
      }
    } catch (err) {
      console.warn('[Gemini] Accelerated fallback to Turbo Race:', err);
    }
    
    const fallbackResults: Record<string, string> = {};
    await Promise.all(
      targets.map(async (t) => {
        fallbackResults[t] = t === source ? text : await this.turboRaceTranslation(text, source, t);
      })
    );
    return fallbackResults;
  }

  private async translateWithOpenAI(
    text: string,
    source: string,
    targets: string[],
    config: TranslationConfig
  ): Promise<Record<string, string>> {
    try {
      const targetKeys = targets.filter(t => t !== source);
      const schemaExample = targetKeys.map(k => `"${k}":"..."`).join(',');
      const prompt = `Translate ${source} to ${targetKeys.join(', ')}. Input: "${text}". JSON ONLY: {${schemaExample}}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1500);

      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.openaiApiKey}`,
        },
        signal: controller.signal,
        keepalive: true,
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
          temperature: 0.1,
        }),
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content);
          const results: Record<string, string> = { ...parsed };
          for (const target of targets) {
            if (target === source) {
              results[target] = text;
            } else if (!results[target] || !this.isValidScriptForLanguage(results[target], target, source)) {
              results[target] = await this.turboRaceTranslation(text, source, target);
            }
          }
          return results;
        }
      }
    } catch (err) {
      console.warn('[OpenAI] Accelerated fallback to Turbo Race:', err);
    }

    const fallbackResults: Record<string, string> = {};
    await Promise.all(
      targets.map(async (t) => {
        fallbackResults[t] = t === source ? text : await this.turboRaceTranslation(text, source, t);
      })
    );
    return fallbackResults;
  }

  private applyGlossary(translations: Record<string, string>, glossary: GlossaryItem[]): Record<string, string> {
    const updated: Record<string, string> = { ...translations };
    for (const [lang, text] of Object.entries(updated)) {
      let mod = text;
      for (const item of glossary) {
        if (item.targetLang === lang && item.sourcePattern && item.replacement) {
          mod = mod.replaceAll(item.sourcePattern, item.replacement);
        }
      }
      updated[lang] = mod;
    }
    return updated;
  }

  private toRomaji(text: string): string {
    return toRomaji(text);
  }

  private detectLanguage(text: string): string {
    if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(text)) return 'ja';
    if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
    return 'en';
  }

  private basicFallback(text: string, source: string, target: string): string {
    this.fallbacks++;
    if (source === 'ja') {
      if (text.includes('聞こえて')) {
        return target === 'th' ? 'ทุกคน ได้ยินฉันไหม?' : 'Can you all hear me?';
      }
      if (text.includes('こんにちは')) {
        return target === 'th' ? 'สวัสดีทุกคนค่า!' : 'Hello everyone!';
      }
      if (text.includes('ありがとう')) {
        return target === 'th' ? 'ขอบคุณมากๆ เลยนะคะ!' : 'Thank you so much!';
      }
    } else if (source === 'th') {
      if (text.includes('สวัสดี')) {
        return target === 'ja' ? '皆さん、こんにちは！' : 'Hello everyone!';
      }
      if (text.includes('ขอบคุณ')) {
        return target === 'ja' ? 'ありがとうございます！' : 'Thank you so much!';
      }
    }
    return text;
  }

  public async handleTranscriptChunk(
    text: string,
    isFinal: boolean = true,
    id?: string,
    clientTime?: number
  ): Promise<SubtitlePayload> {
    const langConfig = stateStore.getLanguage();
    const subId = id || `sub_${Date.now()}`;

    const { translations, romaji, latencyMs, processedText } = await this.translateSimultaneous(
      text,
      langConfig.sourceLang,
      langConfig.targetLangs,
      langConfig
    );

    const calculatedLatency = clientTime
      ? Math.max(1, Math.round(Date.now() - clientTime))
      : latencyMs;

    const payload: SubtitlePayload = {
      id: subId,
      timestamp: Date.now(),
      sourceLang: langConfig.sourceLang,
      targetLangs: langConfig.targetLangs,
      rawText: processedText || text,
      translations,
      romaji,
      isFinal,
      latencyMs: calculatedLatency,
    };

    stateStore.pushSubtitle(payload);
    return payload;
  }
}

export const aiTranslator = new MultiThreadedTranslatorService();
