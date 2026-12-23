import { useState, useEffect, useCallback, useRef } from 'react';
import {
  BUILT_IN_PRESETS,
  type EngineStatus,
  type GlossaryItem,
  type HotkeyAction,
  type HotkeyStatus,
  type KeyStatus,
  type OverlayStatus,
  type Phrase,
  type ProviderId,
  type StyleConfig,
  type StylePreset,
  type TranslationConfig,
  type WsClientAction,
  type WsServerEvent,
} from '../types';
import { localTranslator } from '../lib/localTranslator';
import { captionStore } from './captionStore';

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

const NO_KEYS: Record<ProviderId, KeyStatus> = { gemini: { set: false }, 'google-cloud': { set: false }, openai: { set: false } };

export interface TranscriptOptions {
  id?: string;
  seq?: number;
  clientTime?: number;
  /** Set when the line is not in the language being spoken. */
  sourceLang?: string;
  translations?: Record<string, string>;
}

export function useServerSync(onHotkey: (action: HotkeyAction) => void) {
  const [isConnected, setIsConnected] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [firstRun, setFirstRun] = useState(false);
  const [micOff, setMicOff] = useState(false);
  const [activePort, setActivePort] = useState<number>(Number(window.location.port) || 18890);
  const [style, setStyle] = useState<StyleConfig>(DEFAULT_STYLE);
  const [language, setLanguage] = useState<TranslationConfig>(DEFAULT_LANGUAGE);
  const [presets] = useState<StylePreset[]>(BUILT_IN_PRESETS);
  const [glossary, setGlossary] = useState<GlossaryItem[]>([]);
  const [keys, setKeys] = useState<Record<ProviderId, KeyStatus>>(NO_KEYS);
  const [engine, setEngine] = useState<EngineStatus>({ engine: 'built-in', ok: true });
  const [overlay, setOverlay] = useState<OverlayStatus>({ overlays: 0, obs: 0 });

  const [hiddenWords, setHiddenWords] = useState<string[]>([]);
  const [hotkeys, setHotkeys] = useState<HotkeyStatus>({ keys: {}, taken: [], works: false });
  const [phrases, setPhrases] = useState<Phrase[] | null>(null);
  const [before, setBefore] = useState<{ lines: number; at: number } | null>(null);
  const pressed = useRef(onHotkey);
  pressed.current = onHotkey;

  const wsRef = useRef<WebSocket | null>(null);
  /** When each version of a line was heard, to measure how long it took to show. */
  const heardAt = useRef(new Map<string, number>());

  const send = useCallback((message: WsClientAction) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const connect = () => {
      const port = window.location.port === '5173' ? 18890 : window.location.port || 18890;
      const socket = new WebSocket(`ws://${window.location.hostname || 'localhost'}:${port}/ws?role=studio`);
      wsRef.current = socket;

      socket.onopen = () => {
        setIsConnected(true);
        reportLocal();
      };

      socket.onmessage = (event) => {
        let msg: WsServerEvent;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        switch (msg.type) {
          case 'init_state':
            setStyle(msg.style);
            setActivePort(msg.activePort);
            if (msg.language) setLanguage(msg.language);
            if (msg.glossary) setGlossary(msg.glossary);
            if (msg.keys) setKeys(msg.keys);
            if (msg.engine) setEngine(msg.engine);
            if (msg.overlay) setOverlay(msg.overlay);
            if (msg.hiddenWords) setHiddenWords(msg.hiddenWords);
            if (msg.hotkeys) setHotkeys(msg.hotkeys);
            setPhrases(msg.phrases ?? null);
            setBefore(msg.before ?? null);
            if (msg.history) captionStore.load(msg.history, msg.lines ?? msg.history.length);
            if (msg.firstRun) setFirstRun(true);
            if (msg.micOff) setMicOff(true);
            setLoaded(true);
            break;
          case 'style_updated': setStyle(msg.payload); break;
          case 'language_updated': setLanguage(msg.payload); break;
          case 'glossary_updated': setGlossary(msg.payload); break;
          case 'hidden_words_updated': setHiddenWords(msg.payload); break;
          case 'hotkeys_updated': setHotkeys(msg.payload); break;
          case 'phrases_updated': setPhrases(msg.payload); break;
          case 'hotkey': pressed.current(msg.action); break;
          case 'keys_updated': setKeys(msg.payload); break;
          case 'engine_status': setEngine(msg.payload); break;
          case 'overlay_status': setOverlay(msg.payload); break;

          case 'translate_request': {
            const { requestId, source } = msg;
            for (const { target, text } of msg.items) {
              localTranslator.translate(source, target, text).then(
                (t) => send({ type: 'translate_result', requestId, target, text: t }),
                () => send({ type: 'translate_result', requestId, target }),
              );
            }
            break;
          }

          case 'shown': {
            const { id, seq, translated, at } = msg.payload;
            const heard = heardAt.current.get(`${id}:${seq}`);
            if (heard === undefined) break;
            const ms = Math.max(1, Math.round(at - heard));
            captionStore.measured(translated ? { translated: ms } : { spoken: ms });
            break;
          }

          case 'subtitle_live':
          case 'subtitle_final': captionStore.line(msg.payload); break;
          case 'subtitles_cleared': captionStore.hide(); break;
          case 'history_cleared': captionStore.clear(); break;
        }
      };

      socket.onclose = () => {
        setIsConnected(false);
        if (!closed) retry = setTimeout(connect, 1000);
      };
      socket.onerror = () => socket.close();
    };

    /** Tells the server whether this window can translate without a key. */
    const reportLocal = () => {
      const { state } = localTranslator.getStatus();
      if (state === 'checking' && !localTranslator.usable) return;
      send({ type: 'hello', role: 'studio', local: localTranslator.usable ? 'ready' : state === 'unsupported' ? 'unsupported' : 'needs_download' });
    };

    connect();
    const stop = localTranslator.subscribe(reportLocal);
    return () => {
      closed = true;
      stop();
      if (retry) clearTimeout(retry);
      wsRef.current?.close();
    };
  }, [send]);

  // The built-in translator also stands in when a service with a key fails. Then it is started only at that
  // moment: kept ready it takes about 100 MB of memory.
  const targetsKey = language.targetLangs.join(',');
  const standsIn = language.aiEngine !== 'built-in';
  useEffect(() => {
    if (loaded) void localTranslator.use(language.sourceLang, targetsKey.split(','), standsIn);
  }, [loaded, language.sourceLang, targetsKey, standsIn]);

  const updateStyle = useCallback((change: Partial<StyleConfig>) => {
    setStyle((prev) => ({ ...prev, ...change }));
    send({ type: 'update_style', payload: change });
  }, [send]);

  const applyPreset = useCallback((presetId: string) => send({ type: 'apply_preset', presetId }), [send]);

  const updateLanguage = useCallback((change: Partial<TranslationConfig>) => {
    setLanguage((prev) => ({ ...prev, ...change }));
    send({ type: 'update_language', payload: change });
  }, [send]);

  const updateGlossary = useCallback((items: GlossaryItem[]) => {
    setGlossary(items);
    send({ type: 'update_glossary', payload: items });
  }, [send]);

  const sendTranscript = useCallback((text: string, isFinal: boolean, options: TranscriptOptions = {}) => {
    const id = options.id ?? `typed_${Date.now()}`;
    const seq = options.seq ?? 1;
    const clientTime = options.clientTime ?? Date.now();
    const seen = heardAt.current;
    seen.set(`${id}:${seq}`, clientTime);
    if (seen.size > 300) seen.delete(seen.keys().next().value!);
    send({ type: 'transcript_chunk', text, isFinal, id, seq, clientTime, sourceLang: options.sourceLang, translations: options.translations });
  }, [send]);

  const sayAlive = useCallback((mic: boolean) => send({ type: 'alive', mic }), [send]);

  const updateHiddenWords = useCallback((words: string[]) => {
    setHiddenWords(words);
    send({ type: 'update_hidden_words', payload: words });
  }, [send]);

  const updateHotkeys = useCallback((change: Partial<Record<HotkeyAction, string>>) => send({ type: 'update_hotkeys', payload: change }), [send]);

  const updatePhrases = useCallback((items: Phrase[] | null) => {
    setPhrases(items);
    send({ type: 'update_phrases', payload: items });
  }, [send]);

  const hideSubtitles = useCallback(() => send({ type: 'hide_subtitles' }), [send]);
  const clearHistory = useCallback(() => send({ type: 'clear_subtitles' }), [send]);

  return {
    isConnected,
    loaded,
    firstRun,
    micOff,
    sayAlive,
    activePort,
    style,
    language,
    presets,
    glossary,
    keys,
    engine,
    overlay,
    hiddenWords,
    hotkeys,
    phrases,
    before,
    updateHiddenWords,
    updateHotkeys,
    updatePhrases,
    updateStyle,
    applyPreset,
    updateLanguage,
    updateGlossary,
    sendTranscript,
    hideSubtitles,
    clearHistory,
  };
}
