import EventEmitter from 'events';
import fs from 'fs';
import path from 'path';
import type { 
  StyleConfig, 
  TranslationConfig, 
  AudioConfig, 
  SubtitlePayload,
  StylePreset,
  GlossaryItem
} from '../types/schema';
import { BUILT_IN_PRESETS } from '../types/schema';
import { buildSrt, buildVtt } from './subtitle-export';
import { isProviderId, type ProviderId } from './engines/types';

/**
 * In-Memory Reactive State Store with JSON Persistence
 * Provides high-speed access and event-driven updates for WebSocket and REST APIs.
 */

// VSS_CONFIG_PATH lets tests and portable setups keep settings elsewhere than the working folder.
export const CONFIG_FILE_PATH = path.resolve(process.env.VSS_CONFIG_PATH || path.join(process.cwd(), 'vtuber_config.json'));

const DEFAULT_STYLE: StyleConfig = {
  ...BUILT_IN_PRESETS[0].config,
} as StyleConfig;

const DEFAULT_LANGUAGE: TranslationConfig = {
  sourceLang: 'ja',
  targetLangs: ['th', 'en'],
  aiEngine: 'built-in',
  sttMode: 'quality',
  streamLiveTranslation: true,
};

const LANGS = ['ja', 'th', 'en'];

/** Takes only settings that exist and make sense, so an old file or a stray message cannot add others. */
function pickLanguage(raw: any): Partial<TranslationConfig> {
  const out: Partial<TranslationConfig> = {};
  if ([...LANGS, 'auto'].includes(raw?.sourceLang)) out.sourceLang = raw.sourceLang;
  if (Array.isArray(raw?.targetLangs)) {
    const targets = raw.targetLangs.filter((l: unknown) => LANGS.includes(l as string));
    if (targets.length) out.targetLangs = [...new Set<string>(targets)];
  }
  if (raw?.aiEngine === 'built-in' || isProviderId(raw?.aiEngine)) out.aiEngine = raw.aiEngine;
  if (raw?.sttMode === 'quality' || raw?.sttMode === 'speed') out.sttMode = raw.sttMode;
  if (typeof raw?.streamLiveTranslation === 'boolean') out.streamLiveTranslation = raw.streamLiveTranslation;
  for (const field of ['geminiModel', 'openaiModel'] as const) {
    if (typeof raw?.[field] === 'string') out[field] = raw[field].trim().slice(0, 100);
  }
  return out;
}

const DEFAULT_AUDIO: AudioConfig = {
  deviceId: 'default',
  sampleRate: 16000,
  vadThreshold: 0.015,
  silenceTimeoutMs: 900,
  audioQuality: 'hires-48k',
  studioMicMode: true,
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  micGain: 1.0,
};

const DEFAULT_GLOSSARY: GlossaryItem[] = [
  { id: '1', sourcePattern: '草', targetLang: 'th', replacement: '55555+', category: 'slang' },
  { id: '2', sourcePattern: '草', targetLang: 'en', replacement: 'LOL www', category: 'slang' },
  { id: '3', sourcePattern: 'たすかる', targetLang: 'th', replacement: 'ช่วยชีวิตเลย ขอบคุณมาก!', category: 'slang' },
  { id: '4', sourcePattern: 'たすかる', targetLang: 'en', replacement: 'Bless you / Big help!', category: 'slang' },
  { id: '5', sourcePattern: 'てぇてぇ', targetLang: 'th', replacement: 'คู่จิ้นฟินมากกก!', category: 'slang' },
  { id: '6', sourcePattern: 'GG', targetLang: 'th', replacement: 'เล่นดีมาก GG!', category: 'gaming' },
];

class StateStore extends EventEmitter {
  private style: StyleConfig = { ...DEFAULT_STYLE };
  private language: TranslationConfig = { ...DEFAULT_LANGUAGE };
  private audio: AudioConfig = { ...DEFAULT_AUDIO };
  private glossary: GlossaryItem[] = [...DEFAULT_GLOSSARY];
  private customPresets: StylePreset[] = [];
  /** The whole session, oldest first, for export. Was 200 lines, about ten minutes of talking. */
  private subtitles = new Map<string, SubtitlePayload>();
  private readonly maxHistorySize = 20000;
  private activePort = 18890;
  /** No settings were saved before this start, so the studio may pick languages that fit the user's PC. */
  public readonly firstRun = !fs.existsSync(CONFIG_FILE_PATH);
  private lastPort: number | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Keys an older version kept in the settings file, waiting to be moved to the key store. */
  private legacyKeys: Partial<Record<ProviderId, string>> = {};

  constructor() {
    super();
    this.loadFromDisk();
  }

  public setActivePort(port: number) {
    this.activePort = port;
    if (port !== this.lastPort) {
      this.lastPort = port;
      this.saveToDisk();
    }
  }

  /** The port used last time, so the overlay's address in OBS stays the same. */
  public getLastPort(): number | undefined {
    return this.lastPort;
  }

  public getActivePort(): number {
    return this.activePort;
  }

  public getStyle(): StyleConfig {
    return { ...this.style };
  }

  public updateStyle(partial: Partial<StyleConfig>): StyleConfig {
    this.style = { ...this.style, ...partial };
    this.emit('style_change', this.style);
    this.saveToDisk();
    return this.style;
  }

  public applyPreset(presetId: string): StyleConfig | null {
    const allPresets = [...BUILT_IN_PRESETS, ...this.customPresets];
    const found = allPresets.find(p => p.id === presetId);
    if (found) {
      this.style = { ...this.style, ...found.config, presetName: found.name };
      this.emit('style_change', this.style);
      this.saveToDisk();
      return this.style;
    }
    return null;
  }

  public getPresets(): StylePreset[] {
    return [...BUILT_IN_PRESETS, ...this.customPresets];
  }

  public saveCustomPreset(name: string, description: string): StylePreset {
    const newPreset: StylePreset = {
      id: `custom_${Date.now()}`,
      name,
      description,
      previewGradient: 'from-pink-400 via-purple-500 to-indigo-500',
      config: { ...this.style },
    };
    this.customPresets.push(newPreset);
    this.saveToDisk();
    return newPreset;
  }

  public getLanguage(): TranslationConfig {
    return { ...this.language };
  }

  public updateLanguage(partial: Partial<TranslationConfig>): TranslationConfig {
    this.language = { ...this.language, ...pickLanguage(partial) };
    this.emit('language_change', this.language);
    this.saveToDisk();
    return this.language;
  }

  public getAudio(): AudioConfig {
    return { ...this.audio };
  }

  public updateAudio(partial: Partial<AudioConfig>): AudioConfig {
    this.audio = { ...this.audio, ...partial };
    this.emit('audio_change', this.audio);
    this.saveToDisk();
    return this.audio;
  }

  public getGlossary(): GlossaryItem[] {
    return [...this.glossary];
  }

  public updateGlossary(items: GlossaryItem[]): GlossaryItem[] {
    this.glossary = items;
    this.emit('glossary_change', this.glossary);
    this.saveToDisk();
    return this.glossary;
  }

  public pushSubtitle(subtitle: SubtitlePayload) {
    this.subtitles.set(subtitle.id, subtitle);
    if (this.subtitles.size > this.maxHistorySize) {
      this.subtitles.delete(this.subtitles.keys().next().value!);
    }
    this.emit(subtitle.isFinal ? 'subtitle_final' : 'subtitle_live', subtitle);
  }

  public getSubtitles(): SubtitlePayload[] {
    return [...this.subtitles.values()];
  }

  /** Takes the overlay's text away. The session stays, so a stopped mic does not lose the export. */
  public hideSubtitles() {
    this.emit('subtitles_cleared');
  }

  public clearSubtitles() {
    this.subtitles.clear();
    this.emit('subtitles_cleared');
    this.emit('history_cleared');
  }

  public generateSRT(): string {
    return buildSrt(this.getSubtitles());
  }

  public generateVTT(): string {
    return buildVtt(this.getSubtitles());
  }

  /** The keys found in an older settings file. */
  public getLegacyKeys(): Partial<Record<ProviderId, string>> {
    return this.legacyKeys;
  }

  private saveToDisk() {
    this.saveTimer ??= setTimeout(() => this.saveNow(), 200);
  }

  /** Writes the settings at once: beside the file first, then in its place, so a crash never leaves half a file. */
  public saveNow() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    try {
      const data = JSON.stringify({
        style: this.style,
        language: this.language,
        audio: this.audio,
        glossary: this.glossary,
        customPresets: this.customPresets,
        port: this.lastPort,
      }, null, 2);
      fs.mkdirSync(path.dirname(CONFIG_FILE_PATH), { recursive: true });
      const next = `${CONFIG_FILE_PATH}.tmp`;
      fs.writeFileSync(next, data, 'utf-8');
      fs.renameSync(next, CONFIG_FILE_PATH);
    } catch (err) {
      console.error('[StateStore] Failed to save config to disk:', err);
    }
  }

  /** Saves a change made in the last moments before the program closes. */
  public saveIfPending() {
    if (this.saveTimer) this.saveNow();
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(CONFIG_FILE_PATH)) {
        const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed.style) this.style = { ...DEFAULT_STYLE, ...parsed.style };
        if (parsed.language) {
          this.language = { ...DEFAULT_LANGUAGE, ...pickLanguage(parsed.language) };
          this.legacyKeys = { gemini: parsed.language.geminiApiKey, openai: parsed.language.openaiApiKey };
        }
        if (parsed.audio) this.audio = { ...DEFAULT_AUDIO, ...parsed.audio };
        if (Number.isInteger(parsed.port) && parsed.port > 1023 && parsed.port < 65536) this.lastPort = parsed.port;
        if (parsed.glossary) this.glossary = parsed.glossary;
        if (parsed.customPresets) this.customPresets = parsed.customPresets;
        console.log('[StateStore] Loaded settings from disk.');
      }
    } catch (err) {
      console.warn('[StateStore] Could not load previous config, using defaults:', err);
    }
  }
}

export const stateStore = new StateStore();
