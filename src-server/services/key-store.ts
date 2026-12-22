import fs from 'fs';
import path from 'path';
import { PROVIDER_IDS, type ProviderId } from './engines/types';

/**
 * The user's own API keys.
 *
 * - Kept in Windows Credential Manager (Keychain on a Mac) through Bun.secrets, tied to the
 *   Windows account. Where there is none, or it refuses, they go to `vtuber_keys.json` next to
 *   the settings, readable by this user only.
 * - Never part of the settings file, the WebSocket messages or the logs. The studio gets only
 *   "a key is saved" and its last four characters; the overlay gets nothing.
 * - GEMINI_API_KEY, OPENAI_API_KEY and GOOGLE_TRANSLATE_API_KEY still work for a provider with
 *   no saved key.
 */

const SERVICE = 'VTuber Subtitle Studio';
const ENV_NAMES: Record<ProviderId, string> = {
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  'google-cloud': 'GOOGLE_TRANSLATE_API_KEY',
};

export interface KeyStatus {
  set: boolean;
  /** The last four characters, to tell two keys apart. */
  hint?: string;
  from?: 'saved' | 'env';
}

interface Backend {
  readonly kind: 'os' | 'file';
  get(id: ProviderId): Promise<string | null>;
  set(id: ProviderId, value: string): Promise<void>;
  remove(id: ProviderId): Promise<void>;
}

const osBackend: Backend = {
  kind: 'os',
  get: (id) => Bun.secrets.get({ service: SERVICE, name: id }),
  // "local" keeps the key on this PC; the default can follow a roaming profile to other machines.
  set: (id, value) => Bun.secrets.set({ service: SERVICE, name: id, value, persist: 'local' }),
  remove: async (id) => {
    await Bun.secrets.delete({ service: SERVICE, name: id });
  },
};

export function fileBackend(file: string): Backend {
  const read = (): Partial<Record<ProviderId, string>> => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch {
      return {};
    }
  };
  const write = (keys: Partial<Record<ProviderId, string>>) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(keys, null, 2), { encoding: 'utf-8', mode: 0o600 });
  };
  return {
    kind: 'file',
    get: async (id) => read()[id] ?? null,
    set: async (id, value) => write({ ...read(), [id]: value }),
    remove: async (id) => {
      const keys = read();
      if (!(id in keys)) return;
      delete keys[id];
      write(keys);
    },
  };
}

export class KeyStore {
  private saved = new Map<ProviderId, string>();
  private backend: Backend;
  private readonly fallback: Backend;

  constructor(file: string, useOs = process.platform === 'win32' || process.platform === 'darwin') {
    this.fallback = fileBackend(file);
    this.backend = useOs ? osBackend : this.fallback;
  }

  get place(): 'os' | 'file' {
    return this.backend.kind;
  }

  private giveUpOnOs(err: unknown) {
    if (this.backend === this.fallback) throw err;
    console.warn('[Keys] The system key store is not available; keeping keys in a file next to the settings.');
    this.backend = this.fallback;
  }

  /** Reads the saved keys once at start. `legacy` holds keys an older version kept in the settings file. */
  async load(legacy: Partial<Record<ProviderId, string>> = {}): Promise<void> {
    for (const id of PROVIDER_IDS) {
      let value: string | null = null;
      try {
        value = await this.backend.get(id);
      } catch (err) {
        this.giveUpOnOs(err);
        value = await this.backend.get(id);
      }
      if (!value && this.backend !== this.fallback) value = await this.fallback.get(id);
      if (value) this.saved.set(id, value);
      else if (legacy[id]?.trim()) await this.set(id, legacy[id]!.trim());
    }
  }

  /** The key to use now, or undefined. */
  get(id: ProviderId): string | undefined {
    return this.saved.get(id) || process.env[ENV_NAMES[id]]?.trim() || undefined;
  }

  async set(id: ProviderId, value: string): Promise<void> {
    try {
      await this.backend.set(id, value);
    } catch (err) {
      this.giveUpOnOs(err);
      await this.backend.set(id, value);
    }
    this.saved.set(id, value);
  }

  async remove(id: ProviderId): Promise<void> {
    try {
      await this.backend.remove(id);
      if (this.backend !== this.fallback) await this.fallback.remove(id);
    } catch (err) {
      this.giveUpOnOs(err);
      await this.backend.remove(id);
    }
    this.saved.delete(id);
  }

  status(): Record<ProviderId, KeyStatus> {
    const out = {} as Record<ProviderId, KeyStatus>;
    for (const id of PROVIDER_IDS) {
      const key = this.get(id);
      out[id] = key ? { set: true, hint: key.slice(-4), from: this.saved.has(id) ? 'saved' : 'env' } : { set: false };
    }
    return out;
  }
}
