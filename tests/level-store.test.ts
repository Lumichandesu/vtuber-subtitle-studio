import { describe, it, expect } from 'bun:test';
import { createLevelStore, meterPercent } from '../src-ui/hooks/levelStore';

describe('mic level store', () => {
  it('scales and caps the meter like the studio shows it', () => {
    expect(meterPercent(0)).toBe(0);
    expect(meterPercent(0.1)).toBeCloseTo(35);
    expect(meterPercent(1)).toBe(100);
    expect(meterPercent(-1)).toBe(0);
  });

  it('tells listeners only when the shown percent or the talking badge changes', () => {
    const store = createLevelStore();
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.set(0.1, true); // 35%, talking
    expect(calls).toBe(1);
    store.set(0.1005, true); // still 35%
    store.set(0.1001, true);
    expect(calls).toBe(1);
    store.set(0.1005, false); // badge off
    expect(calls).toBe(2);
    store.set(0.2, false); // 70%
    expect(calls).toBe(3);
    expect(store.get()).toEqual({ level: 0.2, percent: meterPercent(0.2), speaking: false });
    off();
    store.set(0, false);
    expect(calls).toBe(3);
  });

  it('keeps the same snapshot object between changes, as useSyncExternalStore needs', () => {
    const store = createLevelStore();
    store.set(0.05, true);
    const a = store.get();
    store.set(0.0501, true);
    expect(store.get()).toBe(a);
  });
});
