import type { UILang } from './translations';

/** Words for the main screen, the first-run guide and connecting OBS. */
export interface LayoutText {
  status: {
    mic: string; micOn: string; micOff: string; micProblem: string;
    translate: string; translateReady: string; translateSetup: string; translateProblem: string;
    obs: string; obsOn: string; obsOff: string; server: string;
  };
  stageTitle: string;
  stageDesc: string;
  hideNow: string;
  afterHearing: string;
  spokenIn: string;
  translatedIn: string;
  latencyHint: string;
  notMeasured: string;
  tabs: { language: string; look: string; mic: string };
  settingsLabel: string;
  micModeTitle: string;
  modeSentence: { title: string; desc: string };
  modePause: { title: string; desc: string };
  studioMic: string;
  studioMicDesc: string;
  langBadge: string;
  historyClear: string;
  historyClearSure: string;
  guideAgain: string;
  about: {
    title: string;
    /** What the licence allows, in plain words. The licence itself is one press away. */
    free: string[]; pro: string[]; note: string;
    license: string; notices: string; missing: string;
  };
  back: string;
  next: string;
  skip: string;
  guide: {
    title: string; step: (n: number, of: number) => string;
    langTitle: string; langDesc: string;
    micTitle: string; micDesc: string; micStart: string; micListening: string; micHeard: string; micSay: string;
    obsTitle: string; obsDesc: string; finish: string; later: string;
  };
  obs: {
    title: string; desc: string; add: string; adding: string;
    live: string; test: string; added: (scene: string) => string; updated: (scene: string) => string; wait: string;
    closed: string; websocketOff: string; websocketSteps: string[]; waiting: string;
    needsPassword: string; passwordLabel: string; passwordSend: string; failed: string;
    reads: string; orDrag: string; drag: string; dragHint: string; manual: string; manualSteps: string[];
  };
  testLine: { th: string; ja: string; en: string };
}

const TEST_LINE = {
  th: 'สวัสดีทุกคน เห็นซับกันไหม',
  ja: 'みなさん、字幕は見えていますか？',
  en: 'Hi everyone, can you see the subtitles?',
};

export const LAYOUT_TEXT: Record<UILang, LayoutText> = {
  th: {
    status: {
      mic: 'ไมค์', micOn: 'กำลังฟัง', micOff: 'ปิดอยู่', micProblem: 'มีปัญหา',
      translate: 'ตัวแปล', translateReady: 'พร้อม', translateSetup: 'ต้องตั้งค่า', translateProblem: 'มีปัญหา',
      obs: 'OBS', obsOn: 'แสดงซับอยู่', obsOff: 'ยังไม่ต่อ', server: 'กำลังต่อกับโปรแกรม',
    },
    stageTitle: 'บนจอสตรีม',
    stageDesc: 'ภาพเดียวกับที่ผู้ชมเห็นใน OBS',
    hideNow: 'ซ่อนซับตอนนี้',
    afterHearing: 'หลังถอดเสียง',
    spokenIn: 'คำพูดขึ้นใน',
    translatedIn: 'คำแปลขึ้นใน',
    latencyHint: 'วัดจริงจากประโยคล่าสุด นับจากตอนที่เบราว์เซอร์ถอดเสียงเป็นคำเสร็จ จนซับขึ้นจอ ไม่รวมเวลาที่เบราว์เซอร์ใช้ฟัง',
    notMeasured: 'ลองพูดเพื่อวัด',
    tabs: { language: 'ภาษาและตัวแปล', look: 'หน้าตาซับ', mic: 'ไมค์' },
    settingsLabel: 'การตั้งค่า',
    micModeTitle: 'จบประโยคเมื่อไหร่',
    modeSentence: { title: 'รอจบประโยค', desc: 'แม่นกว่า ซับไม่ถูกตัดกลางประโยค' },
    modePause: { title: 'ตัดเมื่อหยุดพูดสั้น ๆ', desc: 'คำแปลสุดท้ายมาไวขึ้น แต่ประโยคอาจถูกแบ่ง' },
    studioMic: 'ปรับเสียงแบบสตูดิโอ',
    studioMicDesc: 'ตัดเสียงทุ้มรบกวน เน้นเสียงพยัญชนะ และปรับระดับเสียงให้เท่ากันก่อนถอดเสียง เหมาะกับห้องเงียบ ถ้าห้องมีเสียงรบกวนให้ปิดไว้',
    langBadge: 'แสดงป้ายภาษาหน้าคำแปล',
    historyClear: 'ล้างประวัติ',
    historyClearSure: 'กดอีกครั้งเพื่อล้างทั้งหมด',
    guideAgain: 'ตั้งค่าทีละขั้น',
    about: {
      title: 'เกี่ยวกับโปรแกรม',
      free: ['ใช้ได้เต็มที่ รวมถึงไลฟ์ วิดีโอ และคลิปที่มีรายได้', 'แก้ไขและแจกต่อฟรีได้ โดยแนบสัญญาอนุญาตไปด้วย', 'ห้ามขายโปรแกรมนี้ หรือขายสินค้าและบริการที่เอาโปรแกรมนี้ไปทำเป็นหลัก'],
      pro: ['ใช้ได้เต็มที่ รวมถึงไลฟ์ วิดีโอ และคลิปที่มีรายได้', 'ห้ามแจกหรือขายไฟล์โปรแกรมรุ่น Pro ต่อ'],
      note: 'นี่คือสรุปให้อ่านง่าย ฉบับที่มีผลคือสัญญาอนุญาตด้านล่าง',
      license: 'สัญญาอนุญาต', notices: 'ซอฟต์แวร์ของผู้อื่นที่ใช้', missing: 'เปิดไฟล์นี้ไม่ได้',
    },
    back: 'ย้อนกลับ',
    next: 'ถัดไป',
    skip: 'ข้ามไปก่อน',
    guide: {
      title: 'ตั้งค่าครั้งแรก',
      step: (n, of) => `ขั้นที่ ${n} จาก ${of}`,
      langTitle: 'คุณพูดภาษาอะไร',
      langDesc: 'เลือกภาษาที่คุณพูด และภาษาที่อยากให้ผู้ชมอ่าน เปลี่ยนทีหลังได้',
      micTitle: 'ลองพูดใส่ไมค์',
      micDesc: 'กดปุ่มแล้วเลือกอนุญาตเมื่อเบราว์เซอร์ถาม จากนั้นพูดอะไรก็ได้หนึ่งประโยค',
      micStart: 'เปิดไมค์',
      micListening: 'กำลังฟัง',
      micHeard: 'ได้ยินชัด คำพูดของคุณขึ้นแบบนี้',
      micSay: 'พูดได้เลย คำพูดจะขึ้นตรงนี้',
      obsTitle: 'เอาซับเข้า OBS',
      obsDesc: 'เปิด OBS ไว้ แล้วกดปุ่มเดียว',
      finish: 'เริ่มใช้งาน',
      later: 'ไว้ต่อ OBS ทีหลัง',
    },
    obs: {
      title: 'เชื่อมต่อกับ OBS',
      desc: 'กดปุ่มเดียว หรือลากไปวางใน OBS',
      add: 'เพิ่มซับเข้า OBS ให้เลย',
      adding: 'กำลังเพิ่ม',
      live: 'OBS แสดงซับอยู่แล้ว',
      test: 'ส่งซับทดสอบ',
      added: (s) => `เพิ่มซับในฉาก "${s}" แล้ว`,
      updated: (s) => `มีซับใน OBS อยู่แล้ว อัปเดตให้ในฉาก "${s}"`,
      wait: 'รอ OBS เปิดหน้าซับสักครู่',
      closed: 'ยังไม่เห็น OBS เปิดอยู่ เปิด OBS แล้วโปรแกรมจะเพิ่มซับให้เอง',
      websocketOff: 'OBS เปิดอยู่ แต่ต้องอนุญาตให้โปรแกรมอื่นสั่งงานก่อน ทำครั้งเดียว',
      websocketSteps: ['ใน OBS เปิดเมนู Tools (เครื่องมือ) แล้วเลือกอันที่มีคำว่า WebSocket', 'ติ๊กช่องแรก Enable WebSocket server แล้วกด OK (ตกลง)'],
      waiting: 'รออยู่ พอเปิดแล้วจะเพิ่มซับให้เอง',
      needsPassword: 'OBS ขอรหัสผ่าน ดูได้ใน OBS ที่เมนู Tools (เครื่องมือ) > อันที่มีคำว่า WebSocket > Show Connect Info (แสดงข้อมูลการเชื่อมต่อ)',
      passwordLabel: 'รหัส WebSocket ของ OBS',
      passwordSend: 'ต่อเลย',
      failed: 'OBS ไม่รับคำสั่ง ลองลากไปวางแทน',
      reads: 'ปุ่มนี้อ่านพอร์ตและรหัส WebSocket จากไฟล์ตั้งค่า OBS ในเครื่องนี้ ใช้ต่อกับ OBS เท่านั้น ไม่เก็บและไม่ส่งไปไหน',
      orDrag: 'หรือลากไปวางเอง',
      drag: 'ลากป้ายนี้ไปวางในหน้าต่าง OBS',
      dragHint: 'ใช้ได้กับ OBS 25 ขึ้นไป และต้องไม่ได้เปิด OBS แบบ Run as administrator',
      manual: 'หรือใส่ที่อยู่เอง',
      manualSteps: ['ใน OBS กดเครื่องหมาย + ที่ช่อง Sources แล้วเลือก Browser', 'วางที่อยู่ด้านล่างในช่อง URL', 'ใส่ Width 1920 และ Height 1080 แล้วกด OK'],
    },
    testLine: TEST_LINE,
  },
  ja: {
    status: {
      mic: 'マイク', micOn: '聞き取り中', micOff: 'オフ', micProblem: '問題あり',
      translate: '翻訳', translateReady: '準備完了', translateSetup: '設定が必要', translateProblem: '問題あり',
      obs: 'OBS', obsOn: '字幕を表示中', obsOff: '未接続', server: 'アプリに接続中',
    },
    stageTitle: '配信画面',
    stageDesc: '視聴者が OBS で見るものと同じです',
    hideNow: '字幕を今すぐ消す',
    afterHearing: '聞き取り後',
    spokenIn: '言葉',
    translatedIn: '翻訳',
    latencyHint: '最新の一文で実測。ブラウザが声を文字にしてから画面に出るまでの時間で、ブラウザが聞き取る時間は含みません',
    notMeasured: '話すと計測します',
    tabs: { language: '言語と翻訳', look: '字幕の見た目', mic: 'マイク' },
    settingsLabel: '設定',
    micModeTitle: '文の区切り方',
    modeSentence: { title: '文の終わりまで待つ', desc: 'より正確。文の途中で切れません' },
    modePause: { title: '短い間で区切る', desc: '最終の翻訳が早く出ますが、文が分かれることがあります' },
    studioMic: 'スタジオ音声調整',
    studioMicDesc: '低い雑音を切り、子音を強め、音量をそろえてから文字にします。静かな部屋向けです。騒がしい部屋ではオフにしてください',
    langBadge: '翻訳の前に言語ラベルを付ける',
    historyClear: '履歴を消去',
    historyClearSure: 'もう一度押すとすべて消えます',
    guideAgain: '順番に設定する',
    about: {
      title: 'このソフトについて',
      free: ['収益化した配信、動画、切り抜きも含めて自由に使えます', 'ライセンスを添えれば、改変や無料での再配布もできます', 'このソフト自体や、主にこのソフトで成り立つ商品やサービスの販売はできません'],
      pro: ['収益化した配信、動画、切り抜きも含めて自由に使えます', 'Pro 版のファイルを配布したり販売したりすることはできません'],
      note: '読みやすくまとめたものです。効力があるのは下のライセンス本文です',
      license: 'ライセンス', notices: '使用している他のソフトウェア', missing: 'このファイルを開けませんでした',
    },
    back: '戻る',
    next: '次へ',
    skip: 'あとで',
    guide: {
      title: 'はじめての設定',
      step: (n, of) => `ステップ ${n} / ${of}`,
      langTitle: '話す言語は？',
      langDesc: '話す言語と、視聴者に見せる言語を選んでください。あとで変えられます',
      micTitle: 'マイクに話してみましょう',
      micDesc: 'ボタンを押し、ブラウザの確認で許可を選んでから、何か一言話してください',
      micStart: 'マイクをオンにする',
      micListening: '聞いています',
      micHeard: 'はっきり聞こえました。このように表示されます',
      micSay: '話してみてください。ここに表示されます',
      obsTitle: '字幕を OBS に入れる',
      obsDesc: 'OBS を開いて、ボタンを一つ押すだけです',
      finish: '使い始める',
      later: 'OBS はあとで',
    },
    obs: {
      title: 'OBS に接続',
      desc: 'ボタン一つ、または OBS へドラッグ',
      add: '字幕を OBS に追加',
      adding: '追加しています',
      live: 'OBS で字幕を表示中です',
      test: 'テスト字幕を送る',
      added: (s) => `シーン「${s}」に字幕を追加しました`,
      updated: (s) => `字幕はすでに OBS にあります。シーン「${s}」を更新しました`,
      wait: 'OBS が字幕ページを開くまで少しお待ちください',
      closed: 'OBS が開いていません。OBS を開くと自動で字幕を追加します',
      websocketOff: 'OBS は開いていますが、他のアプリからの操作を一度だけ許可する必要があります',
      websocketSteps: ['OBS の「ツール」から「WebSocket サーバー設定」を開く', '「WebSocket サーバーを有効にする」にチェックを入れて OK'],
      waiting: '待機中です。有効になると自動で追加します',
      needsPassword: 'OBS がパスワードを求めています。「ツール > WebSocket サーバー設定 > 接続情報を表示」で確認できます',
      passwordLabel: 'OBS の WebSocket パスワード',
      passwordSend: '接続',
      failed: 'OBS が受け付けませんでした。ドラッグで追加してください',
      reads: 'このボタンは、この PC にある OBS の設定ファイルから WebSocket のポートとパスワードを読み、OBS への接続だけに使います。保存も送信もしません',
      orDrag: 'またはドラッグで追加',
      drag: 'このラベルを OBS のウィンドウへドラッグ',
      dragHint: 'OBS 25 以降で使えます。OBS を管理者として実行していると使えません',
      manual: 'またはアドレスを自分で入力',
      manualSteps: ['OBS の「ソース」で + を押し、「ブラウザ」を選ぶ', '下のアドレスを URL 欄に貼り付ける', '幅 1920、高さ 1080 にして OK'],
    },
    testLine: TEST_LINE,
  },
  en: {
    status: {
      mic: 'Mic', micOn: 'Listening', micOff: 'Off', micProblem: 'Problem',
      translate: 'Translator', translateReady: 'Ready', translateSetup: 'Needs setup', translateProblem: 'Problem',
      obs: 'OBS', obsOn: 'Showing subtitles', obsOff: 'Not connected', server: 'Connecting to the app',
    },
    stageTitle: 'On stream',
    stageDesc: 'Exactly what viewers see in OBS',
    hideNow: 'Hide the subtitles now',
    afterHearing: 'After recognition:',
    spokenIn: 'words in',
    translatedIn: 'translation in',
    latencyHint: 'Measured on your latest line, from when the browser had turned your voice into words to when they were on screen. The time the browser needs to listen is not in it',
    notMeasured: 'Say something to measure',
    tabs: { language: 'Languages', look: 'Subtitle look', mic: 'Mic' },
    settingsLabel: 'Settings',
    micModeTitle: 'When a line ends',
    modeSentence: { title: 'Wait for the sentence', desc: 'More accurate. Lines are not cut in the middle' },
    modePause: { title: 'Cut at a short pause', desc: 'The final translation comes sooner, but a sentence may be split' },
    studioMic: 'Studio voice processing',
    studioMicDesc: 'Cuts low rumble, lifts consonants and evens the level before recognition. Best in a quiet room. Leave it off if your room is noisy',
    langBadge: 'Show the language tag before a translation',
    historyClear: 'Clear history',
    historyClearSure: 'Press again to clear everything',
    guideAgain: 'Set up step by step',
    about: {
      title: 'About this program',
      free: ['Use it as much as you like, also for streams, videos and clips that earn money', 'You may change it and pass it on for free, with its licence', 'You may not sell it, or a product or service that is mainly this program'],
      pro: ['Use it as much as you like, also for streams, videos and clips that earn money', 'You may not pass on or sell the Pro files'],
      note: 'This is a summary. The licence below is what counts',
      license: 'Licence', notices: 'Software by others', missing: 'This file could not be opened',
    },
    back: 'Back',
    next: 'Next',
    skip: 'Skip for now',
    guide: {
      title: 'First setup',
      step: (n, of) => `Step ${n} of ${of}`,
      langTitle: 'What do you speak?',
      langDesc: 'Pick the language you speak and the ones your viewers read. You can change this later',
      micTitle: 'Say something',
      micDesc: 'Press the button, choose Allow when the browser asks, then say one sentence',
      micStart: 'Turn on the mic',
      micListening: 'Listening',
      micHeard: 'Loud and clear. Your words show like this',
      micSay: 'Go ahead. Your words will show here',
      obsTitle: 'Put the subtitles in OBS',
      obsDesc: 'Keep OBS open and press one button',
      finish: 'Start using it',
      later: 'Connect OBS later',
    },
    obs: {
      title: 'Connect to OBS',
      desc: 'One button, or drag it into OBS',
      add: 'Add the subtitles to OBS',
      adding: 'Adding',
      live: 'OBS is showing your subtitles',
      test: 'Send a test line',
      added: (s) => `Subtitles added to the scene "${s}"`,
      updated: (s) => `OBS already had the subtitles. Updated them in "${s}"`,
      wait: 'Give OBS a moment to open the page',
      closed: 'OBS is not open yet. Open it and the subtitles are added for you',
      websocketOff: 'OBS is open, but it has to allow other apps first. You do this once',
      websocketSteps: ['In OBS, open Tools and choose WebSocket Server Settings', 'Tick Enable WebSocket server and press OK'],
      waiting: 'Waiting. The subtitles are added as soon as it is on',
      needsPassword: 'OBS asks for a password. Find it in Tools > WebSocket Server Settings > Show Connect Info',
      passwordLabel: 'OBS WebSocket password',
      passwordSend: 'Connect',
      failed: 'OBS did not accept that. Try dragging instead',
      reads: "This button reads the WebSocket port and password from OBS's settings file on this PC. They are used only to reach OBS, never stored or sent anywhere",
      orDrag: 'Or drag it in yourself',
      drag: 'Drag this into the OBS window',
      dragHint: 'Works with OBS 25 and later, unless OBS runs as administrator',
      manual: 'Or type the address yourself',
      manualSteps: ['In OBS press + under Sources and choose Browser', 'Paste the address below into URL', 'Set Width 1920 and Height 1080, then press OK'],
    },
    testLine: TEST_LINE,
  },
};
