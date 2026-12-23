import type { Phrase } from '../types';

/** The buttons that come with the studio. Worded so that anybody can say them. */
export const FIRST_PHRASES: Phrase[] = [
  { id: 'hello', th: 'สวัสดีทุกคน!', ja: 'こんにちは！', en: 'Hello everyone!' },
  { id: 'thanks', th: 'ขอบคุณมากเลยนะ!', ja: 'ありがとうございます！', en: 'Thank you so much!' },
  { id: 'done', th: 'ขอบคุณสำหรับวันนี้นะ', ja: 'お疲れ様でした！', en: 'Thanks for today!' },
  { id: 'won', th: 'เย้! ชนะแล้ว!', ja: 'やったー！勝った！', en: 'Yay! We won!' },
  { id: 'lol', th: '55555+ ขำมาก', ja: '草ｗｗｗ', en: 'LOL so funny!' },
  { id: 'cute', th: 'น่ารักมากเลย!', ja: 'かわいい！', en: 'So cute!' },
  { id: 'help', th: 'ช่วยด้วย!', ja: '助けてー！', en: 'Help me please!' },
  { id: 'nice', th: 'เล่นดีมาก GG!', ja: 'ナイスプレイ！GG！', en: 'Nice play! Good game!' },
];

const LANGS = ['th', 'ja', 'en'] as const;

/**
 * What a phrase button sends: the text in the language being spoken, or in the first one there is, and
 * the translations only when none of the shown languages is missing. Otherwise the translator makes them.
 */
export function sayPhrase(phrase: Phrase, source: string, targets: string[]): { text: string; sourceLang: string; translations?: Record<string, string> } | null {
  const have = (l: string) => phrase[l as 'th']?.trim() || undefined;
  const sourceLang = have(source) ? source : LANGS.find(have);
  if (!sourceLang) return null;
  const line = { text: have(sourceLang)!, sourceLang };
  if (targets.some((l) => l !== sourceLang && !have(l))) return line;
  return { ...line, translations: Object.fromEntries(LANGS.filter(have).map((l) => [l, have(l)!])) };
}
