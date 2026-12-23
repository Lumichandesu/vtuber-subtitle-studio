/**
 * The middle of a stream on this Windows PC: another program is in front, the studio is minimised, and
 * things go wrong. Runs the program built from source with a settings folder of its own.
 *
 *   VITE_APP_EDITION=pro bun run build:ui && bun scripts/e2e/stream.ts --out shots [--long]
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseArgs } from 'util';
import { connectBrowser, type Page } from './cdp';
import { click, typeInto } from './app';
import { developmentProgram } from '../../tests/program';
import { UI_TRANSLATIONS } from '../../src-ui/i18n/translations';
import { LAYOUT_TEXT } from '../../src-ui/i18n/layout';
import { LIVE_TEXT } from '../../src-ui/i18n/live';

const { values: arg } = parseArgs({ options: { out: { type: 'string', default: 'shots' }, long: { type: 'boolean' } } });
const out = path.resolve(arg.out!);
const [t, l, live] = [UI_TRANSLATIONS.en, LAYOUT_TEXT.en, LIVE_TEXT.en];
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-stream-'));
const debugPort = 9477;
const env = { ...process.env, PORT: '18790', VSS_DATA_DIR: data, VSS_NO_DIALOGS: '1', VSS_BROWSER_ARGS: `--remote-debugging-port=${debugPort} --lang=en --use-fake-ui-for-media-stream --use-fake-device-for-media-stream` };
const base = 'http://127.0.0.1:18790';
const exe = await developmentProgram();
let failed = 0;
let page!: Page;

async function step(name: string, fn: () => Promise<unknown>) {
  const from = performance.now();
  try {
    const note = await fn();
    console.log(`ok    ${name} (${Math.round(performance.now() - from)} ms)${note ? `: ${typeof note === 'string' ? note : JSON.stringify(note)}` : ''}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}: ${(err as Error).message}`);
    await Promise.race([page?.screenshot(path.join(out, `FAIL-${name.replace(/\W+/g, '-')}.png`)).catch(() => {}), Bun.sleep(3000)]);
    try { console.log('      server.log: ' + fs.readFileSync(path.join(data, 'server.log'), 'utf-8').slice(-900)); } catch {}
  }
}
const check = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const until = async (what: string, ok: () => Promise<unknown> | unknown, ms = 15_000) => {
  const from = Date.now();
  while (Date.now() - from < ms) {
    if (await Promise.resolve().then(ok).catch(() => false)) return Date.now() - from;
    await Bun.sleep(40);
  }
  throw new Error(`${what}: not within ${ms / 1000} s`);
};

// One PowerShell for everything, because starting one takes a second.
const shell = Bun.spawn(['powershell', '-NoProfile', '-Command', '-'], { stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
const lines: string[] = [];
void (async () => { let rest = ''; for await (const part of shell.stdout as any) { rest += new TextDecoder().decode(part); const all = rest.split(/\r?\n/); rest = all.pop()!; lines.push(...all); } })();
async function ps(script: string): Promise<string> {
  const end = `end-${Math.random()}`;
  const from = lines.length;
  shell.stdin.write(`${script}\nWrite-Output '${end}'\n`);
  shell.stdin.flush();
  await until(`PowerShell: ${script.slice(0, 60)}`, () => lines.includes(end, from), 30_000);
  return lines.slice(from, lines.indexOf(end, from)).join('\n').trim();
}
await ps(`Add-Type -AssemblyName System.Windows.Forms; Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p); [DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int n); [DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h); [DllImport("user32.dll")] public static extern bool RegisterHotKey(System.IntPtr h, int id, uint m, uint k);'`);
const front = () => ps(`$p = 0; [void][W.U]::GetWindowThreadProcessId([W.U]::GetForegroundWindow(), [ref]$p); (Get-Process -Id $p).ProcessName`);
const studioWindow = `(Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like 'VTuber Subtitle Studio*' } | Select-Object -First 1).MainWindowHandle`;
const minimised = async () => (await ps(`[W.U]::IsIconic(${studioWindow})`)) === 'True';
/** Presses keys the way a keyboard does, to whatever is in front. */
const press = (keys: string) => ps(`[System.Windows.Forms.SendKeys]::SendWait('${keys}')`);

/** The overlay, as OBS would have it open. */
const seen: any[] = [];
const watch = () => { const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?role=overlay`); ws.onmessage = (e) => seen.push(JSON.parse(String(e.data))); return new Promise((ok) => { ws.onopen = ok; }); };
/** Not waited for: the answer comes only when the line is translated. */
const say = async (text: string) => void fetch(`${base}/api/subtitles/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => {});
const attach = async () => {
  const browser = await connectBrowser(debugPort);
  await until('the page', async () => (await browser.pages()).some((p) => p.url.startsWith(base)), 20_000);
  page = await browser.attach((await browser.pages()).find((p) => p.url.startsWith(base))!.id);
  await page.waitFor(`document.querySelector('main')`, 20_000);
};
// textContent: a minimised window may be so small that its labels are not laid out.
const micIs = (on: boolean) => page.eval<boolean>(`document.querySelector('header').textContent.includes(${JSON.stringify(on ? l.status.micOn : l.status.micOff)})`);
const shot = (name: string) => page.screenshot(path.join(out, `stream-${name}.png`));
const start = () => Bun.spawn([exe], { cwd: path.resolve(import.meta.dir, '../..'), env, stdout: 'inherit', stderr: 'inherit' });

let program = start();
await step('the program starts and the mic comes on', async () => {
  await until('server', () => fetch(`${base}/ping`).then((r) => r.ok), 20_000);
  await attach();
  await watch();
  await page.waitFor(`document.querySelector('[role=dialog]')`);
  await click(page, t.closeBtn, '[role=dialog]');
  await click(page, t.testMicBtn, 'main');
  await until('mic', () => micIs(true));
});
const setKey = async (n: number, code: string, key: string) => {
  await page.eval(`document.querySelectorAll('#settings-panel li button[aria-pressed]')[${n}].click()`);
  await page.eval(`document.querySelectorAll('#settings-panel li button[aria-pressed]')[${n}].focus()`);
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, modifiers: 3, windowsVirtualKeyCode: key.charCodeAt(0) - 32 });
};
await step('two keys are set in the studio', async () => {
  await click(page, live.tab, '[role=tablist]');
  await shot('keys-none');
  await setKey(0, 'KeyM', 'm');
  await page.waitFor(`document.querySelector('#settings-panel').innerText.includes('Ctrl+Alt+M')`);
  await setKey(1, 'KeyH', 'h');
  await page.waitFor(`document.querySelector('#settings-panel').innerText.includes('Ctrl+Alt+H')`);
  await shot('keys-set');
});
await step('a key of another program is refused in plain words', async () => {
  const other = Bun.spawn(['powershell', '-NoProfile', '-Command', `Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool RegisterHotKey(System.IntPtr h, int id, uint m, uint k);'; [W.U]::RegisterHotKey([IntPtr]::Zero, 1, 3, 0x4B); Start-Sleep 25`], { stdout: 'pipe' });
  const reader = other.stdout.getReader();
  check(new TextDecoder().decode((await reader.read()).value).includes('True'), 'the other program did not get the key');
  await setKey(1, 'KeyK', 'k');
  await page.waitFor(`document.querySelector('#settings-panel').innerText.includes(${JSON.stringify(live.keys.taken)})`);
  await shot('keys-taken');
  other.kill();
  await setKey(1, 'KeyH', 'h');
  await page.waitFor(`!document.querySelector('#settings-panel').innerText.includes(${JSON.stringify(live.keys.taken)})`);
});
await step('both keys work with another program in front', async () => {
  await ps(`$note = Start-Process notepad -PassThru; Start-Sleep 2`);
  await ps(`[void][W.U]::ShowWindow(${studioWindow}, 6); Start-Sleep -Milliseconds 700; $w = New-Object -ComObject wscript.shell; [void]$w.AppActivate('Notepad'); Start-Sleep -Milliseconds 500`);
  check(await minimised(), 'the studio is not minimised');
  const inFront = await front();
  await press('^%m');
  const off = await until('mic off', () => micIs(false));
  await press('^%m');
  const on = await until('mic on', () => micIs(true));
  await say('hello there');
  await until('a line', () => seen.some((m) => m.payload?.rawText === 'hello there'));
  seen.length = 0;
  await press('^%h');
  await until('subtitles gone', () => seen.some((m) => m.type === 'subtitles_cleared'));
  check(await minimised(), 'the studio came up');
  // In view again for the next steps: a hidden window takes no clicks.
  await ps(`[void][W.U]::ShowWindow(${studioWindow}, 9)`);
  return `in front: ${inFront}; mic off after ${off} ms, on after ${on} ms`;
});
await step('a hidden word never reaches the overlay', async () => {
  await typeInto(page, '#hidden-word', 'Somchai');
  await click(page, live.hidden.add, '#settings-panel');
  await page.waitFor(`document.querySelector('#settings-panel').innerText.includes('Somchai')`);
  seen.length = 0;
  await say('my name is somchai');
  await until('the line', () => seen.some((m) => m.payload?.rawText === 'my name is ***'));
  check(!JSON.stringify(seen).toLowerCase().includes('somchai'), 'it was sent');
});
await step('a phrase of one\'s own', async () => {
  await page.eval(`document.querySelector('[aria-labelledby=phrases-title] .panel-head button').click()`);
  await page.waitFor(`document.querySelector('[role=dialog] li input')`);
  await click(page, live.phrases.add, '[role=dialog]');
  await Bun.sleep(300);
  await page.send('Input.insertText', { text: '休憩します' });
  await Bun.sleep(200);
  await shot('phrases');
  await click(page, live.phrases.done, '[role=dialog]');
  seen.length = 0;
  await click(page, '休憩します', '[aria-labelledby=phrases-title]');
  await until('the phrase', () => seen.some((m) => m.payload?.rawText === '休憩します'));
});
await step('subtitles at the top left', async () => {
  await click(page, l.tabs.look, '[role=tablist]');
  await page.eval(`document.querySelector('.place').click()`);
  await until('the style', () => seen.some((m) => m.type === 'style_updated' && m.payload.vertical === 'top' && m.payload.alignment === 'left'));
  await say('at the top left');
  await Bun.sleep(400);
  await shot('top-left');
});

/** Breaks the page, and waits until the program has put a new one in its place. */
async function breakDown(how: 'crash' | 'hang') {
  const began = await fetch(`${base}/api/health`).then((r) => r.json()) as any;
  if (how === 'crash') void page.send('Page.crash').catch(() => {});
  else void page.send('Runtime.evaluate', { expression: 'for(;;);' }).catch(() => {});
  const from = Date.now();
  const log = () => fs.readFileSync(path.join(data, 'server.log'), 'utf-8');
  const times = log().split('Opened again').length;
  await until('the browser is started again', () => log().split('Opened again').length > times, 60_000);
  await attach();
  await until('the lights', async () => (await micIs(true)) || (await micIs(false)), 20_000);
  const ms = Date.now() - from;
  check((await fetch(`${base}/api/health`).then((r) => r.json()) as any).subtitlesCount === began.subtitlesCount, 'lines were lost');
  return ms;
}
/** Notes every change of the window in front, looking fifty times a second. */
const watchFront = () => ps(`$job = Start-Job { Add-Type -Namespace V -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p);'; $last = 0; while ($true) { $p = 0; [void][V.U]::GetWindowThreadProcessId([V.U]::GetForegroundWindow(), [ref]$p); if ($p -ne $last) { $last = $p; (Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName }; Start-Sleep -Milliseconds 20 } }; Start-Sleep 3`);
const quiet = async () => {
  await Bun.sleep(1500);
  const seen = await ps(`Receive-Job $job`);
  check(await minimised(), `the new window is not minimised; in front: ${seen}`);
  const f = await front();
  check(/notepad/i.test(f), `${f} stayed in front: ${seen.split("\\n").join(" > ")}`);
  return `in front meanwhile: ${seen.split('\n').join(' > ')}`;
};
await step('a crashed page comes back by itself, behind the game, with the mic on and no line lost', async () => {
  await ps(`$w = New-Object -ComObject wscript.shell; [void]$w.AppActivate('Notepad')`);
  await watchFront();
  const ms = await breakDown('crash');
  await until('mic', () => micIs(true), 10_000);
  const text = await page.eval<string>(`document.querySelector('[aria-labelledby=history-title]').textContent`);
  check(text.includes('at the top left') && text.includes('***'), `the list is empty: ${text.slice(0, 200)}`);
  return `listening again after ${(ms / 1000).toFixed(1)} s; ${await quiet()}`;
});
await step('a page that hangs is replaced too, and a mic that was off stays off', async () => {
  await press('^%m');
  await until('mic off', () => micIs(false));
  await Bun.sleep(300);
  const ms = await breakDown('hang');
  await Bun.sleep(1500);
  check(await micIs(false), 'the mic came on');
  return `back after ${(ms / 1000).toFixed(1)} s; ${await quiet()}`;
});
if (arg.long) await step('left alone for eight minutes, minimised and with the mic off, it is not taken for one that hangs', async () => {
  const log = () => fs.readFileSync(path.join(data, 'server.log'), 'utf-8').split('Starting the browser again').length;
  const before = log();
  check(await minimised() && await micIs(false), 'it is not minimised with the mic off');
  await Bun.sleep(8 * 60_000);
  check(log() === before, 'the browser was started again');
  check(await micIs(false), 'the mic came on');
});
await step('the subtitles of the last stream can still be saved after a restart', async () => {
  await Bun.spawn([exe, '--quit'], { env }).exited;
  await program.exited;
  const file = path.join(data, 'vtuber_session.jsonl');
  // As if an hour had passed.
  fs.writeFileSync(file, fs.readFileSync(file, 'utf-8').trim().split('\n').map((x) => { const v = JSON.parse(x); v.timestamp -= 3_600_000; if (v.endedAt) v.endedAt -= 3_600_000; return JSON.stringify(v); }).join('\n') + '\n');
  program = start();
  await until('server', () => fetch(`${base}/ping`).then((r) => r.ok), 20_000);
  await attach();
  await page.waitFor(`document.querySelector('[aria-labelledby=history-title]').innerText.includes(${JSON.stringify(live.before.title)})`);
  await page.eval(`document.querySelector('[aria-labelledby=history-title]').scrollIntoView({ block: 'center' })`);
  await shot('last-stream');
  check((await fetch(`${base}/api/export/srt?stream=before`).then((r) => r.text())).includes('at the top left'), 'not in the file');
  check((await fetch(`${base}/api/export/srt`).then((r) => r.text())).includes('No subtitles'), 'the new stream is not empty');
});
await step('it closes', async () => {
  await Bun.spawn([exe, '--quit'], { env }).exited;
  await Promise.race([program.exited, Bun.sleep(12_000).then(() => { throw new Error('still running'); })]);
});
await ps(`Stop-Process -Id $note.Id -ErrorAction SilentlyContinue`).catch(() => {});
shell.kill();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
