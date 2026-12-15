/**
 * Kana to Hepburn romaji. Kanji cannot be read without a dictionary, so a few common words
 * are listed whole and any other kanji is left as written.
 */

const WORDS: [string, string][] = [
  ['こんにちは', 'konnichiwa'], ['こんばんは', 'konbanwa'], ['皆さん', 'Minasan'], ['皆', 'Mina'], ['聞こえてますか', 'kikoetemasu ka'],
  ['お疲れ様', 'Otsukaresama'], ['配信', 'haishin'], ['助けて', 'Tasukete'],
];

const DIGRAPHS: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo', しゃ: 'sha', しゅ: 'shu', しょ: 'sho', しぇ: 'she',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho', ちぇ: 'che', にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo', みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo', ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo', じぇ: 'je', びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo', ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  てぃ: 'ti', でぃ: 'di', うぃ: 'wi', うぇ: 'we', うぉ: 'wo', ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo',
};

const MONO: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'wo', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゔ: 'vu',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o', ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa',
  '、': ', ', '。': '. ', '！': '!', '？': '?', '　': ' ', '「': '"', '」': '"',
};

const VOWELS = 'aeiou';

/** Katakana to hiragana, so one table serves both scripts. */
function toHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

export function toRomaji(input: string): string {
  let text = input;
  for (const [word, romaji] of WORDS) text = text.replaceAll(word, ` ${romaji} `);
  text = toHiragana(text);

  let out = '';
  let geminate = false;
  let afterN = false;
  for (let i = 0; i < text.length; i++) {
    const pair = text.slice(i, i + 2);
    let syllable: string | undefined = DIGRAPHS[pair];
    if (syllable) {
      i++;
    } else if (text[i] === 'っ') {
      geminate = true;
      continue;
    } else if (text[i] === 'ー') {
      // Long vowel mark: repeat the last vowel (ラーメン -> raamen).
      const last = out[out.length - 1];
      out += last && VOWELS.includes(last) ? last : '';
      continue;
    } else {
      syllable = MONO[text[i]] ?? text[i];
    }
    if (geminate) {
      geminate = false;
      if (/^[a-z]/.test(syllable) && !VOWELS.includes(syllable[0])) {
        out += syllable.startsWith('ch') ? 't' : syllable[0];
      }
    }
    // ん before a vowel or y is written n' so that きんえん is not read as きねん.
    if (afterN && /^[aeiouy]/.test(syllable)) out += "'";
    afterN = text[i] === 'ん';
    out += syllable;
  }
  return out.replace(/ {2,}/g, ' ').replace(/ ([,.!?])/g, '$1').trim();
}
