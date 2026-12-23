// How soon does Chrome give back the memory of translators that are only let go of, compared with closing them?
import path from 'path';
import { findBrowser, launchBrowser } from '../e2e/cdp';
import { browserFlags, click, startApp } from '../e2e/app';
import { UI_TRANSLATIONS } from '../../src-ui/i18n/translations';
import { LAYOUT_TEXT } from '../../src-ui/i18n/layout';
const repo = path.resolve(import.meta.dir, '../..');
const mode = process.argv[2];
const app = await startApp(repo);
const change = (o: object) => fetch(`${app.base}/api/config/language`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
await change({ sourceLang: 'ja', targetLangs: ['th', 'en'], aiEngine: 'built-in' });
const browser = await launchBrowser(findBrowser('chrome')!, { args: [...browserFlags(repo), '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--window-size=1500,900'] });
const page = await browser.newPage();
await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.all = []; const c = Translator.create; Translator.create = async function (o) { const t = await c.call(Translator, o); if (${mode === 'close'}) window.all.push(t); return t; };` });
await page.goto(`${app.base}/?guide=0&lang=en`);
await click(page, UI_TRANSLATIONS.en.testMicBtn, 'main');
for (let i = 0; i < 60; i++) { if (await page.eval(`document.querySelector('header').innerText.includes(${JSON.stringify(LAYOUT_TEXT.en.status.translateReady)})`)) break; await click(page, 'Languages', '[role=tablist]'); await Bun.sleep(1500); }
for (const text of ['今日は新しいゲームをやります', 'このステージは難しいです', 'もう一回やってみます']) await fetch(`${app.base}/api/subtitles/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).then((r) => r.json()).then((r: any) => console.log(JSON.stringify(r.subtitle.translations)));
const mb = async () => (await new Response(Bun.spawn(['powershell', '-NoProfile', '-Command', `[math]::Round((Get-Process chrome | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB)`], { stdout: 'pipe' }).stdout).text()).trim();
await Bun.sleep(4000);
const t = Date.now();
console.log(`MEM ${mode} before: ${await mb()} MB`);
await change({ aiEngine: 'gemini' });
if (mode === 'close') await page.eval(`all.forEach((t) => t.destroy())`);
for (const s of [3, 10, 20, 40, 60, 90, 120]) { while (Date.now() - t < s * 1000) await Bun.sleep(100); console.log(`MEM ${mode} after ${s} s: ${await mb()} MB`); }
await browser.close(); await app.stop(); process.exit(0);
