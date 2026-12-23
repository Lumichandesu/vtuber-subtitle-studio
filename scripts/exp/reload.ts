// Does leaving a page crash it while Translator.create() has not answered yet, and does aborting first help?
import path from 'path';
import { startApp } from '../e2e/app';
import { findBrowser, launchBrowser } from '../e2e/cdp';
const app = await startApp(path.resolve('.'));
const LANGS = ['ja', 'th', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ko', 'zh', 'ru', 'tr', 'uk', 'vi', 'sv', 'fi', 'da', 'cs', 'hu', 'ro', 'id', 'hi', 'el'];
const how: Record<string, (t: string) => string> = {
  finished: (t) => `await Translator.create({ sourceLanguage: 'en', targetLanguage: '${t}' })`,
  plain: (t) => `Translator.create({ sourceLanguage: 'en', targetLanguage: '${t}' }).catch(() => 0)`,
  monitor: (t) => `Translator.create({ sourceLanguage: 'en', targetLanguage: '${t}', monitor: (m) => m.addEventListener('downloadprogress', () => 0) }).catch(() => 0)`,
  signal: (t) => `const c = new AbortController(); Translator.create({ sourceLanguage: 'en', targetLanguage: '${t}', signal: c.signal }).catch(() => 0)`,
  pagehide: (t) => `const c = new AbortController(); addEventListener('pagehide', () => c.abort()); Translator.create({ sourceLanguage: 'en', targetLanguage: '${t}', signal: c.signal }).catch(() => 0)`,
  beforeunload: (t) => `const c = new AbortController(); addEventListener('beforeunload', () => c.abort()); Translator.create({ sourceLanguage: 'en', targetLanguage: '${t}', signal: c.signal }).catch(() => 0)`,
  back: (t) => `await Translator.create({ sourceLanguage: 'en', targetLanguage: '${t}' }); Translator.create({ sourceLanguage: '${t}', targetLanguage: 'en' }).catch(() => 0)`,
};
for (const [name, js] of Object.entries(how)) {
  const browser = await launchBrowser(findBrowser('chrome')!, { args: ['--window-size=1000,700', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  let page = await browser.newPage(`${app.base}/overlay`), crashed = 0, other = 0;
  const said: string[] = [];
  const end = Date.now() + 60_000;
  let i = 0;
  for (; i < LANGS.length && Date.now() < end; i++) {
    const wait = [0, 20, 60, 150][i % 4];
    try {
      await page.eval(`(async () => { ${js(LANGS[i])} })()`, { userGesture: true });
      await Bun.sleep(wait);
      await page.goto(`${app.base}/overlay?n=${name}${i}`);
      await Bun.sleep(200);
      await page.eval('1');
    } catch (e) {
      const crash = /crashed/.test((e as Error).message);
      if (crash) crashed++; else other++;
      said.push(crash ? `${LANGS[i]}@${wait}` : (e as Error).message.slice(0, 90));
      await page.close().catch(() => {});
      page = await browser.newPage(`${app.base}/overlay`);
    }
  }
  console.log(`RESULT ${name}: ${crashed} of ${i} crashed, ${other} other: ${said.join(' ')}`);
  await browser.close();
}
await app.stop(); process.exit(0);
