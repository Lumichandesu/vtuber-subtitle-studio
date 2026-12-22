import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

// The server picks up `ui/` in its working folder first, so these tests serve a small built UI of their own.
describe('static files', () => {
  const port = 19600 + Math.floor(Math.random() * 300);
  const base = `http://127.0.0.1:${port}`;
  let dir = '';
  let proc: ReturnType<typeof Bun.spawn>;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-static-'));
    fs.mkdirSync(path.join(dir, 'ui', 'assets', 'nested'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ui', 'index.html'), '<!doctype html><div id="root"></div>');
    fs.writeFileSync(path.join(dir, 'ui', 'assets', 'index-abc123.js'), 'console.log("studio")');
    fs.writeFileSync(path.join(dir, 'ui', 'favicon.ico'), 'icon');
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'the licence');
    proc = Bun.spawn(['bun', path.resolve(import.meta.dir, '../src-server/server.ts')], {
      cwd: dir,
      env: { ...process.env, PORT: String(port), VSS_CONFIG_PATH: path.join(dir, 'vtuber_config.json'), VSS_KEY_FILE: path.join(dir, 'vtuber_keys.json') },
      stdout: 'ignore',
      stderr: 'ignore',
    });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`${base}/ping`)).ok) return;
      } catch {}
      await Bun.sleep(50);
    }
    throw new Error('server did not start');
  });

  afterAll(() => {
    proc?.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('lets the browser keep hashed assets', async () => {
    const res = await fetch(`${base}/assets/index-abc123.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/javascript; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await res.text()).toBe('console.log("studio")');
  });

  it('asks the browser to check the page and the overlay again', async () => {
    const page = await fetch(`${base}/`);
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect(await page.text()).toContain('id="root"');

    const overlay = await fetch(`${base}/overlay`);
    expect(overlay.headers.get('cache-control')).toBe('no-cache');
    const html = await overlay.text();
    // One render-blocking stylesheet used to pull in nine font families (about 820 kB of CSS).
    expect(html).not.toMatch(/<link[^>]+fonts\.googleapis\.com\/css2/);
    expect(html).toContain("loadDynamicFont('Prompt')");
  });

  it('serves the icon and the licence, and says so when the notices are not built', async () => {
    const icon = await fetch(`${base}/favicon.ico`);
    expect(icon.headers.get('content-type')).toBe('image/x-icon');
    expect(await icon.text()).toBe('icon');
    const license = await fetch(`${base}/api/license`);
    expect(license.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await license.text()).toBe('the licence');
    expect((await fetch(`${base}/api/notices`)).status).toBe(404);
  });

  it('answers 404 for a missing asset or a folder', async () => {
    expect((await fetch(`${base}/assets/missing.js`)).status).toBe(404);
    expect((await fetch(`${base}/assets/nested`)).status).toBe(404);
  });
});

describe('the launcher', () => {
  it('knows the title of the studio window it closes', () => {
    const root = path.resolve(import.meta.dir, '..');
    const title = /<title>(.*)<\/title>/.exec(fs.readFileSync(path.join(root, 'index.html'), 'utf-8'))![1];
    expect(fs.readFileSync(path.join(root, 'src-native', 'Launcher.cs'), 'utf-8')).toContain(`PageTitle = "${title}"`);
  });
});
