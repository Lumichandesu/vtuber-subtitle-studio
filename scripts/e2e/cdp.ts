/**
 * A small Chrome DevTools Protocol client, so the end-to-end checks can drive the Chrome or Edge
 * that is already on the machine without adding a browser-testing package to the project.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

export interface Page {
  targetId: string;
  send<T = any>(method: string, params?: Record<string, unknown>): Promise<T>;
  /** Runs an expression in the page and returns its (awaited) value. Throws what the page throws. */
  eval<T = any>(expression: string, opts?: { userGesture?: boolean }): Promise<T>;
  on(method: string, fn: (params: any) => void): void;
  goto(url: string): Promise<void>;
  waitFor(expression: string, timeoutMs?: number): Promise<void>;
  screenshot(file: string): Promise<void>;
  setViewport(width: number, height: number, scale?: number): Promise<void>;
  close(): Promise<void>;
}

export interface Browser {
  port: number;
  version: string;
  newPage(url?: string, opts?: { newWindow?: boolean }): Promise<Page>;
  pages(): Promise<{ id: string; url: string; type: string }[]>;
  attach(targetId: string): Promise<Page>;
  close(): Promise<void>;
}

const WINDOWS_PATHS: Record<'chrome' | 'edge', string[]> = {
  chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ],
  edge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
};

export function findBrowser(kind: 'chrome' | 'edge'): string | null {
  const fromEnv = process.env.E2E_BROWSER;
  if (fromEnv) return fromEnv;
  return WINDOWS_PATHS[kind].find((p) => fs.existsSync(p)) ?? null;
}

async function connect(wsUrl: string) {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error(`cannot open ${wsUrl}`));
  });
  let nextId = 1;
  const waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const listeners = new Map<string, ((p: any) => void)[]>();
  ws.onmessage = (e) => {
    const msg = JSON.parse(String(e.data));
    if (msg.id) {
      const w = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) w?.reject(new Error(msg.error.message));
      else w?.resolve(msg.result);
    } else {
      for (const fn of listeners.get(msg.method) ?? []) fn(msg.params);
    }
  };
  let broken: Error | null = null;
  return {
    ws,
    fail: (err: Error) => {
      broken = err;
      for (const w of waiting.values()) w.reject(err);
      waiting.clear();
    },
    send: (method: string, params: Record<string, unknown> = {}) =>
      new Promise<any>((resolve, reject) => {
        if (broken) return reject(broken);
        const id = nextId++;
        // A page that is stuck answers nothing at all; say which question it was.
        const giveUp = setTimeout(() => {
          waiting.delete(id);
          reject(new Error(`the browser did not answer within 60 s: ${method} ${JSON.stringify(params).slice(0, 300)}`));
        }, 60_000);
        const done = <T>(fn: (v: T) => void) => (v: T) => { clearTimeout(giveUp); fn(v); };
        waiting.set(id, { resolve: done(resolve), reject: done(reject) });
        ws.send(JSON.stringify({ id, method, params }));
      }),
    on: (method: string, fn: (p: any) => void) => {
      listeners.set(method, [...(listeners.get(method) ?? []), fn]);
    },
  };
}

export async function launchBrowser(
  exe: string,
  opts: { args?: string[]; headless?: boolean; profileDir?: string; port?: number } = {},
): Promise<Browser> {
  const profile = opts.profileDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'vss-e2e-'));
  const port = opts.port ?? 9300 + Math.floor(Math.random() * 600);
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    ...(process.env.E2E_FLAGS?.split(' ') ?? []),
    '--no-default-browser-check',
    ...(opts.headless ? ['--headless=new'] : []),
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    ...(opts.args ?? []),
    'about:blank',
  ];
  const proc = Bun.spawn([exe, ...args], { stdout: 'ignore', stderr: 'ignore' });
  return connectBrowser(port, proc);
}

/** Drives a browser that was started with --remote-debugging-port, by this script or by the app itself. */
export async function connectBrowser(port: number, proc?: ReturnType<typeof Bun.spawn>): Promise<Browser> {
  const base = `http://127.0.0.1:${port}`;
  let version = '';
  let rootUrl = '';
  for (let i = 0; i < 150; i++) {
    try {
      const info: any = await (await fetch(`${base}/json/version`)).json();
      version = info.Browser;
      rootUrl = info.webSocketDebuggerUrl;
      break;
    } catch {
      await Bun.sleep(100);
    }
  }
  if (!version) throw new Error(`no browser on debugging port ${port}`);
  const root = await connect(rootUrl);

  const list = async () => (await (await fetch(`${base}/json/list`)).json()) as any[];

  const attach = async (targetId: string): Promise<Page> => {
    const target = (await list()).find((t) => t.id === targetId);
    if (!target) throw new Error(`no page ${targetId}`);
    const c = await connect(target.webSocketDebuggerUrl);
    // A crashed page answers nothing any more, so everything that waits for it is told at once.
    c.on('Inspector.targetCrashed', () => c.fail(new Error('the page crashed')));
    await c.send('Inspector.enable');
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    if (process.env.E2E_PATCH) await c.send('Page.addScriptToEvaluateOnNewDocument', { source: process.env.E2E_PATCH });
    const lines: string[] = [];
    c.on('Runtime.consoleAPICalled', (p: any) => { const t = p.args.map((a: any) => a.value ?? a.description).join(' '); if (t.startsWith('TR ')) lines.push(`${new Date(p.timestamp).toISOString().slice(17, 23)} ${t}`); });
    c.on('Page.frameNavigated', (p: any) => { if (!p.frame.parentId) lines.push(`${new Date().toISOString().slice(17, 23)} NAVIGATED ${p.frame.url}`); });
    c.on('Inspector.targetCrashed', () => console.log([`${new Date().toISOString().slice(17, 23)} CRASH`, ...lines.slice(-40)].join('\n   ')));
    const page: Page = {
      targetId,
      send: c.send,
      on: c.on,
      async eval(expression, o = {}) {
        const r = await c.send('Runtime.evaluate', {
          expression: `(async () => (${expression}))()`,
          awaitPromise: true,
          returnByValue: true,
          userGesture: o.userGesture ?? false,
        });
        if (r.exceptionDetails) {
          throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        }
        return r.result.value;
      },
      async goto(url) {
        const loaded = new Promise<void>((resolve, reject) => {
          c.on('Page.loadEventFired', () => resolve());
          c.on('Inspector.targetCrashed', () => reject(new Error(`the page crashed while ${url} was loading`)));
        });
        lines.push(`${new Date().toISOString().slice(17, 23)} GOTO ${url}`);
        const [late] = await Promise.all([Promise.race([loaded.then(() => false), Bun.sleep(30_000).then(() => true)]), c.send('Page.navigate', { url })]);
        if (late) throw new Error(`${url} was still loading after 30 s`);
      },
      async waitFor(expression, timeoutMs = 10_000) {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
          if (await page.eval(`Boolean(${expression})`).catch((err: Error) => { if (/page crashed/.test(err.message)) throw err; })) return;
          await Bun.sleep(25);
        }
        throw new Error(`timed out waiting for: ${expression}`);
      },
      async screenshot(file) {
        const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
      async setViewport(width, height, scale = 1) {
        await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
      },
      async close() {
        c.ws.close();
        await fetch(`${base}/json/close/${targetId}`).catch(() => {});
      },
    };
    return page;
  };

  return {
    port,
    version,
    attach,
    async newPage(url = 'about:blank', { newWindow = false } = {}) {
      const { targetId } = await root.send('Target.createTarget', { url: 'about:blank', newWindow });
      const page = await attach(targetId);
      if (url !== 'about:blank') await page.goto(url);
      return page;
    },
    async pages() {
      return (await list()).filter((t) => t.type === 'page').map((t) => ({ id: t.id, url: t.url, type: t.type }));
    },
    async close() {
      // Asked to close, the browser saves its profile (the downloaded translator included).
      await Promise.race([root.send('Browser.close').catch(() => {}), Bun.sleep(3000)]);
      if (!proc) return;
      await Promise.race([proc.exited, Bun.sleep(5000)]);
      proc.kill();
    },
  };
}
