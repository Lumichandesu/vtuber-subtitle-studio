/** Builds and starts the real program (src-server, written in Rust) for the tests and the end-to-end scripts. */
import fs from 'fs';
import os from 'os';
import path from 'path';

/** The program made for development, built when it is not up to date. */
export async function developmentProgram(root = path.resolve(import.meta.dir, '..')): Promise<string> {
  const crate = path.join(root, 'src-server');
  const build = Bun.spawn(['cargo', 'build', '--quiet', '--manifest-path', path.join(crate, 'Cargo.toml')], { stdout: 'inherit', stderr: 'inherit' });
  if ((await build.exited) !== 0) throw new Error('the program could not be built; it needs Rust, https://rustup.rs');
  return path.join(crate, 'target', 'debug', process.platform === 'win32' ? 'vtuber-subtitle-studio.exe' : 'vtuber-subtitle-studio');
}

export interface RunningProgram {
  base: string;
  port: number;
  /** Its settings, and what it writes. */
  dir: string;
  log(): string;
  stop(): Promise<void>;
}

interface Options {
  /** The repo to build it from. */
  root?: string;
  /** The working folder; its `ui` folder is the studio that is served. */
  cwd?: string;
  settings?: unknown;
  env?: Record<string, string>;
}

/** Runs the server with settings and keys of its own, on a free port. */
export async function startProgram({ root, cwd, settings, env = {} }: Options = {}): Promise<RunningProgram> {
  const exe = await developmentProgram(root);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-program-'));
  const config = path.join(dir, 'vtuber_config.json');
  if (settings) fs.writeFileSync(config, JSON.stringify(settings));
  const logFile = path.join(dir, 'server.log');
  const out = fs.openSync(logFile, 'w');
  const proc = Bun.spawn([exe, '--server'], {
    cwd: cwd ?? dir,
    env: { ...process.env, PORT: String(19000 + Math.floor(Math.random() * 900)), VSS_CONFIG_PATH: config, VSS_KEY_FILE: path.join(dir, 'vtuber_keys.json'), ...env },
    stdout: out,
    stderr: out,
  });
  const portFile = path.join(dir, 'active_port.txt');
  for (let i = 0; i < 200; i++) {
    if (fs.existsSync(portFile)) {
      const port = Number(fs.readFileSync(portFile, 'utf-8'));
      const base = `http://127.0.0.1:${port}`;
      if (port && (await fetch(`${base}/ping`).then((r) => r.ok, () => false))) {
        return {
          base,
          port,
          dir,
          log: () => fs.readFileSync(logFile, 'utf-8'),
          stop: async () => {
            proc.kill();
            await proc.exited;
          },
        };
      }
    }
    await Bun.sleep(25);
  }
  proc.kill();
  throw new Error(`the program did not start: ${fs.readFileSync(logFile, 'utf-8')}`);
}
