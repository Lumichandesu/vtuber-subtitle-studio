/**
 * Goes through the studio in Chrome the way a new user does, checks each step and takes pictures.
 *
 *   bun scripts/e2e/tour.ts --edition pro|free --wav speech.wav --source ja --out shots [--obs]
 *
 * Needs a built UI in dist/ui (`VITE_APP_EDITION=free|pro bun run build:ui`). With --obs, OBS Studio
 * has to be installed: it is opened, the button in the guide adds the subtitles, and OBS itself
 * takes the last picture.
 */
import fs from 'fs';
import path from 'path';
import { parseArgs } from 'util';
import { findBrowser, launchBrowser, type Page } from './cdp';
import { click, startApp, typeInto } from './app';
import { ObsUnderTest } from './obs-app';
import { UI_TRANSLATIONS, type UILang } from '../../src-ui/i18n/translations';
import { LAYOUT_TEXT } from '../../src-ui/i18n/layout';
import { STUDIO_TEXT } from '../../src-ui/i18n/studio';
import { LIVE_TEXT } from '../../src-ui/i18n/live';
import { MANUAL } from '../../src-ui/i18n/manual';

const { values: arg } = parseArgs({
  options: {
    edition: { type: 'string', default: 'pro' }, wav: { type: 'string' }, source: { type: 'string', default: 'ja' }, targets: { type: 'string', default: 'th,en' },
    out: { type: 'string', default: 'shots' }, obs: { type: 'boolean', default: false }, profile: { type: 'string' }, browser: { type: 'string', default: 'chrome' },
    'setup-only': { type: 'boolean', default: false },
  },
});
const out = path.resolve(arg.out!);
const pro = arg.edition === 'pro';
const targets = pro ? arg.targets!.split(',') : arg.targets!.split(',').slice(0, 1);
let failed = 0;

async function step(name: string, fn: () => Promise<unknown>) {
  const t = performance.now();
  try {
    const note = await fn();
    console.log(`ok    ${name} (${Math.round(performance.now() - t)} ms)${note ? `: ${typeof note === 'string' ? note : JSON.stringify(note)}` : ''}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}: ${(err as Error).message}`);
    await studio?.screenshot(path.join(out, `FAIL-${arg.edition}-${name.replace(/\W+/g, '-')}.png`)).catch(() => {});
    console.log('      page: ' + (await studio?.eval('document.body.innerText').catch(() => ''))?.replace(/\s+/g, ' ').slice(0, 700));
  }
}

let studio: Page | undefined;
const app = await startApp(process.cwd());
const wav = arg.wav && fs.existsSync(arg.wav) ? path.resolve(arg.wav) : undefined;
const browser = await launchBrowser(findBrowser(arg.browser as 'chrome')!, {
  profileDir: arg.profile ? path.resolve(arg.profile) : undefined,
  args: [
    '--lang=th', '--accept-lang=th', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(wav ? [`--use-file-for-fake-audio-capture=${wav}`] : []),
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1920,1080',
  ],
});
console.log(`browser ${browser.version}, edition ${arg.edition}`);
const shot = (name: string) => studio!.screenshot(path.join(out, `${arg.edition}-${name}.png`));
const lang = (l: UILang) => ({ t: UI_TRANSLATIONS[l], l: LAYOUT_TEXT[l], s: STUDIO_TEXT[l] });
const th = lang('th');
const obs = arg.obs ? new ObsUnderTest() : null;

try {
  studio = await browser.newPage();
  const errors: string[] = [];
  studio.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
  studio.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'warning') console.log('      page: ' + p.args.map((a: any) => a.value ?? a.description).join(' '));
    if (p.type === 'error') errors.push(p.args.map((a: any) => a.value ?? a.description).join(' '));
  });
  await studio.setViewport(1600, 900);

  await step('the guide opens on the first visit', async () => {
    await studio!.goto(`${app.base}/?lang=th`);
    await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.guide.langTitle)})`);
    await shot('guide-1-language');
  });
  await step('languages', async () => {
    const names: Record<string, string> = { th: 'ภาษาไทย', ja: '日本語', en: 'English' };
    // The studio behind the guide has the same buttons.
    const from = '[role=dialog] [aria-labelledby=src-lang-label]';
    const to = '[role=dialog] [aria-labelledby=tgt-lang-label]';
    await Bun.sleep(200);
    await click(studio!, names[arg.source!], from);
    await Bun.sleep(100);
    for (const target of targets) {
      const on = await studio!.eval(`document.querySelector('${to} button[lang=${target}]').getAttribute('aria-pressed')`);
      if (on !== 'true') await click(studio!, names[target], to);
      await Bun.sleep(100);
    }
    await Bun.sleep(200);
    const { language } = (await (await fetch(`${app.base}/api/config`)).json()) as any;
    if (language.sourceLang !== arg.source || targets.some((x) => !language.targetLangs.includes(x))) throw new Error(JSON.stringify(language));
    return `${language.sourceLang} to ${language.targetLangs}`;
  });
  await step('the mic and the free translator start with one press', async () => {
    await click(studio!, th.l.next);
    await shot('guide-2-mic-off');
    await click(studio!, th.l.guide.micStart);
    await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.guide.micListening)})`);
    const { localReady, localUnsupported } = th.s;
    await studio!.waitFor(`[${JSON.stringify(localReady)}, ${JSON.stringify(localUnsupported)}].some((s) => document.body.innerText.includes(s))`, 60_000);
    if (await studio!.eval(`document.body.innerText.includes(${JSON.stringify(localUnsupported)})`)) {
      await shot(`guide-2-${arg.browser}-no-translator`);
      if (arg.browser === 'edge') return 'this Edge has no translator, and the guide says so';
      throw new Error('no translator in this browser');
    }
    const line = { th: 'วันนี้อากาศดีมากเลย', ja: '今日は本当に天気がいいですね', en: 'The weather is really nice today' }[arg.source as 'th'];
    const { subtitle }: any = await (await fetch(`${app.base}/api/subtitles/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: line }) })).json();
    if (targets.some((x) => !subtitle.translations[x])) throw new Error(JSON.stringify(subtitle));
    if (!wav || arg['setup-only']) return subtitle.translations;
    await studio!.waitFor(`document.querySelectorAll('.box p[lang]').length >= ${targets.length}`, 40_000);
    await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.guide.micHeard)})`, 20_000);
    await shot('guide-2-mic-heard');
    return studio!.eval(`document.querySelector('.box[aria-live]').innerText.replace(/\\s+/g, ' ')`);
  });
  if (arg['setup-only']) throw 'done';
  await step('the OBS step', async () => {
    await click(studio!, th.l.next);
    await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.obs.add)})`);
    await shot('guide-3-obs');
  });
  if (obs) {
    await step('OBS closed is explained', async () => {
      await click(studio!, th.l.obs.add);
      await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.obs.closed)})`);
      await shot('guide-3-obs-closed');
    });
    await step('OBS with its WebSocket server off is explained', async () => {
      await obs.start({ server: false });
      await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.obs.websocketOff)})`, 60_000);
      await shot('guide-3-obs-websocket-off');
      await obs.stop();
    });
    await step('the subtitles join OBS by themselves once it is ready', async () => {
      await obs.start({ server: true });
      await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.guide.finish)})`, 60_000);
      await shot('guide-3-obs-done');
      const { overlays } = await obs.sources();
      if (overlays.length !== 1) throw new Error(JSON.stringify(overlays));
      return overlays[0];
    });
    await step('OBS shows the subtitle', async () => {
      await click(studio!, th.l.obs.test);
      await Bun.sleep(1200);
      await obs.picture(path.join(out, `${arg.edition}-obs-canvas.png`));
      return 'picture taken by OBS';
    });
    await step('pressing again does not add a second one', async () => {
      const again: any = await (await fetch(`${app.base}/api/obs/connect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
      const { overlays } = await obs.sources();
      if (again.state !== 'updated' || overlays.length !== 1) throw new Error(JSON.stringify([again, overlays]));
    });
    await step('finish', () => click(studio!, th.l.guide.finish));
  } else {
    await step('finish without OBS', () => click(studio!, th.l.guide.later));
  }

  await step('the studio with a live line', async () => {
    if (wav) await studio!.waitFor(`document.querySelector('iframe')?.contentDocument?.querySelectorAll('.translation-line').length >= ${targets.length}`, 30_000);
    else await fetch(`${app.base}/api/subtitles/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await Bun.sleep(500);
    await shot('studio-th-1600');
    return studio!.eval(`document.querySelector('.tabular-nums b')?.parentElement.innerText`);
  });
  await step('the guide does not come back', async () => {
    await studio!.goto(`${app.base}/?lang=th`);
    await studio!.waitFor(`document.body.innerText.includes(${JSON.stringify(th.l.stageTitle)})`);
    await Bun.sleep(500);
    if (await studio!.eval(`Boolean(document.querySelector('[role=dialog]'))`)) throw new Error('a dialog is open');
  });
  await step('subtitle look and mic tabs', async () => {
    await click(studio!, th.l.tabs.look);
    await Bun.sleep(700);
    await shot('look-th');
    await click(studio!, th.l.tabs.mic);
    await Bun.sleep(300);
    await shot('mic-th');
    await click(studio!, th.l.tabs.language);
  });

  if (pro) {
    // A key that cannot work, sent to the real services: shows that each address, header and error is right.
    for (const id of ['gemini', 'google-cloud', 'openai'] as const) {
      await step(`${id} refuses a wrong key in plain words`, async () => {
        await click(studio!, th.s.providers[id].name);
        await studio!.waitFor(`document.querySelector('#api-key')`);
        await shot(`key-${id}`);
        await typeInto(studio!, '#api-key', 'not-a-real-key-for-testing');
        await click(studio!, th.s.keySave);
        await studio!.waitFor(`document.querySelector('.notice[role=status]')?.innerText.length > 5`, 15_000);
        const said = await studio!.eval<string>(`document.querySelector('.box .notice[role=status]').innerText`);
        await shot(`key-${id}-refused`);
        const { keys } = (await (await fetch(`${app.base}/api/keys`)).json()) as any;
        if (keys[id].set) throw new Error('the wrong key was saved');
        if (said.trim() !== th.s.errors.bad_key) throw new Error(said);
        return said;
      });
    }
    await step('back to the translator on this PC', () => click(studio!, th.s.local.name));
    await step('term dictionary', async () => {
      await click(studio!, th.t.slangDictBtn);
      await Bun.sleep(500);
      await shot('glossary-th');
      await click(studio!, th.t.closeBtn, '[role=dialog]');
    });
  } else {
    await step('Pro parts are shown as Pro', async () => {
      await click(studio!, 'Google Gemini');
      await studio!.waitFor(`document.querySelector('[role=dialog]')`);
      await Bun.sleep(300);
      await shot('pro-dialog-th');
      await click(studio!, th.t.closeBtn, '[role=dialog]');
    });
  }

  for (const code of ['th', 'en', 'ja'] as const) {
    await step(`the manual in ${code}`, async () => {
      const x = lang(code);
      await studio!.goto(`${app.base}/?lang=${code}&guide=0`);
      await click(studio!, x.t.manualBtn);
      const pages = MANUAL[code].filter((s) => !s.fileOnly);
      for (const s of pages) {
        await click(studio!, s.title, '[role=dialog]');
        await studio!.waitFor(`document.querySelector('[role=dialog] article h3')?.innerText === ${JSON.stringify(s.title)}`);
        if (code === 'th' || s.id === 'start') {
          await studio!.eval(`Promise.all([...document.querySelectorAll('article img')].map((i) => i.decode()))`);
          await Bun.sleep(150);
          await shot(`manual-${code}-${s.id}`);
        }
      }
      const broken = await studio!.eval<number>(`[...document.querySelectorAll('article img')].filter((i) => i.complete && !i.naturalWidth).length`);
      if (broken) throw new Error(`${broken} picture(s) did not load`);
      return `${pages.length} pages`;
    });
  }
  // The notices are made with the program, so scripts/e2e/installer.ts checks those.
  await step('about: the owner and the licence', async () => {
    await studio!.goto(`${app.base}/?lang=th&guide=0`);
    await click(studio!, `© 2026 Yomumi · ${th.l.about.license}`);
    await studio!.waitFor(`document.querySelector('[role=dialog] pre')?.innerText.includes('Yomumi')`);
    await Bun.sleep(150);
    await shot('about-th');
  });
  await step('other sizes, languages and the dark look', async () => {
    for (const [name, w, h, query] of [['en-1600', 1600, 900, 'lang=en'], ['ja-1600', 1600, 900, 'lang=ja'], ['th-dark', 1600, 900, 'lang=th&theme=dark'], ['th-1366', 1366, 768, 'lang=th'], ['th-1920', 1920, 1080, 'lang=th'], ['th-900', 900, 900, 'lang=th']] as const) {
      await studio!.setViewport(w, h);
      await studio!.goto(`${app.base}/?guide=0&${query}`);
      if (wav) await studio!.waitFor(`document.querySelector('iframe')?.contentDocument?.querySelectorAll('.translation-line').length >= 1`, 30_000).catch(() => {});
      await Bun.sleep(400);
      const wide = await studio!.eval('document.documentElement.scrollWidth - innerWidth');
      if (wide > 0) console.log(`      ${name}: ${wide}px wider than the window`);
      await shot(`studio-${name}`);
    }
  });
  await step('the tab for the stream and the own phrases, in each language and in the dark', async () => {
    for (const [name, code, theme, w, h] of [['th', 'th', 'light', 1600, 1000], ['ja', 'ja', 'light', 1366, 1000], ['en-dark', 'en', 'dark', 1600, 1000], ['th-900', 'th', 'light', 900, 900]] as const) {
      await studio!.setViewport(w, h);
      await studio!.goto(`${app.base}/?guide=0&lang=${code}&theme=${theme}`);
      await click(studio!, LIVE_TEXT[code].tab, '[role=tablist]');
      await Bun.sleep(300);
      await shot(`live-${name}`);
      if (!pro) continue;
      await click(studio!, LIVE_TEXT[code].phrases.edit, '[aria-labelledby=phrases-title]');
      await studio!.waitFor(`document.querySelector('[role=dialog] li input')`);
      await Bun.sleep(200);
      await shot(`phrases-${name}`);
      await click(studio!, LIVE_TEXT[code].phrases.done, '[role=dialog]');
    }
  });
  await step('no errors in the page', async () => {
    if (errors.length) throw new Error(errors.slice(0, 5).join(' | '));
  });
} catch (err) {
  if (err !== 'done') throw err;
} finally {
  await browser.close();
  await obs?.stop();
  await app.stop();
}
console.log(failed ? `${failed} step(s) failed` : 'all steps passed');
process.exit(failed ? 1 : 0);
