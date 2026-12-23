import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { LocalTranslator, downloadOrder } from '../src-ui/lib/localTranslator';

/**
 * Chrome's Translator as it behaves in version 159: a pair that is not there yet needs a click, one
 * click is good for one pair, and a pair that was made once is "available" from then on.
 */
class FakeChrome {
  clicks = 0;
  made = new Set<string>();
  asked: string[] = [];
  finish: (() => void)[] = [];
  availability = async ({ sourceLanguage: s, targetLanguage: t }: any) => (this.made.has(`${s}>${t}`) ? 'available' : 'downloadable');
  create = ({ sourceLanguage: s, targetLanguage: t }: any) => {
    const key = `${s}>${t}`;
    const translator = { translate: async (text: string) => `${key}:${text}` };
    if (this.made.has(key)) return Promise.resolve(translator);
    if (this.clicks === 0) return Promise.reject(new DOMException('Requires a user gesture', 'NotAllowedError'));
    this.clicks = 0;
    this.asked.push(key);
    return new Promise((resolve) => this.finish.push(() => { this.made.add(key); resolve(translator); }));
  };
}

let chrome: FakeChrome;
let events: EventTarget;
const click = () => { chrome.clicks = 1; events.dispatchEvent(new Event('click')); };
const settle = () => Bun.sleep(2);
const g = globalThis as any;
const before = { Translator: g.Translator, window: g.window, localStorage: g.localStorage };

beforeEach(() => {
  chrome = new FakeChrome();
  events = new EventTarget();
  const kept = new Map<string, string>();
  g.Translator = chrome;
  g.window = events;
  g.localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) };
});
afterEach(() => Object.assign(g, before));

describe('the translator built into the browser', () => {
  it('asks first for the pair that brings the others along', () => {
    expect(downloadOrder([['ja', 'en'], ['ja', 'th']])).toEqual([['ja', 'th'], ['ja', 'en']]);
    expect(downloadOrder([['en', 'th'], ['en', 'ja']])).toEqual([['en', 'th'], ['en', 'ja']]);
  });

  it('downloads nothing before the user asks', async () => {
    const t = new LocalTranslator();
    await t.use('ja', ['th', 'en']);
    click();
    await settle();
    expect(t.getStatus()).toEqual({ state: 'needs_download', left: 2, of: 2 });
    expect(chrome.asked).toEqual([]);
  });

  it('takes one language per click and the rest with the clicks that follow', async () => {
    const t = new LocalTranslator();
    await t.use('ja', ['th', 'en']);
    chrome.clicks = 1;
    t.prepare();
    t.prepare(); // two buttons may ask on the same click
    await settle();
    expect(chrome.asked).toEqual(['ja>th']);
    expect(t.getStatus().state).toBe('downloading');
    chrome.finish[0]();
    await settle();
    // The first language works while the second waits for a click.
    expect(t.getStatus()).toEqual({ state: 'needs_download', left: 1, of: 2 });
    expect(t.usable).toBe(true);
    expect(await t.translate('ja', 'th', 'x')).toBe('ja>th:x');
    expect(t.translate('ja', 'en', 'x')).rejects.toThrow();
    click();
    chrome.finish[1]();
    await settle();
    expect(t.getStatus()).toEqual({ state: 'ready' });
    // Nothing is left to listen for.
    click();
    expect(chrome.asked).toEqual(['ja>th', 'ja>en']);
  });

  it('is ready at once the next time', async () => {
    chrome.made = new Set(['ja>th', 'ja>en']);
    const t = new LocalTranslator();
    await t.use('ja', ['th', 'en']);
    expect(t.getStatus()).toEqual({ state: 'ready' });
  });

  it('fetches a language picked later with the click that picked it', async () => {
    chrome.made = new Set(['ja>th']);
    const t = new LocalTranslator();
    await t.use('ja', ['th']);
    t.prepare();
    chrome.clicks = 1;
    await t.use('ja', ['th', 'en']);
    expect(chrome.asked).toEqual(['ja>en']);
  });

  it('makes a new one when the browser closed the old', async () => {
    chrome.made = new Set(['ja>th']);
    const t = new LocalTranslator();
    await t.use('ja', ['th']);
    const create = chrome.create;
    let made = 0;
    (t as any).made.set('ja>th', { translate: async () => { throw new DOMException('gone', 'InvalidStateError'); } });
    chrome.create = (o: any) => { made++; return create(o); };
    expect(await t.translate('ja', 'th', 'x')).toBe('ja>th:x');
    expect(made).toBe(1);
  });

  it('says so when the browser has none', async () => {
    g.Translator = undefined;
    const t = new LocalTranslator();
    await t.use('ja', ['th']);
    expect(t.getStatus()).toEqual({ state: 'unsupported' });
  });

  it('with a key in use starts nothing, but can stand in at once', async () => {
    chrome.made = new Set(['ja>th', 'ja>en']);
    let started = 0, closed = 0;
    const create = chrome.create;
    chrome.create = async (o: any) => { started++; return { ...((await create(o)) as object), destroy: () => { closed++; } }; };
    const t = new LocalTranslator();
    await t.use('ja', ['th', 'en'], true);
    expect([started, t.usable, t.getStatus()]).toEqual([0, true, { state: 'ready' }]);
    expect(await t.translate('ja', 'en', 'x')).toBe('ja>en:x');
    expect(started).toBe(1);
    // Back to the free one: both are started. To a key again: both are closed.
    await t.use('ja', ['th', 'en']);
    expect(started).toBe(2);
    await t.use('ja', ['th', 'en'], true);
    expect(closed).toBe(2);
  });

  it('tries a line again when the translator breaks, and gives up after a few times', async () => {
    chrome.made = new Set(['ja>en']);
    let broken = 3;
    chrome.create = async () => ({ translate: async (text: string) => { if (broken-- > 0) throw new Error('UnknownError'); return `ok:${text}`; } });
    const t = new LocalTranslator();
    await t.use('ja', ['en']);
    expect(await t.translate('ja', 'en', 'x')).toBe('ok:x');
    broken = 9;
    await expect(t.translate('ja', 'en', 'y')).rejects.toThrow('UnknownError');
    expect(broken).toBe(5);
  });

  it('keeps the next line waiting, not empty, while a broken translator is started again', async () => {
    chrome.made = new Set(['ja>en']);
    let broken = 1;
    chrome.create = async () => { await Bun.sleep(5); return { translate: async (text: string) => { if (broken-- > 0) throw new Error('UnknownError'); return `ok:${text}`; } }; };
    const t = new LocalTranslator();
    await t.use('ja', ['en']);
    const first = t.translate('ja', 'en', 'half');
    await Bun.sleep(2);
    expect(await Promise.all([first, t.translate('ja', 'en', 'whole')])).toEqual(['ok:half', 'ok:whole']);
  });

  it('closes what no chosen language needs any more', async () => {
    chrome.made = new Set(['ja>th', 'ja>en']);
    const closed: string[] = [];
    const create = chrome.create;
    chrome.create = async (o: any) => ({ ...((await create(o)) as object), destroy: () => { closed.push(o.targetLanguage); } });
    const t = new LocalTranslator();
    await t.use('ja', ['th', 'en']);
    await t.use('ja', ['en']);
    expect(closed).toEqual(['th']);
    expect(await t.translate('ja', 'en', 'x')).toBe('ja>en:x');
  });
});
