import type { UILang } from './translations';

/**
 * The manual: pictures with numbers in them, and under each picture the same numbers in words.
 * The program shows it, and scripts/e2e/manual.ts makes the pictures and the PDF files from it.
 */

/** Every picture there is. What it shows and where its numbers point is in scripts/e2e/manual-scenes.ts. */
export type PictureId =
  | 'install-warning' | 'install-run' | 'install-start' | 'install-open'
  | 'start-language' | 'start-mic' | 'start-allow' | 'start-heard' | 'start-obs'
  | 'main'
  | 'obs-ways' | 'obs-menu' | 'obs-websocket' | 'obs-done'
  | 'translator' | 'key'
  | 'mic' | 'look' | 'live'
  | 'phrases' | 'glossary' | 'export'
  | 'status';

export type ManualBlock =
  | { p: string }
  /** The points are numbered from 1, as the marks in the picture are. */
  | { pic: PictureId; alt: string; points: string[] }
  | { list: string[] }
  | { problem: string; fix: string };

export interface ManualSection {
  id: string;
  title: string;
  /** Marks a part that only the Pro edition has. */
  pro?: boolean;
  /** Needed before the program runs, so only the PDF beside the installer has it. */
  fileOnly?: boolean;
  blocks: ManualBlock[];
}

const th: ManualSection[] = [
  {
    id: 'install', title: 'ติดตั้ง', fileOnly: true,
    blocks: [
      { p: 'เปิดไฟล์ติดตั้ง ถ้า Windows ขึ้นหน้าต่างสีฟ้าแบบนี้ แปลว่ายังไม่รู้จักโปรแกรม ไม่ได้แปลว่าเจอไวรัส กดต่อเฉพาะไฟล์ที่โหลดจากหน้าร้านของ Lumichandesu' },
      { pic: 'install-warning', alt: 'หน้าต่างเตือนของ Windows', points: ['กดตัวหนังสือ More info'] },
      { pic: 'install-run', alt: 'หน้าต่างเตือนหลังกด More info', points: ['กดปุ่ม Run anyway ที่ขึ้นมาใหม่ ดูให้ชื่อไฟล์เป็น VTuber-Subtitle-Studio'] },
      { pic: 'install-start', alt: 'หน้าแรกของตัวติดตั้ง', points: ['กดต่อไป แล้วกดตกลงในหน้าสัญญาอนุญาต รอไม่กี่วินาที'] },
      { pic: 'install-open', alt: 'หน้าสุดท้ายของตัวติดตั้ง', points: ['ติ๊กไว้แบบนี้', 'กดเสร็จสิ้น โปรแกรมจะเปิดเอง'] },
      { p: 'ควรมี Google Chrome ในเครื่อง เพราะตัวแปลฟรีอยู่ในนั้น ถ้ายังไม่มี โปรแกรมจะพาไปโหลด' },
    ],
  },
  {
    id: 'start', title: 'เริ่มใช้ใน 3 ขั้น',
    blocks: [
      { p: 'เปิดครั้งแรก หน้าต่างนี้จะขึ้นมาเอง' },
      { pic: 'start-language', alt: 'ขั้นที่ 1 เลือกภาษา', points: ['ภาษาที่คุณพูด', 'ภาษาที่อยากให้คนดูอ่าน', 'กดถัดไป'] },
      { pic: 'start-mic', alt: 'ขั้นที่ 2 เปิดไมค์', points: ['กดเปิดไมค์'] },
      { pic: 'start-allow', alt: 'Chrome ขออนุญาตใช้ไมค์', points: ['Chrome ถามว่าให้ใช้ไมค์ไหม กดปุ่มอนุญาตอันบนสุด', 'ตรงนี้จะเป็นชื่อไมค์ของคุณ เครื่องที่ถ่ายภาพนี้ไม่มีไมค์'] },
      { pic: 'start-heard', alt: 'ขั้นที่ 2 หลังพูดแล้ว', points: ['พูดหนึ่งประโยค คำพูดกับคำแปลจะขึ้นตรงนี้', 'กดถัดไป'] },
      { pic: 'start-obs', alt: 'ขั้นที่ 3 เอาซับเข้า OBS', points: ['เปิด OBS ไว้ แล้วกดปุ่มนี้ เสร็จแล้ว'] },
      { p: 'อยากตั้งใหม่ กด "ตั้งค่าทีละขั้น" ที่มุมล่างขวาของหน้าหลัก' },
    ],
  },
  {
    id: 'main', title: 'หน้าหลักมีอะไรบ้าง',
    blocks: [
      { pic: 'main', alt: 'หน้าหลักของโปรแกรม', points: [
        'ไฟสามดวง ไมค์ ตัวแปล OBS เขียวครบคือพร้อม ดวงไหนไม่เขียวให้กดที่ดวงนั้น',
        'ภาพที่คนดูเห็น',
        'เริ่มหรือหยุดฟังไมค์',
        'ตั้งภาษา หน้าตาซับ ไมค์ และปุ่มลัด',
        'ทุกประโยคที่พูดไปแล้ว',
        'ต่อกับ OBS',
      ] },
    ],
  },
  {
    id: 'obs', title: 'เอาซับเข้า OBS',
    blocks: [
      { p: 'กด "เชื่อมต่อ OBS" ที่มุมขวาบน แล้วเลือกวิธีเดียว ทำครั้งเดียว OBS จะจำไว้' },
      { pic: 'obs-ways', alt: 'หน้าต่างเชื่อมต่อกับ OBS', points: ['ง่ายสุด: กดปุ่มนี้ ใช้กับ OBS 28 ขึ้นไป', 'หรือลากป้ายนี้ไปปล่อยบน OBS', 'หรือคัดลอกที่อยู่ไปใส่ Browser Source เอง ขนาด 1920 x 1080'] },
      { p: 'ถ้าโปรแกรมบอกว่า OBS ต้องอนุญาตก่อน ให้ทำตามสองภาพนี้ใน OBS' },
      { pic: 'obs-menu', alt: 'เมนู Tools ของ OBS', points: ['กดเมนู Tools (เครื่องมือ)', 'เลือกอันที่มีคำว่า WebSocket'] },
      { pic: 'obs-websocket', alt: 'หน้าต่างตั้งค่า WebSocket ของ OBS', points: ['ติ๊กช่องแรก', 'กด OK (ตกลง) แล้วซับจะเข้า OBS เอง'] },
      { p: 'สำเร็จแล้วจะเป็นแบบนี้' },
      { pic: 'obs-done', alt: 'OBS ที่มีซับแล้ว', points: ['Subtitle Studio ต้องอยู่บนสุดของช่องนี้', 'ซับขึ้นบนภาพ พื้นหลังใสอยู่แล้ว'] },
      { p: 'ตอนสตรีมให้เปิดโปรแกรมนี้ไว้ ย่อได้ แต่อย่าปิด' },
    ],
  },
  {
    id: 'translator', title: 'ตัวแปลฟรีในเครื่อง',
    blocks: [
      { pic: 'translator', alt: 'แท็บภาษาและตัวแปล', points: ['เลือกอันนี้ ฟรี ไม่ต้องใช้คีย์ และข้อความไม่ออกจากเครื่อง', 'ขึ้นสีเขียวคือพร้อม ถ้าเห็นปุ่มดาวน์โหลด ให้กดหนึ่งครั้ง'] },
      { p: 'ใช้ได้กับ Google Chrome 138 ขึ้นไป ส่วน Microsoft Edge ใช้ได้เฉพาะบางเครื่อง' },
    ],
  },
  {
    id: 'key', title: 'ใช้ API key ของตัวเอง', pro: true,
    blocks: [
      { p: 'สำหรับคนที่อยากได้คำแปลเป็นธรรมชาติขึ้น ไม่ใส่ก็ใช้โปรแกรมได้ครบ' },
      { pic: 'key', alt: 'ช่องใส่ API key', points: ['เลือกบริการ', 'กดลิงก์นี้เพื่อไปขอคีย์', 'วางคีย์ที่นี่', 'กดทดสอบแล้วบันทึก'] },
      { list: [
        'Google Gemini: มีคีย์ฟรี ใช้ได้จำกัดต่อวัน และ Google อาจนำข้อความไปพัฒนาบริการ',
        'Google Cloud Translation: ฟรี 500,000 ตัวอักษรต่อเดือน ต้องผูกบัตร เกินแล้วคิดเงิน',
        'OpenAI: ต้องเติมเงินก่อน คิดตามที่ใช้',
      ] },
      { p: 'ถ้าบริการล่มกลางสตรีม โปรแกรมจะสลับไปใช้ตัวแปลฟรีในเครื่องให้เอง ราคาและโควตาเป็นของผู้ให้บริการ ดูที่เว็บของเขาก่อนใช้' },
    ],
  },
  {
    id: 'mic', title: 'ไมค์',
    blocks: [
      { pic: 'mic', alt: 'แท็บไมค์', points: ['เลือกไมค์ที่ใช้พูด', 'เพิ่งเสียบไมค์ กดสแกนใหม่', 'ซับโดนตัดกลางประโยค เลือกซ้าย อยากให้ไวขึ้น เลือกขวา'] },
      { p: 'การฟังเสียงใช้ระบบของ Chrome จึงต้องต่ออินเทอร์เน็ต' },
    ],
  },
  {
    id: 'look', title: 'หน้าตาซับ',
    blocks: [
      { pic: 'look', alt: 'แท็บหน้าตาซับ', points: ['กดเลือกแบบสำเร็จ', 'เปลี่ยนฟอนต์', 'ปรับขนาดและขอบ', 'ปรับสี', 'กดเลือกว่าให้ซับอยู่ตรงไหนของจอ', 'ตั้งว่ากี่วินาทีซับหายไป ซ้ายสุดคือค้างไว้'] },
      { p: 'ปรับแล้วเห็นผลทันทีทั้งในภาพตัวอย่างและใน OBS' },
    ],
  },
  {
    id: 'live', title: 'ระหว่างไลฟ์',
    blocks: [
      { pic: 'live', alt: 'แท็บระหว่างไลฟ์', points: ['กดปุ่มนี้ แล้วกดปุ่มบนคีย์บอร์ดที่อยากใช้เปิดปิดไมค์ ใช้ได้แม้อยู่ในเกม', 'ปุ่มเอาซับลงจากจอทันที', 'พิมพ์คำที่ห้ามขึ้นจอ เช่น ชื่อจริง', 'กดเพิ่ม คำนั้นจะกลายเป็น ***'] },
      { p: 'คำที่ซ่อนไว้หายจากทั้งซับ คำแปล และไฟล์ซับ แต่คนดูยังได้ยินเสียงคุณพูด' },
    ],
  },
  {
    id: 'pro', title: 'ปุ่มประโยคลัด พจนานุกรม และไฟล์ซับ', pro: true,
    blocks: [
      { pic: 'phrases', alt: 'ปุ่มประโยคลัด', points: ['กดหนึ่งครั้ง ประโยคและคำแปลขึ้นจอทันที', 'กดแก้ประโยค เพื่อใส่ประโยคของคุณเอง'] },
      { pic: 'glossary', alt: 'พจนานุกรมคำเฉพาะ', points: ['คำที่คุณพูด เช่น ชื่อช่อง', 'คำที่อยากให้ขึ้นจอ', 'กดเพิ่ม'] },
      { pic: 'export', alt: 'ปุ่มส่งออกไฟล์ซับ', points: ['กดเพื่อเก็บทุกประโยคเป็นไฟล์ซับ ใช้ในโปรแกรมตัดต่อได้'] },
      { p: 'เวลาในไฟล์นับจากประโยคแรก ให้เลื่อนไฟล์ให้ตรงกับคลิป' },
      { p: 'ลืมเก็บก่อนปิดโปรแกรมก็ไม่เป็นไร ซับของสตรีมก่อนหน้ารออยู่ใต้ประวัติคำพูด เก็บไว้ให้หนึ่งสตรีม' },
    ],
  },
  {
    id: 'light', title: 'เครื่องไม่แรง ใช้แบบนี้',
    blocks: [
      { list: [
        'ย่อหน้าต่างโปรแกรมไว้ตอนเล่นเกม โปรแกรมจะหยุดวาดหน้าจอ แต่ยังฟังและแปลต่อ',
        'แปลภาษาเดียวถ้าพอ คู่ที่มีภาษาอังกฤษเบาสุด ประหยัดแรมราว 75 MB',
        'กดหยุดไมค์ตอนพัก แล้วโปรแกรมแทบไม่ใช้ CPU',
        'ปิดแท็บ Chrome อื่นที่เปิดทิ้งไว้ เพราะแต่ละแท็บก็กินแรม',
      ] },
      { p: 'ตอนพูด ทั้งหมดใช้แรมราว 240 MB ถ้าแปลสองภาษา หรือราว 155 MB ถ้าแปลภาษาเดียว เกือบทั้งหมดเป็นของ Chrome ที่ฟังเสียงและแปล ส่วนนี้ลดต่อไม่ได้ ตัวโปรแกรมเองใช้ไม่ถึง 2 MB' },
    ],
  },
  {
    id: 'fix', title: 'แก้ปัญหา',
    blocks: [
      { p: 'ดูไฟสามดวงบนหัวโปรแกรมก่อน ดวงที่ไม่เขียวคือจุดที่ต้องแก้ กดได้เลย' },
      { pic: 'status', alt: 'ป้ายสถานะสามอัน', points: ['ไมค์ปิดอยู่: กดเพื่อเริ่มฟัง', 'ตัวแปลยังไม่พร้อม: กดแล้วกดดาวน์โหลด', 'OBS ยังไม่ต่อ: กดแล้วกดปุ่มใหญ่'] },
      { problem: 'พูดแล้วไม่มีซับ', fix: 'ถ้าแถบระดับเสียงไม่ขยับ เลือกไมค์ตัวอื่นในแท็บ "ไมค์"' },
      { problem: 'ในโปรแกรมมีซับ แต่ใน OBS ไม่มี', fix: 'เลื่อน Subtitle Studio ขึ้นบนสุดในช่อง Sources ของฉากนั้น' },
      { problem: 'ลากไปวางใน OBS ไม่ได้', fix: 'ปิด OBS แล้วเปิดใหม่แบบปกติ ไม่ใช่ Run as administrator หรือใช้ปุ่มแทน' },
      { problem: 'ซับขึ้นช้า', fix: 'ใต้ภาพตัวอย่างมีเวลาที่วัดจริง ถ้าคำแปลช้า ลองใช้ "แปลในเครื่อง" ถ้าคำพูดเองขึ้นช้า ให้ดูอินเทอร์เน็ต' },
      { problem: 'หน้าโปรแกรมค้างหรือล้มกลางไลฟ์', fix: 'รอไม่เกินครึ่งนาที โปรแกรมจะเปิดใหม่ให้เองหลังเกม ประโยคที่พูดไปแล้วยังอยู่ครบ' },
      { problem: 'ไมค์หลุด', fix: 'เสียบกลับ แล้วโปรแกรมจะฟังต่อเอง ระหว่างนั้นถ้ามีไมค์ตัวอื่น โปรแกรมจะใช้ตัวนั้นแทน' },
      { problem: 'อยากแน่ใจว่าไฟล์ติดตั้งเป็นตัวจริง', fix: 'เปิด PowerShell ในโฟลเดอร์ที่โหลดไฟล์ พิมพ์ Get-FileHash ตามด้วยชื่อไฟล์ ตัวเลขต้องตรงกับในหน้าดาวน์โหลด ถ้าไม่ตรง อย่าเปิด' },
    ],
  },
  {
    id: 'privacy', title: 'ข้อมูลของคุณไปไหนบ้าง',
    blocks: [
      { list: [
        'เสียงพูด: Chrome ส่งไปให้ Google ถอดเป็นข้อความ',
        'ข้อความที่แปล: แปลในเครื่อง ไม่ออกไปไหน ถ้าใช้คีย์ของตัวเอง จะส่งไปบริการที่คุณเลือก',
        'API key: เก็บใน Windows Credential Manager ของคุณ ส่งไปเฉพาะบริการนั้น ไม่แสดงใน OBS',
        'การตั้งค่า คำแปลเก่า และซับของสตรีมล่าสุดสองครั้ง: อยู่ใน %LOCALAPPDATA%\\VTuber Subtitle Studio',
        'โปรแกรมไม่เก็บสถิติการใช้งาน และรับการเชื่อมต่อจากเครื่องนี้เท่านั้น',
      ] },
      { p: 'ถอนโปรแกรมได้ที่ Settings > Apps ของ Windows ตอนถอนเลือกได้ว่าจะลบข้อมูลพวกนี้ด้วยไหม' },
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
      { p: 'อ่านสัญญาฉบับเต็มได้ที่ "© 2026 Yomumi" มุมล่างซ้ายของหน้าหลัก' },
    ],
  },
];

const en: ManualSection[] = [
  {
    id: 'install', title: 'Install it', fileOnly: true,
    blocks: [
      { p: "Open the installer. If Windows shows a blue window like this, it does not know the program yet. It does not mean a virus was found. Go on only if you got the file from Lumichandesu's store page." },
      { pic: 'install-warning', alt: 'The warning of Windows', points: ['Press the words More info'] },
      { pic: 'install-run', alt: 'The warning after pressing More info', points: ['Check that the file name is VTuber-Subtitle-Studio, then press Run anyway'] },
      { pic: 'install-start', alt: 'First page of the installer', points: ['Press Next, then agree to the licence. It takes a few seconds'] },
      { pic: 'install-open', alt: 'Last page of the installer', points: ['Leave this ticked', 'Press Finish and the program opens'] },
      { p: 'Have Google Chrome on the PC, because the free translator is part of it. If it is missing, the program shows you where to get it.' },
    ],
  },
  {
    id: 'start', title: 'Start in 3 steps',
    blocks: [
      { p: 'This window opens by itself the first time.' },
      { pic: 'start-language', alt: 'Step 1, languages', points: ['The language you speak', 'The language your viewers read', 'Press Next'] },
      { pic: 'start-mic', alt: 'Step 2, the mic', points: ['Press Turn on the mic'] },
      { pic: 'start-allow', alt: 'Chrome asks to use the mic', points: ['Chrome asks if it may use the mic. Press the top Allow button', 'Your mic is named here. The PC in this picture has none'] },
      { pic: 'start-heard', alt: 'Step 2, after you spoke', points: ['Say one sentence. Your words and the translation show here', 'Press Next'] },
      { pic: 'start-obs', alt: 'Step 3, subtitles in OBS', points: ['Open OBS, then press this. Done'] },
      { p: 'To do it again, press "Set up step by step" at the bottom right of the main screen.' },
    ],
  },
  {
    id: 'main', title: 'What is on the main screen',
    blocks: [
      { pic: 'main', alt: 'The main screen', points: [
        'Three lights: mic, translator, OBS. All green means ready. If one is not, press it',
        'What your viewers see',
        'Start or stop the mic',
        'Languages, subtitle look, mic and keys',
        'Everything you have said',
        'Connect to OBS',
      ] },
    ],
  },
  {
    id: 'obs', title: 'Subtitles in OBS',
    blocks: [
      { p: 'Press "Connect to OBS" at the top right and use one of these. You do it once and OBS remembers.' },
      { pic: 'obs-ways', alt: 'The Connect to OBS window', points: ['Easiest: press this button. Needs OBS 28 or later', 'Or drag this onto OBS', 'Or copy the address into a Browser Source, 1920 x 1080'] },
      { p: 'If the program says OBS must allow it first, do what these two pictures show in OBS.' },
      { pic: 'obs-menu', alt: 'The Tools menu in OBS', points: ['Open Tools', 'Choose the one with WebSocket in its name'] },
      { pic: 'obs-websocket', alt: 'The WebSocket settings in OBS', points: ['Tick the first box', 'Press OK. The subtitles then go into OBS by themselves'] },
      { p: 'When it worked, it looks like this.' },
      { pic: 'obs-done', alt: 'OBS with the subtitles', points: ['Subtitle Studio belongs at the top of this list', 'The subtitle on your picture. The background is already see-through'] },
      { p: 'Keep this program open while you stream. You can minimise it, but do not close it.' },
    ],
  },
  {
    id: 'translator', title: 'The free translator',
    blocks: [
      { pic: 'translator', alt: 'The Languages tab', points: ['Pick this one. Free, no key, and the text stays on your PC', 'Green means ready. If you see a download button, press it once'] },
      { p: 'Works with Google Chrome 138 or later. Microsoft Edge has it on some PCs only.' },
    ],
  },
  {
    id: 'key', title: 'Use your own API key', pro: true,
    blocks: [
      { p: 'For more natural translations. The program works fully without it.' },
      { pic: 'key', alt: 'Where the API key goes', points: ['Pick a service', 'Press this link to get a key', 'Paste the key here', 'Press Test and save'] },
      { list: [
        'Google Gemini: has a free key with a daily limit, and Google may use the text to improve its products',
        'Google Cloud Translation: 500,000 characters a month are free, a card is needed, and more costs money',
        'OpenAI: needs credit first, and you pay for what you use',
      ] },
      { p: "If the service fails while you stream, the free translator takes over by itself. Prices and limits are the provider's own, so check their site first." },
    ],
  },
  {
    id: 'mic', title: 'Mic',
    blocks: [
      { pic: 'mic', alt: 'The Mic tab', points: ['Pick the mic you talk into', 'Just plugged one in? Press Rescan', 'Lines cut in the middle? Use the left one. Want them sooner? Use the right one'] },
      { p: 'Chrome does the listening, so you need the internet.' },
    ],
  },
  {
    id: 'look', title: 'Subtitle look',
    blocks: [
      { pic: 'look', alt: 'The Subtitle look tab', points: ['Pick a ready-made look', 'Change the font', 'Size and outline', 'Colours', 'Where on the screen the subtitles stand', 'After how many seconds the line goes. Fully left keeps it'] },
      { p: 'You see each change at once, in the picture and in OBS.' },
    ],
  },
  {
    id: 'live', title: 'On stream',
    blocks: [
      { pic: 'live', alt: 'The On stream tab', points: ['Press here, then the key that should turn the mic on and off. It works inside a game', 'A key that takes the subtitles off the screen at once', 'Type a word that must never show, such as your real name', 'Press Add. It turns into ***'] },
      { p: 'A hidden word is gone from the subtitles, the translations and the subtitle file. Viewers still hear you say it.' },
    ],
  },
  {
    id: 'pro', title: 'Quick phrases, dictionary and subtitle files', pro: true,
    blocks: [
      { pic: 'phrases', alt: 'Quick phrases', points: ['One press puts the line and its translations on screen', 'Press Edit to put in your own'] },
      { pic: 'glossary', alt: 'The term dictionary', points: ['A word you say, such as your channel name', 'How it should show', 'Press Add'] },
      { pic: 'export', alt: 'The export buttons', points: ['Saves everything you said as a subtitle file for your video editor'] },
      { p: 'Times in the file count from your first line, so slide it to match your clip.' },
      { p: 'Closed the program without saving? The subtitles of your last stream wait under the history. One stream is kept.' },
    ],
  },
  {
    id: 'light', title: 'On a slow PC',
    blocks: [
      { list: [
        'Minimise the program while you play. It stops drawing its window but keeps listening and translating',
        'Translate into one language if that is enough. A pair with English in it is the lightest and saves about 75 MB',
        'Stop the mic during breaks. The program then uses almost no CPU',
        'Close other Chrome tabs you do not need. Each one takes memory too',
      ] },
      { p: 'While you talk, it all takes about 240 MB of memory with two translations, or about 155 MB with one. Nearly all of that is Chrome listening and translating, which cannot be cut. The program itself takes under 2 MB.' },
    ],
  },
  {
    id: 'fix', title: 'Fix a problem',
    blocks: [
      { p: 'Look at the three lights at the top first. The one that is not green needs fixing, so press it.' },
      { pic: 'status', alt: 'The three labels', points: ['Mic is off: press to start it', 'Translator not ready: press, then press Download', 'OBS not connected: press, then press the big button'] },
      { problem: 'I talk and nothing shows', fix: 'If the level bar does not move, pick another mic under "Mic".' },
      { problem: 'Subtitles show here but not in OBS', fix: 'Move Subtitle Studio to the top of Sources in that scene.' },
      { problem: 'I cannot drag it into OBS', fix: 'Close OBS and open it the normal way, not with Run as administrator, or use the button.' },
      { problem: 'Subtitles are slow', fix: 'Under the picture you see the measured time. If the translation is slow, try "On this PC". If your own words are slow to show, check your internet.' },
      { problem: 'The program hangs or crashes in the middle of a stream', fix: 'Wait up to half a minute. It opens again by itself behind your game, and no line is lost.' },
      { problem: 'The mic came unplugged', fix: 'Plug it back in and it goes on by itself. Until then another mic stands in, if there is one.' },
      { problem: 'I want to be sure the installer is the real one', fix: 'Open PowerShell in your download folder and type Get-FileHash and the file name. The number must match the one on the download page. If it does not, do not open the file.' },
    ],
  },
  {
    id: 'privacy', title: 'Where your data goes',
    blocks: [
      { list: [
        'Your voice: Chrome sends it to Google, which turns it into text',
        'Translated text: stays on your PC. With your own key it goes to the service you chose',
        'API keys: kept in your Windows Credential Manager, sent only to that service, never shown in OBS',
        'Settings, past translations and the subtitles of your last two streams: in %LOCALAPPDATA%\\VTuber Subtitle Studio',
        'The program collects no usage statistics and accepts connections from this PC only',
      ] },
      { p: 'Remove the program under Settings > Apps in Windows. It asks if this data should go too.' },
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
      { p: 'The full licence is under "© 2026 Yomumi" at the bottom left of the main screen.' },
    ],
  },
];

const ja: ManualSection[] = [
  {
    id: 'install', title: 'インストール', fileOnly: true,
    blocks: [
      { p: 'インストーラーを開きます。青い画面が出たら、Windows がまだこのソフトを知らないという意味です。ウイルスが見つかったわけではありません。Lumichandesu の販売ページから入手したファイルだけ、先へ進んでください。' },
      { pic: 'install-warning', alt: 'Windows の警告画面', points: ['「詳細情報」（More info）の文字を押す'] },
      { pic: 'install-run', alt: '詳細情報を押した後の画面', points: ['ファイル名が VTuber-Subtitle-Studio なのを確かめ、「実行」（Run anyway）を押す'] },
      { pic: 'install-start', alt: 'インストーラーの最初の画面', points: ['「次へ」を押し、ライセンスに同意します。数秒で終わります'] },
      { pic: 'install-open', alt: 'インストーラーの最後の画面', points: ['チェックはこのまま', '「完了」を押すとアプリが開きます'] },
      { p: '無料の翻訳は Google Chrome に入っているので、Chrome を用意してください。ない場合は、アプリが入手先を案内します。' },
    ],
  },
  {
    id: 'start', title: '3 ステップで開始',
    blocks: [
      { p: '初めて開くと、この画面が自動で出ます。' },
      { pic: 'start-language', alt: 'ステップ 1 言語', points: ['あなたが話す言語', '視聴者が読む言語', '「次へ」を押す'] },
      { pic: 'start-mic', alt: 'ステップ 2 マイク', points: ['マイクをオンにする'] },
      { pic: 'start-allow', alt: 'Chrome のマイク許可', points: ['Chrome がマイクの使用を確認します。一番上の許可を押す', 'ここにはあなたのマイク名が出ます。撮影した PC にはマイクがありません'] },
      { pic: 'start-heard', alt: 'ステップ 2 話した後', points: ['一言話すと、言葉と翻訳がここに出ます', '「次へ」を押す'] },
      { pic: 'start-obs', alt: 'ステップ 3 OBS に字幕を入れる', points: ['OBS を開いて、このボタンを押せば完了'] },
      { p: 'もう一度行うときは、メイン画面右下の「順番に設定する」を押します。' },
    ],
  },
  {
    id: 'main', title: 'メイン画面の見方',
    blocks: [
      { pic: 'main', alt: 'メイン画面', points: [
        'マイク、翻訳、OBS の 3 つのランプ。全部緑なら準備完了。緑でないものを押すと直せます',
        '視聴者に見える画面',
        'マイクの開始と停止',
        '言語、字幕の見た目、マイク、キーの設定',
        '話した内容の一覧',
        'OBS に接続',
      ] },
    ],
  },
  {
    id: 'obs', title: 'OBS に字幕を入れる',
    blocks: [
      { p: '右上の「OBS に接続」を押し、どれか一つを行います。一度だけで OBS が覚えます。' },
      { pic: 'obs-ways', alt: 'OBS に接続する画面', points: ['一番簡単：このボタンを押す（OBS 28 以降）', 'または、これを OBS へドラッグ', 'または、アドレスをブラウザソースに貼る（1920 x 1080）'] },
      { p: 'OBS 側の許可が必要と出たら、OBS で次の 2 枚の通りに操作します。' },
      { pic: 'obs-menu', alt: 'OBS のツールメニュー', points: ['「ツール」を開く', 'WebSocket と書かれた項目を選ぶ'] },
      { pic: 'obs-websocket', alt: 'OBS の WebSocket 設定', points: ['一番上にチェックを入れる', 'OK を押すと、字幕が自動で OBS に入ります'] },
      { p: '成功すると、このようになります。' },
      { pic: 'obs-done', alt: '字幕が入った OBS', points: ['Subtitle Studio をこの一覧の一番上に置く', '画面に出た字幕。背景は最初から透明です'] },
      { p: '配信中はこのアプリを開いたままにします。最小化はできますが、閉じないでください。' },
    ],
  },
  {
    id: 'translator', title: '無料の PC 内翻訳',
    blocks: [
      { pic: 'translator', alt: '言語と翻訳のタブ', points: ['これを選ぶ。無料、キー不要、文章は PC の外に出ません', '緑なら準備完了。ダウンロードのボタンが出たら一度押す'] },
      { p: 'Google Chrome 138 以降で使えます。Microsoft Edge では一部の PC だけです。' },
    ],
  },
  {
    id: 'key', title: '自分の API キーを使う', pro: true,
    blocks: [
      { p: 'より自然な翻訳がほしい方向けです。なくても全機能を使えます。' },
      { pic: 'key', alt: 'API キーの入力欄', points: ['サービスを選ぶ', 'このリンクからキーを取得', 'ここにキーを貼る', '「テストして保存」を押す'] },
      { list: [
        'Google Gemini：無料キーあり。1 日の上限があり、Google が文章をサービス改善に使うことがあります',
        'Google Cloud Translation：月 50 万文字まで無料。カード登録が必要で、超えると有料です',
        'OpenAI：先に入金が必要で、使った分だけ支払います',
      ] },
      { p: '配信中にサービスが止まると、無料の PC 内翻訳に自動で切り替わります。料金と上限は各社のものなので、先に公式サイトで確認してください。' },
    ],
  },
  {
    id: 'mic', title: 'マイク',
    blocks: [
      { pic: 'mic', alt: 'マイクのタブ', points: ['話すマイクを選ぶ', '挿したばかりなら再スキャン', '文が途中で切れるなら左、早く出したいなら右'] },
      { p: '聞き取りは Chrome が行うので、インターネットが必要です。' },
    ],
  },
  {
    id: 'look', title: '字幕の見た目',
    blocks: [
      { pic: 'look', alt: '字幕の見た目のタブ', points: ['用意されたデザインを選ぶ', 'フォントを変える', '大きさと縁取り', '色', '画面のどこに字幕を出すか', '何秒で字幕を消すか。左端なら消えません'] },
      { p: '変更はプレビューと OBS にすぐ反映されます。' },
    ],
  },
  {
    id: 'live', title: '配信中',
    blocks: [
      { pic: 'live', alt: '配信中のタブ', points: ['ここを押してから、マイクのオン・オフに使うキーを押す。ゲーム中も使えます', '字幕をすぐ画面から消すキー', '本名など、画面に出したくない言葉を入力', '追加を押すと *** になります'] },
      { p: '隠した言葉は字幕、翻訳、字幕ファイルから消えますが、声は視聴者に聞こえます。' },
    ],
  },
  {
    id: 'pro', title: 'ワンクリック字幕、辞書、字幕ファイル', pro: true,
    blocks: [
      { pic: 'phrases', alt: 'ワンクリック字幕', points: ['一度押すと、文と翻訳がすぐ画面に出ます', '「編集」で自分の文を入れられます'] },
      { pic: 'glossary', alt: '用語辞書', points: ['話す言葉（チャンネル名など）', '画面に出したい言葉', '追加を押す'] },
      { pic: 'export', alt: '書き出しボタン', points: ['話した内容を字幕ファイルとして保存。編集ソフトで使えます'] },
      { p: '時刻は最初の一文から数えるので、動画に合わせてずらしてください。' },
      { p: '保存し忘れて閉じても大丈夫です。前回の配信の字幕が履歴の下に残っています（1 回分）。' },
    ],
  },
  {
    id: 'light', title: '重いパソコンで使うコツ',
    blocks: [
      { list: [
        'ゲーム中はアプリを最小化する。画面の描画は止まり、聞き取りと翻訳は続きます',
        '足りるなら翻訳先は一つにする。英語を含む組み合わせが一番軽く、約 75 MB 節約できます',
        '休憩中はマイクを止める。CPU をほとんど使わなくなります',
        '使わない Chrome のタブを閉じる。タブごとにメモリを使います',
      ] },
      { p: '話している間のメモリは、翻訳が 2 言語で約 240 MB、1 言語なら約 155 MB です。ほとんどは聞き取りと翻訳をする Chrome の分で、これ以上は減らせません。アプリ本体は 2 MB 未満です。' },
    ],
  },
  {
    id: 'fix', title: '困ったとき',
    blocks: [
      { p: 'まず上の 3 つのランプを見ます。緑でないものを押すと直せます。' },
      { pic: 'status', alt: '3 つのラベル', points: ['マイクがオフ：押して開始', '翻訳が未準備：押してダウンロード', 'OBS が未接続：押して大きなボタンを押す'] },
      { problem: '話しても何も出ない', fix: '音量バーが動かないときは「マイク」で別のマイクを選んでください。' },
      { problem: 'アプリには出るが OBS に出ない', fix: 'そのシーンのソースで Subtitle Studio を一番上に移動してください。' },
      { problem: 'OBS へドラッグできない', fix: 'OBS を閉じ、管理者としてではなく普通に開き直すか、ボタンを使ってください。' },
      { problem: '字幕が遅い', fix: '画面の下に実測時間が出ます。翻訳が遅いときは「この PC で翻訳」を試し、言葉自体が遅いときはネット環境を確認してください。' },
      { problem: '配信中に画面が固まった、落ちた', fix: '30 秒ほど待つと、ゲームの後ろで自動的に開き直します。それまでの字幕は残っています。' },
      { problem: 'マイクが抜けた', fix: '挿し直せば自動で再開します。その間は、別のマイクがあればそちらを使います。' },
      { problem: 'インストーラーが本物か確かめたい', fix: 'ダウンロードしたフォルダーで PowerShell を開き、Get-FileHash に続けてファイル名を入力します。ダウンロードページの数字と違うときは開かないでください。' },
    ],
  },
  {
    id: 'privacy', title: 'データの行き先',
    blocks: [
      { list: [
        '声：Chrome が Google に送り、文字にします',
        '翻訳する文章：PC の外に出ません。自分のキーを使うと、選んだサービスに送られます',
        'API キー：Windows の資格情報マネージャーに保存し、そのサービスにだけ送ります。OBS には表示しません',
        '設定、過去の翻訳、直近 2 回の配信の字幕：%LOCALAPPDATA%\\VTuber Subtitle Studio にあります',
        '利用統計は集めず、この PC からの接続だけを受け付けます',
      ] },
      { p: '削除は Windows の「設定 > アプリ」から。これらのデータも消すか選べます。' },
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
      { p: 'ライセンス本文は、メイン画面左下の「© 2026 Yomumi」から読めます。' },
    ],
  },
];

export const MANUAL: Record<UILang, ManualSection[]> = { th, en, ja };
