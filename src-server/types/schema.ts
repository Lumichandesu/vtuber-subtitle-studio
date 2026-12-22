import { t, type Static } from 'elysia';
import type { ProviderId } from '../services/engines/types';
import type { KeyStatus } from '../services/key-store';
import type { EngineStatus } from '../services/ai-translator';

/**
 * TypeBox Schemas & TypeScript Type Definitions
 */

export type SupportedLang = 'ja' | 'th' | 'en' | 'auto';
export const SupportedLangs = ['ja', 'th', 'en', 'auto'] as const;

export const SubtitlePayloadSchema = t.Object({
  id: t.String(),
  timestamp: t.Number(),
  sourceLang: t.String(),
  targetLangs: t.Array(t.String()),
  rawText: t.String(),
  translations: t.Record(t.String(), t.String()),
  romaji: t.Optional(t.String()),
  isFinal: t.Boolean(),
  confidence: t.Optional(t.Number()),
  /** From when the line was heard to when this translation was ready, measured, in ms. */
  latencyMs: t.Optional(t.Number()),
  /** Goes up with every new version of the same line. */
  seq: t.Optional(t.Number()),
  /** The version the translations belong to; lower than `seq` while a newer one is on its way. */
  translatedSeq: t.Optional(t.Number()),
  /** When the line was finished; `timestamp` is when it began. */
  endedAt: t.Optional(t.Number()),
  /** The line is finished and its translation is still on its way. */
  pending: t.Optional(t.Boolean()),
});

export type SubtitlePayload = Static<typeof SubtitlePayloadSchema>;

export const StyleConfigSchema = t.Object({
  presetName: t.Optional(t.String({ default: 'Minimal Monochrome' })),
  fontFamily: t.String({ default: 'Prompt' }),
  customFontUrl: t.Optional(t.String()),
  fontSize: t.Number({ default: 34 }),
  translationFontSize: t.Number({ default: 28 }),
  fontWeight: t.Number({ default: 800 }),
  textColor: t.String({ default: '#ffffff' }),
  sourceTextColor: t.String({ default: '#ffffff' }),
  secondaryTextColor: t.String({ default: '#ffffff' }),
  thirdTextColor: t.String({ default: '#cccccc' }),
  outlineColor: t.String({ default: '#000000' }),
  outlineWidth: t.Number({ default: 4 }),
  glowColor: t.String({ default: '#ffffff' }),
  glowBlur: t.Number({ default: 8 }),
  backgroundColor: t.String({ default: 'rgba(0, 0, 0, 0.85)' }),
  borderRadius: t.Number({ default: 14 }),
  padding: t.Number({ default: 16 }),
  layoutPreset: t.Union([
    t.Literal('stacked'),
    t.Literal('side-by-side'),
    t.Literal('single-line'),
    t.Literal('manga-bubble'),
    t.Literal('minimal-bottom'),
  ], { default: 'stacked' }),
  alignment: t.Union([
    t.Literal('left'),
    t.Literal('center'),
    t.Literal('right'),
  ], { default: 'center' }),
  prefixStyle: t.Union([
    t.Literal('none'),
    t.Literal('code'),
    t.Literal('flag'),
  ], { default: 'code' }),
  autoFadeSeconds: t.Number({ default: 6 }),
  showSourceText: t.Boolean({ default: true }),
  showRomaji: t.Boolean({ default: false }),
  animationType: t.Union([
    t.Literal('fade'),
    t.Literal('pop'),
    t.Literal('slide-up'),
    t.Literal('typewriter'),
  ], { default: 'slide-up' }),
  customCss: t.Optional(t.String({ default: '' })),
});

export type StyleConfig = Static<typeof StyleConfigSchema>;

export interface GlossaryItem {
  id: string;
  sourcePattern: string;
  targetLang: string;
  replacement: string;
  category: 'slang' | 'gaming' | 'vtuber-name' | 'custom';
}

export const TranslationConfigSchema = t.Object({
  sourceLang: t.Union([
    t.Literal('ja'),
    t.Literal('th'),
    t.Literal('en'),
    t.Literal('auto'),
  ], { default: 'ja' }),
  targetLangs: t.Array(t.String(), { default: ['th', 'en'] }),
  aiEngine: t.Union([
    t.Literal('built-in'), // the translator in Chrome and Edge: no key, runs on this PC
    t.Literal('gemini'),
    t.Literal('google-cloud'),
    t.Literal('openai'),
  ], { default: 'built-in' }),
  sttMode: t.Union([
    t.Literal('quality'), // waits for the recogniser's own end of sentence
    t.Literal('speed'),   // ends a line after a short pause
  ], { default: 'quality' }),
  // API keys are never part of the settings: see services/key-store.ts.
  geminiModel: t.Optional(t.String()),
  openaiModel: t.Optional(t.String()),
  /** Translate while the line is still being spoken. */
  streamLiveTranslation: t.Boolean({ default: true }),
});

export type TranslationConfig = Static<typeof TranslationConfigSchema>;

export const AudioConfigSchema = t.Object({
  deviceId: t.String({ default: 'default' }),
  sampleRate: t.Number({ default: 48000 }),
  vadThreshold: t.Number({ default: 0.015 }),
  silenceTimeoutMs: t.Number({ default: 600 }),
  audioQuality: t.Union([
    t.Literal('hires-48k'),
    t.Literal('hires-96k'),
    t.Literal('standard-16k'),
  ], { default: 'hires-48k' }),
  studioMicMode: t.Boolean({ default: true }),
  noiseSuppression: t.Boolean({ default: false }),
  echoCancellation: t.Boolean({ default: false }),
  autoGainControl: t.Boolean({ default: false }),
  micGain: t.Number({ default: 1.0 }),
});

export type AudioConfig = Static<typeof AudioConfigSchema>;

export type { StylePreset } from './presets';
export { BUILT_IN_PRESETS } from './presets';

/** Who is watching the overlay right now. */
export interface OverlayStatus {
  /** Overlay pages open anywhere, a browser tab included. */
  overlays: number;
  /** Overlay pages open inside OBS. */
  obs: number;
}

export type WsClientAction =
  | { type: 'ping'; clientTime?: number }
  | { type: 'hello'; role: 'studio' | 'overlay'; obs?: boolean; local?: 'ready' | 'needs_download' | 'unsupported' }
  | { type: 'transcript_chunk'; text: string; isFinal?: boolean; id?: string; seq?: number; clientTime?: number; translations?: Record<string, string> }
  | { type: 'translate_result'; requestId: number; target: string; text?: string }
  | { type: 'shown'; id: string; seq: number; translated: boolean; at: number }
  | { type: 'update_style'; payload: Partial<StyleConfig> }
  | { type: 'update_language'; payload: Partial<TranslationConfig> }
  /** Takes the text off the overlay and keeps the session's lines. */
  | { type: 'hide_subtitles' }
  | { type: 'clear_subtitles' }
  | { type: 'apply_preset'; presetId: string }
  | { type: 'update_glossary'; payload: GlossaryItem[] };

export type WsServerEvent =
  | { type: 'pong'; timestamp: number; clientTime?: number }
  | {
      type: 'init_state';
      style: StyleConfig;
      activePort: number;
      /** The rest goes to the studio only, never to the overlay. */
      language?: TranslationConfig;
      glossary?: GlossaryItem[];
      keys?: Record<ProviderId, KeyStatus>;
      engine?: EngineStatus;
      overlay?: OverlayStatus;
      firstRun?: boolean;
    }
  | { type: 'subtitle_live'; payload: SubtitlePayload }
  | { type: 'subtitle_final'; payload: SubtitlePayload }
  | { type: 'style_updated'; payload: StyleConfig }
  | { type: 'language_updated'; payload: TranslationConfig }
  | { type: 'glossary_updated'; payload: GlossaryItem[] }
  | { type: 'keys_updated'; payload: Record<ProviderId, KeyStatus> }
  | { type: 'engine_status'; payload: EngineStatus }
  | { type: 'overlay_status'; payload: OverlayStatus }
  /** An overlay put a line on screen; `at` is its clock (the same PC's). */
  | { type: 'shown'; payload: { id: string; seq: number; translated: boolean; at: number } }
  | { type: 'translate_request'; requestId: number; source: string; items: { target: string; text: string }[] }
  | { type: 'subtitles_cleared' }
  | { type: 'history_cleared' };
