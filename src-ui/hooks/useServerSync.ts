import { useState, useEffect, useCallback, useRef } from 'react';
import type {
  StyleConfig,
  TranslationConfig,
  SubtitlePayload,
  WsClientAction,
  WsServerEvent,
  StylePreset,
  GlossaryItem,
  OverlayStatus,
} from '../../src-server/types/schema';
import type { EngineStatus } from '../../src-server/services/ai-translator';
import type { KeyStatus } from '../../src-server/services/key-store';
import type { ProviderId } from '../../src-server/services/engines/types';
import { BUILT_IN_PRESETS } from '../../src-server/types/presets';
import { localTranslator } from '../lib/localTranslator';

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

/** Lines kept in the studio's list. The server keeps the whole session for export. */
const HISTORY_SHOWN = 100;

/** Measured on the newest line, in ms from the moment the browser heard it. */
export interface Latency {
  /** Until the spoken words were on the overlay. */
  spoken?: number;
  /** Until the finished translation was on the overlay. */
  translated?: number;
}

export interface TranscriptOptions {
  id?: string;
  seq?: number;
  clientTime?: number;
  translations?: Record<string, string>;
}

export function useServerSync() {
  const [isConnected, setIsConnected] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [firstRun, setFirstRun] = useState(false);
  const [activePort, setActivePort] = useState<number>(Number(window.location.port) || 18890);
  const [style, setStyle] = useState<StyleConfig>(DEFAULT_STYLE);
  const [language, setLanguage] = useState<TranslationConfig>(DEFAULT_LANGUAGE);
  const [presets] = useState<StylePreset[]>(BUILT_IN_PRESETS);
  const [glossary, setGlossary] = useState<GlossaryItem[]>([]);
  const [keys, setKeys] = useState<Record<ProviderId, KeyStatus>>(NO_KEYS);
  const [engine, setEngine] = useState<EngineStatus>({ engine: 'built-in', ok: true });
  const [overlay, setOverlay] = useState<OverlayStatus>({ overlays: 0, obs: 0 });
  const [latestSubtitle, setLatestSubtitle] = useState<SubtitlePayload | null>(null);
  const [subtitleHistory, setSubtitleHistory] = useState<SubtitlePayload[]>([]);
  const [latency, setLatency] = useState<Latency>({});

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
            if (msg.firstRun) setFirstRun(true);
            setLoaded(true);
            break;
          case 'style_updated': setStyle(msg.payload); break;
          case 'language_updated': setLanguage(msg.payload); break;
          case 'glossary_updated': setGlossary(msg.payload); break;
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
            setLatency((prev) => (translated ? { ...prev, translated: ms } : { ...prev, spoken: ms }));
            break;
          }

          case 'subtitle_live':
          case 'subtitle_final': {
            const line = msg.payload;
            setLatestSubtitle(line);
            setSubtitleHistory((prev) => {
              const idx = prev.findIndex((s) => s.id === line.id);
              if (idx < 0) return [...prev.slice(-(HISTORY_SHOWN - 1)), line];
              const updated = [...prev];
              updated[idx] = line;
              return updated;
            });
            break;
          }

          case 'subtitles_cleared': setLatestSubtitle(null); break;
          case 'history_cleared': setSubtitleHistory([]); break;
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

  // The built-in translator also stands in when a service with a key fails, so it is kept ready either way.
  const targetsKey = language.targetLangs.join(',');
  useEffect(() => {
    if (loaded) void localTranslator.use(language.sourceLang, targetsKey.split(','));
  }, [loaded, language.sourceLang, targetsKey]);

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
    send({ type: 'transcript_chunk', text, isFinal, id, seq, clientTime, translations: options.translations });
  }, [send]);

  const hideSubtitles = useCallback(() => send({ type: 'hide_subtitles' }), [send]);
  const clearHistory = useCallback(() => send({ type: 'clear_subtitles' }), [send]);

  return {
    isConnected,
    loaded,
    firstRun,
    activePort,
    style,
    language,
    presets,
    glossary,
    keys,
    engine,
    overlay,
    latency,
    latestSubtitle,
    subtitleHistory,
    updateStyle,
    applyPreset,
    updateLanguage,
    updateGlossary,
    sendTranscript,
    hideSubtitles,
    clearHistory,
  };
}
