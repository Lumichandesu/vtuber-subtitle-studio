import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Puts the subtitles into OBS for the user, over obs-websocket 5 (built into OBS 28 and later).
 * Protocol: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
 *
 * Runs only when the user presses the button. The port and password come from OBS's own settings
 * file on this PC and are used for this one local connection, never stored or shown.
 */

export const SOURCE_NAME = 'Subtitle Studio';
const DEFAULT_PORT = 4455;

export type ObsOutcome =
  /** The subtitles are in the current scene. */
  | { state: 'added'; scene: string }
  /** They were already in OBS; the address was brought up to date. */
  | { state: 'updated'; scene: string }
  | { state: 'obs_closed' }
  /** OBS is open, but its WebSocket server is switched off (it is off in a new OBS). */
  | { state: 'websocket_off' }
  | { state: 'needs_password' }
  | { state: 'failed'; reason: string };

export interface ObsSettings {
  enabled?: boolean;
  port: number;
  password?: string;
}

function obsFolder(): string {
  if (process.platform === 'win32') return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), 'obs-studio');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'obs-studio');
  return path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'), 'obs-studio');
}

/** Reads the WebSocket settings OBS saved: a JSON file in current versions, global.ini before that. */
export function readObsSettings(folder = obsFolder()): ObsSettings {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(folder, 'plugin_config', 'obs-websocket', 'config.json'), 'utf-8').replace(/^\uFEFF/, ''));
    return {
      enabled: raw.server_enabled === true,
      port: Number(raw.server_port) || DEFAULT_PORT,
      password: raw.auth_required === false ? undefined : raw.server_password || undefined,
    };
  } catch {}
  try {
    const ini = fs.readFileSync(path.join(folder, 'global.ini'), 'utf-8');
    const section = /\[OBSWebSocket\]([\s\S]*?)(?:\n\[|$)/.exec(ini)?.[1];
    if (section) {
      const value = (name: string) => new RegExp(`^${name}=(.*)$`, 'm').exec(section)?.[1]?.trim();
      return {
        enabled: value('ServerEnabled') === 'true',
        port: Number(value('ServerPort')) || DEFAULT_PORT,
        password: value('AuthRequired') === 'false' ? undefined : value('ServerPassword') || undefined,
      };
    }
  } catch {}
  return { port: DEFAULT_PORT };
}

/** The reply to OBS's challenge, so the password itself is never sent. */
export function authReply(password: string, salt: string, challenge: string): string {
  const sha = (s: string) => createHash('sha256').update(s).digest('base64');
  return sha(sha(password + salt) + challenge);
}

class ObsError extends Error {
  constructor(readonly state: 'refused' | 'password' | 'failed', message: string) {
    super(message);
  }
}

class ObsConnection {
  private nextId = 1;
  private waiting = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  private constructor(private ws: WebSocket) {
    ws.onmessage = (e) => {
      const { op, d } = JSON.parse(String(e.data));
      if (op !== 7) return;
      const w = this.waiting.get(d.requestId);
      this.waiting.delete(d.requestId);
      if (d.requestStatus?.result) w?.resolve(d.responseData ?? {});
      else w?.reject(new ObsError('failed', `${d.requestType}: ${d.requestStatus?.comment ?? d.requestStatus?.code}`));
    };
    ws.onclose = () => {
      for (const w of this.waiting.values()) w.reject(new ObsError('failed', 'OBS closed the connection'));
      this.waiting.clear();
    };
  }

  static open({ port, password }: ObsSettings, timeoutMs = 3000): Promise<ObsConnection> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      let greeted = false;
      const fail = (state: 'refused' | 'password' | 'failed', message: string) => {
        clearTimeout(timer);
        ws.onclose = null;
        try { ws.close(); } catch {}
        reject(new ObsError(state, message));
      };
      const timer = setTimeout(() => fail(greeted ? 'failed' : 'refused', 'OBS did not answer'), timeoutMs);
      ws.onerror = () => fail('refused', 'nothing listens there');
      ws.onclose = (e) => fail(e.code === 4009 ? 'password' : greeted ? 'failed' : 'refused', `closed (${e.code})`);
      ws.onmessage = (e) => {
        const { op, d } = JSON.parse(String(e.data));
        if (op === 0) {
          greeted = true;
          if (d.authentication && !password) return fail('password', 'a password is needed');
          ws.send(JSON.stringify({
            op: 1,
            d: {
              rpcVersion: 1,
              eventSubscriptions: 0,
              ...(d.authentication ? { authentication: authReply(password!, d.authentication.salt, d.authentication.challenge) } : {}),
            },
          }));
        } else if (op === 2) {
          clearTimeout(timer);
          ws.onerror = null;
          resolve(new ObsConnection(ws));
        }
      };
    });
  }

  request<T = any>(requestType: string, requestData: Record<string, unknown> = {}): Promise<T> {
    const requestId = String(this.nextId++);
    return new Promise((resolve, reject) => {
      this.waiting.set(requestId, { resolve, reject });
      this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      setTimeout(() => {
        if (this.waiting.delete(requestId)) reject(new ObsError('failed', `${requestType}: no answer`));
      }, 5000);
    });
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function obsIsRunning(): Promise<boolean> {
  try {
    const cmd = process.platform === 'win32' ? ['tasklist', '/FI', 'IMAGENAME eq obs64.exe', '/NH'] : ['pgrep', '-x', 'obs'];
    const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'ignore', windowsHide: true });
    return /obs/i.test(await new Response(proc.stdout).text()) || (process.platform !== 'win32' && (await proc.exited) === 0);
  } catch {
    return false;
  }
}

const isOurs = (url: unknown) => typeof url === 'string' && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/overlay(\?|$)/.test(url);

/** Adds the overlay to the scene on air, or brings an earlier one up to date. */
export async function addToObs(overlayUrl: string, given: { password?: string; settings?: ObsSettings } = {}): Promise<ObsOutcome> {
  const settings = { ...(given.settings ?? readObsSettings()) };
  if (given.password) settings.password = given.password;
  let obs: ObsConnection;
  try {
    obs = await ObsConnection.open(settings);
  } catch (err) {
    const { state, message } = err as ObsError;
    if (state === 'password') return { state: 'needs_password' };
    if (state === 'failed') return { state: 'failed', reason: message };
    return { state: (await obsIsRunning()) ? 'websocket_off' : 'obs_closed' };
  }

  try {
    const [{ baseWidth, baseHeight }, sceneReply, { inputs }] = await Promise.all([
      obs.request('GetVideoSettings'),
      obs.request('GetCurrentProgramScene'),
      obs.request('GetInputList', { inputKind: 'browser_source' }),
    ]);
    const scene: string = sceneReply.sceneName ?? sceneReply.currentProgramSceneName;
    const inputSettings = {
      url: overlayUrl,
      width: baseWidth,
      height: baseHeight,
      // The overlay has no sound and must keep its connection while another scene is on air.
      reroute_audio: false,
      shutdown: false,
      restart_when_active: false,
    };

    let existing: string | undefined;
    for (const { inputName } of inputs as { inputName: string }[]) {
      const { inputSettings: s } = await obs.request('GetInputSettings', { inputName });
      if (isOurs(s?.url)) {
        existing = inputName;
        break;
      }
    }
    if (existing) {
      await obs.request('SetInputSettings', { inputName: existing, inputSettings });
      const { sceneItems } = await obs.request('GetSceneItemList', { sceneName: scene });
      const item = (sceneItems as any[]).find((i) => i.sourceName === existing);
      if (!item) await obs.request('CreateSceneItem', { sceneName: scene, sourceName: existing });
      else if (!item.sceneItemEnabled) await obs.request('SetSceneItemEnabled', { sceneName: scene, sceneItemId: item.sceneItemId, sceneItemEnabled: true });
      return { state: 'updated', scene };
    }

    const taken = new Set((await obs.request('GetInputList')).inputs.map((i: any) => i.inputName));
    let inputName = SOURCE_NAME;
    for (let n = 2; taken.has(inputName); n++) inputName = `${SOURCE_NAME} ${n}`;
    await obs.request('CreateInput', { sceneName: scene, inputName, inputKind: 'browser_source', inputSettings, sceneItemEnabled: true });
    return { state: 'added', scene };
  } catch (err) {
    return { state: 'failed', reason: (err as Error).message };
  } finally {
    obs.close();
  }
}
