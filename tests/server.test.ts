import { describe, it, expect, beforeEach } from 'bun:test';
import fs from 'fs';
import { getAvailablePort } from '../src-server/config/env';
import { aiTranslator } from '../src-server/services/ai-translator';
import { stateStore } from '../src-server/services/state-store';
import { buildSrt, buildVtt } from '../src-server/services/subtitle-export';
import { toRomaji } from '../src-server/services/romaji';
import type { SubtitlePayload } from '../src-server/types/schema';
import { FAKE_TRANSLATIONS, fetchLog } from './setup';

const sub = (id: string, timestamp: number, rawText: string, isFinal = true, translations: Record<string, string> = {}): SubtitlePayload => ({
  id, timestamp, rawText, isFinal, translations, sourceLang: 'ja', targetLangs: Object.keys(translations),
});

describe('VTuber Subtitle & Real-Time AI Translator Engine Tests', () => {
  beforeEach(() => {
    fetchLog.length = 0;
    stateStore.updateLanguage({ sourceLang: 'ja', targetLangs: ['th', 'en'], aiEngine: 'built-in', geminiApiKey: '' });
    stateStore.updateGlossary([]);
    stateStore.clearSubtitles();
  });

  it('should detect available ports and handle default 18890', async () => {
    const freePort = await getAvailablePort(18890);
    expect(freePort).toBeGreaterThanOrEqual(18890);
  });

  it('should translate Japanese speech into Thai and English', async () => {
    const result = await aiTranslator.translateSimultaneous('今日はいい天気ですね', 'ja', ['th', 'en'], stateStore.getLanguage());
    expect(result.translations).toEqual({ th: FAKE_TRANSLATIONS.th, en: FAKE_TRANSLATIONS.en });
    expect(result.romaji).toBeDefined();
  });

  it('keeps the order of the saved target languages', async () => {
    stateStore.updateLanguage({ targetLangs: ['th', 'en'] });
    const config = stateStore.getLanguage();
    await aiTranslator.translateSimultaneous('ゲームしよう', 'ja', config.targetLangs, config);
    expect(stateStore.getLanguage().targetLangs).toEqual(['th', 'en']);
  });

  it('applies a glossary edit to a phrase that was already translated', async () => {
    const text = 'もう一回やろう';
    await aiTranslator.translateSimultaneous(text, 'ja', ['th', 'en'], stateStore.getLanguage());
    stateStore.updateGlossary([{ id: 'g1', sourcePattern: 'English translation', targetLang: 'en', replacement: 'Let us go again', category: 'custom' }]);
    const again = await aiTranslator.translateSimultaneous(text, 'ja', ['th', 'en'], stateStore.getLanguage());
    expect(again.translations.en).toBe('Let us go again, with a comma');
  });

  it('sends the Gemini key in a header, not in the address', async () => {
    const config = { ...stateStore.getLanguage(), aiEngine: 'gemini' as const, geminiApiKey: 'key-123' };
    await aiTranslator.translateSimultaneous('ジェミニのテスト', 'ja', ['th', 'en'], config);
    const call = fetchLog.find((c) => c.url.includes('generativelanguage'));
    expect(call).toBeDefined();
    expect(call!.url).not.toContain('key-123');
    expect((call!.init?.headers as Record<string, string>)['x-goog-api-key']).toBe('key-123');
  });

  it('should handle StateStore style updates and state retrieval', () => {
    const original = stateStore.getStyle();
    const updated = stateStore.updateStyle({ fontSize: 42, textColor: '#00ffff' });
    expect(updated.fontSize).toBe(42);
    expect(updated.textColor).toBe('#00ffff');
    stateStore.updateStyle({ fontSize: original.fontSize, textColor: original.textColor });
  });

  it('fills every setting the schema requires', () => {
    expect(stateStore.getLanguage().sttMode).toBe('quality');
    expect(stateStore.getAudio().audioQuality).toBe('hires-48k');
    expect(stateStore.getAudio().studioMicMode).toBe(true);
  });

  it('saves settings to VSS_CONFIG_PATH, not the working folder', async () => {
    stateStore.updateStyle({ fontSize: 40 });
    await Bun.sleep(300);
    expect(fs.existsSync(process.env.VSS_CONFIG_PATH!)).toBe(true);
    expect(fs.existsSync('vtuber_config.json')).toBe(false);
  });

  it('should support 1-click theme presets', () => {
    const monoPreset = stateStore.applyPreset('minimal-monochrome');
    expect(monoPreset).not.toBeNull();
    expect(monoPreset?.presetName).toContain('Minimal Monochrome');
  });

  it('should generate standard SRT subtitle format from session history', async () => {
    await aiTranslator.handleTranscriptChunk('こんにちは！', true, 'srt_test_1');
    const srt = stateStore.generateSRT();
    expect(srt).toContain('00:00:00,000 --> 00:00:03,000');
    expect(srt).toContain('こんにちは！');
    expect(srt).toContain('[TH]');
    expect(srt).toContain('[EN]');
  });
});

describe('subtitle export', () => {
  const history = [
    sub('a', 10_000, 'Hello, everyone', true, { th: 'สวัสดี, ทุกคน' }),
    sub('b', 11_500, 'Next line, please'),
    sub('c', 12_000, 'still talk', false),
  ];

  it('keeps commas in the text of a VTT file', () => {
    const vtt = buildVtt(history);
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt).toContain('Hello, everyone');
    expect(vtt).toContain('[TH] สวัสดี, ทุกคน');
    expect(vtt).toContain('00:00:00.000 --> 00:00:01.500');
  });

  it('ends a cue when the next line starts and leaves out unfinished lines', () => {
    const srt = buildSrt(history);
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:01,500\n');
    expect(srt).toContain('2\n00:00:01,500 --> 00:00:04,500\n');
    expect(srt).not.toContain('still talk');
  });

  it('writes cues in speaking order', () => {
    const srt = buildSrt([sub('late', 5_000, 'second'), sub('early', 1_000, 'first')]);
    expect(srt.indexOf('first')).toBeLessThan(srt.indexOf('second'));
  });
});

describe('romaji', () => {
  it.each([
    ['でも', 'demo'],
    ['ちょっと', 'chotto'],
    ['しゃしん', 'shashin'],
    ['ラーメン', 'raamen'],
    ['がっこう', 'gakkou'],
    ['きんえん', "kin'en"],
    ['こんにちは', 'konnichiwa'],
    ['皆、聞こえてますか？', 'Mina, kikoetemasu ka?'],
  ])('%s -> %s', (kana, romaji) => {
    expect(toRomaji(kana)).toBe(romaji);
  });
});
