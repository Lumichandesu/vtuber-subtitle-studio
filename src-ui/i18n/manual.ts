import type { UILang } from './translations';

/** The manual inside the program. It is part of the program's files, so it opens without internet. */

export type ManualBlock =
  | { p: string }
  | { steps: string[] }
  | { list: string[] }
  | { problem: string; fix: string };

export interface ManualSection {
  id: string;
  title: string;
  /** Marks a part that only the Pro edition has. */
  pro?: boolean;
  blocks: ManualBlock[];
}

const th: ManualSection[] = [
  {
    id: 'start', title: 'เริ่มใช้ใน 3 ขั้น',
    blocks: [
      { p: 'เปิดโปรแกรมครั้งแรกจะมีตัวช่วยตั้งค่าขึ้นมา ทำตามทีละหน้าได้เลย' },
      { steps: ['เลือกภาษาที่คุณพูด และภาษาที่อยากให้ผู้ชมอ่าน', 'กดเปิดไมค์ เลือกอนุญาตเมื่อเบราว์เซอร์ถาม แล้วพูดหนึ่งประโยค ตัวแปลจะดาวน์โหลดให้เองในครั้งแรก', 'เปิด OBS ไว้ แล้วกด "เพิ่มซับเข้า OBS ให้เลย"'] },
      { p: 'อยากตั้งใหม่ตั้งแต่ต้น กด "ตั้งค่าทีละขั้น" ที่มุมล่างขวาของหน้าหลัก' },
      { p: 'ป้ายสามอันบนหัวโปรแกรมบอกว่าไมค์ ตัวแปล และ OBS พร้อมหรือยัง กดที่ป้ายเพื่อไปยังจุดที่ต้องแก้' },
    ],
  },
  {
    id: 'obs', title: 'เอาซับเข้า OBS',
    blocks: [
      { p: 'มีสามวิธี เลือกวิธีไหนก็ได้ผลเหมือนกัน ทำครั้งเดียวแล้ว OBS จะจำไว้' },
      { list: [
        'ปุ่มเดียว: กด "เชื่อมต่อ OBS" แล้วกด "เพิ่มซับเข้า OBS ให้เลย" ใช้ได้กับ OBS 28 ขึ้นไป ครั้งแรก OBS อาจต้องเปิด Tools > WebSocket Server Settings > Enable WebSocket server ก่อน พอเปิดแล้วโปรแกรมจะเพิ่มซับให้เอง',
        'ลากวาง: ลากป้าย "ลากป้ายนี้ไปวางในหน้าต่าง OBS" ไปปล่อยบน OBS ใช้ได้กับ OBS 25 ขึ้นไป',
        'ใส่เอง: เพิ่ม Browser Source ใน OBS วางที่อยู่ที่โปรแกรมให้ แล้วตั้ง Width 1920 Height 1080',
      ] },
      { p: 'พื้นหลังของซับโปร่งใสอยู่แล้ว ไม่ต้องใส่ฟิลเตอร์หรือ CSS เพิ่ม และเปิดโปรแกรมนี้ไว้ตลอดตอนสตรีม' },
    ],
  },
  {
    id: 'translator', title: 'ตัวแปลและ API key',
    blocks: [
      { p: 'แปลในเครื่อง: ใช้ตัวแปลที่มากับ Google Chrome ไม่ต้องมีคีย์ ไม่เสียเงิน และข้อความที่แปลไม่ออกจากเครื่อง ต้องดาวน์โหลดภาษาครั้งแรกครั้งเดียว ใช้ได้กับ Chrome 138 ขึ้นไป ส่วน Microsoft Edge ใช้ได้เฉพาะบางเครื่อง' },
      { p: 'รุ่น PRO ใช้คีย์ของตัวเองได้ด้วย เหมาะกับคนที่อยากได้คำแปลเป็นธรรมชาติขึ้น' },
      { list: [
        'Google Gemini: ขอคีย์ฟรีได้ที่ Google AI Studio มีโควตาฟรีต่อวัน เข้าใจมุกและภาษาสตรีม ในแบบฟรี Google อาจนำข้อความไปพัฒนาบริการของเขา',
        'Google Cloud Translation: ฟรี 500,000 ตัวอักษรแรกของทุกเดือน เกินจากนั้นคิดเงิน และต้องผูกบัตรกับ Google Cloud',
        'OpenAI: คิดเงินตามที่ใช้ ต้องเติมเงินในบัญชี OpenAI ก่อน',
      ] },
      { steps: ['เลือกบริการในแท็บ "ภาษาและตัวแปล"', 'กดลิงก์ขอคีย์ แล้วคัดลอกคีย์มา', 'วางแล้วกด "ทดสอบแล้วบันทึก" โปรแกรมจะลองแปลหนึ่งประโยคก่อนบันทึก'] },
      { p: 'ถ้าบริการมีปัญหาตอนสตรีม โปรแกรมจะใช้ตัวแปลในเครื่องแทนให้เอง ถ้าดาวน์โหลดไว้แล้ว ราคาและโควตาเป็นของผู้ให้บริการ เช็กที่เว็บของเขาก่อนใช้จริง' },
    ],
  },
  {
    id: 'mic', title: 'ไมค์และการถอดเสียง',
    blocks: [
      { p: 'การถอดเสียงใช้ระบบของเบราว์เซอร์ จึงต้องต่ออินเทอร์เน็ต ใช้ Google Chrome จะครบที่สุด' },
      { list: [
        'เลือกไมค์ได้ในแท็บ "ไมค์" เสียงจากไมค์ตัวที่เลือกเท่านั้นที่ถูกถอด',
        'รอจบประโยค: แม่นกว่า ซับไม่ถูกตัดกลางประโยค',
        'ตัดเมื่อหยุดพูดสั้น ๆ: คำแปลสุดท้ายมาไวขึ้น แต่ประโยคอาจถูกแบ่ง',
        'ย่อหน้าต่างโปรแกรมไว้หลังเกมได้ ซับยังทำงานต่อ แต่อย่าปิดหน้าต่าง เพราะปิดแล้วโปรแกรมจะหยุดทั้งหมด',
      ] },
    ],
  },
  {
    id: 'look', title: 'หน้าตาซับ',
    blocks: [
      { p: 'แท็บ "หน้าตาซับ" ปรับพรีเซ็ต ฟอนต์ ขนาด สี ขอบ และแสงได้ ภาพ "บนจอสตรีม" คือหน้าซับจริงขนาด 1920 x 1080 ย่อลงมา เห็นแบบไหน OBS ก็เป็นแบบนั้น' },
      { list: ['ซ่อนอัตโนมัติหลัง: เลื่อนไปซ้ายสุดเพื่อให้ซับค้างจนกว่าจะพูดประโยคใหม่', 'ฟอนต์ที่เขียนว่าออนไลน์มาจาก Google Fonts ต้องต่ออินเทอร์เน็ตครั้งแรก'] },
    ],
  },
  {
    id: 'pro', title: 'พจนานุกรม ปุ่มประโยคลัด และไฟล์ซับ', pro: true,
    blocks: [
      { list: [
        'พจนานุกรม: ใส่คำที่พูดและคำที่อยากให้ขึ้นจอ เช่น ชื่อช่องหรือคำสแลง โปรแกรมจะใช้คำนั้นทุกครั้ง',
        'ปุ่มประโยคลัด: กดแล้วประโยคกับคำแปลขึ้นจอทันที ไม่ต้องรอแปล',
        'ส่งออก .SRT หรือ .VTT: ได้คำพูดทั้งสตรีมพร้อมเวลา เวลาเริ่มนับจากประโยคแรก ให้เลื่อนไฟล์ซับให้ตรงกับคลิปในโปรแกรมตัดต่อ ส่งออกก่อนปิดโปรแกรม เพราะประวัติอยู่แค่รอบที่เปิดอยู่',
      ] },
    ],
  },
  {
    id: 'fix', title: 'แก้ปัญหา',
    blocks: [
      { problem: 'พูดแล้วไม่มีซับ', fix: 'ดูป้ายไมค์ด้านบน ถ้าปิดอยู่ให้กดเริ่มฟังไมค์ ถ้าแถบระดับเสียงไม่ขยับ ให้เลือกไมค์ตัวอื่นในแท็บ "ไมค์"' },
      { problem: 'มีคำที่พูด แต่ไม่มีคำแปล', fix: 'ดูป้ายตัวแปล ถ้าขึ้นว่าต้องตั้งค่า ให้กดดาวน์โหลดตัวแปล หรือใส่คีย์ของตัวเอง' },
      { problem: 'ในโปรแกรมมีซับ แต่ใน OBS ไม่มี', fix: 'ดูป้าย OBS ถ้ายังไม่ต่อ ให้กดเชื่อมต่อ OBS อีกครั้ง และดูว่า Subtitle Studio อยู่บนสุดในช่อง Sources ของฉากนั้น' },
      { problem: 'ลากไปวางใน OBS ไม่ได้', fix: 'ปิด OBS แล้วเปิดใหม่โดยไม่เลือก Run as administrator หรือใช้ปุ่มเพิ่มซับแทน' },
      { problem: 'ซับขึ้นช้า', fix: 'ใต้ภาพตัวอย่างมีเวลาที่วัดจริงของประโยคล่าสุด ถ้าคำแปลช้า ลองใช้ "แปลในเครื่อง" ส่วนเวลาที่เบราว์เซอร์ใช้ฟังเสียงขึ้นกับอินเทอร์เน็ต' },
      { problem: 'Windows ขึ้นหน้าต่าง Windows protected your PC', fix: 'Windows ขึ้นแบบนี้กับโปรแกรมที่ยังไม่รู้จัก และไฟล์ติดตั้งนี้ไม่มีลายเซ็นดิจิทัลที่ต้องซื้อใบรับรอง ไม่ได้แปลว่าตรวจเจอไวรัส ถ้าคุณโหลดจากหน้าร้านของ Lumichandesu กด More info แล้วกด Run anyway' },
      { problem: 'อยากแน่ใจว่าไฟล์ติดตั้งเป็นตัวจริง', fix: 'เปิด PowerShell ในโฟลเดอร์ที่โหลดไฟล์ไว้ แล้วพิมพ์ Get-FileHash ตามด้วยชื่อไฟล์ ตัวเลข SHA-256 ที่ได้ต้องตรงกับที่เขียนไว้ในหน้าดาวน์โหลด ถ้าไม่ตรง อย่าเปิดไฟล์นั้น' },
    ],
  },
  {
    id: 'privacy', title: 'ข้อมูลของคุณไปไหนบ้าง',
    blocks: [
      { list: [
        'เสียงพูด: เบราว์เซอร์ส่งไปถอดเป็นข้อความที่บริการของผู้ทำเบราว์เซอร์ เช่น Chrome ส่งไป Google',
        'ข้อความที่แปล: ถ้าใช้ "แปลในเครื่อง" จะไม่ออกจากเครื่อง ถ้าใช้คีย์ของตัวเอง จะส่งไปผู้ให้บริการที่คุณเลือก',
        'API key: เก็บใน Windows Credential Manager ของบัญชีคุณ ส่งไปเฉพาะผู้ให้บริการนั้น ไม่แสดงใน OBS',
        'การตั้งค่าและคำแปลที่เคยแปล: อยู่ในโฟลเดอร์ %LOCALAPPDATA%\\VTuber Subtitle Studio ในเครื่องคุณ',
        'โปรแกรมรับการเชื่อมต่อจากเครื่องนี้เท่านั้น และไม่มีระบบเก็บสถิติการใช้งาน',
      ] },
      { p: 'ถอนโปรแกรมได้ที่ Settings > Apps ของ Windows ตอนถอนจะถามว่าให้ลบการตั้งค่า คีย์ และคำแปลที่เก็บไว้ด้วยไหม' },
    ],
  },
  {
    id: 'license', title: 'สิทธิ์การใช้งาน',
    blocks: [
      { p: 'ลิขสิทธิ์เป็นของ Yomumi ใช้กับไลฟ์ วิดีโอ และคลิปได้เต็มที่ รวมถึงงานที่มีรายได้' },
      { list: [
        'รุ่นฟรี: แก้ไขและแจกต่อฟรีได้ โดยแนบสัญญาอนุญาตไปด้วย แต่ห้ามขายโปรแกรมนี้ หรือขายสินค้าและบริการที่เอาโปรแกรมนี้ไปทำเป็นหลัก',
        'รุ่น PRO: ใช้ได้เต็มที่เช่นกัน แต่ห้ามแจกหรือขายไฟล์โปรแกรมต่อ',
      ] },
      { p: 'อ่านสัญญาฉบับเต็มและรายชื่อซอฟต์แวร์ของผู้อื่นที่ใช้ได้ที่ "© 2026 Yomumi" มุมล่างซ้ายของหน้าหลัก' },
    ],
  },
];

const en: ManualSection[] = [
  {
    id: 'start', title: 'Start in 3 steps',
    blocks: [
      { p: 'The first time you open the program, a guide takes you through the setup.' },
      { steps: ['Pick the language you speak and the ones your viewers read', 'Turn on the mic, choose Allow when the browser asks, and say one sentence. The translator downloads itself the first time', 'Keep OBS open and press "Add the subtitles to OBS"'] },
      { p: 'To go through it again, press "Set up step by step" at the bottom right of the main screen.' },
      { p: 'The three labels at the top show whether the mic, the translator and OBS are ready. Press one to go to the place that needs a fix.' },
    ],
  },
  {
    id: 'obs', title: 'Subtitles in OBS',
    blocks: [
      { p: 'There are three ways, all with the same result. You do it once and OBS remembers.' },
      { list: [
        'One button: press "Connect to OBS", then "Add the subtitles to OBS". Needs OBS 28 or later. The first time, OBS may need Tools > WebSocket Server Settings > Enable WebSocket server. Once that is on, the subtitles are added for you',
        'Drag: drop "Drag this into the OBS window" onto OBS. Needs OBS 25 or later',
        'By hand: add a Browser Source in OBS, paste the address the program shows, and set Width 1920 and Height 1080',
      ] },
      { p: 'The background is already transparent, so no filter or extra CSS is needed. Keep this program open while you stream.' },
    ],
  },
  {
    id: 'translator', title: 'Translator and API keys',
    blocks: [
      { p: 'On this PC: uses the translator built into Google Chrome. No key, no cost, and the text stays on your PC. Each language is downloaded once. Needs Chrome 138 or later. Microsoft Edge has it on some PCs only.' },
      { p: 'The PRO edition can also use your own key, for more natural translations.' },
      { list: [
        'Google Gemini: get a free key at Google AI Studio, with a free amount per day. Gets jokes and stream talk. On the free plan, Google may use the text to improve its products',
        'Google Cloud Translation: the first 500,000 characters each month are free, then it costs money. Google Cloud needs a card on file',
        'OpenAI: you pay for what you use, and your OpenAI account needs credit first',
      ] },
      { steps: ['Choose the service under "Languages"', 'Open the link to get a key and copy it', 'Paste it and press "Test and save". The program translates one line before it saves the key'] },
      { p: 'If the service fails while you stream, the translator on this PC takes over, once it is downloaded. Prices and limits are the provider\'s own, so check their site before you rely on them.' },
    ],
  },
  {
    id: 'mic', title: 'Mic and speech recognition',
    blocks: [
      { p: "Speech recognition is the browser's own, so it needs the internet. Google Chrome supports the most." },
      { list: [
        'Pick your mic under "Mic". Only the mic you pick is heard',
        'Wait for the sentence: more accurate, and lines are not cut in the middle',
        'Cut at a short pause: the final translation comes sooner, but a sentence may be split',
        'You can minimise the program behind your game and it keeps working. Just do not close it, because that ends the whole program',
      ] },
    ],
  },
  {
    id: 'look', title: 'Subtitle look',
    blocks: [
      { p: '"Subtitle look" has presets, fonts, size, colours, outline and glow. The "On stream" picture is the real 1920 x 1080 subtitle page scaled down, so OBS shows the same.' },
      { list: ['Hide after: slide fully left to keep a line until the next one', 'Fonts marked Online come from Google Fonts and need the internet the first time'] },
    ],
  },
  {
    id: 'pro', title: 'Dictionary, quick phrases and subtitle files', pro: true,
    blocks: [
      { list: [
        'Term dictionary: enter a word you say and how it should show, such as your channel name or slang. The program uses it every time',
        'Quick phrases: one press puts the line and its translations on screen at once',
        'Export .SRT or .VTT: everything you said with times, counted from the first line. Slide the file to match your clip in the editor. Export before you close the program, because the history lasts only while it is open',
      ] },
    ],
  },
  {
    id: 'fix', title: 'Fix a problem',
    blocks: [
      { problem: 'I talk and nothing shows', fix: 'Look at the mic label at the top. If it is off, press Start mic. If the level bar does not move, pick another mic under "Mic".' },
      { problem: 'My words show, but no translation', fix: 'Look at the translator label. If it needs setup, press Download the translator, or add your own key.' },
      { problem: 'Subtitles show here but not in OBS', fix: 'Look at the OBS label. If it is not connected, press Connect to OBS again, and check that Subtitle Studio is at the top of Sources in that scene.' },
      { problem: 'I cannot drag it into OBS', fix: 'Close OBS and open it without Run as administrator, or use the button.' },
      { problem: 'Subtitles are slow', fix: 'Under the picture you see the measured time of your latest line. If the translation is slow, try "On this PC". How fast the browser hears you depends on your internet.' },
      { problem: 'Windows says "Windows protected your PC"', fix: "Windows shows this for programs it does not know yet, and this installer has no digital signature, which needs a paid certificate. It does not mean that a virus was found. If you got the file from Lumichandesu's store page, press More info, then Run anyway." },
      { problem: 'I want to be sure the installer is the real one', fix: 'Open PowerShell in your download folder and type Get-FileHash followed by the file name. The SHA-256 it prints must match the one on the download page. If it does not, do not open the file.' },
    ],
  },
  {
    id: 'privacy', title: 'Where your data goes',
    blocks: [
      { list: [
        "Your voice: the browser sends it to its maker's service to turn it into text. Chrome sends it to Google",
        'Translated text: with "On this PC" it stays on your PC. With your own key it goes to the service you chose',
        'API keys: kept in Windows Credential Manager under your account, sent only to that service, never shown in OBS',
        'Settings and past translations: in the folder %LOCALAPPDATA%\\VTuber Subtitle Studio on your PC',
        'The program accepts connections from this PC only and collects no usage statistics',
      ] },
      { p: 'To remove the program, use Settings > Apps in Windows. It asks whether to delete your settings, keys and saved translations too.' },
    ],
  },
  {
    id: 'license', title: 'What you may do with it',
    blocks: [
      { p: 'Yomumi holds the copyright. Use the program for streams, videos and clips as much as you like, also when they earn money.' },
      { list: [
        'Free edition: you may change it and pass it on for free, with its licence. You may not sell it, or a product or service that is mainly this program',
        'PRO edition: the same free use, but you may not pass on or sell the program files',
      ] },
      { p: 'The full licence and the list of software by others are under "© 2026 Yomumi" at the bottom left of the main screen.' },
    ],
  },
];

const ja: ManualSection[] = [
  {
    id: 'start', title: '3 ステップで開始',
    blocks: [
      { p: '初めて開くと設定ガイドが出ます。画面の順に進めてください。' },
      { steps: ['話す言語と、視聴者に見せる言語を選ぶ', 'マイクをオンにし、ブラウザの確認で許可を選び、一言話す。翻訳データは初回だけ自動でダウンロードされます', 'OBS を開いたまま「字幕を OBS に追加」を押す'] },
      { p: 'もう一度行うときは、メイン画面右下の「順番に設定する」を押します。' },
      { p: '上部の 3 つのラベルは、マイク、翻訳、OBS の準備状況です。押すと直す場所へ移動します。' },
    ],
  },
  {
    id: 'obs', title: 'OBS に字幕を入れる',
    blocks: [
      { p: '方法は 3 つで、結果は同じです。一度行えば OBS が覚えます。' },
      { list: [
        'ボタン一つ：「OBS に接続」から「字幕を OBS に追加」を押します。OBS 28 以降が必要です。初回は OBS の「ツール > WebSocket サーバー設定」で「WebSocket サーバーを有効にする」が必要な場合があります。有効になると自動で追加します',
        'ドラッグ：「このラベルを OBS のウィンドウへドラッグ」を OBS に落とします。OBS 25 以降が必要です',
        '手入力：OBS でブラウザソースを追加し、表示されたアドレスを貼り、幅 1920、高さ 1080 にします',
      ] },
      { p: '背景は最初から透明なので、フィルターや CSS は不要です。配信中はこのアプリを開いたままにしてください。' },
    ],
  },
  {
    id: 'translator', title: '翻訳と API キー',
    blocks: [
      { p: 'この PC で翻訳：Google Chrome に入っている翻訳機能を使います。キー不要、無料で、文章は PC の外に出ません。言語ごとに初回だけダウンロードします。Chrome 138 以降が必要です。Microsoft Edge では一部の PC だけで使えます。' },
      { p: 'PRO 版では自分のキーも使えます。より自然な翻訳がほしい方向けです。' },
      { list: [
        'Google Gemini：Google AI Studio で無料キーを取得できます。1 日ごとの無料枠があり、配信のノリも訳せます。無料枠では、Google が文章をサービス改善に使うことがあります',
        'Google Cloud Translation：毎月最初の 50 万文字は無料、それ以降は有料です。Google Cloud へのカード登録が必要です',
        'OpenAI：使った分だけ支払います。先に入金が必要です',
      ] },
      { steps: ['「言語と翻訳」でサービスを選ぶ', 'リンクからキーを取得してコピー', '貼り付けて「テストして保存」を押す。一文を翻訳して確認してから保存します'] },
      { p: '配信中にサービスが止まっても、ダウンロード済みなら PC 内翻訳に切り替わります。料金と上限は各社のものなので、使う前に公式サイトで確認してください。' },
    ],
  },
  {
    id: 'mic', title: 'マイクと音声認識',
    blocks: [
      { p: '音声認識はブラウザの機能なので、インターネットが必要です。Google Chrome が最も多くに対応しています。' },
      { list: [
        '「マイク」タブで選んだマイクの音だけを聞き取ります',
        '文の終わりまで待つ：より正確で、文の途中で切れません',
        '短い間で区切る：最終の翻訳が早く出ますが、文が分かれることがあります',
        'ゲームの後ろに最小化しても動き続けます。ウィンドウを閉じるとアプリ全体が終了するので、閉じないでください',
      ] },
    ],
  },
  {
    id: 'look', title: '字幕の見た目',
    blocks: [
      { p: '「字幕の見た目」でプリセット、フォント、大きさ、色、縁取り、光を変えられます。「配信画面」は実際の 1920 x 1080 の字幕ページを縮小したものなので、OBS でも同じに見えます。' },
      { list: ['自動で隠すまで：左端にすると次の一文まで表示し続けます', '「オンライン」のフォントは Google Fonts のもので、初回はインターネットが必要です'] },
    ],
  },
  {
    id: 'pro', title: '辞書、ワンクリック字幕、字幕ファイル', pro: true,
    blocks: [
      { list: [
        '用語辞書：話す言葉と表示したい言葉を登録すると、毎回その通りに表示します',
        'ワンクリック字幕：押すとすぐに文と翻訳が表示されます',
        '.SRT / .VTT 書き出し：話した内容を時刻付きで保存します。時刻は最初の一文からの長さなので、編集ソフトで動画に合わせてください。履歴はアプリを閉じると消えるため、閉じる前に書き出してください',
      ] },
    ],
  },
  {
    id: 'fix', title: '困ったとき',
    blocks: [
      { problem: '話しても何も出ない', fix: '上部のマイクのラベルを見て、オフなら開始を押してください。音量バーが動かないときは「マイク」で別のマイクを選んでください。' },
      { problem: '話した言葉は出るが翻訳が出ない', fix: '翻訳のラベルを見て、設定が必要なら翻訳データをダウンロードするか、自分のキーを入れてください。' },
      { problem: 'アプリには出るが OBS に出ない', fix: 'OBS のラベルが未接続なら、もう一度「OBS に接続」を押してください。そのシーンのソースで Subtitle Studio が一番上にあるかも確認してください。' },
      { problem: 'OBS へドラッグできない', fix: 'OBS を閉じ、管理者として実行せずに開き直すか、ボタンを使ってください。' },
      { problem: '字幕が遅い', fix: '画面の下に最新の一文の実測時間が出ます。翻訳が遅いときは「この PC で翻訳」をお試しください。ブラウザの聞き取り速度はネット環境によります。' },
      { problem: '「Windows によって PC が保護されました」と出る', fix: 'Windows がまだ知らないソフトに出る表示です。このインストーラーには、有料の証明書が必要なデジタル署名がありません。ウイルスが見つかったという意味ではありません。Lumichandesu の販売ページから入手したものなら、「詳細情報」から「実行」を押してください。' },
      { problem: 'インストーラーが本物か確かめたい', fix: 'ダウンロードしたフォルダーで PowerShell を開き、Get-FileHash に続けてファイル名を入力します。表示された SHA-256 がダウンロードページのものと同じか確認し、違うときは開かないでください。' },
    ],
  },
  {
    id: 'privacy', title: 'データの行き先',
    blocks: [
      { list: [
        '声：ブラウザが提供元のサービスに送って文字にします。Chrome は Google に送ります',
        '翻訳する文章：「この PC で翻訳」なら外に出ません。自分のキーを使うと、選んだサービスに送られます',
        'API キー：Windows の資格情報マネージャーに保存し、そのサービスにだけ送ります。OBS には表示しません',
        '設定と過去の翻訳：PC の %LOCALAPPDATA%\\VTuber Subtitle Studio フォルダーにあります',
        'この PC からの接続だけを受け付け、利用統計は集めません',
      ] },
      { p: '削除は Windows の「設定 > アプリ」から行えます。設定、キー、保存した翻訳も消すかどうかを確認します。' },
    ],
  },
  {
    id: 'license', title: '利用できる範囲',
    blocks: [
      { p: '著作権は Yomumi にあります。配信、動画、切り抜きに自由に使えます。収益化していても問題ありません。' },
      { list: [
        '無料版：ライセンスを添えれば改変や無料での再配布ができます。このソフト自体や、主にこのソフトで成り立つ商品やサービスの販売はできません',
        'PRO 版：同じように自由に使えますが、ファイルの配布や販売はできません',
      ] },
      { p: 'ライセンス本文と、使用している他のソフトウェアの一覧は、メイン画面左下の「© 2026 Yomumi」から読めます。' },
    ],
  },
];

export const MANUAL: Record<UILang, ManualSection[]> = { th, en, ja };
