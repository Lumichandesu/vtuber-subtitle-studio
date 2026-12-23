/** Shared by the end-to-end scripts: starts the app from source and clicks through it like a person. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startProgram, type RunningProgram } from '../../tests/program';
import type { Page } from './cdp';

/** Runs the server of the repo at `root` with its own settings folder. */
export async function startApp(root: string, settings: Record<string, unknown> = {}, port = 18890): Promise<RunningProgram> {
  // Up to 1.0.7 the server was a script for Bun. Kept so that a new version can be compared with those.
  const script = path.join(root, 'src-server', 'server.ts');
  if (!fs.existsSync(script)) return startProgram({ root, cwd: root, settings, env: { PORT: String(port) } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-app-'));
  const config = path.join(dir, 'vtuber_config.json');
  fs.writeFileSync(config, JSON.stringify(settings));
  const proc = Bun.spawn(['bun', script], { cwd: root, env: { ...process.env, PORT: String(port), VSS_CONFIG_PATH: config, VSS_KEY_FILE: path.join(dir, 'vtuber_keys.json') }, stdout: 'ignore', stderr: 'inherit' });
  const file = path.join(dir, 'active_port.txt');
  for (let i = 0; i < 200; i++) {
    const p = fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf-8')) : 0;
    if (p && (await fetch(`http://127.0.0.1:${p}/ping`).then((r) => r.ok, () => false))) {
      return { base: `http://127.0.0.1:${p}`, port: p, dir, log: () => '', stop: async () => { proc.kill(); await proc.exited; } };
    }
    await Bun.sleep(50);
  }
  throw new Error('the server did not start');
}

/** The flags the program at `root` starts its browser with, so that a measurement runs under the same ones. */
export function browserFlags(root: string): string[] {
  const source = path.join(root, 'src-server', 'src', 'windows.rs');
  // Up to 1.0.7 they were in the C# launcher.
  if (!fs.existsSync(source)) return ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
  const list = /const BROWSER_FLAGS: &\[&str\] = &\[([\s\S]*?)\];/.exec(fs.readFileSync(source, 'utf-8'))![1];
  return [...list.matchAll(/^\s*"(--[^"]+)"/gm)].map((m) => m[1]);
}

/** Presses the first visible button, tab or link whose text holds `text`, with a real mouse click. */
export async function click(page: Page, text: string | RegExp, within = 'body'): Promise<void> {
  const test = typeof text === 'string' ? `(s) => s.includes(${JSON.stringify(text)})` : `(s) => ${text}.test(s)`;
  const find = `(() => {
    const ok = ${test};
    const all = [...document.querySelectorAll(${JSON.stringify(within)} + ' :is(button, a, summary, [role=tab], input[type=checkbox])')];
    const el = all.find((e) => e.getClientRects().length && !e.disabled && ok((e.innerText || '') + ' ' + (e.getAttribute('aria-label') || '')));
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`;
  await page.waitFor(find, 8000).catch(() => { throw new Error(`nothing to press with the text ${text}`); });
  // The page may still be moving, with lines that come in above.
  let at = await page.eval<{ x: number; y: number }>(find);
  for (let i = 0; i < 20; i++) {
    await Bun.sleep(40);
    const now = await page.eval<{ x: number; y: number }>(find);
    if (now?.x === at?.x && now?.y === at?.y) break;
    at = now;
  }
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

export async function typeInto(page: Page, selector: string, text: string): Promise<void> {
  await page.eval(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  await page.send('Input.insertText', { text });
}
