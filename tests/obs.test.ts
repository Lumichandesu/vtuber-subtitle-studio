import { afterEach, describe, expect, it } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { addToObs, authReply, readObsSettings } from '../src-server/services/obs';

const URL_NOW = 'http://127.0.0.1:18890/overlay';

/** The parts of obs-websocket 5 the button uses. */
function fakeObs(opts: { password?: string; sources?: { name: string; settings: any; inScene: boolean; enabled?: boolean }[] } = {}) {
  const sources = (opts.sources ?? []).map((s) => ({ enabled: true, ...s }));
  const calls: { type: string; data: any }[] = [];
  const salt = 'c2FsdA==';
  const challenge = 'Y2hhbGxlbmdl';
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (req, s) => (s.upgrade(req) ? undefined : new Response('no', { status: 400 })),
    websocket: {
      open: (ws) => { ws.send(JSON.stringify({ op: 0, d: { rpcVersion: 1, ...(opts.password ? { authentication: { salt, challenge } } : {}) } })); },
      message: (ws, raw) => {
        const { op, d } = JSON.parse(String(raw));
        if (op === 1) {
          if (opts.password && d.authentication !== authReply(opts.password, salt, challenge)) return ws.close(4009, 'Authentication failed.');
          ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
          return;
        }
        const data = d.requestData ?? {};
        calls.push({ type: d.requestType, data });
        const of = (name: string) => sources.find((s) => s.name === name)!;
        const answers: Record<string, () => unknown> = {
          GetVideoSettings: () => ({ baseWidth: 1920, baseHeight: 1080 }),
          GetCurrentProgramScene: () => ({ sceneName: 'Main' }),
          GetInputList: () => ({ inputs: sources.map((s) => ({ inputName: s.name })) }),
          GetInputSettings: () => ({ inputSettings: of(data.inputName).settings }),
          SetInputSettings: () => { Object.assign(of(data.inputName).settings, data.inputSettings); return {}; },
          GetSceneItemList: () => ({ sceneItems: sources.filter((s) => s.inScene).map((s, i) => ({ sourceName: s.name, sceneItemId: i + 1, sceneItemEnabled: s.enabled })) }),
          SetSceneItemEnabled: () => { sources.filter((s) => s.inScene)[data.sceneItemId - 1].enabled = data.sceneItemEnabled; return {}; },
          CreateSceneItem: () => { of(data.sourceName).inScene = true; return { sceneItemId: 9 }; },
          CreateInput: () => { sources.push({ name: data.inputName, settings: data.inputSettings, inScene: true, enabled: true }); return {}; },
        };
        ws.send(JSON.stringify({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: true, code: 100 }, responseData: answers[d.requestType]() } }));
      },
    },
  });
  running.push(server);
  return { port: server.port!, sources, calls };
}
const running: { stop: (force?: boolean) => unknown }[] = [];
afterEach(() => { for (const s of running.splice(0)) s.stop(true); });

describe('the "add to OBS" button', () => {
  it('adds a browser source the size of the canvas to the scene on air', async () => {
    const obs = fakeObs({ sources: [{ name: 'Game', settings: {}, inScene: true }] });
    expect(await addToObs(URL_NOW, { settings: { port: obs.port } })).toEqual({ state: 'added', scene: 'Main' });
    expect(obs.sources[1]).toMatchObject({ name: 'Subtitle Studio', inScene: true, settings: { url: URL_NOW, width: 1920, height: 1080, shutdown: false } });
  });

  it('brings an earlier source up to date instead of adding a second one', async () => {
    const obs = fakeObs({ sources: [{ name: 'My subs', settings: { url: 'http://localhost:18891/overlay' }, inScene: true, enabled: false }] });
    expect(await addToObs(URL_NOW, { settings: { port: obs.port } })).toEqual({ state: 'updated', scene: 'Main' });
    expect(obs.sources).toHaveLength(1);
    expect(obs.sources[0]).toMatchObject({ enabled: true, settings: { url: URL_NOW } });
  });

  it('puts it into the current scene when it is only in another one', async () => {
    const obs = fakeObs({ sources: [{ name: 'Subtitle Studio', settings: { url: URL_NOW }, inScene: false }] });
    expect((await addToObs(URL_NOW, { settings: { port: obs.port } })).state).toBe('updated');
    expect(obs.sources[0].inScene).toBe(true);
  });

  it('does not touch a source of the same name that is not ours', async () => {
    const obs = fakeObs({ sources: [{ name: 'Subtitle Studio', settings: { url: 'https://example.com' }, inScene: true }] });
    expect((await addToObs(URL_NOW, { settings: { port: obs.port } })).state).toBe('added');
    expect(obs.sources.map((s) => s.name)).toEqual(['Subtitle Studio', 'Subtitle Studio 2']);
    expect(obs.sources[0].settings.url).toBe('https://example.com');
  });

  it('signs in with the password and asks for it when it is missing or wrong', async () => {
    const obs = fakeObs({ password: 'hunter2' });
    expect(await addToObs(URL_NOW, { settings: { port: obs.port } })).toEqual({ state: 'needs_password' });
    expect(await addToObs(URL_NOW, { settings: { port: obs.port, password: 'nope' } })).toEqual({ state: 'needs_password' });
    expect((await addToObs(URL_NOW, { settings: { port: obs.port }, password: 'hunter2' })).state).toBe('added');
    expect(JSON.stringify(obs.calls)).not.toContain('hunter2');
  });

  it('says OBS is closed when nothing answers', async () => {
    const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('') });
    const port = probe.port!;
    await probe.stop(true);
    expect(['obs_closed', 'websocket_off']).toContain((await addToObs(URL_NOW, { settings: { port } })).state);
  });
});

describe('OBS\'s own settings', () => {
  const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vss-obs-'));
  it('reads the current file', () => {
    const dir = folder();
    fs.mkdirSync(path.join(dir, 'plugin_config', 'obs-websocket'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin_config', 'obs-websocket', 'config.json'), '\uFEFF' + JSON.stringify({ server_enabled: true, server_port: 4460, auth_required: true, server_password: 'abc' }));
    expect(readObsSettings(dir)).toEqual({ enabled: true, port: 4460, password: 'abc' });
  });
  it('reads the older ini and falls back to the usual port', () => {
    const dir = folder();
    expect(readObsSettings(dir)).toEqual({ port: 4455 });
    fs.writeFileSync(path.join(dir, 'global.ini'), '[General]\nFirstRun=true\n\n[OBSWebSocket]\nServerEnabled=true\nServerPort=4456\nAuthRequired=false\nServerPassword=old\n\n[Other]\nx=1\n');
    expect(readObsSettings(dir)).toEqual({ enabled: true, port: 4456, password: undefined });
  });
});
