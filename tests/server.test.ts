import { describe, it, expect, beforeEach } from 'bun:test';
import fs from 'fs';
import { getAvailablePort } from '../src-server/config/env';
import { aiTranslator } from '../src-server/services/ai-translator';
import { stateStore } from '../src-server/services/state-store';
import { buildSrt, buildVtt } from '../src-server/services/subtitle-export';
import { toRomaji } from '../src-server/services/romaji';
import type { SubtitlePayload } from '../src-server/types/schema';

const sub = (id: string, timestamp: number, rawText: string, isFinal = true, translations: Record<string, string> = {}): SubtitlePayload => ({
  id, timestamp, rawText, isFinal, translations, sourceLang: 'ja', targetLangs: Object.keys(translations),
});

describe('settings and session', () => {
  beforeEach(() => {
    stateStore.updateLanguage({ sourceLang: 'ja', targetLangs: ['th', 'en'], aiEngine: 'built-in' });
    stateStore.updateGlossary([]);
    stateStore.clearSubtitles();
  });

  it('should detect available ports and handle default 18890', async () => {
    const freePort = await getAvailablePort(18890);
    expect(freePort).toBeGreaterThanOrEqual(18890);
  });

  it('goes back to the port of last time, so the address saved in OBS keeps working', async () => {
    const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('') });
    const last = probe.port!;
    await probe.stop(true);
    expect(await getAvailablePort(18890, 50, last)).toBe(last);
    const taken = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('') });
    expect(await getAvailablePort(18890, 50, taken.port!)).not.toBe(taken.port!);
    await taken.stop(true);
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
    expect(stateStore.getLanguage().streamLiveTranslation).toBe(true);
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
    await aiTranslator.handleTranscriptChunk('こんにちは！', true, { id: 'srt_test_1' });
    const srt = stateStore.generateSRT();
    expect(srt).toContain('00:00:00,000 --> 00:00:03,000');
    expect(srt).toContain('こんにちは！');
    expect(srt).toContain('[TH]');
    expect(srt).toContain('[EN]');
  });
});

describe('taking subtitles off the screen', () => {
  it('keeps the session for the export, unless the history itself is cleared', async () => {
    stateStore.updateLanguage({ sourceLang: 'ja', targetLangs: ['th'], aiEngine: 'built-in' });
    await aiTranslator.handleTranscriptChunk('こんにちは', true, { id: 'keep_1' });
    stateStore.hideSubtitles();
    expect(stateStore.generateSRT()).toContain('こんにちは');
    stateStore.clearSubtitles();
    expect(stateStore.generateSRT()).not.toContain('こんにちは');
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

  it('keeps a long line up until it was finished', () => {
    const long = { ...sub('long', 1_000, 'a long sentence'), endedAt: 8_000 };
    expect(buildSrt([long])).toContain('00:00:00,000 --> 00:00:07,000');
    expect(buildSrt([long, sub('next', 6_000, 'next')])).toContain('00:00:00,000 --> 00:00:05,000');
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
