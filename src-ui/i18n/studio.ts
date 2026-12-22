import type { EngineErrorCode, ProviderId } from '../../src-server/services/engines/types';
import type { SpeechProblem } from '../hooks/useSpeech';
import type { UILang } from './translations';

/** Words for choosing a translator, entering a key and explaining what went wrong. */

interface ProviderText {
  name: string;
  tag: string;
  desc: string;
  steps: string[];
  linkText: string;
}

export interface StudioText {
  engineTitle: string;
  local: { name: string; tag: string; desc: string };
  localReady: string;
  localNeeds: string;
  localNeedsMore: string;
  localDownload: string;
  localDownloading: (percent: number) => string;
  localFailed: string;
  localUnsupported: string;
  orOwnKey: string;
  getChrome: string;
  localChecking: string;
  providers: Record<ProviderId, ProviderText>;
  keyLabel: string;
  keyPlaceholder: string;
  keySave: string;
  keyTesting: string;
  keySaved: (hint: string) => string;
  keyFromEnv: string;
  keyTest: string;
  keyRemove: string;
  keyWorks: (ms: number) => string;
  keyPlace: string;
  keyGet: string;
  showKey: string;
  hideKey: string;
  model: string;
  modelHint: (name: string) => string;
  liveToggle: string;
  liveToggleHint: string;
  errors: Record<EngineErrorCode, string>;
  fallbackNote: string;
  problems: Record<SpeechProblem, string>;
  savedAnyway: string;
}

export const STUDIO_TEXT: Record<UILang, StudioText> = {
  th: {
    engineTitle: 'ตัวแปล',
    local: { name: 'แปลในเครื่อง', tag: 'ฟรี ไม่ต้องใช้คีย์', desc: 'ตัวแปลที่มากับ Chrome เร็วที่สุด และข้อความไม่ออกจากเครื่อง' },
    localReady: 'พร้อมแปลแล้ว',
    localNeeds: 'ต้องดาวน์โหลดภาษาครั้งแรกครั้งเดียว หลังจากนั้นใช้ได้เลย',
    localNeedsMore: 'เหลืออีกหนึ่งภาษา กดอีกครั้งเพื่อโหลดต่อ',
    localDownload: 'ดาวน์โหลดตัวแปล',
    localDownloading: (p) => `กำลังดาวน์โหลด ${p}%`,
    localFailed: 'ดาวน์โหลดไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองอีกครั้ง',
    localUnsupported: 'เบราว์เซอร์นี้ยังแปลในเครื่องไม่ได้ ลง Google Chrome เวอร์ชันล่าสุด แล้วปิดโปรแกรมและเปิดใหม่ โปรแกรมจะใช้ Chrome ให้เอง',
    orOwnKey: 'หรือเลือกบริการอื่นด้านบนแล้วใช้ API key ของตัวเอง',
    getChrome: 'โหลด Google Chrome',
    localChecking: 'กำลังตรวจตัวแปล',
    providers: {
      gemini: {
        name: 'Google Gemini',
        tag: 'คีย์ฟรี',
        desc: 'เข้าใจมุกและภาษาสตรีม แปลเป็นธรรมชาติ',
        steps: ['เปิดหน้า Google AI Studio แล้วล็อกอิน', 'กด Create API key แล้วคัดลอกคีย์', 'วางคีย์ตรงนี้แล้วกดบันทึก'],
        linkText: 'ขอคีย์ฟรีที่ Google AI Studio',
      },
      'google-cloud': {
        name: 'Google Cloud Translation',
        tag: 'ฟรี 500,000 ตัวอักษรต่อเดือน',
        desc: 'บริการทางการของ Google แปลไว แต่ต้องผูกบัตรกับ Google Cloud',
        steps: ['เปิดใช้ Cloud Translation API ในโปรเจกต์ที่ผูกบัตรแล้ว', 'ไปที่ Credentials แล้วสร้าง API key', 'วางคีย์ตรงนี้แล้วกดบันทึก'],
        linkText: 'เปิด Google Cloud Console',
      },
      openai: {
        name: 'OpenAI',
        tag: 'จ่ายตามที่ใช้',
        desc: 'แปลเป็นธรรมชาติ ต้องเติมเงินในบัญชี OpenAI ก่อน',
        steps: ['เปิดหน้า API keys ของ OpenAI แล้วล็อกอิน', 'กด Create new secret key แล้วคัดลอกคีย์', 'วางคีย์ตรงนี้แล้วกดบันทึก'],
        linkText: 'เปิดหน้า API keys ของ OpenAI',
      },
    },
    keyLabel: 'API key ของคุณ',
    keyPlaceholder: 'วางคีย์ที่นี่',
    keySave: 'ทดสอบแล้วบันทึก',
    keyTesting: 'กำลังทดสอบ',
    keySaved: (h) => `บันทึกคีย์แล้ว ลงท้ายด้วย ${h}`,
    keyFromEnv: 'ใช้คีย์จากตัวแปรระบบ',
    keyTest: 'ทดสอบ',
    keyRemove: 'ลบคีย์',
    keyWorks: (ms) => `ใช้ได้ แปลประโยคทดสอบใน ${ms} ms`,
    keyPlace: 'คีย์เก็บในเครื่องคุณเท่านั้น และไม่แสดงบน OBS',
    keyGet: 'วิธีขอคีย์',
    showKey: 'แสดงคีย์',
    hideKey: 'ซ่อนคีย์',
    model: 'ชื่อโมเดล',
    modelHint: (n) => `เว้นว่างไว้เพื่อใช้ ${n}`,
    liveToggle: 'แปลไปด้วยระหว่างพูด',
    liveToggleHint: 'ปิดไว้ถ้าอยากประหยัดโควตาคีย์ ซับจะแปลเมื่อจบประโยค',
    errors: {
      no_key: 'ยังไม่ได้ใส่คีย์',
      bad_key: 'คีย์นี้ใช้ไม่ได้ ลองคัดลอกใหม่ทั้งบรรทัด',
      not_enabled: 'คีย์ถูก แต่บัญชียังไม่ได้เปิดใช้บริการนี้หรือยังไม่ผูกบัตร',
      quota: 'โควตาหรือเงินในบัญชีหมดแล้ว',
      rate_limited: 'ส่งถี่เกินโควตา จะแปลเฉพาะตอนจบประโยคไปสักพัก',
      model_missing: 'ไม่พบโมเดลนี้ ลบชื่อโมเดลออกเพื่อใช้ค่าปกติ',
      offline: 'ต่ออินเทอร์เน็ตไม่ได้',
      timeout: 'บริการแปลตอบช้าเกินไป',
      server: 'บริการแปลมีปัญหาชั่วคราว ลองใหม่อีกครั้ง',
      bad_reply: 'บริการแปลตอบกลับมาไม่สมบูรณ์ ลองใหม่อีกครั้ง',
      no_local_translator: 'เครื่องนี้ยังแปลในเครื่องไม่ได้ ซับจะขึ้นเฉพาะคำที่พูด',
      local_not_ready: 'ยังไม่ได้ดาวน์โหลดตัวแปล ซับจะขึ้นเฉพาะคำที่พูด',
    },
    fallbackNote: 'ตอนนี้ใช้ตัวแปลในเครื่องแทนให้ก่อน',
    problems: {
      unsupported: 'เบราว์เซอร์นี้ฟังเสียงพูดไม่ได้ ให้เปิดด้วย Google Chrome หรือ Microsoft Edge',
      blocked: 'ไมค์ถูกบล็อกอยู่ กดรูปแม่กุญแจข้างที่อยู่เว็บ แล้วเลือกอนุญาตไมโครโฟน',
      no_mic: 'ไม่พบไมค์ เสียบไมค์แล้วลองอีกครั้ง',
      mic_busy: 'โปรแกรมอื่นใช้ไมค์อยู่ ปิดโปรแกรมนั้นหรือเลือกไมค์ตัวอื่น',
      network: 'ถอดเสียงไม่ได้เพราะอินเทอร์เน็ตหลุด กำลังลองต่อใหม่',
      language: 'เบราว์เซอร์นี้ยังฟังภาษานี้ไม่ได้ ลองเปิดด้วย Google Chrome',
    },
    savedAnyway: 'บันทึกคีย์ไว้ให้แล้ว',
  },
  ja: {
    engineTitle: '翻訳エンジン',
    local: { name: 'この PC で翻訳', tag: '無料・キー不要', desc: 'Chrome に入っている翻訳機能です。最も速く、文章は PC の外に出ません' },
    localReady: '翻訳できます',
    localNeeds: '初回だけ言語データのダウンロードが必要です',
    localNeedsMore: 'あと 1 言語です。もう一度押すと続けてダウンロードします',
    localDownload: '翻訳データをダウンロード',
    localDownloading: (p) => `ダウンロード中 ${p}%`,
    localFailed: 'ダウンロードできませんでした。ネット接続を確認してもう一度お試しください',
    localUnsupported: 'このブラウザでは PC 内翻訳が使えません。最新の Google Chrome を入れて、アプリを開き直してください。自動で Chrome を使います',
    orOwnKey: '上の別のサービスを選び、自分の API キーを使うこともできます',
    getChrome: 'Google Chrome を入手',
    localChecking: '翻訳機能を確認しています',
    providers: {
      gemini: {
        name: 'Google Gemini',
        tag: '無料キーあり',
        desc: '配信のノリや冗談まで自然に訳します',
        steps: ['Google AI Studio を開いてログイン', 'Create API key を押してキーをコピー', 'ここに貼り付けて保存'],
        linkText: 'Google AI Studio で無料キーを取得',
      },
      'google-cloud': {
        name: 'Google Cloud Translation',
        tag: '毎月 50 万文字まで無料',
        desc: 'Google 公式の翻訳サービス。速いですが、Google Cloud にカード登録が必要です',
        steps: ['請求先を設定したプロジェクトで Cloud Translation API を有効化', 'Credentials で API キーを作成', 'ここに貼り付けて保存'],
        linkText: 'Google Cloud Console を開く',
      },
      openai: {
        name: 'OpenAI',
        tag: '使った分だけ支払い',
        desc: '自然な翻訳。先に OpenAI アカウントへの入金が必要です',
        steps: ['OpenAI の API keys ページを開いてログイン', 'Create new secret key を押してキーをコピー', 'ここに貼り付けて保存'],
        linkText: 'OpenAI の API keys を開く',
      },
    },
    keyLabel: 'あなたの API キー',
    keyPlaceholder: 'キーを貼り付け',
    keySave: 'テストして保存',
    keyTesting: 'テスト中',
    keySaved: (h) => `保存済みのキー（末尾 ${h}）`,
    keyFromEnv: '環境変数のキーを使用中',
    keyTest: 'テスト',
    keyRemove: 'キーを削除',
    keyWorks: (ms) => `使えます。テスト文を ${ms} ms で翻訳しました`,
    keyPlace: 'キーはこの PC にだけ保存され、OBS には表示されません',
    keyGet: 'キーの取り方',
    showKey: 'キーを表示',
    hideKey: 'キーを隠す',
    model: 'モデル名',
    modelHint: (n) => `空欄なら ${n} を使います`,
    liveToggle: '話している途中も翻訳する',
    liveToggleHint: 'キーの利用量を抑えたいときはオフに。文が終わってから翻訳します',
    errors: {
      no_key: 'キーが未入力です',
      bad_key: 'このキーは使えません。行全体をコピーし直してください',
      not_enabled: 'キーは正しいですが、このサービスが有効になっていないか、請求先が未設定です',
      quota: '利用枠または残高がなくなりました',
      rate_limited: '回数制限に達しました。しばらくは文が終わったときだけ翻訳します',
      model_missing: 'モデルが見つかりません。モデル名を空欄に戻してください',
      offline: 'インターネットに接続できません',
      timeout: '翻訳サービスの応答が遅すぎます',
      server: '翻訳サービスに一時的な問題があります。もう一度お試しください',
      bad_reply: '翻訳サービスの応答が不完全でした。もう一度お試しください',
      no_local_translator: 'この PC では PC 内翻訳が使えません。話した言葉だけを表示します',
      local_not_ready: '翻訳データが未ダウンロードです。話した言葉だけを表示します',
    },
    fallbackNote: '今は PC 内翻訳で代用しています',
    problems: {
      unsupported: 'このブラウザは音声認識に対応していません。Google Chrome か Microsoft Edge で開いてください',
      blocked: 'マイクがブロックされています。アドレス欄の鍵マークからマイクを許可してください',
      no_mic: 'マイクが見つかりません。接続してもう一度お試しください',
      mic_busy: '別のアプリがマイクを使用中です。閉じるか、別のマイクを選んでください',
      network: 'ネット接続が切れて音声認識ができません。再接続しています',
      language: 'このブラウザはこの言語を聞き取れません。Google Chrome をお試しください',
    },
    savedAnyway: 'キーは保存しました',
  },
  en: {
    engineTitle: 'Translator',
    local: { name: 'On this PC', tag: 'Free, no key', desc: 'The translator built into Chrome. Fastest, and your words stay on this PC' },
    localReady: 'Ready to translate',
    localNeeds: 'Needs one download the first time, then it just works',
    localNeedsMore: 'One more language to go. Press once more to download it',
    localDownload: 'Download the translator',
    localDownloading: (p) => `Downloading ${p}%`,
    localFailed: 'The download did not finish. Check your internet and try again',
    localUnsupported: 'This browser cannot translate on the PC yet. Install the latest Google Chrome, then close this program and open it again. It uses Chrome by itself',
    orOwnKey: 'Or pick another service above and use your own API key',
    getChrome: 'Get Google Chrome',
    localChecking: 'Checking the translator',
    providers: {
      gemini: {
        name: 'Google Gemini',
        tag: 'Free key',
        desc: 'Gets jokes and stream talk, sounds natural',
        steps: ['Open Google AI Studio and sign in', 'Press Create API key and copy the key', 'Paste it here and save'],
        linkText: 'Get a free key at Google AI Studio',
      },
      'google-cloud': {
        name: 'Google Cloud Translation',
        tag: 'First 500,000 characters a month free',
        desc: "Google's official service. Quick, but Google Cloud needs a card on file",
        steps: ['Turn on the Cloud Translation API in a project with billing', 'Open Credentials and create an API key', 'Paste it here and save'],
        linkText: 'Open Google Cloud Console',
      },
      openai: {
        name: 'OpenAI',
        tag: 'Pay for what you use',
        desc: 'Natural translations. Your OpenAI account needs credit first',
        steps: ["Open OpenAI's API keys page and sign in", 'Press Create new secret key and copy it', 'Paste it here and save'],
        linkText: "Open OpenAI's API keys page",
      },
    },
    keyLabel: 'Your API key',
    keyPlaceholder: 'Paste the key here',
    keySave: 'Test and save',
    keyTesting: 'Testing',
    keySaved: (h) => `Key saved, ends in ${h}`,
    keyFromEnv: 'Using the key from your system settings',
    keyTest: 'Test',
    keyRemove: 'Remove key',
    keyWorks: (ms) => `It works. The test line took ${ms} ms`,
    keyPlace: 'The key stays on this PC and never shows in OBS',
    keyGet: 'How to get a key',
    showKey: 'Show key',
    hideKey: 'Hide key',
    model: 'Model name',
    modelHint: (n) => `Leave empty to use ${n}`,
    liveToggle: 'Translate while I am talking',
    liveToggleHint: 'Turn off to use less of your key. Lines are then translated when you finish them',
    errors: {
      no_key: 'No key yet',
      bad_key: 'This key does not work. Try copying the whole line again',
      not_enabled: 'The key is right, but this service or its billing is not turned on in the account',
      quota: 'The account has run out of quota or credit',
      rate_limited: 'Too many requests. For a while, only finished lines are translated',
      model_missing: 'That model was not found. Clear the model name to use the usual one',
      offline: 'No internet connection',
      timeout: 'The translation service took too long',
      server: 'The translation service has a problem right now. Try again',
      bad_reply: 'The translation service sent an incomplete answer. Try again',
      no_local_translator: 'This PC cannot translate on its own yet. Only the spoken words will show',
      local_not_ready: 'The translator is not downloaded yet. Only the spoken words will show',
    },
    fallbackNote: 'Using the translator on this PC for now',
    problems: {
      unsupported: 'This browser cannot recognise speech. Open the studio in Google Chrome or Microsoft Edge',
      blocked: 'The mic is blocked. Click the lock next to the address and allow the microphone',
      no_mic: 'No mic found. Plug one in and try again',
      mic_busy: 'Another program is using the mic. Close it or pick another mic',
      network: 'Speech recognition lost the internet connection. Trying again',
      language: 'This browser cannot hear this language yet. Try Google Chrome',
    },
    savedAnyway: 'Your key was saved',
  },
};
