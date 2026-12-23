/**
 * Makes the pictures of the manual from the real program, and the manual as PDF files.
 *
 *   bun scripts/e2e/manual.ts studio --edition pro|free     the studio's own screens, from dist/ui
 *   bun scripts/e2e/manual.ts windows [--setup setup.exe]   the installer, Chrome's question and OBS
 *   bun scripts/e2e/manual.ts pdf --out folder              one PDF for each language
 *
 * Add --lang th,ja,en or --only main,look for a part of it. For Windows with Chrome (and OBS for
 * `windows`); the machine's screen, mouse and OBS settings are used, so run it on a test machine.
 * The pictures go to src-ui/assets/manual and are part of the repo.
 */
import fs from 'fs';
import path from 'path';
import { parseArgs } from 'util';
import { pathToFileURL } from 'url';
import { findBrowser, launchBrowser, type Browser, type Page } from './cdp';
import { click, startApp } from './app';
import { ObsUnderTest } from './obs-app';
import { SCENES, type Mark, type Scene } from './manual-scenes';
import { MANUAL, type PictureId } from '../../src-ui/i18n/manual';
import { UI_TRANSLATIONS, type UILang } from '../../src-ui/i18n/translations';
import { LAYOUT_TEXT } from '../../src-ui/i18n/layout';
import { LIVE_TEXT } from '../../src-ui/i18n/live';
import { STUDIO_TEXT } from '../../src-ui/i18n/studio';

const { values: arg, positionals: [what] } = parseArgs({
  allowPositionals: true,
  options: {
    edition: { type: 'string', default: 'pro' }, lang: { type: 'string', default: 'th,ja,en' }, only: { type: 'string' },
    out: { type: 'string', default: 'manual-pdf' }, setup: { type: 'string' }, raw: { type: 'string' },
  },
});
const edition = arg.edition as 'pro' | 'free';
const langs = arg.lang!.split(',') as UILang[];
const only = arg.only?.split(',');
const wanted = (id: PictureId) => !only || only.includes(id);
const repo = path.resolve(import.meta.dir, '..', '..');
const pictures = path.join(repo, 'src-ui', 'assets', 'manual');
const WIDE = { left: 84, right: 84, top: 14, bottom: 14 };

// ---- drawing the numbers -------------------------------------------------------------------------

/** Runs in the page: rings, arrows and numbers over what is there. Gives back what they cover. */
function draw(marks: { box: number[]; from: string; arrow?: number; along?: number; pad?: number }[]) {
  const R = 17;
  const PINK = '#D6336C';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'manual-marks';
  svg.setAttribute('style', 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99999;pointer-events:none;overflow:visible');
  let shapes = '';
  let numbers = '';
  marks.forEach(({ box, from, arrow = 60, along = 0.5, pad = 5 }, i) => {
    const [x, y, w, h] = [box[0] - pad, box[1] - pad, box[2] + 2 * pad, box[3] + 2 * pad];
    const ring = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(14, h / 2)}" fill="none" `;
    shapes += `${ring}stroke="#fff" stroke-width="7"/>${ring}stroke="${PINK}" stroke-width="3.5"/>`;
    const side = { left: [x, y + h * along, -1, 0], right: [x + w, y + h * along, 1, 0], top: [x + w * along, y, 0, -1], bottom: [x + w * along, y + h, 0, 1] }[from]!;
    const [ex, ey, dx, dy] = side;
    const cx = ex + dx * (arrow ? arrow + R : 0);
    const cy = ey + dy * (arrow ? arrow + R : 0);
    if (arrow) {
      // The head stops just before the ring.
      const [tx, ty] = [ex + dx * 4, ey + dy * 4];
      const [bx, by] = [tx + dx * 15, ty + dy * 15];
      const head = `M${tx} ${ty}L${bx - dy * 9} ${by + dx * 9}L${bx + dy * 9} ${by - dx * 9}Z`;
      const line = `<path d="M${cx} ${cy}L${bx} ${by}" fill="none" `;
      shapes += `${line}stroke="#fff" stroke-width="9"/><path d="${head}" fill="#fff" stroke="#fff" stroke-width="6" stroke-linejoin="round"/>${line}stroke="${PINK}" stroke-width="4.5"/><path d="${head}" fill="${PINK}"/>`;
    }
    numbers += `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${PINK}" stroke="#fff" stroke-width="2.5"/><text x="${cx}" y="${cy + 7}" text-anchor="middle" fill="#fff" style="font:600 20px Kanit,'Segoe UI',sans-serif">${i + 1}</text>`;
  });
  svg.innerHTML = shapes + numbers;
  document.body.append(svg);
}

async function save(page: Page, clip: { x: number; y: number; width: number; height: number }, file: string) {
  // Chrome takes no picture of a window it does not paint, and does not say so.
  const { data } = await Promise.race([
    page.send('Page.captureScreenshot', { format: 'webp', quality: 82, clip: { ...clip, scale: 1 } }),
    Bun.sleep(20_000).then(() => { throw new Error(`no picture for ${path.basename(file)} within 20 s`); }),
  ]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`      ${path.relative(repo, file)}  ${Math.round(clip.width)} x ${Math.round(clip.height)}, ${Math.round(fs.statSync(file).size / 1024)} KB`);
}

const HIDE: Record<NonNullable<Scene['alone']>, string> = {
  dialog: 'header, main, footer { visibility: hidden } .fixed.inset-0 { background: var(--sunken) !important }',
  settings: 'header, footer, main > :first-child { visibility: hidden } #root { padding: 0 90px }',
  phrases: 'header, footer, main > section, main > div > :not(:nth-child(2)) { visibility: hidden } #root { padding: 0 90px }',
  history: 'header, footer, main > section, main > div > :not(:nth-child(3)) { visibility: hidden } #root { padding: 0 90px }',
  header: 'main, footer, header > div > :not(:nth-child(2)) { visibility: hidden } header { border-color: transparent !important }',
};

/** One picture of what is on the page now. */
async function take(page: Page, scene: Scene, lang: UILang) {
  const ring = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important } ::-webkit-scrollbar { display: none }';
  await page.eval(`document.head.append(Object.assign(document.createElement('style'), { id: 'manual-style', textContent: ${JSON.stringify(ring + (scene.alone ? HIDE[scene.alone] : ''))} }))`);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  await page.eval('document.activeElement?.blur()');
  await Bun.sleep(250);
  const box = async (at: string) => {
    const r = await page.eval<number[] | null>(`(() => { const e = ${at}; if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`);
    if (!r || !r[2]) throw new Error(`${scene.id}: nothing at ${at}`);
    return r;
  };
  await page.eval(scene.alone === 'phrases' || scene.alone === 'history' ? `(${scene.keep}).scrollIntoView({ block: 'center' })` : 'scrollTo(0, 0)');
  const marks = [];
  for (const m of scene.marks(lang)) marks.push({ ...m, box: typeof m.at === 'string' ? await box(m.at) : m.at });
  const [x, y, w, h] = scene.id === 'main' ? [0, 0, scene.size[0], scene.size[1]] : await box(scene.keep);
  await page.eval(`(${draw})(${JSON.stringify(marks)})`);
  const { left = 0, right = 0, top = 0, bottom = 0 } = scene.room;
  // The picture is cut from the page, not from what the window shows of it.
  const [sx, sy] = await page.eval<number[]>('[scrollX, scrollY]');
  const clip = { x: Math.max(0, x - left) + sx, y: Math.max(0, y - top) + sy, width: w + left + right, height: h + top + bottom };
  await save(page, clip, path.join(pictures, scene.of === 'both' ? edition : 'shared', lang, `${scene.id}.webp`));
  await page.eval(`(document.getElementById('manual-marks')?.remove(), document.getElementById('manual-style')?.remove())`);
}

/** Numbers over a picture taken of another program. */
async function takeOver(page: Page, file: string, keep: number[], marks: (Omit<Mark, 'at'> & { at: number[] })[], room: Scene['room'], to: { id: PictureId; lang: UILang }) {
  const { left = 0, right = 0, top = 0, bottom = 0 } = room;
  const [w, h] = [keep[2] + left + right, keep[3] + top + bottom];
  await page.setViewport(w, h, 1);
  const png = `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  await page.eval(`(async () => {
    document.body.innerHTML = '<div style="position:fixed;left:${left}px;top:${top}px;width:${keep[2]}px;height:${keep[3]}px;overflow:hidden"><img style="position:absolute;max-width:none;left:${-keep[0]}px;top:${-keep[1]}px"></div>';
    document.body.style.cssText = 'margin:0;background:#F7F2E9';
    const img = document.querySelector('img'); img.src = ${JSON.stringify(png)}; await img.decode();
  })()`);
  await page.eval(`(${draw})(${JSON.stringify(marks.map((m) => ({ ...m, box: [m.at[0] - keep[0] + left, m.at[1] - keep[1] + top, m.at[2], m.at[3]] })))})`);
  await save(page, { x: 0, y: 0, width: w, height: h }, path.join(pictures, 'shared', to.lang, `${to.id}.webp`));
}

// ---- the studio ----------------------------------------------------------------------------------

/** What is said in the pictures: a line in each language, with its translations. */
const LINES = [
  { th: 'สวัสดีทุกคน วันนี้มาเล่นเกมใหม่กัน', ja: 'みんなこんにちは、今日は新しいゲームをやるよ', en: 'Hi everyone, today we are playing a new game' },
  { th: 'ขอบคุณที่แวะมาดูนะ', ja: '見に来てくれてありがとう', en: 'Thanks for stopping by' },
  { th: 'ด่านนี้ยากมาก แต่จะลองอีกรอบ', ja: 'このステージは難しいけど、もう一回やってみる', en: 'This level is hard, but I will try once more' },
];

async function studio() {
  const app = await startApp(repo);
  const browser = await launchBrowser(findBrowser('chrome')!, {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--window-size=1500,1000', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--hide-scrollbars'],
  });
  const page = await browser.newPage();
  const settings = (language: object) => fetch(`${app.base}/api/config/language`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(language) });
  const others = (lang: UILang) => (['ja', 'en', 'th'] as UILang[]).filter((l) => l !== lang);
  const prepare = (lang: UILang) => settings({ sourceLang: lang, targetLangs: edition === 'free' ? others(lang).slice(0, 1) : others(lang), aiEngine: 'built-in' });
  const open = async (lang: UILang, size: readonly [number, number], sharp: number) => {
    await page.setViewport(size[0], size[1], sharp);
    // The change of language made just before starts a translator. Chrome crashes when the page goes in that moment.
    await Bun.sleep(700);
    await page.goto(`${app.base}/?guide=0&lang=${lang}`);
    await page.waitFor(`document.body.innerText.includes(${JSON.stringify(LAYOUT_TEXT[lang].stageTitle)})`);
    await Bun.sleep(400);
    // The mic comes on by itself once it is allowed; these pictures start from a mic that is off.
    if (await page.eval(`document.querySelector('main').innerText.includes(${JSON.stringify(UI_TRANSLATIONS[lang].stopMicBtn)})`)) await click(page, UI_TRANSLATIONS[lang].stopMicBtn, 'main');
    await page.waitFor(`document.querySelector('header').innerText.includes(${JSON.stringify(LAYOUT_TEXT[lang].status.micOff)})`);
  };
  const say = async (lang: UILang, from: number, to: number) => {
    const ws = new WebSocket(`${app.base.replace('http', 'ws')}/ws?role=studio`);
    await new Promise((ok) => { ws.onopen = ok; });
    for (const line of LINES.slice(from, to)) {
      ws.send(JSON.stringify({ type: 'transcript_chunk', text: line[lang], isFinal: true, translations: Object.fromEntries(others(lang).slice(0, edition === 'free' ? 1 : 2).map((l) => [l, line[l]])) }));
      await Bun.sleep(150);
    }
    return ws;
  };
  const scene = (id: PictureId) => SCENES.find((s) => s.id === id)!;
  const shoot = async (id: PictureId, lang: UILang) => {
    const s = scene(id);
    if (wanted(id) && (s.of !== 'pro' || edition === 'pro')) await take(page, s, lang);
  };
  const tab = (lang: UILang, id: 'language' | 'look' | 'mic' | 'live') => click(page, id === 'live' ? LIVE_TEXT[lang].tab : LAYOUT_TEXT[lang].tabs[id], '[role=tablist]');

  try {
    // First of all, because once the translator is there its light stays green.
    for (const lang of langs) {
      await prepare(lang);
      await open(lang, scene('status').size, scene('status').sharp);
      await page.waitFor(`document.body.innerText.includes(${JSON.stringify(LAYOUT_TEXT[lang].status.translateSetup)})`).catch(() => console.log(`      ${lang}: the translator is already there`));
      await shoot('status', lang);
    }
    for (const lang of langs) {
      const l = LAYOUT_TEXT[lang];
      const t = UI_TRANSLATIONS[lang];
      const s = STUDIO_TEXT[lang];
      await prepare(lang);
      await open(lang, scene('start-language').size, scene('start-language').sharp);
      await fetch(`${app.base}/api/subtitles/clear`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

      await click(page, l.guideAgain);
      await page.waitFor(`document.querySelector('[role=dialog]')`);
      await shoot('start-language', lang);
      await click(page, l.next, '[role=dialog]');
      await shoot('start-mic', lang);
      await click(page, l.guide.micStart, '[role=dialog]');
      await page.waitFor(`document.body.innerText.includes(${JSON.stringify(s.localReady)})`, 90_000);
      const ws = await say(lang, 0, 2);
      await page.waitFor(`document.querySelector('[role=dialog] .box[aria-live] p[lang]')`);
      await shoot('start-heard', lang);
      await click(page, l.next, '[role=dialog]');
      await page.waitFor(`document.querySelector('[role=dialog] .drag-card')`);
      await shoot('start-obs', lang);
      await click(page, l.guide.later, '[role=dialog]');

      // OBS as the server sees it, so that all three lights are green.
      await page.setViewport(scene('main').size[0], scene('main').size[1], scene('main').sharp);
      const overlay = new WebSocket(`${app.base.replace('http', 'ws')}/ws?role=overlay`);
      await new Promise((ok) => { overlay.onopen = ok; });
      overlay.send(JSON.stringify({ type: 'hello', obs: true }));
      (await say(lang, 2, 3)).close();
      await page.waitFor(`document.querySelector('header').innerText.includes(${JSON.stringify(l.status.obsOn)})`);
      await Bun.sleep(700);
      await shoot('main', lang);
      overlay.close();

      const size = (id: PictureId) => page.setViewport(scene(id).size[0], scene(id).size[1], scene(id).sharp);
      await size('translator');
      await shoot('translator', lang);
      if (edition === 'pro') {
        await click(page, s.providers.gemini.name, '#settings-panel');
        await page.waitFor(`document.querySelector('#api-key')`);
        await shoot('key', lang);
        await click(page, s.local.name, '#settings-panel');
      }
      await tab(lang, 'mic');
      await shoot('mic', lang);
      await tab(lang, 'look');
      await Bun.sleep(600);
      await shoot('look', lang);
      await tab(lang, 'live');
      ws.send(JSON.stringify({ type: 'update_hotkeys', payload: { mic: 'Ctrl+Alt+M', hide: 'F9' } }));
      ws.send(JSON.stringify({ type: 'update_hidden_words', payload: [{ th: 'สมชาย', ja: '田中', en: 'Somchai' }[lang]] }));
      await page.waitFor(`document.querySelector('#settings-panel').innerText.includes('F9')`);
      await shoot('live', lang);
      if (edition === 'pro') {
        await size('phrases');
        await shoot('phrases', lang);
        await shoot('export', lang);
        ws.send(JSON.stringify({ type: 'update_glossary', payload: [{ id: 'a', sourcePattern: { th: 'ลูมิ', ja: 'ルミ', en: 'Lumi' }[lang], targetLang: others(lang)[1], replacement: lang === 'th' ? 'Lumi' : 'ลูมิ', category: 'slang' }] }));
        await tab(lang, 'language');
        await size('glossary');
        await click(page, t.slangDictBtn, '#settings-panel');
        await page.waitFor(`document.querySelector('[role=dialog] form')`);
        await shoot('glossary', lang);
        await click(page, t.closeBtn, '[role=dialog]');
      }
      ws.close();
      await size('obs-ways');
      await page.waitFor(`document.querySelector('header').innerText.includes(${JSON.stringify(l.status.obsOff)})`);
      await click(page, t.step4Btn, 'header');
      await page.waitFor(`document.querySelector('[role=dialog] details')`);
      await page.eval(`document.querySelector('[role=dialog] details').open = true`);
      await shoot('obs-ways', lang);
    }
  } finally {
    await browser.close();
    await app.stop();
  }
}

// ---- other programs ------------------------------------------------------------------------------

type Boxes = Record<string, number[]>;
const raw = path.resolve(arg.raw ?? path.join(process.env.TEMP ?? '/tmp', 'manual-raw'));

async function screen(program: string, steps: string[]): Promise<Boxes> {
  const p = Bun.spawn(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', path.join(import.meta.dir, 'screen.ps1'), '-Process', program, '-Do', steps.join(';;')], { stdout: 'pipe', stderr: 'pipe', windowsHide: true });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  if (err.trim()) console.log(err.trim().split('\n').slice(0, 150).map((s) => `      ${s.trim()}`).join('\n'));
  if (await p.exited) throw new Error(`${program}: ${steps.join(' ; ')}`);
  return JSON.parse(out.trim() || '{}');
}
/** Windows counts an unseen edge of 7 pixels to a window; the picture leaves it out. */
const inside = ([x, y, w, h]: number[]) => [x + 8, y + 1, w - 16, h - 9];

async function windows() {
  fs.mkdirSync(raw, { recursive: true });
  const browser = await launchBrowser(findBrowser('chrome')!, { headless: true });
  const canvas = await browser.newPage();
  const attempt = async (name: string, fn: () => Promise<unknown>) => {
    console.log(name);
    try { await fn(); } catch (err) { failed++; console.log(`FAIL  ${name}: ${(err as Error).message}`); }
  };
  for (const lang of langs) {
    const file = (id: string) => path.join(raw, `${lang}-${id}.png`);
    if (arg.setup && (wanted('install-start') || wanted('install-open'))) await attempt(`installer, ${lang}`, () => installer(canvas, lang, file));
    if (wanted('start-allow')) await attempt(`Chrome asks for the mic, ${lang}`, () => allow(canvas, lang, file));
    if (wanted('obs-menu') || wanted('obs-websocket') || wanted('obs-done')) await attempt(`OBS, ${lang}`, () => obs(canvas, lang, file));
  }
  if (arg.setup && wanted('install-warning')) await attempt('the warning of Windows', () => warning(canvas));
  await browser.close();
}

async function installer(canvas: Page, lang: UILang, file: (id: string) => string) {
  const code = { th: 1054, ja: 1041, en: 1033 }[lang];
  const name = path.basename(arg.setup!, '.exe');
  const setup = Bun.spawn([path.resolve(arg.setup!), `/LANG=${code}`]);
  try {
    await Bun.sleep(2500);
    const first = await screen(name, [`shot:${file('install-start')}`, 'find:window=VTuber||Window', 'find:next=(Next|ต่อไป|次へ)||Button']);
    await takeOver(canvas, file('install-start'), inside(first.window), [{ at: first.next, from: 'top', arrow: 46 }], WIDE, { id: 'install-start', lang });
    const last = await screen(name, ['press:(Next|ต่อไป|次へ)||Button', 'wait:1500', 'press:(Agree|ยอมรับ|ตกลง|同意)||Button', 'wait:9000', `shot:${file('install-open')}`, 'find:window=VTuber||Window', 'find:run=VTuber||CheckBox', 'find:finish=(Finish|เสร็จ|完了)||Button']);
    await takeOver(canvas, file('install-open'), inside(last.window), [{ at: last.run, from: 'right', arrow: 46 }, { at: last.finish, from: 'top', arrow: 46 }], WIDE, { id: 'install-open', lang });
  } finally {
    setup.kill();
    await screen(name, ['wait:100']).catch(() => {});
  }
}

async function allow(canvas: Page, lang: UILang, file: (id: string) => string) {
  const app = await startApp(repo);
  const l = LAYOUT_TEXT[lang];
  const own = await launchBrowser(findBrowser('chrome')!, { args: [`--lang=${lang}`, `--app=${app.base}/?lang=${lang}`, '--use-fake-device-for-media-stream', '--window-size=1100,760', '--window-position=60,40', '--disable-search-engine-choice-screen', '--disable-features=CameraMicPreview'] });
  try {
    let page: Page | undefined;
    for (let i = 0; i < 50 && !page; i++) {
      const target = (await own.pages()).find((p) => p.url.startsWith(app.base));
      if (target) page = await own.attach(target.id);
      else await Bun.sleep(200);
    }
    await page!.waitFor(`document.querySelector('[role=dialog]')`);
    await click(page!, l.next, '[role=dialog]');
    await click(page!, l.guide.micStart, '[role=dialog]');
    await Bun.sleep(2500);
    const b = await screen('chrome', [`shot:${file('start-allow')}`, 'list:', 'find:window=^VTuber Subtitle Studio||Window', 'find:allow=(while visiting|ขณะเข้าชม|ขณะที่|アクセス時|訪問)||Button']);
    // Only the part with the question.
    const w = inside(b.window);
    await takeOver(canvas, file('start-allow'), [w[0], w[1], Math.min(w[2], 640), Math.min(w[3], 420)], [
      { at: b.allow, from: 'right', arrow: 60 },
      // Chrome lists the mics in this box. A test machine has none.
      { at: [b.allow[0], b.allow[1] - 110, b.allow[2], 94], from: 'right', arrow: 60 },
    ], WIDE, { id: 'start-allow', lang });
  } finally {
    await own.close();
    await app.stop();
  }
}

async function obs(canvas: Page, lang: UILang, file: (id: string) => string) {
  const app = await startApp(repo);
  const studio = new ObsUnderTest();
  const main = 'find:window=^OBS||Window';
  try {
    await studio.start({ server: false, visible: true, language: { th: 'th-TH', ja: 'ja-JP', en: 'en-US' }[lang] });
    await Bun.sleep(3000);
    const tools = '^&?(Tools|เครื่องมือ|ツール)';
    if (lang === langs[0]) await screen('obs64', ['list:']);
    const menu = await screen('obs64', ['front:^OBS||Window', 'wait:500', main, `press:${tools}||MenuItem`, 'wait:900', `shot:${file('obs-menu')}`, 'find:item=WebSocket||MenuItem', `find:tools=${tools}||MenuItem`]);
    const w = inside(menu.window);
    await takeOver(canvas, file('obs-menu'), [w[0], w[1], Math.min(w[2], 760), Math.min(w[3], Math.max(300, menu.item[1] + menu.item[3] - w[1] + 60))], [{ at: menu.tools, from: 'bottom', arrow: 0, along: 0 }, { at: menu.item, from: 'right', arrow: 60 }], WIDE, { id: 'obs-menu', lang });
    const box = await screen('obs64', ['press:WebSocket||MenuItem', 'wait:1500', 'point:5,5', 'list:', 'find:window=WebSocket||Window', 'find:tick=WebSocket||CheckBox', 'press:WebSocket||CheckBox', 'wait:500', 'point:5,5', 'wait:300', `shot:${file('obs-websocket')}`, 'find:ok=^&?(OK|ตกลง)$||Button']);
    await takeOver(canvas, file('obs-websocket'), inside(box.window), [{ at: box.tick, from: 'left', arrow: 60 }, { at: box.ok, from: 'bottom', arrow: 40 }], { ...WIDE, bottom: 96 }, { id: 'obs-websocket', lang });
    await screen('obs64', ['press:^&?(OK|ตกลง)$||Button', 'wait:1500']);
    const added: any = await (await fetch(`${app.base}/api/obs/connect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
    if (added.state !== 'added' && added.state !== 'updated') throw new Error(JSON.stringify(added));
    await Bun.sleep(3000);
    await fetch(`${app.base}/api/config/language`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceLang: lang, targetLangs: [lang === 'en' ? 'ja' : 'en'] }) });
    const ws = new WebSocket(`${app.base.replace('http', 'ws')}/ws?role=studio`);
    await new Promise((ok) => { ws.onopen = ok; });
    ws.send(JSON.stringify({ type: 'transcript_chunk', text: LINES[0][lang], isFinal: true, translations: { [lang === 'en' ? 'ja' : 'en']: LINES[0][lang === 'en' ? 'ja' : 'en'] } }));
    await Bun.sleep(1200);
    const done = await screen('obs64', ['point:5,5', 'wait:200', `shot:${file('obs-done')}`, 'list:', main, 'find:source=^Subtitle Studio||ListItem']);
    const all = inside(done.window);
    // OBS does not say where its picture is, but its window is the same size every time.
    const subtitle = [all[0] + 457, all[1] + 299, 370, 66];
    await takeOver(canvas, file('obs-done'), [all[0], all[1], all[2] - 6, 456], [{ at: done.source, from: 'top', arrow: 40, along: 0.75 }, { at: subtitle, from: 'top', arrow: 50 }], { left: 14, right: 14, top: 14, bottom: 14 }, { id: 'obs-done', lang });
    ws.close();
  } finally {
    await studio.stop();
    await app.stop();
  }
}

/**
 * The warning Windows shows for a program it does not know. It comes for a file with the mark of the
 * web, and only where it is switched on, so this step switches it on: for a test machine. Its window
 * cannot be read, so the picture is searched for its blue and its white buttons. Windows shows it in its
 * own language; the words under the picture name the buttons in the reader's.
 */
async function warning(canvas: Page) {
  const setup = path.join(process.env.USERPROFILE!, 'Downloads', 'VTuber-Subtitle-Studio-Setup.exe');
  fs.mkdirSync(path.dirname(setup), { recursive: true });
  fs.copyFileSync(arg.setup!, setup);
  const [one, two] = ['install-warning', 'install-run'].map((id) => path.join(raw, `${id}.png`));
  const run = async (script: string) => { await Bun.spawn(['powershell', '-NoProfile', '-Command', script], { stdout: 'inherit', stderr: 'inherit' }).exited; };
  await run(`Set-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer' SmartScreenEnabled 'Warn' -Force
    New-Item 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' -Force | Out-Null
    Set-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' EnableSmartScreen 1 -Type DWord
    Set-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System' ShellSmartScreenLevel 'Warn'
    Set-Content '${setup}' -Stream Zone.Identifier -Value "[ZoneTransfer]\`r\`nZoneId=3"
    (New-Object -ComObject Shell.Application).MinimizeAll()
    explorer.exe '${setup}'; Start-Sleep 10`);
  /**
   * The first block in which rows and columns hold at least so many pixels of a colour, as [x, y, width, height].
   * Counting them tells a window or a button from the odd pixel of the same colour in the wallpaper.
   */
  const block = (file: string, is: string, perColumn: number, perRow: number, whole: boolean, within?: number[]) => canvas.eval<number[]>(`(async () => {
    const img = new Image(); img.src = 'data:image/png;base64,${fs.readFileSync(file).toString('base64')}'; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const [X, Y, W, H] = ${JSON.stringify(within ?? null)} ?? [0, 0, img.width, img.height];
    const d = g.getImageData(X, Y, W, H).data; const is = (r, g, b) => ${is};
    const count = (n, m, at) => Array.from({ length: n }, (_, i) => { let k = 0; for (let j = 0; j < m; j++) { const p = at(i, j) * 4; if (is(d[p], d[p + 1], d[p + 2])) k++; } return k; });
    // Words on a window break its colour, so a window reaches from the first such row to the last; a button ends at its gap.
    const run = (counts, least) => { const from = counts.findIndex((k) => k >= least); let to = ${whole} ? counts.findLastIndex((k) => k >= least) + 1 : from; while (to < counts.length && counts[to] >= least) to++; return [from, to - from]; };
    const [x, w] = run(count(W, H, (i, j) => j * W + i), ${perColumn});
    const [y, h] = run(count(H, W, (i, j) => i * W + j), ${perRow});
    return [X + x, Y + y, w, h];
  })()`);
  const BLUE = 'r === 0 && g === 103 && b === 192';
  const WHITE = 'r > 250 && g > 250 && b > 250';
  await screen('explorer', ['point:5,5', 'wait:300', `shot:${one}`]);
  const box = await block(one, BLUE, 200, 250, true);
  if (box[2] < 450 || box[2] > 700) throw new Error(`no warning on the screen: ${box}`);
  // The underlined words stand at the same place in every such window.
  const more = [box[0] + 19, box[1] + 119, 68, 20];
  await screen('explorer', [`point:${Math.round(more[0] + more[2] / 2)},${Math.round(more[1] + more[3] / 2)}`, 'wait:200', 'click:', 'wait:1500', 'point:5,5', 'wait:300', `shot:${two}`]);
  // Of the two white buttons at the bottom, the first is the one to press.
  const anyway = await block(two, WHITE, 18, 60, false, [box[0] + 10, box[1] + box[3] - 66, box[2] - 20, 56]);
  for (const lang of langs) {
    await takeOver(canvas, one, box, [{ at: more, from: 'right', arrow: 60 }], WIDE, { id: 'install-warning', lang });
    await takeOver(canvas, two, box, [{ at: anyway, from: 'top', arrow: 50 }], WIDE, { id: 'install-run', lang });
  }
}

// ---- PDF -----------------------------------------------------------------------------------------

const PDF_TITLE: Record<UILang, { file: string; title: string; hint: string }> = {
  th: { file: 'คู่มือ-ภาษาไทย.pdf', title: 'คู่มือ', hint: 'เลขในภาพตรงกับเลขใต้ภาพ' },
  en: { file: 'Manual-English.pdf', title: 'Manual', hint: 'The numbers in each picture match the ones under it' },
  ja: { file: '使い方-日本語.pdf', title: '使い方', hint: '画像の番号は、下の番号と同じです' },
};

async function pdf() {
  const { version } = await Bun.file(path.join(repo, 'package.json')).json();
  const browser = await launchBrowser(findBrowser('chrome')!, { headless: true });
  const text = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const asset = (file: string) => pathToFileURL(path.join(repo, file)).href;
  fs.mkdirSync(arg.out!, { recursive: true });
  for (const lang of langs) {
    const { file, title, hint } = PDF_TITLE[lang];
    const picture = (id: string) => ['free', 'shared'].map((d) => path.join('src-ui', 'assets', 'manual', d, lang, `${id}.webp`)).find((f) => fs.existsSync(path.join(repo, f)));
    const sections = MANUAL[lang].map((s) => `<section><h2>${text(s.title)}${s.pro ? ' <span class="pro">PRO</span>' : ''}</h2>${s.blocks.map((b) => {
      if ('p' in b) return `<p>${text(b.p)}</p>`;
      if ('list' in b) return `<ul>${b.list.map((x) => `<li>${text(x)}</li>`).join('')}</ul>`;
      if ('problem' in b) return `<div class="fix"><h3>${text(b.problem)}</h3><p>${text(b.fix)}</p></div>`;
      const src = picture(b.pic);
      if (!src) throw new Error(`no picture ${lang}/${b.pic}`);
      return `<figure class="${b.pic}"><img src="data:image/webp;base64,${fs.readFileSync(path.join(repo, src)).toString('base64')}" alt="${text(b.alt)}"><ol>${b.points.map((x) => `<li>${text(x)}</li>`).join('')}</ol></figure>`;
    }).join('')}</section>`).join('');
    const html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>VTuber Subtitle Studio: ${title}</title><style>
      @font-face { font-family: Kanit; src: url('${asset('src-ui/assets/fonts/Kanit-Regular.woff2')}'); font-weight: 400 }
      @font-face { font-family: Kanit; src: url('${asset('src-ui/assets/fonts/Kanit-SemiBold.woff2')}'); font-weight: 600 }
      @page { size: A4; margin: 15mm 16mm 17mm }
      body { margin: 0; color: #231F20; font: 400 11.5pt/1.55 Kanit, 'Leelawadee UI', 'Yu Gothic UI', Meiryo, sans-serif; -webkit-print-color-adjust: exact }
      .top { display: flex; align-items: center; gap: 14px; padding-bottom: 12px; border-bottom: 2px solid #231F20; margin-bottom: 14px }
      .top img { width: 52px; height: 52px } h1 { font-size: 20pt; line-height: 1.2; margin: 0 } .top p { margin: 2px 0 0; color: #5D5658; font-size: 10pt }
      section { margin-bottom: 20px } h2 { font-size: 15pt; margin: 0 0 6px; break-after: avoid } h3 { font-size: 11.5pt; margin: 0 }
      p { margin: 0 0 8px } .fix { break-inside: avoid; margin-bottom: 8px } .fix p { margin: 0 }
      ul { margin: 0 0 8px; padding-left: 20px } li { margin-bottom: 3px }
      figure { margin: 6px 0 14px; break-inside: avoid } figure img { display: block; max-width: 100%; max-height: 120mm; border: 1px solid #E4DCCD; border-radius: 10px }
      ol { list-style: none; counter-reset: n; margin: 8px 0 0; padding: 0 } ol li { counter-increment: n; position: relative; padding-left: 28px; margin-bottom: 5px }
      ol li::before { content: counter(n); position: absolute; left: 0; top: 1px; width: 20px; height: 20px; border-radius: 50%; background: #D6336C; color: #fff; font: 600 10pt/20px Kanit, sans-serif; text-align: center }
      .pro { font-size: 9pt; background: #EDD7AA; border-radius: 99px; padding: 2px 9px; vertical-align: 2px }
    </style><div class="top"><img src="${asset('public/app-icon.svg')}"><div><h1>VTuber Subtitle Studio</h1><p>${title} · ${version} · ${hint} · © 2026 Yomumi</p></div></div>${sections}</html>`;
    const source = path.join(repo, `manual-${lang}.tmp.html`);
    fs.writeFileSync(source, html);
    try {
      const page = await browser.newPage(pathToFileURL(source).href);
      await page.eval('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode())))');
      // A PDF keeps a JPEG as it is, but would unpack WebP to several times the size.
      await page.eval(`Promise.all([...document.querySelectorAll('figure img')].map((i) => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); i.style.width = i.getBoundingClientRect().width + 'px'; i.src = c.toDataURL('image/jpeg', 0.86); return i.decode(); }))`);
      const { data } = await page.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, generateDocumentOutline: true, generateTaggedPDF: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;text-align:center;font:9px sans-serif;color:#5D5658"><span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
      fs.writeFileSync(path.join(arg.out!, file), Buffer.from(data, 'base64'));
      console.log(`      ${file}  ${Math.round(fs.statSync(path.join(arg.out!, file)).size / 1024)} KB`);
      await page.close();
    } finally {
      fs.rmSync(source);
    }
  }
  await browser.close();
}

let failed = 0;
await ({ studio, windows, pdf } as Record<string, () => Promise<void>>)[what!]();
process.exit(failed ? 1 : 0);
