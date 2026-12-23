export type UILang = 'th' | 'ja' | 'en';

export interface TranslationDictionary {
  appTitle: string;
  talkingBadge: string;
  testMicBtn: string;
  stopMicBtn: string;
  selectMic: string;
  defaultMic: string;
  rescan: string;
  rescanTitle: string;
  vuLevel: string;
  slangDictBtn: string;
  sourceLangLabel: string;
  targetLangLabel: string;
  presetsLabel: string;
  fontPickerLabel: string;
  fontCatAll: string;
  fontCatJp: string;
  fontCatTh: string;
  fontCatEn: string;
  fontCatLocal: string;
  fontSourceLocal: string;
  fontSourceOnline: string;
  sizeGroupLabel: string;
  colorGroupLabel: string;
  displayGroupLabel: string;
  mainFontSize: string;
  transFontSize: string;
  strokeWidth: string;
  glowBlur: string;
  colorMain: string;
  colorTh: string;
  colorEn: string;
  colorGlow: string;
  autoFade: string;
  persistent: string;
  showSource: string;
  showRomaji: string;
  previewBgLabel: string;
  bgDark: string;
  bgGreen: string;
  bgGrid: string;
  bgStreamer: string;
  inputPlaceholder: string;
  broadcastBtn: string;

  soundboardTitle: string;
  soundboardSub: string;

  historyTitle: string;
  linesInMemory: string;
  noHistory: string;
  exportSrtTitle: string;
  exportVttTitle: string;
  copyLine: string;

  step4Btn: string;
  overlayUrlLabel: string;
  copyUrlBtn: string;
  copiedUrlBtn: string;
  doneBtn: string;
  closeBtn: string;

  proEditionLabel: string;
  freeEditionLabel: string;
  viewProGumroad: string;
  proModalTitle: string;
  proModalSubtitle: string;
  proFeature1Title: string;
  proFeature1Desc: string;
  proFeature2Title: string;
  proFeature2Desc: string;
  proFeature3Title: string;
  proFeature3Desc: string;
  proFeature4Title: string;
  proFeature4Desc: string;
  proFeature5Title: string;
  proFeature5Desc: string;
  manualBtn: string;
  zoomPicture: string;
  buyOnGumroad: string;
  oneLangInFree: string;
  glossaryModalTitle: string;
  glossaryModalDesc: string;
  glossaryEmpty: string;
  glossaryLangLabel: string;
  removeTerm: string;
  addTermBtn: string;
  sourcePatternPlaceholder: string;
  replacementPlaceholder: string;

  uiLanguageLabel: string;
  themeToLight: string;
  themeToDark: string;
}

export const UI_TRANSLATIONS: Record<UILang, TranslationDictionary> = {
  th: {
    appTitle: 'VTuber Subtitle Studio',
    talkingBadge: 'กำลังพูด',
    testMicBtn: 'เริ่มฟังไมค์',
    stopMicBtn: 'หยุดไมค์',
    selectMic: 'ไมโครโฟน',
    defaultMic: 'ไมค์เริ่มต้นของระบบ',
    rescan: 'สแกนใหม่',
    rescanTitle: 'ค้นหาอุปกรณ์เสียงที่เสียบอยู่อีกครั้ง',
    vuLevel: 'ระดับเสียง',
    slangDictBtn: 'พจนานุกรมคำเฉพาะ',
    sourceLangLabel: 'ภาษาที่คุณพูด',
    targetLangLabel: 'แสดงคำแปลเป็น',
    presetsLabel: 'พรีเซ็ต',
    fontPickerLabel: 'ฟอนต์',
    fontCatAll: 'ทั้งหมด',
    fontCatJp: 'ญี่ปุ่น',
    fontCatTh: 'ไทย',
    fontCatEn: 'อังกฤษ',
    fontCatLocal: 'ในเครื่อง',
    fontSourceLocal: 'ในเครื่อง',
    fontSourceOnline: 'ออนไลน์',
    sizeGroupLabel: 'ขนาดและขอบ',
    colorGroupLabel: 'สี',
    displayGroupLabel: 'การแสดงผล',
    mainFontSize: 'ขนาดข้อความหลัก',
    transFontSize: 'ขนาดคำแปล',
    strokeWidth: 'ความหนาขอบ',
    glowBlur: 'แสงเรือง',
    colorMain: 'ข้อความหลัก',
    colorTh: 'ภาษาไทย (TH)',
    colorEn: 'ภาษาอื่น (EN/JP)',
    colorGlow: 'สีแสงเรือง',
    autoFade: 'ซ่อนอัตโนมัติหลัง',
    persistent: 'ค้างไว้',
    showSource: 'แสดงประโยคต้นฉบับ',
    showRomaji: 'แสดงโรมันจิ',
    previewBgLabel: 'พื้นหลังตัวอย่าง',
    bgDark: 'มืด',
    bgGreen: 'กรีนสกรีน',
    bgGrid: 'ตาราง',
    bgStreamer: 'จอเกม',
    inputPlaceholder: 'พิมพ์ข้อความเพื่อส่งขึ้นจอและดูคำแปล',
    broadcastBtn: 'ส่งขึ้นจอ',

    soundboardTitle: 'ปุ่มประโยคลัด',
    soundboardSub: 'กดครั้งเดียว ส่งคำแปลขึ้น OBS ทันที',

    historyTitle: 'ประวัติคำพูด',
    linesInMemory: 'บรรทัด',
    noHistory: 'ยังไม่มีประวัติ ลองพูดผ่านไมค์เพื่อเริ่มบันทึก',
    exportSrtTitle: 'ดาวน์โหลด .SRT สำหรับ Premiere Pro / DaVinci Resolve',
    exportVttTitle: 'ดาวน์โหลด .VTT (WebVTT)',
    copyLine: 'คัดลอกบรรทัดนี้',

    step4Btn: 'เชื่อมต่อ OBS',
    overlayUrlLabel: 'URL สำหรับ Browser Source',
    copyUrlBtn: 'คัดลอก URL',
    copiedUrlBtn: 'คัดลอกแล้ว',
    doneBtn: 'เสร็จแล้ว',
    closeBtn: 'ปิด',

    proEditionLabel: 'PRO',
    freeEditionLabel: 'FREE',
    viewProGumroad: 'ดูฟีเจอร์ PRO',
    proModalTitle: 'VTuber Subtitle Studio PRO',
    proModalSubtitle: 'ปลดล็อกทุกฟีเจอร์สำหรับสตรีมเมอร์และ VTuber',
    proFeature1Title: 'แปลสองภาษาพร้อมกัน',
    proFeature1Desc: 'พูดประโยคเดียว ขึ้นจอทั้งญี่ปุ่น [JP] และอังกฤษ [EN] พร้อมกันบน OBS',
    proFeature2Title: 'ปรับเสียงแบบสตูดิโอ',
    proFeature2Desc: 'ตัดเสียงทุ้ม เน้นเสียงพยัญชนะ และปรับระดับเสียงให้เท่ากันก่อนถอดเสียง',
    proFeature3Title: 'ส่งออกซับ VOD (.SRT / .VTT)',
    proFeature3Desc: 'เก็บไทม์ไลน์คำพูดทั้งสตรีม ส่งออกไปตัดคลิปไฮไลต์ลง YouTube ได้ทันที',
    proFeature4Title: 'พจนานุกรมคำเฉพาะและปุ่มประโยคลัด',
    proFeature4Desc: 'กำหนดคำเฉพาะของช่อง และยิงประโยคขึ้นจอได้ในคลิกเดียว',
    proFeature5Title: 'ใช้ API key ของตัวเอง',
    proFeature5Desc: 'แปลด้วย Google Gemini, Google Cloud หรือ OpenAI ด้วยคีย์ของคุณ เก็บในเครื่องเท่านั้น',
    manualBtn: 'คู่มือ',
    zoomPicture: 'กดเพื่อดูภาพใหญ่',
    buyOnGumroad: 'ซื้อรุ่น PRO บน Gumroad',
    oneLangInFree: 'รุ่นฟรีเลือกได้ 1 ภาษา',
    glossaryModalTitle: 'พจนานุกรมคำเฉพาะของช่อง',
    glossaryModalDesc: 'กำหนดคำสแลง ชื่อแฟนด้อม หรือชื่อเล่น ให้แปลตรงตามที่ต้องการบน OBS',
    glossaryEmpty: 'ยังไม่มีคำศัพท์ เพิ่มคำแรกด้านบนได้เลย',
    glossaryLangLabel: 'ภาษาปลายทาง',
    removeTerm: 'ลบคำนี้',
    addTermBtn: 'เพิ่มคำ',
    sourcePatternPlaceholder: 'คำที่พูด เช่น 草, てぇてぇ, GG',
    replacementPlaceholder: 'แปลเป็น เช่น 55555+',

    uiLanguageLabel: 'ภาษาของหน้าจอ',
    themeToLight: 'สลับเป็นธีมสว่าง',
    themeToDark: 'สลับเป็นธีมมืด',
  },

  ja: {
    appTitle: 'VTuber Subtitle Studio',
    talkingBadge: '発話中',
    testMicBtn: 'マイクを開始',
    stopMicBtn: 'マイクを停止',
    selectMic: 'マイク',
    defaultMic: 'システムの既定のマイク',
    rescan: '再スキャン',
    rescanTitle: '接続中のオーディオデバイスを再検索',
    vuLevel: '入力レベル',
    slangDictBtn: '用語辞書',
    sourceLangLabel: '話す言語',
    targetLangLabel: '翻訳の表示言語',
    presetsLabel: 'プリセット',
    fontPickerLabel: 'フォント',
    fontCatAll: 'すべて',
    fontCatJp: '日本語',
    fontCatTh: 'タイ語',
    fontCatEn: '英語',
    fontCatLocal: 'ローカル',
    fontSourceLocal: 'ローカル',
    fontSourceOnline: 'オンライン',
    sizeGroupLabel: 'サイズと縁取り',
    colorGroupLabel: '色',
    displayGroupLabel: '表示',
    mainFontSize: 'メイン文字サイズ',
    transFontSize: '翻訳文字サイズ',
    strokeWidth: '縁取りの太さ',
    glowBlur: '発光',
    colorMain: 'メインテキスト',
    colorTh: 'タイ語 (TH)',
    colorEn: 'その他の言語 (EN/JP)',
    colorGlow: '発光色',
    autoFade: '自動で消えるまで',
    persistent: '表示し続ける',
    showSource: '原文を表示',
    showRomaji: 'ローマ字を表示',
    previewBgLabel: 'プレビュー背景',
    bgDark: 'ダーク',
    bgGreen: 'グリーンバック',
    bgGrid: 'グリッド',
    bgStreamer: 'ゲーム画面',
    inputPlaceholder: 'テキストを入力して画面に送信',
    broadcastBtn: '送信',

    soundboardTitle: '定型句ボタン',
    soundboardSub: 'ワンクリックで OBS に字幕を送信',

    historyTitle: '発言履歴',
    linesInMemory: '行',
    noHistory: '履歴はまだありません。マイクで話すと記録されます',
    exportSrtTitle: 'Premiere Pro / DaVinci Resolve 用 .SRT をダウンロード',
    exportVttTitle: '.VTT (WebVTT) をダウンロード',
    copyLine: 'この行をコピー',

    step4Btn: 'OBS に接続',
    overlayUrlLabel: 'ブラウザソース用 URL',
    copyUrlBtn: 'URL をコピー',
    copiedUrlBtn: 'コピーしました',
    doneBtn: '完了',
    closeBtn: '閉じる',

    proEditionLabel: 'PRO',
    freeEditionLabel: 'FREE',
    viewProGumroad: 'PRO の機能を見る',
    proModalTitle: 'VTuber Subtitle Studio PRO',
    proModalSubtitle: 'VTuber・配信者向けの全機能をアンロック',
    proFeature1Title: '2 言語同時翻訳',
    proFeature1Desc: '1 回話すだけで [日本語] と [英語] (またはタイ語) を OBS に同時表示',
    proFeature2Title: 'スタジオ音声調整',
    proFeature2Desc: '低い雑音を切り、子音を強め、音量をそろえてから文字にします',
    proFeature3Title: 'VOD 字幕エクスポート (.SRT / .VTT)',
    proFeature3Desc: '配信中の発言をすべて記録し、ワンクリックで切り抜き編集用に書き出し',
    proFeature4Title: '用語辞書と定型句ボタン',
    proFeature4Desc: 'チャンネル固有の用語を登録し、定型句をワンクリックで表示',
    proFeature5Title: '自分の API キーで翻訳',
    proFeature5Desc: 'Google Gemini、Google Cloud、OpenAI を自分のキーで使えます。キーはこの PC にだけ保存されます',
    manualBtn: '使い方',
    zoomPicture: '押すと大きく表示',
    buyOnGumroad: 'Gumroad で PRO 版を購入',
    oneLangInFree: '無料版は 1 言語まで',
    glossaryModalTitle: 'チャンネル用語辞書',
    glossaryModalDesc: 'スラングやファンネーム、愛称を思い通りの訳語に自動で置き換えます',
    glossaryEmpty: '用語はまだありません。上から最初の用語を追加してください',
    glossaryLangLabel: '翻訳先の言語',
    removeTerm: 'この用語を削除',
    addTermBtn: '追加',
    sourcePatternPlaceholder: '元の語 (例: 草, てぇてぇ, GG)',
    replacementPlaceholder: '置き換え後 (例: ｗｗｗ)',

    uiLanguageLabel: '表示言語',
    themeToLight: 'ライトテーマに切り替え',
    themeToDark: 'ダークテーマに切り替え',
  },

  en: {
    appTitle: 'VTuber Subtitle Studio',
    talkingBadge: 'Talking',
    testMicBtn: 'Start mic',
    stopMicBtn: 'Stop mic',
    selectMic: 'Microphone',
    defaultMic: 'Default system microphone',
    rescan: 'Rescan',
    rescanTitle: 'Look for connected audio devices again',
    vuLevel: 'Input level',
    slangDictBtn: 'Term dictionary',
    sourceLangLabel: 'You speak',
    targetLangLabel: 'Show translations in',
    presetsLabel: 'Presets',
    fontPickerLabel: 'Font',
    fontCatAll: 'All',
    fontCatJp: 'Japanese',
    fontCatTh: 'Thai',
    fontCatEn: 'English',
    fontCatLocal: 'Installed',
    fontSourceLocal: 'Installed',
    fontSourceOnline: 'Online',
    sizeGroupLabel: 'Size and outline',
    colorGroupLabel: 'Colours',
    displayGroupLabel: 'Display',
    mainFontSize: 'Main text size',
    transFontSize: 'Translation size',
    strokeWidth: 'Outline width',
    glowBlur: 'Glow',
    colorMain: 'Main text',
    colorTh: 'Thai (TH)',
    colorEn: 'Other languages (EN/JP)',
    colorGlow: 'Glow colour',
    autoFade: 'Hide after',
    persistent: 'Keep shown',
    showSource: 'Show original sentence',
    showRomaji: 'Show romaji',
    previewBgLabel: 'Preview background',
    bgDark: 'Dark',
    bgGreen: 'Green screen',
    bgGrid: 'Grid',
    bgStreamer: 'Game',
    inputPlaceholder: 'Type a message to send it on screen',
    broadcastBtn: 'Send',

    soundboardTitle: 'Quick phrases',
    soundboardSub: 'One click sends the line to OBS',

    historyTitle: 'Transcript history',
    linesInMemory: 'saved',
    noHistory: 'No history yet. Speak into your mic to start recording lines',
    exportSrtTitle: 'Download .SRT for Premiere Pro / DaVinci Resolve',
    exportVttTitle: 'Download .VTT (WebVTT)',
    copyLine: 'Copy this line',

    step4Btn: 'Connect to OBS',
    overlayUrlLabel: 'Browser Source URL',
    copyUrlBtn: 'Copy URL',
    copiedUrlBtn: 'Copied',
    doneBtn: 'Done',
    closeBtn: 'Close',

    proEditionLabel: 'PRO',
    freeEditionLabel: 'FREE',
    viewProGumroad: 'See PRO features',
    proModalTitle: 'VTuber Subtitle Studio PRO',
    proModalSubtitle: 'Unlock every feature for VTubers and streamers',
    proFeature1Title: 'Two languages at once',
    proFeature1Desc: 'Say one sentence and show both Japanese [JP] and English [EN] on OBS',
    proFeature2Title: 'Studio voice processing',
    proFeature2Desc: 'Cuts rumble, lifts consonants and evens the level before recognition',
    proFeature3Title: 'VOD subtitle export (.SRT / .VTT)',
    proFeature3Desc: 'Record the whole stream timeline and export it for highlight edits in one click',
    proFeature4Title: 'Term dictionary and quick phrases',
    proFeature4Desc: 'Add your channel terms and send ready-made lines in one click',
    proFeature5Title: 'Your own API key',
    proFeature5Desc: 'Translate with Google Gemini, Google Cloud or OpenAI on your own key, kept on your PC only',
    manualBtn: 'Manual',
    zoomPicture: 'Press for a larger picture',
    buyOnGumroad: 'Get PRO on Gumroad',
    oneLangInFree: 'Free edition: 1 language',
    glossaryModalTitle: 'Channel term dictionary',
    glossaryModalDesc: 'Replace slang, fandom names and nicknames with the exact translation you want on OBS',
    glossaryEmpty: 'No terms yet. Add your first one above',
    glossaryLangLabel: 'Target language',
    removeTerm: 'Remove this term',
    addTermBtn: 'Add',
    sourcePatternPlaceholder: 'Spoken term, e.g. 草, てぇてぇ, GG',
    replacementPlaceholder: 'Show as, e.g. LOL',

    uiLanguageLabel: 'Interface language',
    themeToLight: 'Switch to light theme',
    themeToDark: 'Switch to dark theme',
  },
};
