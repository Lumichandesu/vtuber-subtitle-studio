import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Translator } from '../src-server/services/ai-translator';
import { stateStore } from '../src-server/services/state-store';
import { keyStore } from '../src-server/services/keys';
import type { StudioClient } from '../src-server/services/local-bridge';
import type { SubtitlePayload } from '../src-server/types/schema';
import { FAKE_TRANSLATIONS, fetchLog, nextReply } from './setup';

/** A studio window whose built-in translator answers when the test says so. */
class FakeStudio implements StudioClient {
  asked: { requestId: number; source: string; items: { target: string; text: string }[] }[] = [];
  constructor(private t: Translator, private auto = false) {}
  send(m: any) {
    this.asked.push(m);
    if (this.auto) queueMicrotask(() => this.answer(this.asked.length - 1));
  }
  answer(i: number, of = (target: string, text: string) => `${target}:${text}`) {
    for (const { target, text } of this.asked[i].items) this.t.local.answer(this.asked[i].requestId, target, of(target, text));
  }
}

let translator: Translator;
let shown: SubtitlePayload[];
const note = (p: SubtitlePayload) => shown.push(structuredClone(p));

beforeEach(() => {
  translator = new Translator();
  translator.useDiskCache(null);
  shown = [];
  fetchLog.length = 0;
  nextReply.clear();
  stateStore.updateLanguage({ sourceLang: 'ja', targetLangs: ['th', 'en'], aiEngine: 'built-in', streamLiveTranslation: true });
  stateStore.updateGlossary([]);
  stateStore.clearSubtitles();
  stateStore.on('subtitle_live', note);
  stateStore.on('subtitle_final', note);
});
afterEach(() => {
  stateStore.off('subtitle_live', note);
  stateStore.off('subtitle_final', note);
});

describe('live captions with the translator on this PC', () => {
  it('shows the spoken line before any translation, then adds it to the same line', async () => {
    const studio = new FakeStudio(translator);
    translator.local.report(studio, 'ready');
    const done = translator.handleTranscriptChunk('今日は新しいゲームです', true, { id: 'l1', seq: 1 });
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ id: 'l1', rawText: '今日は新しいゲームです', translations: {}, pending: true, isFinal: true });
    studio.answer(0);
    await done;
    expect(shown.at(-1)).toMatchObject({ id: 'l1', translations: { th: 'th:今日は新しいゲームです', en: 'en:今日は新しいゲームです' }, pending: false });
    expect(new Set(shown.map((s) => s.id))).toEqual(new Set(['l1']));
    expect(stateStore.getSubtitles()).toHaveLength(1);
  });

  it('asks for one version of an unfinished line at a time and never lets an old answer win', async () => {
    const studio = new FakeStudio(translator);
    translator.local.report(studio, 'ready');
    void translator.handleTranscriptChunk('今日は', false, { id: 'l2', seq: 1 });
    void translator.handleTranscriptChunk('今日は新しい', false, { id: 'l2', seq: 2 });
    const done = translator.handleTranscriptChunk('今日は新しい服です', true, { id: 'l2', seq: 3 });
    // The first version, then the finished one. The one in between was never sent.
    expect(studio.asked.map((a) => a.items[0].text)).toEqual(['今日は', '今日は新しい服です']);
    studio.answer(1);
    await done;
    studio.answer(0);
    await Bun.sleep(5);
    expect(shown.at(-1)).toMatchObject({ rawText: '今日は新しい服です', translations: { th: 'th:今日は新しい服です' } });
    expect(shown.filter((s) => s.translations.th === 'th:今日は' && s.rawText === '今日は新しい服です')).toHaveLength(0);
  });

  it('ignores a version older than the one on screen', async () => {
    translator.local.report(new FakeStudio(translator, true), 'ready');
    await translator.handleTranscriptChunk('今日は晴れです', true, { id: 'l3', seq: 5 });
    await translator.handleTranscriptChunk('今日', false, { id: 'l3', seq: 2 });
    expect(shown.at(-1)).toMatchObject({ rawText: '今日は晴れです', isFinal: true });
  });

  it('keeps the spoken line and makes nothing up when there is no translator', async () => {
    const last = await translator.handleTranscriptChunk('翻訳できない行です', true, { id: 'l4' });
    expect(last).toMatchObject({ rawText: '翻訳できない行です', translations: {}, pending: false });
    expect(translator.getStatus()).toMatchObject({ engine: 'built-in', ok: false, code: 'no_local_translator' });
  });

  it('a phrase button brings its own translations and asks nobody', async () => {
    const studio = new FakeStudio(translator);
    translator.local.report(studio, 'ready');
    const last = await translator.handleTranscriptChunk('ขอบคุณสำหรับของขวัญ', true, { translations: { th: 'ขอบคุณสำหรับของขวัญ', en: 'Thanks for the gift!' } });
    expect(studio.asked).toHaveLength(0);
    expect(last.translations).toEqual({ th: 'ขอบคุณสำหรับของขวัญ', en: 'Thanks for the gift!' });
  });

  it('puts the streamer\'s own words in, from what was said', async () => {
    stateStore.updateGlossary([{ id: 'g', sourcePattern: '草', targetLang: 'th', replacement: '55555+', category: 'slang' }]);
    const studio = new FakeStudio(translator, true);
    translator.local.report(studio, 'ready');
    const last = await translator.handleTranscriptChunk('それは草すぎる', true);
    expect(studio.asked[0].items.find((i) => i.target === 'th')!.text).toBe('それは55555+すぎる');
    expect(last.translations.th).toContain('55555+');
    expect((await translator.handleTranscriptChunk('草！', true)).translations.th).toBe('55555+');
  });

  it('a closed studio window does not leave a line hanging', async () => {
    const studio = new FakeStudio(translator);
    translator.local.report(studio, 'ready');
    const done = translator.handleTranscriptChunk('閉じるテストです', true);
    translator.local.leave(studio);
    expect((await done).pending).toBe(false);
  });
});

describe('live captions with a key', () => {
  beforeEach(async () => {
    await keyStore.set('gemini', 'test-key-1234');
    stateStore.updateLanguage({ aiEngine: 'gemini' });
  });

  it('sends far fewer requests than the recogniser sends words', async () => {
    const words = '今日はみんなと一緒に新しいゲームを最後まで遊びます';
    for (let i = 1; i <= words.length; i++) {
      void translator.handleTranscriptChunk(words.slice(0, i), false, { id: 'k1', seq: i });
      await Bun.sleep(2);
    }
    const last = await translator.handleTranscriptChunk(words, true, { id: 'k1', seq: 100 });
    expect(last.translations).toEqual({ th: FAKE_TRANSLATIONS.th, en: FAKE_TRANSLATIONS.en });
    expect(fetchLog.length).toBeLessThanOrEqual(3);
  });

  it('falls back to the translator on this PC and says why', async () => {
    translator.local.report(new FakeStudio(translator, true), 'ready');
    nextReply.set('generativelanguage.googleapis.com', () => Response.json({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 }));
    const last = await translator.handleTranscriptChunk('鍵が古いときの行', true);
    expect(last.translations.th).toBe('th:鍵が古いときの行');
    expect(translator.getStatus()).toMatchObject({ engine: 'gemini', ok: false, code: 'bad_key', fallback: 'built-in' });
  });
});
