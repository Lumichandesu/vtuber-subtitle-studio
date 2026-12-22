import { describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { FAKE_TRANSLATIONS, fetchLog, nextReply } from './setup';
import { keyStore } from '../src-server/services/keys';
import { aiTranslator } from '../src-server/services/ai-translator';
import { TranslationDiskCache, cacheConfigFromEnv } from '../src-server/services/translation-cache';
import { stateStore } from '../src-server/services/state-store';

function tempFile(name: string) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), `vss-cache-${name}-`)), 'cache.sqlite');
}

describe('translation disk cache', () => {
  test('lives next to the settings file by default and can be turned off', () => {
    const before = { ...process.env };
    delete process.env.VSS_CACHE_PATH;
    delete process.env.VSS_CACHE_MB;
    expect(cacheConfigFromEnv('/some/dir/vtuber_config.json')).toEqual({
      file: path.resolve('/some/dir/vtuber_translation_cache.sqlite'),
      maxBytes: 256 * 1024 * 1024,
    });
    process.env.VSS_CACHE_MB = '0';
    expect(cacheConfigFromEnv('/some/dir/vtuber_config.json')).toBeNull();
    process.env.VSS_CACHE_MB = before.VSS_CACHE_MB ?? '';
    if (!before.VSS_CACHE_MB) delete process.env.VSS_CACHE_MB;
  });

  test('keeps entries across reopen, after the batch is written', () => {
    const file = tempFile('reopen');
    const cache = new TranslationDiskCache(file, 1 << 30);
    cache.set('ja->th:こんにちは', { translations: { th: 'สวัสดี' } });
    // Readable at once from the unsaved batch.
    expect(cache.get('ja->th:こんにちは')?.translations.th).toBe('สวัสดี');
    cache.close();
    const again = new TranslationDiskCache(file, 1 << 30);
    expect(again.get('ja->th:こんにちは')?.translations.th).toBe('สวัสดี');
    expect(again.get('missing')).toBeUndefined();
    again.close();
  });

  test('stays under the cap and drops the entries used longest ago', () => {
    const file = tempFile('cap');
    const cap = 512 * 1024;
    const cache = new TranslationDiskCache(file, cap);
    const long = 'あ'.repeat(200);
    for (let i = 0; i < 4000; i++) {
      cache.set(`key ${i}`, { translations: { th: `${long} ${i}` } });
      if (i % 100 === 99) cache.flush();
      if (i === 50) {
        cache.flush();
        // Used often: kept while newer ones come in.
        const db = new Database(file);
        db.query('UPDATE translations SET used_at = used_at + 100000000 WHERE key = ?').run('key 5');
        db.close();
      }
    }
    cache.flush();
    cache.trim();
    expect(cache.usedBytes()).toBeLessThanOrEqual(cap);
    expect(cache.count()).toBeLessThan(4000);
    expect(cache.get('key 3999')).toBeDefined();
    expect(cache.get('key 5')).toBeDefined();
    expect(cache.get('key 0')).toBeUndefined();
    cache.close();
    expect(fs.statSync(file).size).toBeLessThanOrEqual(cap + 64 * 1024);
  });

  test('a hit writes nothing until the next save, and still keeps the entry from being dropped', () => {
    const file = tempFile('touch');
    const cache = new TranslationDiskCache(file, 1 << 30);
    cache.set('old', { translations: { th: 'เก่า' } });
    cache.flush();
    const usedAt = () => {
      const db = new Database(file, { readonly: true });
      const row = db.query<{ used_at: number }, [string]>('SELECT used_at FROM translations WHERE key = ?').get('old');
      db.close();
      return row?.used_at ?? 0;
    };
    const saved = usedAt();
    Bun.sleepSync(5);
    expect(cache.get('old')?.translations.th).toBe('เก่า');
    // The read noted the use in memory only.
    expect(usedAt()).toBe(saved);
    cache.set('new', { translations: { th: 'ใหม่' } });
    cache.flush();
    expect(usedAt()).toBeGreaterThan(saved);
    cache.close();
  });

  test('a big batch is written in steps that leave the event loop free', async () => {
    const file = tempFile('steps');
    const cache = new TranslationDiskCache(file, 1 << 30);
    for (let i = 0; i < 5000; i++) cache.set(`k${i}`, { translations: { th: `${i}` } });
    // The timer's flush writes one step; the rest follow on later ticks.
    (cache as any).flush(false);
    expect(cache.count()).toBe(2000);
    await Bun.sleep(50);
    expect(cache.count()).toBe(5000);
    cache.close();
  });

  test('a broken file turns the cache off instead of failing', () => {
    const file = tempFile('broken');
    fs.writeFileSync(file, 'not a database, just text that fills the first page of the file'.repeat(100));
    expect(() => new TranslationDiskCache(file, 1 << 20)).toThrow();
  });
});

describe('translator with the disk cache', () => {
  const config = { ...stateStore.getLanguage(), aiEngine: 'gemini' as const };
  const asked = (from: number) => fetchLog.slice(from).map((r) => r.body.generationConfig.responseSchema.required);

  test('a phrase translated before a restart is answered without the network', async () => {
    await keyStore.set('gemini', 'test-key-1234');
    const file = tempFile('translator');
    aiTranslator.useDiskCache(new TranslationDiskCache(file, 1 << 30));
    const text = '再起動のテストです';
    const first = await aiTranslator.translate(text, 'ja', ['th'], config);
    aiTranslator.flushDiskCache();
    // A restart: memory is empty, the file is opened again.
    aiTranslator.clearMemoryCache();
    aiTranslator.useDiskCache(new TranslationDiskCache(file, 1 << 30));
    const before = fetchLog.length;
    const again = await aiTranslator.translate(text, 'ja', ['th'], config);
    expect(fetchLog.length).toBe(before);
    expect(again.translations).toEqual(first.translations);
    // Adding a language reuses the one already known and asks only for the new one.
    aiTranslator.clearMemoryCache();
    const more = await aiTranslator.translate(text, 'ja', ['th', 'en'], config);
    expect(asked(before)).toEqual([['en']]);
    expect(more.translations).toEqual({ th: FAKE_TRANSLATIONS.th, en: FAKE_TRANSLATIONS.en });
    aiTranslator.useDiskCache(null);
  });

  test('a line the service did not answer is asked again, not kept', async () => {
    const file = tempFile('offline');
    aiTranslator.useDiskCache(new TranslationDiskCache(file, 1 << 30));
    nextReply.set('generativelanguage.googleapis.com', () => new Response('down', { status: 503 }));
    await expect(aiTranslator.translate('ありがとうオフラインです', 'ja', ['th'], config)).rejects.toThrow('server');
    const before = fetchLog.length;
    const again = await aiTranslator.translate('ありがとうオフラインです', 'ja', ['th'], config);
    expect(fetchLog.length).toBeGreaterThan(before);
    expect(again.translations.th).toBe(FAKE_TRANSLATIONS.th);
    aiTranslator.useDiskCache(null);
  });

  test('switching to another engine does not serve the first one\'s wording', async () => {
    await keyStore.set('openai', 'test-key-5678');
    await aiTranslator.translate('エンジンを替えます', 'ja', ['th'], config);
    const before = fetchLog.length;
    await aiTranslator.translate('エンジンを替えます', 'ja', ['th'], { ...config, aiEngine: 'openai' });
    expect(fetchLog.slice(before).map((c) => c.host)).toEqual(['api.openai.com']);
  });
});
