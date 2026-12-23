import { describe, expect, test } from 'bun:test';
import { readHotkey } from '../src-ui/lib/hotkey';
import { FIRST_PHRASES, sayPhrase } from '../src-ui/lib/phrases';
import { LIVE_TEXT } from '../src-ui/i18n/live';

const press = (code: string, held = '') => readHotkey({ code, ctrlKey: held.includes('c'), altKey: held.includes('a'), shiftKey: held.includes('s'), metaKey: held.includes('w') });

describe('keys that work behind a game', () => {
  test('are named as the program reads them', () => {
    expect(press('KeyM', 'ca')).toEqual({ keys: 'Ctrl+Alt+M' });
    expect(press('Digit7', 'as')).toEqual({ keys: 'Alt+Shift+7' });
    expect(press('F9')).toEqual({ keys: 'F9' });
    expect(press('F24', 's')).toEqual({ keys: 'Shift+F24' });
    expect(press('Numpad3')).toEqual({ keys: 'Num3' });
    expect(press('PageUp')).toEqual({ keys: 'PageUp' });
  });
  test('wait for the whole combination and never take a plain letter', () => {
    for (const code of ['ControlLeft', 'AltRight', 'ShiftLeft', 'MetaLeft']) expect(press(code, 'c')).toBeNull();
    expect(press('KeyL', 'w')).toBeNull();
    for (const [code, held] of [['KeyM', ''], ['KeyM', 's'], ['Digit1', ''], ['Delete', 's'], ['Space', 'c'], ['F25', '']]) expect(press(code, held)).toEqual({ wrong: true });
  });
});

describe('phrase buttons', () => {
  test('bring their own translations', () => {
    expect(sayPhrase(FIRST_PHRASES[0], 'ja', ['th', 'en'])).toEqual({ text: 'こんにちは！', sourceLang: 'ja', translations: { th: 'สวัสดีทุกคน!', ja: 'こんにちは！', en: 'Hello everyone!' } });
  });
  test('leave to the translator what is missing', () => {
    expect(sayPhrase({ id: 'a', th: 'มาแล้ว', en: ' ' }, 'th', ['ja', 'en'])).toEqual({ text: 'มาแล้ว', sourceLang: 'th' });
    expect(sayPhrase({ id: 'a', th: 'มาแล้ว', en: 'I am here' }, 'th', ['en'])?.translations).toEqual({ th: 'มาแล้ว', en: 'I am here' });
  });
  test('are said in the language they have', () => {
    expect(sayPhrase({ id: 'a', en: 'BRB' }, 'ja', ['th', 'en'])).toEqual({ text: 'BRB', sourceLang: 'en' });
    expect(sayPhrase({ id: 'a' }, 'ja', ['th'])).toBeNull();
  });
  test('come in every language', () => {
    for (const p of FIRST_PHRASES) expect([p.th, p.ja, p.en].every((x) => x?.trim())).toBe(true);
    expect(new Set(FIRST_PHRASES.map((p) => p.id)).size).toBe(FIRST_PHRASES.length);
  });
});

test('every language has the same words', () => {
  const shape = (v: unknown): unknown => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v);
  expect(shape(LIVE_TEXT.ja)).toEqual(shape(LIVE_TEXT.th));
  expect(shape(LIVE_TEXT.en)).toEqual(shape(LIVE_TEXT.th));
});
