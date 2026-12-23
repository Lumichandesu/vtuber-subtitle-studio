import fs from 'fs';
import path from 'path';
import { connectBrowser } from '../e2e/cdp';
const exe = path.resolve('dist/windows-free/VTuber-Subtitle-Studio.exe');
const data = path.resolve('dbg-data');
const env = { ...process.env, VSS_NO_DIALOGS: '1', VSS_DATA_DIR: data, VSS_BROWSER_ARGS: '--remote-debugging-port=9377 --use-fake-ui-for-media-stream --use-fake-device-for-media-stream' };
const ps = async (script: string) => (await new Response(Bun.spawn(['powershell', '-NoProfile', '-Command', script], { stdout: 'pipe' }).stdout).text()).trim();
const t0 = performance.now();
const say = (s: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1)} s  ${s}`);
const state = async (when: string) => {
  say(`== ${when}`);
  const pages = await fetch('http://127.0.0.1:9377/json/list').then((r) => r.json(), () => null) as any[] | null;
  say('targets: ' + JSON.stringify(pages?.map((p) => [p.type, p.url, p.title])));
  say('windows: ' + await ps(`Get-Process chrome,VTuber-Subtitle-Studio -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -or $_.Name -ne 'chrome' } | ForEach-Object { "$($_.Id) $($_.Name) [$($_.MainWindowTitle)]" }`));
  say('chrome processes: ' + await ps(`(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ForEach-Object { if ($_.CommandLine -match '--type=([a-z-]+)') { $matches[1] } else { 'main' } }) -join ' '`));
  say('lockfile: ' + fs.existsSync(path.join(data, 'chrome', 'lockfile')));
  try { say('log: ' + fs.readFileSync(path.join(data, 'server.log'), 'utf-8').trim().split('\n').slice(-8).join(' | ')); } catch {}
};
const open = () => Bun.spawn([exe], { env, stdout: 'inherit', stderr: 'inherit' });
for (const round of [1, 2]) {
  const a = open();
  await Bun.sleep(6000);
  await state(`round ${round}: open for 6 s`);
  const b = open();
  say(`second start left with ${await b.exited}`);
  await Bun.sleep(2500);
  await state('after a second start');
  const browser = await connectBrowser(9377);
  await browser.close();
  for (const s of [1, 3, 6, 6]) {
    await Bun.sleep(s * 1000);
    await state(`after closing the browser, +${s}`);
    if (a.exitCode !== null) break;
  }
  say(`exit code ${a.exitCode}`);
  a.kill();
  await ps(`Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force`);
  await Bun.sleep(1500);
}
