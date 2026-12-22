/** Shared by the end-to-end scripts: starts the app from source and clicks through it like a person. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Page } from './cdp';

export interface RunningApp {
  base: string;
  port: number;
  dir: string;
  stop(): Promise<void>;
}

/** Runs the server of the repo at `root` with its own settings folder. */
export async function startApp(root: string, settings: Record<string, unknown> = {}, port = 18890): Promise<RunningApp> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-app-'));
  fs.writeFileSync(path.join(dir, 'vtuber_config.json'), JSON.stringify(settings));
  const log = fs.openSync(path.join(dir, 'server.log'), 'w');
  const proc = Bun.spawn(['bun', path.join(root, 'src-server', 'server.ts')], {
    cwd: root,
    env: { ...process.env, PORT: String(port), VSS_CONFIG_PATH: path.join(dir, 'vtuber_config.json'), VSS_KEY_FILE: path.join(dir, 'vtuber_keys.json') },
    stdout: log,
    stderr: log,
  });
  // The server writes the port it really got next to its settings (before 1.0.6: next to where it runs).
  const written = [dir, root].map((folder) => path.join(folder, 'active_port.txt'));
  for (const file of written) fs.rmSync(file, { force: true });
  for (let i = 0; i < 200; i++) {
    for (const p of written.map((file) => (fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf-8')) : 0))) {
      if (!p) continue;
      const ok = await fetch(`http://127.0.0.1:${p}/ping`).then((r) => r.ok, () => false);
      if (ok) {
        return {
          base: `http://127.0.0.1:${p}`,
          port: p,
          dir,
          stop: async () => {
            proc.kill();
            await proc.exited;
          },
        };
      }
    }
    await Bun.sleep(50);
  }
  throw new Error(`the server did not start: ${fs.readFileSync(path.join(dir, 'server.log'), 'utf-8')}`);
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
  const at = await page.eval<{ x: number; y: number }>(find);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  }
}

export async function typeInto(page: Page, selector: string, text: string): Promise<void> {
  await page.eval(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  await page.send('Input.insertText', { text });
}
