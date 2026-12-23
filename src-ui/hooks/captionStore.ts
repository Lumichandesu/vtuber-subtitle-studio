/**
 * The lines on screen and how fast they came, kept outside React state.
 *
 * They change several times a second while someone talks. Held in the state of the whole studio they had
 * every part of it drawn again each time; now only the parts that show them follow. While the window is
 * hidden or covered, as it is behind a game, nothing is drawn at all: it catches up when it is seen again.
 */
import { useSyncExternalStore } from 'react';
import type { SubtitlePayload } from '../types';

/** Lines kept in the studio's list. The program keeps the whole session for export. */
const HISTORY_SHOWN = 100;

/** Measured on the newest line, in ms from the moment the browser heard it. */
export interface Latency {
  /** Until the spoken words were on the overlay. */
  spoken?: number;
  /** Until the finished translation was on the overlay. */
  translated?: number;
}

export interface Captions {
  latest: SubtitlePayload | null;
  /** The newest ones, oldest first. */
  history: SubtitlePayload[];
  /** All lines of this stream, the ones not in the list included. */
  total: number;
  latency: Latency;
}

export interface CaptionStore {
  get: () => Captions;
  subscribe: (listener: () => void) => () => void;
  /** What the program still knows when the window opens. */
  load: (history: SubtitlePayload[], total: number) => void;
  line: (line: SubtitlePayload) => void;
  measured: (latency: Latency) => void;
  hide: () => void;
  clear: () => void;
}

/** `hidden` says whether nobody can see the page; `onSeen` is told when that ends. */
export function createCaptionStore(hidden: () => boolean, onSeen: (fn: () => void) => void): CaptionStore {
  let now: Captions = { latest: null, history: [], total: 0, latency: {} };
  let missed = false;
  const listeners = new Set<() => void>();
  const tell = () => { for (const l of listeners) l(); };
  onSeen(() => {
    if (!missed) return;
    missed = false;
    tell();
  });
  const change = (part: Partial<Captions>) => {
    now = { ...now, ...part };
    if (hidden()) missed = true;
    else tell();
  };
  return {
    get: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load: (history, total) => change({ history: history.slice(-HISTORY_SHOWN), total }),
    line(line) {
      const { history } = now;
      // Nearly always the newest one.
      const at = history.findLastIndex((s) => s.id === line.id);
      const next = at < 0 ? [...history.slice(-(HISTORY_SHOWN - 1)), line] : history.with(at, line);
      change({ latest: line, history: next, total: now.total + (at < 0 ? 1 : 0) });
    },
    measured: (latency) => change({ latency: { ...now.latency, ...latency } }),
    hide: () => change({ latest: null }),
    clear: () => change({ history: [], total: 0 }),
  };
}

export const captionStore = createCaptionStore(
  () => document.hidden,
  // There is no document in the tests.
  (fn) => globalThis.document?.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); }),
);

/** One part of it. The component is drawn again only when that part changes. */
export function useCaptions<T>(pick: (c: Captions) => T): T {
  const get = () => pick(captionStore.get());
  return useSyncExternalStore(captionStore.subscribe, get, get);
}
