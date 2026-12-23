/** Starts and stops a real OBS Studio for the end-to-end tour, with settings made for the test. */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

const EXE = 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe';
const PASSWORD = 'test-only-password';

const sha = (s: string) => createHash('sha256').update(s).digest('base64');
/** The reply to OBS's challenge. */
const authReply = (password: string, salt: string, challenge: string) => sha(sha(password + salt) + challenge);

export class ObsUnderTest {
  private proc?: ReturnType<typeof Bun.spawn>;
  private readonly folder = path.join(process.env.APPDATA ?? '', 'obs-studio');

  async start({ server, visible = false, language }: { server: boolean; visible?: boolean; language?: string }) {
    const write = (rel: string, text: string) => {
      const file = path.join(this.folder, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    };
    // Skips OBS's own first-run wizard.
    const general = `[General]\nFirstRun=true\nLastVersion=553648128\n${language ? `Language=${language}\n` : ''}\n[BasicWindow]\nWarnedAboutClosing=true\n`;
    write('global.ini', general);
    write('user.ini', general);
    write('plugin_config/obs-websocket/config.json', JSON.stringify({ alerts_enabled: false, auth_required: true, first_load: false, server_enabled: server, server_password: PASSWORD, server_port: 4455 }));
    this.proc = Bun.spawn([EXE, '--disable-updater', '--disable-missing-files-check', '--disable-shutdown-check', '--multi', ...(visible ? [] : ['--minimize-to-tray'])], { cwd: path.dirname(EXE), stdout: 'ignore', stderr: 'ignore' });
    if (server) await this.request('GetVersion', {}, 60_000);
    else await Bun.sleep(6000);
  }

  async stop() {
    if (!this.proc) return;
    this.proc.kill();
    await Promise.race([this.proc.exited, Bun.sleep(5000)]);
    this.proc = undefined;
    await Bun.sleep(500);
  }

  /** One request over a connection of its own. */
  async request(requestType: string, requestData: Record<string, unknown> = {}, timeoutMs = 5000): Promise<any> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      try {
        return await new Promise((resolve, reject) => {
          const ws = new WebSocket('ws://127.0.0.1:4455');
          const timer = setTimeout(() => { ws.close(); reject(new Error('OBS did not answer')); }, 4000);
          ws.onerror = () => { clearTimeout(timer); reject(new Error('OBS does not listen')); };
          ws.onmessage = (e) => {
            const { op, d } = JSON.parse(String(e.data));
            if (op === 0) ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 0, authentication: d.authentication && authReply(PASSWORD, d.authentication.salt, d.authentication.challenge) } }));
            if (op === 2) ws.send(JSON.stringify({ op: 6, d: { requestType, requestId: '1', requestData } }));
            if (op === 7) {
              clearTimeout(timer);
              ws.close();
              if (d.requestStatus.result) resolve(d.responseData ?? {});
              else reject(new Error(`${requestType}: ${d.requestStatus.comment ?? d.requestStatus.code}`));
            }
          };
        });
      } catch (err) {
        if (Date.now() > end) throw err;
        await Bun.sleep(500);
      }
    }
  }

  async sources() {
    const { inputs } = await this.request('GetInputList', { inputKind: 'browser_source' });
    const overlays: { name: string; url: string; width: number; height: number }[] = [];
    for (const { inputName } of inputs) {
      const { inputSettings: s } = await this.request('GetInputSettings', { inputName });
      if (/\/overlay/.test(s.url)) overlays.push({ name: inputName, url: s.url, width: s.width, height: s.height });
    }
    return { overlays };
  }

  /** What OBS would send to viewers, as OBS itself draws it. */
  async picture(file: string) {
    const { sceneName } = await this.request('GetCurrentProgramScene');
    const { imageData } = await this.request('GetSourceScreenshot', { sourceName: sceneName, imageFormat: 'png', imageWidth: 1920, imageHeight: 1080 });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(String(imageData).split(',')[1], 'base64'));
  }
}
