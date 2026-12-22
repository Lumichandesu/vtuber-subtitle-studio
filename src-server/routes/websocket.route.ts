import { Elysia } from 'elysia';
import { stateStore } from '../services/state-store';
import { aiTranslator } from '../services/ai-translator';
import { keyStore } from '../services/keys';
import { overlays } from '../services/overlays';
import type { WsClientAction, WsServerEvent } from '../types/schema';

/**
 * The live connection. The studio gets everything; the overlay (`/ws?role=overlay`) gets only the
 * style and the subtitles, and may only say hello and report what it has put on screen.
 */

/** Sanitize and cap string length to prevent memory buffer attacks */
function sanitizeText(raw: unknown, maxLen = 2000): string {
  return typeof raw === 'string' ? raw.slice(0, maxLen).trim() : '';
}

function sanitizeTranslations(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const lang of ['th', 'ja', 'en']) {
    const text = sanitizeText((raw as Record<string, unknown>)[lang]);
    if (text) out[lang] = text;
  }
  return Object.keys(out).length ? out : undefined;
}

// Broadcast events reach every client with the same payload object, so serialize
// each (type, payload) once instead of once per connected client.
const encodeCache = new Map<string, WeakMap<object, string>>();
function encodeEvent(type: string, payload: object): string {
  let byPayload = encodeCache.get(type);
  if (!byPayload) encodeCache.set(type, (byPayload = new WeakMap()));
  let msg = byPayload.get(payload);
  if (msg === undefined) {
    msg = JSON.stringify({ type, payload });
    byPayload.set(payload, msg);
  }
  return msg;
}
const CLEARED = JSON.stringify({ type: 'subtitles_cleared' });
const HISTORY_CLEARED = JSON.stringify({ type: 'history_cleared' });

export const websocketRoute = new Elysia().ws('/ws', {
  open(ws) {
    const role = (ws.data as any).query?.role;
    // The picture inside the studio is an overlay that nobody watches, so it is not counted as one.
    const isPreview = role === 'preview';
    const isOverlay = role === 'overlay' || isPreview;
    const send = (msg: string) => { try { ws.send(msg); } catch {} };
    const client = { send: (m: unknown) => send(JSON.stringify(m)) };

    const init: WsServerEvent = {
      type: 'init_state',
      style: stateStore.getStyle(),
      activePort: stateStore.getActivePort(),
      ...(isOverlay ? {} : {
        language: stateStore.getLanguage(),
        glossary: stateStore.getGlossary(),
        keys: keyStore.status(),
        engine: aiTranslator.getStatus(),
        overlay: overlays.status(),
        firstRun: stateStore.firstRun,
      }),
    };
    send(JSON.stringify(init));

    const offs: (() => void)[] = [];
    const on = (from: { on: Function; off: Function }, event: string, fn: (payload: any) => void) => {
      from.on(event, fn);
      offs.push(() => from.off(event, fn));
    };
    const relay = (from: { on: Function; off: Function }, event: string, type: string) =>
      on(from, event, (payload) => send(encodeEvent(type, payload)));

    relay(stateStore, 'style_change', 'style_updated');
    relay(stateStore, 'subtitle_live', 'subtitle_live');
    relay(stateStore, 'subtitle_final', 'subtitle_final');
    on(stateStore, 'subtitles_cleared', () => send(CLEARED));
    if (!isOverlay) {
      relay(stateStore, 'language_change', 'language_updated');
      relay(stateStore, 'glossary_change', 'glossary_updated');
      relay(stateStore, 'keys_change', 'keys_updated');
      relay(aiTranslator, 'engine_status', 'engine_status');
      relay(overlays, 'status', 'overlay_status');
      relay(overlays, 'shown', 'shown');
      on(stateStore, 'history_cleared', () => send(HISTORY_CLEARED));
    }

    Object.assign(ws.data as any, {
      isOverlay,
      isPreview,
      client,
      cleanup: () => {
        for (const off of offs) off();
        if (isOverlay) overlays.leave(client);
        else aiTranslator.local.leave(client);
      },
    });
    if (isOverlay && !isPreview) overlays.join(client, false);
  },

  message(ws, rawData) {
    try {
      const data: WsClientAction = typeof rawData === 'string' ? JSON.parse(rawData) : (rawData as any);
      if (!data || typeof data.type !== 'string') return;
      const { isOverlay, isPreview, client } = ws.data as any;

      if (data.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now(), clientTime: data.clientTime }));
        return;
      }
      if (isOverlay) {
        if (data.type === 'hello' && !isPreview) overlays.join(client, data.obs === true);
        if (data.type === 'shown') overlays.shown(data, isPreview);
        return;
      }

      switch (data.type) {
        case 'hello':
          if (data.local === 'ready' || data.local === 'needs_download' || data.local === 'unsupported') {
            aiTranslator.local.report(client, data.local);
          }
          break;

        case 'transcript_chunk': {
          const text = sanitizeText(data.text);
          if (text) {
            void aiTranslator.handleTranscriptChunk(text, data.isFinal !== false, {
              id: sanitizeText(data.id, 100) || undefined,
              seq: Number.isInteger(data.seq) ? data.seq : undefined,
              clientTime: Number.isFinite(data.clientTime) ? data.clientTime : undefined,
              translations: sanitizeTranslations(data.translations),
            });
          }
          break;
        }

        case 'translate_result':
          aiTranslator.local.answer(data.requestId, data.target, sanitizeText(data.text));
          break;

        case 'update_style':
          if (data.payload && typeof data.payload === 'object') stateStore.updateStyle(data.payload);
          break;

        case 'update_language':
          if (data.payload && typeof data.payload === 'object') {
            const before = stateStore.getLanguage().aiEngine;
            const after = stateStore.updateLanguage(data.payload).aiEngine;
            if (before !== after) {
              aiTranslator.resetStatus();
              aiTranslator.warmUp();
            }
          }
          break;

        case 'apply_preset':
          if (typeof data.presetId === 'string') stateStore.applyPreset(data.presetId);
          break;

        case 'update_glossary':
          if (Array.isArray(data.payload)) stateStore.updateGlossary(data.payload);
          break;

        case 'hide_subtitles':
          stateStore.hideSubtitles();
          break;

        case 'clear_subtitles':
          stateStore.clearSubtitles();
          break;
      }
    } catch (err) {
      console.warn('[WebSocket] Ignored a message that could not be read:', (err as Error).message);
    }
  },

  close(ws) {
    (ws.data as any)?.cleanup?.();
  },
});
