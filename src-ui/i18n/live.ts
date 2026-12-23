import type { UILang } from './translations';

/** Words for what is used while the stream is on: keys behind the game, hidden words, phrases, the last stream. */
export interface LiveText {
  tab: string;
  keys: {
    title: string; desc: string; mic: string; micDesc: string; hide: string; hideDesc: string;
    set: string; press: string; clear: string; taken: string; needsModifier: string; example: string;
  };
  hidden: { title: string; desc: string; placeholder: string; add: string; remove: string; empty: string; hint: string };
  phrases: {
    edit: string; title: string; desc: string; add: string; remove: string; reset: string; done: string;
    /** In the box of a language that the translator will fill in. */
    auto: string; empty: string; lang: Record<UILang, string>;
  };
  before: { title: string; lines: (n: number) => string };
  place: { title: string; top: string; bottom: string; left: string; center: string; right: string };
  silent: string;
}

export const LIVE_TEXT: Record<UILang, LiveText> = {
  th: {
    tab: 'ระหว่างไลฟ์',
    keys: {
      title: 'ปุ่มลัดที่กดได้ตอนอยู่ในเกม',
      desc: 'ยังไม่ตั้งไว้ให้ จะได้ไม่ไปแย่งปุ่มของเกม',
      mic: 'เปิดหรือปิดไมค์', micDesc: 'ปิดแล้วซับหยุดทันที',
      hide: 'เอาซับลงจากจอ', hideDesc: 'ใช้ตอนซับขึ้นผิดหรือหลุดพูดอะไรไป',
      set: 'ตั้งปุ่ม', press: 'กดปุ่มที่ต้องการ', clear: 'ไม่ใช้ปุ่มนี้',
      taken: 'โปรแกรมอื่นใช้ปุ่มนี้อยู่ ลองปุ่มอื่น',
      needsModifier: 'ตัวอักษรกับตัวเลขต้องกดคู่กับ Ctrl หรือ Alt',
      example: 'เช่น Ctrl+Alt+M หรือ F9',
    },
    hidden: {
      title: 'คำที่ห้ามขึ้นจอ',
      desc: 'เช่น ชื่อจริง ชื่อโรงเรียน หรือคำที่แพลตฟอร์มห้าม คำพวกนี้จะกลายเป็น *** ทั้งบนจอ ในคำแปล และในไฟล์ซับ',
      placeholder: 'พิมพ์ทีละคำ', add: 'เพิ่มคำ', remove: 'เอาคำนี้ออก', empty: 'ยังไม่มีคำที่ซ่อนไว้',
      hint: 'ถ้าคำนั้นเขียนได้หลายแบบ เช่น สมชาย กับ Somchai ให้ใส่ทุกแบบ',
    },
    phrases: {
      edit: 'แก้ประโยค', title: 'ประโยคลัดของคุณ', desc: 'ช่องที่เว้นว่างไว้ ตัวแปลจะแปลให้ตอนกด',
      add: 'เพิ่มประโยค', remove: 'ลบประโยคนี้', reset: 'กลับไปใช้ชุดเดิม', done: 'เสร็จแล้ว',
      auto: 'แปลให้เอง', empty: 'ยังไม่มีประโยค กดเพิ่มประโยคได้เลย', lang: { th: 'ไทย', ja: 'ญี่ปุ่น', en: 'อังกฤษ' },
    },
    before: { title: 'ซับของสตรีมก่อนหน้า', lines: (n) => `${n.toLocaleString('th')} บรรทัด` },
    place: { title: 'ตำแหน่งบนจอ', top: 'บน', bottom: 'ล่าง', left: 'ซ้าย', center: 'กลาง', right: 'ขวา' },
    silent: 'ยังไม่มีเสียงเข้าไมค์เลย ลองพูดดู ถ้ายังไม่มา ดูว่าปิดเสียงที่ตัวไมค์ไว้หรือเลือกไมค์ผิดตัว',
  },
  ja: {
    tab: '配信中',
    keys: {
      title: 'ゲーム中も使えるキー',
      desc: 'ゲームのキーとぶつからないよう、最初は未設定です',
      mic: 'マイクのオン・オフ', micDesc: 'オフにすると字幕もすぐ止まります',
      hide: '字幕を画面から消す', hideDesc: '聞き間違いや、うっかり言ってしまったときに',
      set: 'キーを決める', press: '使いたいキーを押す', clear: 'このキーを使わない',
      taken: 'ほかのアプリが使っているキーです。別のキーにしてください',
      needsModifier: '文字と数字は Ctrl か Alt と一緒に押してください',
      example: '例: Ctrl+Alt+M、F9',
    },
    hidden: {
      title: '画面に出さない言葉',
      desc: '本名、学校名、禁止ワードなど。画面でも翻訳でも字幕ファイルでも *** になります',
      placeholder: '一語ずつ入力', add: '追加', remove: 'この言葉を外す', empty: '隠している言葉はまだありません',
      hint: '田中・たなか・Tanaka のように書き方が複数ある場合は、すべて追加してください',
    },
    phrases: {
      edit: '編集', title: '自分の定型句', desc: '空欄の言語は、押したときに自動で翻訳します',
      add: '追加', remove: 'この定型句を削除', reset: '最初のセットに戻す', done: '完了',
      auto: '自動で翻訳', empty: '定型句はまだありません。「追加」を押してください', lang: { th: 'タイ語', ja: '日本語', en: '英語' },
    },
    before: { title: '前回の配信の字幕', lines: (n) => `${n.toLocaleString('ja')} 行` },
    place: { title: '画面での位置', top: '上', bottom: '下', left: '左', center: '中央', right: '右' },
    silent: 'マイクにまだ音が入っていません。何か話してみて、それでも入らなければマイク本体のミュートか、選んだマイクを確認してください',
  },
  en: {
    tab: 'On stream',
    keys: {
      title: 'Keys that work inside a game',
      desc: 'None is set at first, so your game loses no key',
      mic: 'Mic on or off', micDesc: 'Off stops the subtitles at once',
      hide: 'Take subtitles off the screen', hideDesc: 'For a wrong subtitle, or something you should not have said',
      set: 'Set a key', press: 'Press the key you want', clear: 'Stop using this key',
      taken: 'Another program uses this key. Try a different one',
      needsModifier: 'Letters and digits need Ctrl or Alt with them',
      example: 'Such as Ctrl+Alt+M or F9',
    },
    hidden: {
      title: 'Words that never go on screen',
      desc: 'Your real name, your school, words the platform bans. They turn into *** on screen, in translations and in the subtitle file',
      placeholder: 'One word at a time', add: 'Add', remove: 'Take this word out', empty: 'No hidden words yet',
      hint: 'If a word is written in more than one way, such as Somchai and สมชาย, add each one',
    },
    phrases: {
      edit: 'Edit', title: 'Your quick phrases', desc: 'A language left empty is translated when you press the button',
      add: 'Add a phrase', remove: 'Delete this phrase', reset: 'Back to the first set', done: 'Done',
      auto: 'Translated for you', empty: 'No phrases yet. Press Add a phrase', lang: { th: 'Thai', ja: 'Japanese', en: 'English' },
    },
    before: { title: 'Subtitles of your last stream', lines: (n) => `${n.toLocaleString('en')} lines` },
    place: { title: 'Place on screen', top: 'Top', bottom: 'Bottom', left: 'Left', center: 'Middle', right: 'Right' },
    silent: 'No sound has come from the mic yet. Say something, and if nothing changes, check its mute switch and whether the right mic is picked',
  },
};
