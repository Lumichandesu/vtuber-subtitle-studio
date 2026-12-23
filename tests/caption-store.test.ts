import { describe, expect, it } from 'bun:test';
import { createCaptionStore } from '../src-ui/hooks/captionStore';
import type { SubtitlePayload } from '../src-ui/types';

const line = (id: string, rawText = id): SubtitlePayload => ({ id, rawText, timestamp: 0, sourceLang: 'ja', targetLangs: [], translations: {}, isFinal: true });

function setup() {
  const page = { hidden: false, seen: () => {} };
  const store = createCaptionStore(() => page.hidden, (fn) => { page.seen = fn; });
  let told = 0;
  store.subscribe(() => told++);
  return { page, store, told: () => told };
}

describe('the lines in the studio', () => {
  it('a new version replaces its line and leaves the others as they are', () => {
    const { store } = setup();
    store.line(line('a'));
    store.line(line('b', 'one'));
    const [a] = store.get().history;
    store.line(line('b', 'one two'));
    expect(store.get().history.map((l) => l.rawText)).toEqual(['a', 'one two']);
    // The same object, so its row is not drawn again.
    expect(store.get().history[0]).toBe(a);
    expect(store.get().latest?.rawText).toBe('one two');
  });

  it('keeps the newest hundred', () => {
    const { store } = setup();
    for (let i = 0; i < 130; i++) store.line(line(`l${i}`));
    expect(store.get().history.length).toBe(100);
    expect(store.get().history[0].id).toBe('l30');
  });

  it('draws nothing while nobody can see it, and catches up once', () => {
    const { page, store, told } = setup();
    page.hidden = true;
    for (let i = 0; i < 20; i++) store.line(line('a', `word ${i}`));
    store.measured({ spoken: 5 });
    expect(told()).toBe(0);
    page.hidden = false;
    page.seen();
    page.seen();
    expect(told()).toBe(1);
    expect(store.get()).toMatchObject({ latest: { rawText: 'word 19' }, latency: { spoken: 5 } });
  });

  it('hiding keeps the list, clearing empties it', () => {
    const { store } = setup();
    store.line(line('a'));
    store.hide();
    expect([store.get().latest, store.get().history.length]).toEqual([null, 1]);
    store.clear();
    expect(store.get().history).toEqual([]);
  });
});
