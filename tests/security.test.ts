import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { isLoopbackHost, isStudioOrigin } from '../src-server/config/local-origin';
import { isSafePath } from '../src-server/config/safe-path';

describe('host and origin rules', () => {
  it('accepts loopback hosts on our port only', () => {
    expect(isLoopbackHost('127.0.0.1:18890', 18890)).toBe(true);
    expect(isLoopbackHost('LOCALHOST:18890', 18890)).toBe(true);
    expect(isLoopbackHost('[::1]:18890', 18890)).toBe(true);
    expect(isLoopbackHost('127.0.0.1:18891', 18890)).toBe(false);
    expect(isLoopbackHost('evil.example:18890', 18890)).toBe(false);
    expect(isLoopbackHost('127.0.0.1.evil.example:18890', 18890)).toBe(false);
    expect(isLoopbackHost(null, 18890)).toBe(false);
  });

  it('accepts the studio, Vite dev and Tauri origins, and requests with none', () => {
    for (const o of ['http://127.0.0.1:18890', 'http://localhost:18890', 'http://localhost:5173', 'tauri://localhost', 'http://tauri.localhost']) {
      expect(isStudioOrigin(o, 18890)).toBe(true);
    }
    expect(isStudioOrigin(null, 18890)).toBe(true);
    for (const o of ['https://evil.example', 'null', '*', 'http://127.0.0.1:9999', 'https://127.0.0.1:18890', 'http://localhost.evil.example:18890']) {
      expect(isStudioOrigin(o, 18890)).toBe(false);
    }
  });

  it('keeps file paths inside their folder', () => {
    expect(isSafePath('/app/ui', '/app/ui/assets/a.js')).toBe(true);
    expect(isSafePath('/app/ui', '/app/ui')).toBe(true);
    expect(isSafePath('/app/ui', '/app/ui-backup/secret.txt')).toBe(false);
    expect(isSafePath('/app/ui', '/app/ui/../config.json')).toBe(false);
  });
});

describe('running server', () => {
  const port = 19000 + Math.floor(Math.random() * 500);
  const base = `http://127.0.0.1:${port}`;
  let dir = '';
  let proc: ReturnType<typeof Bun.spawn>;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-security-'));
    // Settings as version 1.0.5 left them, with a key inside.
    fs.writeFileSync(path.join(dir, 'vtuber_config.json'), JSON.stringify({ language: { sourceLang: 'th', targetLangs: ['en'], aiEngine: 'built-in', openaiApiKey: 'legacy-key-not-real-ABCD' } }));
    proc = Bun.spawn(['bun', path.resolve(import.meta.dir, '../src-server/server.ts')], {
      cwd: dir,
      env: { ...process.env, PORT: String(port), GEMINI_API_KEY: 'test-key-not-real', VSS_CONFIG_PATH: path.join(dir, 'vtuber_config.json'), VSS_KEY_FILE: path.join(dir, 'vtuber_keys.json') },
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

  it('refuses a web page from another site', async () => {
    const res = await fetch(`${base}/api/config`, { headers: { Origin: 'https://evil.example' } });
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain('test-key-not-real');
  });

  it('refuses a DNS-rebinding host name', async () => {
    const res = await fetch(`${base}/api/config`, { headers: { Host: `evil.example:${port}` } });
    expect(res.status).toBe(403);
  });

  it('answers the studio itself and local tools', async () => {
    const own = await fetch(`${base}/api/config`, { headers: { Origin: base } });
    expect(own.status).toBe(200);
    expect(own.headers.get('access-control-allow-origin')).toBe(base);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('refuses a WebSocket from another site and accepts the overlay', async () => {
    const open = (origin: string) =>
      new Promise<string>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Origin: origin } } as any);
        ws.onmessage = (e) => { resolve(`message:${String(e.data).slice(0, 30)}`); ws.close(); };
        ws.onerror = () => resolve('error');
        ws.onclose = () => resolve('closed');
      });
    expect(await open('https://evil.example')).not.toStartWith('message');
    expect(await open(base)).toStartWith('message:{"type":"init_state"');
  });

  /** Everything a client is sent in a short while after it connects and does `then`. */
  const listen = (query: string, then?: (ws: WebSocket) => void) =>
    new Promise<string[]>((resolve) => {
      const got: string[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${query}`);
      ws.onmessage = (e) => got.push(String(e.data));
      ws.onopen = () => {
        then?.(ws);
        setTimeout(() => { ws.close(); resolve(got); }, 250);
      };
    });

  it('moves a key out of an old settings file and keeps the other settings', async () => {
    await Bun.sleep(300);
    const settings = fs.readFileSync(path.join(dir, 'vtuber_config.json'), 'utf-8');
    expect(settings).not.toContain('legacy-key');
    expect(JSON.parse(settings).language).toMatchObject({ sourceLang: 'th', targetLangs: ['en'], aiEngine: 'built-in' });
    const { keys } = (await (await fetch(`${base}/api/keys`)).json()) as any;
    expect(keys.openai).toEqual({ set: true, hint: 'ABCD', from: 'saved' });
  });

  it('never sends a key back, not even to the studio', async () => {
    const all = [
      ...(await listen('?role=studio')),
      await (await fetch(`${base}/api/config`)).text(),
      await (await fetch(`${base}/api/keys`)).text(),
    ].join('\n');
    expect(all).toContain('"hint":"ABCD"');
    expect(all).not.toContain('legacy-key');
    expect(all).not.toContain('test-key-not-real');
  });

  it('gives the overlay the style and the subtitles, and nothing else', async () => {
    const overlay = listen('?role=overlay', (ws) => {
      // An overlay page cannot change anything either.
      ws.send(JSON.stringify({ type: 'update_language', payload: { sourceLang: 'ja' } }));
      ws.send(JSON.stringify({ type: 'transcript_chunk', text: 'not from here' }));
    });
    await Bun.sleep(80);
    await listen('?role=studio', (ws) => ws.send(JSON.stringify({ type: 'transcript_chunk', text: 'こんにちは', isFinal: true, id: 'one' })));
    const got = (await overlay).map((m) => JSON.parse(m));
    expect(got[0].type).toBe('init_state');
    expect(Object.keys(got[0]).sort()).toEqual(['activePort', 'style', 'type']);
    expect(got.some((m) => m.type.startsWith('subtitle_') && m.payload.rawText === 'こんにちは')).toBe(true);
    expect(got.every((m) => ['init_state', 'style_updated', 'subtitle_live', 'subtitle_final', 'subtitles_cleared'].includes(m.type))).toBe(true);
    const { language } = (await (await fetch(`${base}/api/config`)).json()) as any;
    expect(language.sourceLang).toBe('th');
  });

  it('refuses a key for a service it does not know', async () => {
    expect((await fetch(`${base}/api/keys/other`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"key":"x"}' })).status).toBe(404);
  });
});
