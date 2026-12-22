import path from 'path';
import { CONFIG_FILE_PATH } from './state-store';
import { KeyStore } from './key-store';

// VSS_KEY_FILE keeps keys in that file instead of the system's key store (tests, portable setups).
const file = process.env.VSS_KEY_FILE?.trim();

export const keyStore = new KeyStore(
  path.resolve(file || path.join(path.dirname(CONFIG_FILE_PATH), 'vtuber_keys.json')),
  file ? false : undefined,
);
