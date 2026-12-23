/**
 * What the studio and the local program say to each other. The other side is written in Rust: the settings
 * are in src-server/src/settings.rs, the lines in session.rs, the messages in server.rs and app.rs.
 */
import presets from '../src-server/data/presets.json';

export type LayoutPreset = 'stacked' | 'side-by-side' | 'single-line' | 'manga-bubble' | 'minimal-bottom';

export interface StyleConfig {
  presetName?: string;
  fontFamily: string;
  customFontUrl?: string;
  fontSize: number;
  translationFontSize: number;
  fontWeight: number;
  textColor: string;
  sourceTextColor: string;
  secondaryTextColor: string;
  thirdTextColor: string;
  outlineColor: string;
  outlineWidth: number;
  glowColor: string;
  glowBlur: number;
  backgroundColor: string;
  borderRadius: number;
  padding: number;
  layoutPreset: LayoutPreset;
  alignment: 'left' | 'center' | 'right';
  /** The edge of the picture the subtitles stand at. Missing in settings from before 1.0.9: the bottom. */
  vertical?: 'bottom' | 'top';
  prefixStyle: 'none' | 'code' | 'flag';
  autoFadeSeconds: number;
  showSourceText: boolean;
  showRomaji: boolean;
  animationType: 'fade' | 'pop' | 'slide-up' | 'typewriter';
  customCss?: string;
}

export interface StylePreset {
  id: string;
  name: string;
  description: string;
  previewGradient: string;
  config: Partial<StyleConfig>;
}

export const BUILT_IN_PRESETS = presets as StylePreset[];

export type ProviderId = 'gemini' | 'google-cloud' | 'openai';

export interface TranslationConfig {
  sourceLang: 'ja' | 'th' | 'en' | 'auto';
  targetLangs: string[];
  /** "built-in" is the translator in Chrome and Edge: no key, runs on this PC. */
  aiEngine: 'built-in' | ProviderId;
  /** "quality" waits for the recogniser's own end of sentence, "speed" ends a line after a short pause. */
  sttMode: 'quality' | 'speed';
  geminiModel?: string;
  openaiModel?: string;
  /** Translate while the line is still being spoken. */
  streamLiveTranslation: boolean;
}

export interface GlossaryItem {
  id: string;
  sourcePattern: string;
  targetLang: string;
  replacement: string;
  category: 'slang' | 'gaming' | 'vtuber-name' | 'custom';
}

/** A phrase button. A language that is missing is translated when the button is pressed. */
export interface Phrase {
  id: string;
  th?: string;
  ja?: string;
  en?: string;
}

export type HotkeyAction = 'mic' | 'hide';

/** Keys that work while another program is in front. */
export interface HotkeyStatus {
  keys: Partial<Record<HotkeyAction, string>>;
  /** Actions whose key another program already uses. */
  taken: HotkeyAction[];
  /** False on a system where the program cannot do this. */
  works: boolean;
}

export interface SubtitlePayload {
  id: string;
  timestamp: number;
  sourceLang: string;
  targetLangs: string[];
  rawText: string;
  translations: Record<string, string>;
  romaji?: string;
  isFinal: boolean;
  /** From when the line was heard to when this translation was ready, measured, in ms. */
  latencyMs?: number;
  /** Goes up with every new version of the same line. */
  seq?: number;
  /** The version the translations belong to; lower than `seq` while a newer one is on its way. */
  translatedSeq?: number;
  /** When the line was finished; `timestamp` is when it began. */
  endedAt?: number;
  /** The line is finished and its translation is still on its way. */
  pending?: boolean;
}

export interface KeyStatus {
  set: boolean;
  /** The last four characters, to tell two keys apart. */
  hint?: string;
  from?: 'saved' | 'env';
}

/** Reasons a translation did not come back. The studio turns each into one plain sentence. */
export type EngineErrorCode =
  | 'no_key'
  | 'bad_key'
  | 'not_enabled'
  | 'quota'
  | 'rate_limited'
  | 'model_missing'
  | 'offline'
  | 'timeout'
  | 'server'
  | 'bad_reply'
  | 'no_local_translator'
  | 'local_not_ready';

export interface EngineStatus {
  engine: TranslationConfig['aiEngine'];
  ok: boolean;
  code?: EngineErrorCode;
  /** The engine that stood in when the chosen one failed. */
  fallback?: 'built-in';
}

/** What the "add to OBS" button came to. */
export type ObsOutcome =
  | { state: 'added' | 'updated'; scene: string }
  | { state: 'obs_closed' }
  /** OBS is open, but its WebSocket server is switched off (it is off in a new OBS). */
  | { state: 'websocket_off' }
  | { state: 'needs_password' }
  | { state: 'failed'; reason: string };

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
  /** Said every few seconds. A page that stops saying it is started again by the program. */
  | { type: 'alive'; mic: boolean }
  | { type: 'transcript_chunk'; text: string; isFinal?: boolean; id?: string; seq?: number; clientTime?: number; sourceLang?: string; translations?: Record<string, string> }
  | { type: 'translate_result'; requestId: number; target: string; text?: string }
  | { type: 'shown'; id: string; seq: number; translated: boolean; at: number }
  | { type: 'update_style'; payload: Partial<StyleConfig> }
  | { type: 'update_language'; payload: Partial<TranslationConfig> }
  /** Takes the text off the overlay and keeps the session's lines. */
  | { type: 'hide_subtitles' }
  | { type: 'clear_subtitles' }
  | { type: 'apply_preset'; presetId: string }
  | { type: 'update_glossary'; payload: GlossaryItem[] }
  | { type: 'update_hidden_words'; payload: string[] }
  | { type: 'update_hotkeys'; payload: Partial<Record<HotkeyAction, string>> }
  /** null goes back to the phrases that come with the studio. */
  | { type: 'update_phrases'; payload: Phrase[] | null };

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
      /** This page took the place of one that broke down while the mic was off. */
      micOff?: boolean;
      hiddenWords?: string[];
      hotkeys?: HotkeyStatus;
      phrases?: Phrase[] | null;
      /** The newest lines of this stream, and how many there are in all. */
      history?: SubtitlePayload[];
      lines?: number;
      /** The stream before this one, whose subtitle file can still be saved. */
      before?: { lines: number; at: number } | null;
    }
  | { type: 'subtitle_live'; payload: SubtitlePayload }
  | { type: 'subtitle_final'; payload: SubtitlePayload }
  | { type: 'style_updated'; payload: StyleConfig }
  | { type: 'language_updated'; payload: TranslationConfig }
  | { type: 'glossary_updated'; payload: GlossaryItem[] }
  | { type: 'hidden_words_updated'; payload: string[] }
  | { type: 'hotkeys_updated'; payload: HotkeyStatus }
  | { type: 'phrases_updated'; payload: Phrase[] | null }
  /** The key for something only this page can do was pressed. */
  | { type: 'hotkey'; action: HotkeyAction }
  | { type: 'keys_updated'; payload: Record<ProviderId, KeyStatus> }
  | { type: 'engine_status'; payload: EngineStatus }
  | { type: 'overlay_status'; payload: OverlayStatus }
  /** An overlay put a line on screen; `at` is its clock (the same PC's). */
  | { type: 'shown'; payload: { id: string; seq: number; translated: boolean; at: number } }
  | { type: 'translate_request'; requestId: number; source: string; items: { target: string; text: string }[] }
  | { type: 'subtitles_cleared' }
  | { type: 'history_cleared' };
