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
    proc = Bun.spawn(['bun', path.resolve(import.meta.dir, '../src-server/server.ts')], {
      cwd: dir,
      env: { ...process.env, PORT: String(port), GEMINI_API_KEY: 'test-key-not-real', VSS_CONFIG_PATH: path.join(dir, 'vtuber_config.json') },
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
});
