/**
 * How long it takes from speaking to seeing the subtitle, measured with a recording played into the
 * browser as the microphone.
 *
 *   bun scripts/e2e/latency.ts --root . --wav speech.wav --source ja --targets th,en [--profile dir] [--minimized] [--label text]
 *
 * All times are taken on one PC with one clock:
 * - speech start and end: from the microphone's own signal inside the studio page;
 * - text on screen: from the overlay page, in the frame after its text changed.
 * It also works on versions before 1.0.6, which called the recogniser without a track: the track of
 * the microphone they had opened is passed in for them, since a test PC has no default mic. That
 * can only help them.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseArgs } from 'util';
import { findBrowser, launchBrowser } from './cdp';
import { browserFlags, click, startApp } from './app';

const { values: arg } = parseArgs({
  options: {
    root: { type: 'string', default: '.' }, wav: { type: 'string' }, source: { type: 'string', default: 'ja' }, targets: { type: 'string', default: 'th,en' },
    profile: { type: 'string' }, minimized: { type: 'boolean', default: false }, label: { type: 'string', default: '' }, seconds: { type: 'string', default: '26' },
    out: { type: 'string' }, mode: { type: 'string', default: 'quality' },
  },
});
const wav = path.resolve(arg.wav!);
if (!fs.existsSync(wav)) {
  console.log(`SKIP ${arg.label}: no recording at ${wav}`);
  process.exit(0);
}

const LISTEN = `(() => {
  const speech = (window.__speech = []);
  let track;
  const md = navigator.mediaDevices;
  const open = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    // Before 1.0.6 the studio asked for a mic named "default", which a test PC does not have.
    const stream = await open(c).catch(() => open({ audio: { ...c.audio, deviceId: undefined } }));
    track = stream.getAudioTracks()[0];
    window.__opened = true;
    const ctx = new AudioContext();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(512);
    let talking = false, last = 0;
    // A worker's timer keeps its pace when the window is hidden.
    const tick = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 10)'])));
    tick.onmessage = () => {
      an.getFloatTimeDomainData(buf);
      const loud = buf.some((v) => Math.abs(v) > 0.02);
      const now = Date.now();
      if (loud) { if (!talking) { talking = true; speech.push({ start: now }); } last = now; }
      else if (talking && now - last > 700) { talking = false; speech.at(-1).end = last; }
    };
    return stream;
  };
  const start = SpeechRecognition.prototype.start;
  SpeechRecognition.prototype.start = function (t) { return start.call(this, t ?? track); };
})()`;

const WATCH = `(() => {
  const log = (window.__log = []);
  const read = () => ({
    source: document.getElementById('source-content').textContent.trim(),
    lines: [...document.querySelectorAll('.translation-line')].map((l) => l.textContent.trim()).filter(Boolean),
  });
  let was = '';
  new MutationObserver(() => requestAnimationFrame(() => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      const now = read();
      const key = JSON.stringify(now);
      if (key === was) return;
      was = key;
      log.push({ at: Date.now(), ...now });
    };
    c.port2.postMessage(0);
  })).observe(document.body, { subtree: true, childList: true, characterData: true });
})()`;

const targets = arg.targets!.split(',');
const app = await startApp(path.resolve(arg.root!), { language: { sourceLang: arg.source, targetLangs: targets, aiEngine: 'built-in', sttMode: arg.mode } });
const profileDir = arg.profile ? path.resolve(arg.profile) : fs.mkdtempSync(path.join(os.tmpdir(), 'vss-latency-'));

// Downloads the browser's own translator first, so the measured run is an everyday one and not a first start.
const setup = await launchBrowser(findBrowser('chrome')!, { profileDir });
const page = await setup.newPage(`${app.base}/overlay`);
for (const target of targets) {
  const pair = JSON.stringify({ sourceLanguage: arg.source, targetLanguage: target });
  const took = await page.eval(`(async () => { const t = performance.now(); await (await Translator.create(${pair})).translate('test'); return Math.round(performance.now() - t); })()`, { userGesture: true }).catch((e) => String(e));
  console.log(`translator ${arg.source} to ${target}: ready after ${took} ms`);
}
await setup.close();

const browser = await launchBrowser(findBrowser('chrome')!, {
  profileDir,
  args: [
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`,
    ...browserFlags(path.resolve(arg.root!)),
  ],
});
try {
  const overlay = await browser.newPage(`${app.base}/overlay`, { newWindow: true });
  await overlay.eval(WATCH);
  const studio = await browser.newPage('about:blank', { newWindow: true });
  await studio.send('Browser.grantPermissions', { permissions: ['audioCapture'] }).catch(() => {});
  await studio.send('Page.addScriptToEvaluateOnNewDocument', { source: LISTEN });
  await studio.goto(`${app.base}/?guide=0&lang=en`);
  // Side by side: a window that is covered is not painted, and OBS always paints its page.
  for (const [p, left] of [[overlay, 0], [studio, 510]] as const) {
    const { windowId } = await p.send('Browser.getWindowForTarget');
    await p.send('Browser.setWindowBounds', { windowId, bounds: { left, top: 0, width: 500, height: 700 } });
  }
  // The mic comes on by itself where it can; otherwise press the button, as a user would.
  await studio.waitFor('window.__opened', 2000).catch(() => click(studio, /start mic/i));
  if (arg.minimized) {
    const { windowId } = await studio.send('Browser.getWindowForTarget');
    await studio.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
  }
  await Bun.sleep(Number(arg.seconds) * 1000);
  const speech: { start: number; end?: number }[] = await studio.eval('window.__speech');
  const log: { at: number; source: string; lines: string[] }[] = await overlay.eval('window.__log');
  const hidden = await studio.eval('document.hidden');

  const rows = speech.filter((s) => s.end).map((s, i) => {
    const next = speech[i + 1]?.start ?? Infinity;
    const mine = log.filter((l) => l.at >= s.start && l.at < next && l.source);
    const lastSource = mine.findLast((l, k) => k === 0 || l.source !== mine[k - 1].source);
    const lastLines = mine.findLast((l, k) => l.lines.length > 0 && (k === 0 || l.lines.join() !== mine[k - 1].lines.join()));
    return {
      said: mine.at(-1)?.source ?? '(nothing)',
      shown: mine.at(-1)?.lines ?? [],
      firstWordMs: mine[0] && mine[0].at - s.start,
      spokenDoneMs: lastSource && lastSource.at - s.end!,
      translatedMs: lastLines && lastLines.at - s.end!,
    };
  });
  const median = (xs: (number | undefined)[]) => {
    const v = xs.filter((x): x is number => typeof x === 'number').sort((a, b) => a - b);
    return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
  };
  const result = {
    label: arg.label, browser: browser.version, source: arg.source, targets, hidden, sentences: rows.length,
    medianFirstWordMs: median(rows.map((r) => r.firstWordMs)),
    medianSpokenDoneMs: median(rows.map((r) => r.spokenDoneMs)),
    medianTranslatedMs: median(rows.map((r) => r.translatedMs)),
    rows,
  };
  console.log(JSON.stringify(result, null, 1));
  if (rows.length === 0 || rows.every((r) => r.said === '(nothing)')) console.log('speech:', JSON.stringify(speech), 'page:', (await studio.eval('document.body.innerText')).slice(0, 600));
  if (arg.out) fs.appendFileSync(arg.out, JSON.stringify(result) + '\n');
} finally {
  await browser.close();
  await app.stop();
}
process.exit(0);
