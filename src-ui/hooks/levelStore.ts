/**
 * The microphone level, read every animation frame, kept outside React state.
 *
 * Holding it in App state re-rendered the whole studio on every frame while recording
 * (60 times a second, more on high refresh screens). Only the level meter subscribes to
 * this store, and it is told only when what it shows changes: the whole percent or the
 * talking badge.
 */
export interface LevelSnapshot {
  /** Mic level, 0..1. */
  level: number;
  /** Meter fill, 0..100, as shown (level × 350, capped). */
  percent: number;
  /** Whether the level is above the voice gate. */
  speaking: boolean;
}

export interface LevelStore {
  get: () => LevelSnapshot;
  set: (level: number, speaking: boolean) => void;
  subscribe: (listener: () => void) => () => void;
}

export const METER_SCALE = 350;

export function meterPercent(level: number): number {
  return Math.min(100, Math.max(0, level * METER_SCALE));
}

export function createLevelStore(): LevelStore {
  let snapshot: LevelSnapshot = { level: 0, percent: 0, speaking: false };
  const listeners = new Set<() => void>();
  return {
    get: () => snapshot,
    set(level, speaking) {
      const percent = meterPercent(level);
      if (Math.round(percent) === Math.round(snapshot.percent) && speaking === snapshot.speaking) return;
      snapshot = { level, percent, speaking };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
