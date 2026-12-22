/**
 * Installs the program on this Windows PC like a user would, runs it, updates it and removes it.
 *
 *   bun scripts/e2e/installer.ts path/to/VTuber-Subtitle-Studio-Free-Setup.exe [--shots dir]
 *
 * For a test machine: it uses the real install folder and removes the program at the end.
 */
import fs from 'fs';
import path from 'path';
import { connectBrowser } from './cdp';

const setup = path.resolve(process.argv[2]);
const shots = process.argv.includes('--shots') ? path.resolve(process.argv[process.argv.indexOf('--shots') + 1]) : null;
const local = process.env.LOCALAPPDATA!;
const installed = path.join(local, 'Programs', 'VTuber Subtitle Studio');
const data = path.join(local, 'VTuber Subtitle Studio');
const exe = path.join(installed, 'VTuber-Subtitle-Studio.exe');
const debugPort = 9377;
const env = { ...process.env, VSS_NO_DIALOGS: '1', VSS_BROWSER_ARGS: `--remote-debugging-port=${debugPort} --use-fake-ui-for-media-stream --use-fake-device-for-media-stream` };
let failed = 0;

async function step(name: string, fn: () => Promise<unknown>) {
  const t = performance.now();
  try {
    const note = await fn();
    console.log(`ok    ${name} (${Math.round(performance.now() - t)} ms)${note ? `: ${typeof note === 'string' ? note : JSON.stringify(note)}` : ''}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}: ${(err as Error).message}`);
    try { console.log('      server.log: ' + fs.readFileSync(path.join(data, 'server.log'), 'utf-8').slice(-800)); } catch {}
  }
}
const check = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const until = async (what: string, ok: () => Promise<unknown> | unknown, ms = 20_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await Promise.resolve().then(ok).catch(() => false)) return;
    await Bun.sleep(50);
  }
  throw new Error(`${what}: not within ${ms / 1000} s`);
};
const run = async (file: string, ...args: string[]) => Bun.spawn([file, ...args], { env, stdout: 'inherit', stderr: 'inherit' }).exited;
const ps = async (script: string) => (await new Response(Bun.spawn(['powershell', '-NoProfile', '-Command', script], { stdout: 'pipe' }).stdout).text()).trim();
const running = async (name: string) => Number(await ps(`@(Get-Process -Name '${name}' -ErrorAction SilentlyContinue).Count`));
const port = () => Number(fs.readFileSync(path.join(data, 'active_port.txt'), 'utf-8'));
const answers = () => fetch(`http://127.0.0.1:${port()}/ping`).then((r) => r.ok);
const open = () => { Bun.spawn([exe], { env, stdout: 'inherit', stderr: 'inherit' }).unref(); };
const allGone = async () => (await running('VTuber-Subtitle-Studio')) === 0 && (await running('vtuber-subtitle-server')) === 0;
let firstPort = 0;

await step('installs without a question or an administrator', async () => {
  check((await run(setup, '/S')) === 0, 'the installer reported a problem');
  for (const f of ['VTuber-Subtitle-Studio.exe', 'vtuber-subtitle-server.exe', 'ui/index.html', 'public/overlay.html', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt', 'Uninstall.exe']) check(fs.existsSync(path.join(installed, f)), `missing ${f}`);
  check(await ps(`Test-Path ([Environment]::GetFolderPath('Desktop') + '\\VTuber Subtitle Studio.lnk')`) === 'True', 'no desktop shortcut');
  check(await ps(`Test-Path ([Environment]::GetFolderPath('Programs') + '\\VTuber Subtitle Studio.lnk')`) === 'True', 'no Start menu entry');
  return ps(`$k = Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\VTuberSubtitleStudio; "$($k.DisplayName) $($k.DisplayVersion), $([int]($k.EstimatedSize / 1024)) MB"`);
});
await step('Windows shows the name, the owner and the version of each file', async () => {
  const { version } = await import('../../package.json');
  const seen: string[] = [];
  for (const file of [setup, exe, path.join(installed, 'vtuber-subtitle-server.exe')]) {
    const info = JSON.parse(await ps(`(Get-Item '${file}').VersionInfo | Select-Object ProductName, CompanyName, LegalCopyright, FileDescription, ProductVersion | ConvertTo-Json`));
    check(info.ProductName.trim() === 'VTuber Subtitle Studio' && info.CompanyName.trim() === 'Yomumi' && info.LegalCopyright.startsWith('Copyright (c) 2026 Yomumi') && info.ProductVersion.trim().startsWith(version), `${file}: ${JSON.stringify(info)}`);
    seen.push(info.FileDescription.trim());
  }
  return seen;
});
await step('opens the studio in a window of its own', async () => {
  const t = performance.now();
  open();
  await until('server', answers, 60_000);
  const server = Math.round(performance.now() - t);
  firstPort = port();
  const browser = await connectBrowser(debugPort);
  await until('window', async () => (await browser.pages()).some((p) => p.url.startsWith(`http://127.0.0.1:${firstPort}/`)));
  const page = await browser.attach((await browser.pages()).find((p) => p.url.startsWith(`http://127.0.0.1:${firstPort}/`))!.id);
  await page.waitFor(`document.querySelector('[role=dialog]')`);
  const total = Math.round(performance.now() - t);
  const version = await page.eval<string>(`document.querySelector('footer').innerText`);
  if (shots) await page.screenshot(path.join(shots, 'installed-first-start.png'));
  // Windows on the test PC is in English, so that is what the guide suggests.
  await page.waitFor(`document.querySelector('[role=dialog] [aria-labelledby=src-lang-label] button[lang=en]').getAttribute('aria-pressed') === 'true'`);
  check(await page.eval(`matchMedia('(display-mode: standalone)').matches || !window.locationbar.visible`), 'it is an ordinary browser tab');
  return `server after ${server} ms, guide on screen after ${total} ms, ${browser.version}, ${version.replace(/\s+/g, ' ')}`;
});
await step('the program shows its licence and the software by others', async () => {
  const text = (name: string) => fetch(`http://127.0.0.1:${port()}/api/${name}`).then((r) => r.text());
  check((await text('license')) === fs.readFileSync(path.join(installed, 'LICENSE.txt'), 'utf-8') && (await text('license')).includes('Yomumi'), 'licence');
  const notices = await text('notices');
  for (const part of ['react', 'Kanit', 'JavaScriptCore']) check(notices.includes(part), `no ${part} in the notices`);
});
await step('a second start only brings the first window up', async () => {
  check((await run(exe)) === 0, 'exit code');
  await Bun.sleep(1500);
  check((await (await connectBrowser(debugPort)).pages()).length === 1, 'a second window opened');
  check((await running('vtuber-subtitle-server')) === 1 && (await running('VTuber-Subtitle-Studio')) === 1, 'more than one copy runs');
});
await step('the server comes back on the same port after a crash', async () => {
  await ps(`Stop-Process -Name vtuber-subtitle-server -Force`);
  await Bun.sleep(300);
  await until('server', answers, 30_000);
  check(port() === firstPort, `port ${port()} instead of ${firstPort}`);
});
await step('settings changed a moment before closing are kept', async () => {
  await fetch(`http://127.0.0.1:${port()}/api/config/language`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"sourceLang":"th","targetLangs":["ja"]}' });
  check((await run(exe, '--quit')) === 0, 'it did not close');
  await until('processes gone', allGone);
  check(!fs.existsSync(path.join(data, 'chrome', 'lockfile')), 'the window is still open');
  const saved = JSON.parse(fs.readFileSync(path.join(data, 'vtuber_config.json'), 'utf-8'));
  check(saved.language.sourceLang === 'th' && saved.language.targetLangs[0] === 'ja', JSON.stringify(saved.language));
});
await step('the next start uses the same port, so OBS keeps its address', async () => {
  open();
  await until('server', answers, 60_000);
  check(port() === firstPort, `port ${port()} instead of ${firstPort}`);
});
await step('an update closes the running copy and replaces it', async () => {
  await until('window', async () => (await connectBrowser(debugPort)).pages());
  check((await run(setup, '/S')) === 0, 'the installer reported a problem');
  check(await allGone(), 'the old copy still runs');
  check(fs.existsSync(path.join(data, 'vtuber_config.json')), 'the settings are gone');
});
await step('closing the window ends the whole program', async () => {
  open();
  await until('server', answers, 60_000);
  const browser = await connectBrowser(debugPort);
  await until('window', async () => (await browser.pages()).length > 0);
  await browser.close();
  await until('processes gone', allGone, 15_000);
});
await step('the server does not stay behind when the launcher is killed', async () => {
  open();
  await until('server', answers, 60_000);
  await ps(`Stop-Process -Name VTuber-Subtitle-Studio -Force`);
  await until('processes gone', allGone, 12_000);
  await connectBrowser(debugPort).then((b) => b.close(), () => {});
});
await step('uninstalls and keeps the settings unless asked', async () => {
  // The uninstaller copies itself away and returns at once; _?= makes it stay and be waited for.
  const code = await Bun.spawn(['cmd', '/c', `"${path.join(installed, 'Uninstall.exe')}" /S _?=${installed}`], { windowsVerbatimArguments: true, stdout: 'inherit', stderr: 'inherit' }).exited;
  check(code === 0, `exit code ${code}`);
  check(!fs.existsSync(exe), 'the program is still there');
  check(fs.existsSync(path.join(data, 'vtuber_config.json')), 'the settings are gone');
  check((await ps(`Test-Path HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\VTuberSubtitleStudio`)) === 'False', 'still listed in Windows');
});
console.log(failed ? `${failed} step(s) failed` : 'all steps passed');
process.exit(failed ? 1 : 0);
