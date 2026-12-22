import fs from 'fs'; import path from 'path';
const ps = async (s: string) => (await new Response(Bun.spawn(['powershell', '-NoProfile', '-Command', s], { stdout: 'pipe' }).stdout).text()).trim();
const srv = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('<!doctype html><title>VTuber Subtitle Studio (Made By Lumichandesu)</title>hi', { headers: { 'content-type': 'text/html' } }) });
const list = () => ps(`Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ForEach-Object { $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; "$($_.ProcessId) parent=$($_.ParentProcessId) title=[$($p.MainWindowTitle)] $($_.CommandLine.Substring(0, [Math]::Min(150, $_.CommandLine.Length)))" }`);
const profile = path.join(process.env.LOCALAPPDATA!, 'VTuber Test Profile', 'chrome');
const exe = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
for (const how of ['closemain', 'cdp']) {
  const p = Bun.spawn([exe, `--app=http://127.0.0.1:${srv.port}/`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--remote-debugging-port=9388'], { stdout: 'ignore', stderr: 'ignore' });
  let ended = 0; const t0 = Date.now(); p.exited.then(() => { ended = Date.now() - t0; });
  await Bun.sleep(7000);
  console.log('==', how, 'started pid', p.pid, 'ended after', ended, 'lockfile', fs.existsSync(path.join(profile, 'lockfile')), 'dir', fs.readdirSync(profile).filter((f) => /lock|single/i.test(f)).join());
  console.log(await list());
  if (how === 'closemain') console.log('closed', await ps(`Get-Process chrome | Where-Object { $_.MainWindowTitle -ne '' } | ForEach-Object { "$($_.Id) [$($_.MainWindowTitle)] $($_.CloseMainWindow())" }`));
  else {
    const v: any = await (await fetch('http://127.0.0.1:9388/json/version')).json();
    const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  }
  for (const w of [1, 2, 3, 6]) { await Bun.sleep(1000 * (w === 6 ? 3 : 1)); console.log('after', w, 's lockfile', fs.existsSync(path.join(profile, 'lockfile')), 'ended', ended, 'processes', (await list()).split('\n').filter(Boolean).length); }
  console.log(await list());
  await ps('Stop-Process -Name chrome -Force -ErrorAction SilentlyContinue'); await Bun.sleep(1000);
  console.log('after kill lockfile', fs.existsSync(path.join(profile, 'lockfile')));
}
process.exit(0);
