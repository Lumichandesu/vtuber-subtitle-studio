/** The running program, asked from outside. Its parts have tests of their own: cargo test in src-server. */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startProgram, type RunningProgram } from './program';
import pkg from '../package.json';

const root = path.resolve(import.meta.dir, '..');
const json = (body: unknown, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Everything a page is sent in a short while after it connects and does `then`. */
const listen = (p: RunningProgram, query: string, then?: (ws: WebSocket) => void, ms = 250) =>
  new Promise<any[]>((resolve) => {
    const got: any[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${p.port}/ws${query}`);
    ws.onmessage = (e) => got.push(JSON.parse(String(e.data)));
    ws.onopen = () => {
      then?.(ws);
      setTimeout(() => { ws.close(); resolve(got); }, ms);
    };
  });

describe('who may ask', () => {
  let p: RunningProgram;
  beforeAll(async () => {
    // Settings as version 1.0.5 left them, with a key inside.
    const settings = { language: { sourceLang: 'th', targetLangs: ['en'], aiEngine: 'built-in', openaiApiKey: 'legacy-key-not-real-ABCD' } };
    p = await startProgram({ settings, env: { GEMINI_API_KEY: 'test-key-not-real' } });
  }, 300_000);
  afterAll(() => p?.stop());

  it('refuses a web page from another site', async () => {
    const res = await fetch(`${p.base}/api/config`, { headers: { Origin: 'https://evil.example' } });
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('refuses a DNS-rebinding host name', async () => {
    expect((await fetch(`${p.base}/api/config`, { headers: { Host: `evil.example:${p.port}` } })).status).toBe(403);
  });

  it('answers the studio itself and local tools', async () => {
    const own = await fetch(`${p.base}/api/config`, { headers: { Origin: p.base } });
    expect(own.status).toBe(200);
    expect(own.headers.get('access-control-allow-origin')).toBe(p.base);
    expect((await fetch(`${p.base}/api/health`)).status).toBe(200);
  });

  it('refuses a WebSocket from another site and accepts the overlay', async () => {
    const open = (origin: string) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${p.port}/ws`, { headers: { Origin: origin } } as any);
        ws.onmessage = (e) => { resolve(`message:${String(e.data).slice(0, 30)}`); ws.close(); };
        ws.onerror = () => resolve('error');
        ws.onclose = () => resolve('closed');
      });
    expect(await open('https://evil.example')).not.toStartWith('message');
    expect(await open(p.base)).toStartWith('message:{"type":"init_state"');
  });

  it('moves a key out of an old settings file and keeps the other settings', async () => {
    const settings = fs.readFileSync(path.join(p.dir, 'vtuber_config.json'), 'utf-8');
    expect(settings).not.toContain('legacy-key');
    expect(JSON.parse(settings).language).toMatchObject({ sourceLang: 'th', targetLangs: ['en'], aiEngine: 'built-in' });
    const { keys } = (await (await fetch(`${p.base}/api/keys`)).json()) as any;
    expect(keys.openai).toEqual({ set: true, hint: 'ABCD', from: 'saved' });
    expect(keys.gemini).toEqual({ set: true, hint: 'real', from: 'env' });
  });

  it('never sends a key back and never writes one to the log', async () => {
    const all = [
      JSON.stringify(await listen(p, '?role=studio')),
      await (await fetch(`${p.base}/api/config`)).text(),
      await (await fetch(`${p.base}/api/keys`)).text(),
      p.log(),
    ].join('\n');
    expect(all).toContain('"hint":"ABCD"');
    expect(all).not.toContain('legacy-key');
    expect(all).not.toContain('test-key-not-real');
  });

  it('gives the overlay the style and the subtitles, and nothing else', async () => {
    const overlay = listen(p, '?role=overlay', (ws) => {
      // An overlay page cannot change anything either.
      ws.send(JSON.stringify({ type: 'update_language', payload: { sourceLang: 'ja' } }));
      ws.send(JSON.stringify({ type: 'transcript_chunk', text: 'not from here' }));
    });
    await Bun.sleep(80);
    const studio = await listen(p, '?role=studio', (ws) => ws.send(JSON.stringify({ type: 'transcript_chunk', text: 'สวัสดีทุกคน', isFinal: true, id: 'one' })), 120);
    const got = await overlay;
    expect(got[0].type).toBe('init_state');
    expect(Object.keys(got[0]).sort()).toEqual(['activePort', 'style', 'type']);
    expect(got.some((m) => m.type === 'subtitle_final' && m.payload.rawText === 'สวัสดีทุกคน')).toBe(true);
    expect(got.every((m) => ['init_state', 'style_updated', 'subtitle_live', 'subtitle_final', 'subtitles_cleared'].includes(m.type))).toBe(true);
    // Nobody can translate here, and the studio is told so.
    expect(studio.find((m) => m.type === 'engine_status')?.payload).toEqual({ engine: 'built-in', ok: false, code: 'no_local_translator' });
    const { language } = (await (await fetch(`${p.base}/api/config`)).json()) as any;
    expect(language.sourceLang).toBe('th');
  });

  it('refuses a key for a service it does not know, and a setting that makes no sense', async () => {
    expect((await fetch(`${p.base}/api/keys/other`, json({ key: 'x' }))).status).toBe(404);
    expect((await fetch(`${p.base}/api/config/style`, json({ fontSize: 'big' }))).status).toBe(422);
    // A form on another site cannot send JSON without asking first.
    expect((await fetch(`${p.base}/api/config/style`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"fontSize":9}' })).status).toBe(422);
  });
});

describe('settings and session', () => {
  let p: RunningProgram;
  beforeAll(async () => { p = await startProgram(); }, 300_000);
  afterAll(() => p?.stop());
  const config = async () => (await (await fetch(`${p.base}/api/config`)).json()) as any;

  it('tells the studio that this is the first start', async () => {
    const [hello] = await listen(p, '?role=studio', undefined, 50);
    expect(hello).toMatchObject({ firstRun: true, activePort: p.port, engine: { engine: 'built-in', ok: true }, overlay: { overlays: 0, obs: 0 } });
    expect(hello.language).toEqual({ sourceLang: 'ja', targetLangs: ['th', 'en'], aiEngine: 'built-in', sttMode: 'quality', streamLiveTranslation: true });
  });

  it('counts the overlay in OBS, but not the picture inside the studio', async () => {
    const studio = listen(p, '?role=studio', undefined, 400);
    await Bun.sleep(60);
    await listen(p, '?role=preview', (ws) => ws.send(JSON.stringify({ type: 'hello', role: 'overlay', obs: false })), 60);
    await listen(p, '?role=overlay', (ws) => ws.send(JSON.stringify({ type: 'hello', role: 'overlay', obs: true })), 60);
    expect((await studio).filter((m) => m.type === 'overlay_status').map((m) => m.payload)).toEqual([{ overlays: 1, obs: 0 }, { overlays: 1, obs: 1 }, { overlays: 0, obs: 0 }]);
  });

  it('saves changes to its settings file and tells every page', async () => {
    const studio = listen(p, '?role=studio', undefined, 500);
    await Bun.sleep(60);
    await fetch(`${p.base}/api/config/style`, json({ fontSize: 40 }));
    await fetch(`${p.base}/api/config/language`, json({ sourceLang: 'en', targetLangs: ['ja'], geminiApiKey: 'never' }));
    expect((await studio).map((m) => m.type)).toEqual(expect.arrayContaining(['style_updated', 'language_updated']));
    const saved = JSON.parse(fs.readFileSync(path.join(p.dir, 'vtuber_config.json'), 'utf-8'));
    expect(saved).toMatchObject({ style: { fontSize: 40 }, language: { sourceLang: 'en', targetLangs: ['ja'] }, port: p.port });
    expect(JSON.stringify(saved)).not.toContain('never');
    expect((await config()).style.fontSize).toBe(40);
  });

  it('keeps the session for the export when the subtitles are taken off the screen', async () => {
    await fetch(`${p.base}/api/config/language`, json({ sourceLang: 'ja', targetLangs: ['th', 'en'] }));
    const { subtitle } = (await (await fetch(`${p.base}/api/subtitles/test`, json({ text: 'こんにちは！' }))).json()) as any;
    expect(subtitle.translations.en).toBe('Hello everyone!');
    await listen(p, '?role=studio', (ws) => ws.send(JSON.stringify({ type: 'hide_subtitles' })), 60);
    const srt = await fetch(`${p.base}/api/export/srt`);
    expect(srt.headers.get('content-disposition')).toContain('vtuber_stream_subtitles.srt');
    const text = await srt.text();
    for (const part of ['00:00:00,000 --> 00:00:03,000', 'こんにちは！', '[TH]', '[EN]']) expect(text).toContain(part);
    expect(await (await fetch(`${p.base}/api/export/vtt`)).text()).toStartWith('WEBVTT\n\n1\n');
    await fetch(`${p.base}/api/subtitles/clear`, { method: 'POST' });
    expect(await (await fetch(`${p.base}/api/export/srt`)).text()).toContain('No subtitles in session.');
  });

  it('asks the studio window for a translation and shows it', async () => {
    const overlay = listen(p, '?role=overlay', undefined, 500);
    await listen(p, '?role=studio', (ws) => {
      ws.addEventListener('message', (e) => {
        const m = JSON.parse(String(e.data));
        if (m.type === 'translate_request') for (const { target, text } of m.items) ws.send(JSON.stringify({ type: 'translate_result', requestId: m.requestId, target, text: `${target}:${text}` }));
      });
      ws.send(JSON.stringify({ type: 'hello', role: 'studio', local: 'ready' }));
      ws.send(JSON.stringify({ type: 'transcript_chunk', text: '今日は新しいゲームです', isFinal: true, id: 'x', seq: 1, clientTime: Date.now() }));
    }, 300);
    const last = (await overlay).filter((m) => m.type === 'subtitle_final').at(-1).payload;
    expect(last).toMatchObject({ rawText: '今日は新しいゲームです', translations: { th: 'th:今日は新しいゲームです', en: 'en:今日は新しいゲームです' }, pending: false });
    expect(last.latencyMs).toBeLessThan(200);
  });

  it('saves a change made a moment before it is closed, and comes back on the same port', async () => {
    await fetch(`${p.base}/api/config/style`, json({ fontSize: 51 }));
    await fetch(`${p.base}/api/shutdown`, { method: 'POST' });
    await Bun.sleep(200);
    expect(JSON.parse(fs.readFileSync(path.join(p.dir, 'vtuber_config.json'), 'utf-8')).style.fontSize).toBe(51);
    const again = await startProgram({ settings: { port: p.port }, env: { PORT: '' } });
    expect(again.port).toBe(p.port);
    await again.stop();
  });
});

describe('files', () => {
  let p: RunningProgram;
  let dir = '';
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-static-'));
    fs.mkdirSync(path.join(dir, 'ui', 'assets', 'nested'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ui', 'index.html'), '<!doctype html><div id="root"></div>');
    fs.writeFileSync(path.join(dir, 'ui', 'assets', 'index-abc123.js'), 'console.log("studio")');
    fs.writeFileSync(path.join(dir, 'ui', 'favicon.ico'), 'icon');
    fs.writeFileSync(path.join(dir, 'LICENSE'), 'the licence');
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
    p = await startProgram({ cwd: dir });
  }, 300_000);
  afterAll(async () => {
    await p?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('lets the browser keep hashed assets', async () => {
    const res = await fetch(`${p.base}/assets/index-abc123.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/javascript; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await res.text()).toBe('console.log("studio")');
  });

  it('asks the browser to check the page and the overlay again', async () => {
    const page = await fetch(`${p.base}/`);
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect(await page.text()).toContain('id="root"');

    const overlay = await fetch(`${p.base}/overlay`);
    expect(overlay.headers.get('cache-control')).toBe('no-cache');
    const html = await overlay.text();
    // One render-blocking stylesheet used to pull in nine font families (about 820 kB of CSS).
    expect(html).not.toMatch(/<link[^>]+fonts\.googleapis\.com\/css2/);
  });

  it('serves the icon and the licence, and says so when the notices are not built', async () => {
    const icon = await fetch(`${p.base}/favicon.ico`);
    expect(icon.headers.get('content-type')).toBe('image/x-icon');
    expect(await icon.text()).toBe('icon');
    const license = await fetch(`${p.base}/api/license`);
    expect(license.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await license.text()).toBe('the licence');
    expect((await fetch(`${p.base}/api/notices`)).status).toBe(404);
  });

  it('answers 404 for a missing asset or a folder, and never leaves its folder', async () => {
    expect((await fetch(`${p.base}/assets/missing.js`)).status).toBe(404);
    expect((await fetch(`${p.base}/assets/nested`)).status).toBe(404);
    for (const sneaky of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt', '/assets/%2e%2e/%2e%2e/secret.txt']) {
      const raw = await new Promise<string>((resolve) => {
        let got = '';
        Bun.connect({ hostname: '127.0.0.1', port: p.port, socket: {
          open: (s) => { s.write(`GET ${sneaky} HTTP/1.1\r\nHost: 127.0.0.1:${p.port}\r\nConnection: close\r\n\r\n`); },
          data: (_, d) => { got += d.toString(); },
          close: () => resolve(got),
        } });
      });
      expect(raw).not.toContain('secret');
    }
  });
});

describe('the parts agree', () => {
  it('on the version', () => {
    expect(/^version = "(.*)"/m.exec(fs.readFileSync(path.join(root, 'src-server', 'Cargo.toml'), 'utf-8'))![1]).toBe(pkg.version);
  });
  it('on the title of the studio window, which the program looks for when it closes', () => {
    const title = /<title>(.*)<\/title>/.exec(fs.readFileSync(path.join(root, 'index.html'), 'utf-8'))![1];
    expect(fs.readFileSync(path.join(root, 'src-server', 'src', 'windows.rs'), 'utf-8')).toContain(`PAGE_TITLE: &str = "${title}"`);
  });
});
