/**
 * What the program costs a PC: processor time and memory of each of its parts, while the mic is off,
 * while it listens to a quiet room and while someone talks. For a Windows test machine.
 *
 *   bun scripts/e2e/load.ts --app dist/windows-pro --wav speech.wav --source ja --targets th,en [--obs] [--label text] [--out file]
 *
 * It runs the finished program (`bun run package --no-installer`), once with its window in view and once
 * with the window behind a full screen one, as it is behind a game. Processor time is what Windows counted
 * for each process, given as a share of one core: 100 means one core fully busy. Memory is what the Task
 * Manager shows, the part that no other process shares.
 * `--flags="..."` starts the browser with those flags instead of the program's own, to try them out.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseArgs } from 'util';
import { connectBrowser, findBrowser } from './cdp';
import { click } from './app';
import { ObsUnderTest } from './obs-app';

const { values: arg } = parseArgs({
  options: {
    app: { type: 'string', default: 'dist/windows-pro' }, wav: { type: 'string' }, source: { type: 'string', default: 'ja' }, targets: { type: 'string', default: 'th,en' },
    obs: { type: 'boolean', default: false }, label: { type: 'string', default: '' }, out: { type: 'string' }, seconds: { type: 'string', default: '25' }, flags: { type: 'string' },
    only: { type: 'string' },
  },
});
const app = path.resolve(arg.app!);
const seconds = Number(arg.seconds);
const targets = arg.targets!.split(',');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-load-'));
const data = path.join(work, 'data');
const debugPort = 9391;
const QUIET_S = seconds + 14;

/** The recording with quiet before it, then said over and over. */
function recording(file: string): string {
  const wav = fs.readFileSync(file);
  let at = 12;
  while (wav.toString('ascii', at, at + 4) !== 'data') at += 8 + wav.readUInt32LE(at + 4);
  const rate = wav.readUInt32LE(24) * wav.readUInt16LE(32);
  const speech = wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4));
  const times = Math.ceil(((seconds + 20) * rate) / speech.length);
  const body = Buffer.concat([Buffer.alloc(QUIET_S * rate), ...Array<Buffer>(times).fill(speech)]);
  const head = Buffer.from(wav.subarray(0, at + 8));
  head.writeUInt32LE(head.length - 8 + body.length, 4);
  head.writeUInt32LE(body.length, at + 4);
  const out = path.join(work, 'speech.wav');
  fs.writeFileSync(out, Buffer.concat([head, body]));
  return out;
}

const ps = async (script: string) => (await new Response(Bun.spawn(['powershell', '-NoProfile', '-Command', script], { stdout: 'pipe', stderr: 'inherit' }).stdout).text()).trim();

interface Snapshot { at: number; parts: Map<string, { cpu: number; pid: number; name: string; mb: number; asked: number }> }

/** Processor time so far and memory of every process of the program (and of OBS). */
async function snapshot(): Promise<Snapshot> {
  const raw = await ps(`
    $m = @{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate | ForEach-Object { $m[[int]$_.IDProcess] = $_.WorkingSetPrivate }
    $p = Get-CimInstance Win32_Process -Filter "Name='chrome.exe' or Name like 'VTuber%' or Name like 'vtuber%' or Name like 'obs%'"
    [pscustomobject]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); list = @($p | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; name = $_.Name; line = $_.CommandLine; cpu = ([double]$_.KernelModeTime + [double]$_.UserModeTime) / 10000; mem = $m[[int]$_.ProcessId]; asked = $_.PrivatePageCount } }) } | ConvertTo-Json -Depth 4 -Compress`);
  const { at, list } = JSON.parse(raw) as { at: number; list: { pid: number; name: string; line: string | null; cpu: number; mem: number; asked: number }[] };
  const parts: Snapshot['parts'] = new Map();
  for (const p of list) parts.set(`${p.pid}`, { pid: p.pid, cpu: p.cpu, mb: (p.mem ?? 0) / 1048576, asked: (p.asked ?? 0) / 1048576, name: partName(p.name, p.line ?? '') });
  return { at, parts };
}

function partName(exe: string, line: string): string {
  const name = exe.toLowerCase();
  // Two programs up to 1.0.7: this one and vtuber-subtitle-server.exe.
  if (name.startsWith('vtuber')) return 'our own program';
  if (name.startsWith('obs-browser')) return `obs page ${/--type=([\w-]+)/.exec(line)?.[1] ?? 'main'}`;
  if (name.startsWith('obs')) return 'obs itself';
  const type = /--type=([\w-]+)/.exec(line)?.[1];
  if (!type) return 'browser main';
  if (type !== 'utility') return `browser ${type}${/--extension-process/.test(line) ? ' (extension)' : ''}`;
  return `browser ${/--utility-sub-type=([\w.]+)/.exec(line)?.[1]?.split('.').at(-1) ?? 'utility'}`;
}

type Row = { cpu: number; mb: number; asked: number };
type Table = Record<string, Row>;
async function measure(state: string, watch: () => Promise<string>): Promise<{ state: string; parts: Table; program: Row; overlay: Row; note: string }> {
  const a = await snapshot();
  await Bun.sleep(seconds * 1000);
  const note = await watch();
  const b = await snapshot();
  const parts: Table = {};
  for (const [pid, now] of b.parts) {
    const row = (parts[now.name] ??= { cpu: 0, mb: 0, asked: 0 });
    row.cpu += ((now.cpu - (a.parts.get(pid)?.cpu ?? 0)) / (b.at - a.at)) * 100;
    row.mb += now.mb;
    row.asked += now.asked;
  }
  const sum = (test: (name: string) => boolean) => Object.entries(parts).filter(([n]) => test(n)).reduce((s, [, r]) => ({ cpu: s.cpu + r.cpu, mb: s.mb + r.mb, asked: s.asked + r.asked }), { cpu: 0, mb: 0, asked: 0 });
  const result = { state, parts, program: sum((n) => !n.startsWith('obs')), overlay: sum((n) => n.startsWith('obs page')), note };
  const f = (r: Row) => `${r.cpu.toFixed(1).padStart(6)} % ${r.mb.toFixed(1).padStart(6)} MB (${r.asked.toFixed(0)} asked for)`;
  console.log(`\n${arg.label} | ${state} | program ${f(result.program)}${arg.obs ? ` | page in OBS ${f(result.overlay)}` : ''} | ${note}`);
  for (const [name, r] of Object.entries(parts).sort((x, y) => y[1].cpu - x[1].cpu)) console.log(`    ${f(r)}  ${name}`);
  return result;
}

const env = (extra: string) => ({
  ...process.env, VSS_DATA_DIR: data, VSS_CONFIG_PATH: path.join(data, 'vtuber_config.json'), VSS_NO_DIALOGS: '1',
  VSS_BROWSER_ARGS: `--remote-debugging-port=${debugPort} --use-fake-ui-for-media-stream --use-fake-device-for-media-stream ${extra}`,
});
const port = () => Number(fs.readFileSync(path.join(data, 'active_port.txt'), 'utf-8'));

/** Opens the program and gives the page of its window. */
async function open(extra = '') {
  fs.rmSync(path.join(data, 'active_port.txt'), { force: true });
  const t = performance.now();
  let server: ReturnType<typeof Bun.spawn> | undefined;
  if (arg.flags === undefined) Bun.spawn([path.join(app, 'VTuber-Subtitle-Studio.exe')], { env: env(extra), stdout: 'ignore', stderr: 'ignore' }).unref();
  else server = Bun.spawn(fs.existsSync(path.join(app, 'vtuber-subtitle-server.exe')) ? [path.join(app, 'vtuber-subtitle-server.exe')] : [path.join(app, 'VTuber-Subtitle-Studio.exe'), '--server'], { cwd: app, env: env(''), stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; ; i++) {
    if (await Promise.resolve().then(() => fetch(`http://127.0.0.1:${port()}/ping`)).then((r) => r.ok, () => false)) break;
    if (i > 6000) throw new Error('the server did not start');
    await Bun.sleep(10);
  }
  const answered = Math.round(performance.now() - t);
  if (server) {
    Bun.spawn([findBrowser('chrome')!, `--app=http://127.0.0.1:${port()}/`, `--user-data-dir=${path.join(data, 'chrome')}`, '--window-size=1472,883', '--window-position=100,60', '--no-first-run', '--no-default-browser-check', '--disable-search-engine-choice-screen', '--disable-background-mode', ...arg.flags!.split(' ').filter(Boolean), ...env(extra).VSS_BROWSER_ARGS.split(' ').filter(Boolean)], { stdout: 'ignore', stderr: 'ignore' });
  }
  const browser = await connectBrowser(debugPort);
  let found: { id: string } | undefined;
  for (let i = 0; i < 200 && !found; i++) {
    found = (await browser.pages()).find((p) => p.url.startsWith(`http://127.0.0.1:${port()}/`));
    if (!found) await Bun.sleep(10);
  }
  const page = await browser.attach(found!.id);
  await page.waitFor(`document.querySelector('[aria-labelledby=stage-title], [role=dialog]')`, 30_000);
  console.log(`start: the program answers after ${answered} ms, the studio is on screen after ${Math.round(performance.now() - t)} ms`);
  const close = async () => {
    if (server) {
      await browser.close();
      server.kill();
    } else await Bun.spawn([path.join(app, 'VTuber-Subtitle-Studio.exe'), '--quit'], { env: env('') }).exited;
    await Bun.sleep(2500);
  };
  return { page, browser, close };
}

/** A full screen window on top of everything, as a game is. */
function cover() {
  const p = Bun.spawn(['powershell', '-NoProfile', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $f = New-Object System.Windows.Forms.Form; $f.FormBorderStyle = 'None'; $f.WindowState = 'Maximized'; $f.TopMost = $true; $f.BackColor = [System.Drawing.Color]::Black; [System.Windows.Forms.Application]::Run($f)`], { stdout: 'ignore', stderr: 'ignore' });
  return () => p.kill();
}

fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, 'vtuber_config.json'), JSON.stringify({ language: { sourceLang: arg.source, targetLangs: targets, aiEngine: 'built-in' } }));
const wav = recording(path.resolve(arg.wav!));

// First start: the guide is put away and the translator downloaded, so what is measured is an everyday start.
{
  const { page, close } = await open();
  await page.waitFor(`document.querySelector('[role=dialog]')`, 20_000);
  await page.eval(`localStorage.setItem('vtuber_guide_done', '1')`);
  for (const target of targets) {
    const got = await page.eval(`(async () => (await (await Translator.create({ sourceLanguage: '${arg.source}', targetLanguage: '${target}' })).translate('test')))()`, { userGesture: true }).then(() => 'ready', (e) => String(e).slice(0, 120));
    console.log(`translator ${arg.source} to ${target}: ${got}`);
  }
  await close();
}

const size = (dir: string): number => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log(`${arg.label}: ${(size(app) / 1048576).toFixed(1)} MB on disk`);
const obs = arg.obs ? new ObsUnderTest() : null;
const results: unknown[] = [];
for (const where of ['in view', 'behind a game']) {
  if (arg.only && !where.startsWith(arg.only)) continue;
  const { page, browser, close } = await open(`--use-file-for-fake-audio-capture=${wav}%noloop`);
  if (obs && !results.length) {
    await obs.start({ server: true });
    await Bun.sleep(3000);
  }
  if (obs) console.log('added to OBS:', JSON.stringify(await fetch(`http://127.0.0.1:${port()}/api/obs/connect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json()).catch(String)));
  const uncover = where === 'in view' ? () => {} : cover();
  await Bun.sleep(9000);
  // A mic that was allowed before may already be on.
  const stopped = await page.eval(`[...document.querySelectorAll('button')].some((b) => /หยุดไมค์|Stop mic|マイクを停止/.test(b.innerText) && b.click() === undefined)`);
  if (stopped) await Bun.sleep(3000);
  const seen = () => page.eval<string>(`document.visibilityState + ', ' + document.querySelectorAll('[aria-labelledby=history-title] p.truncate').length + ' lines, ' + (document.querySelector('[aria-labelledby=stage-title] .tabular-nums')?.innerText ?? '')`);
  results.push({ where, ...(await measure(`${where}, mic off`, seen)) });
  await click(page, /เริ่มฟังไมค์|เปิดไมค์|Start mic|マイク/i, '[aria-labelledby=stage-title]').catch(async () => page.eval(`document.querySelector('[aria-labelledby=stage-title] .btn-lg').click()`, { userGesture: true }));
  const started = Date.now();
  await Bun.sleep(8000);
  results.push({ where, ...(await measure(`${where}, listening to a quiet room`, seen)) });
  await Bun.sleep(Math.max(0, started + (QUIET_S + 6) * 1000 - Date.now()));
  results.push({ where, ...(await measure(`${where}, someone talks without a break`, seen)) });
  void browser;
  uncover();
  await close();
}
await obs?.stop();
if (arg.out) fs.appendFileSync(arg.out, JSON.stringify({ label: arg.label, source: arg.source, targets, cores: os.cpus().length, cpu: os.cpus()[0].model, results }) + '\n');
process.exit(0);
