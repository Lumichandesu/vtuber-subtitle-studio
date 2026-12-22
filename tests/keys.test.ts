import { describe, expect, it } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { KeyStore } from '../src-server/services/key-store';

const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vss-keys-')), 'vtuber_keys.json');

describe('API key store', () => {
  it('keeps a key across a restart and says only that it is there', async () => {
    const file = tempFile();
    const keys = new KeyStore(file, false);
    await keys.load();
    expect(keys.status().gemini).toEqual({ set: false });
    await keys.set('gemini', 'AIza-long-secret-WXYZ');
    expect(keys.status().gemini).toEqual({ set: true, hint: 'WXYZ', from: 'saved' });
    expect(JSON.stringify(keys.status())).not.toContain('long-secret');
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o077).toBe(0);

    const again = new KeyStore(file, false);
    await again.load();
    expect(again.get('gemini')).toBe('AIza-long-secret-WXYZ');
    await again.remove('gemini');
    expect(again.get('gemini')).toBeUndefined();
    expect(fs.readFileSync(file, 'utf-8')).not.toContain('long-secret');
  });

  it('moves a key from an older settings file, once', async () => {
    const file = tempFile();
    const keys = new KeyStore(file, false);
    await keys.load({ gemini: ' old-key-1111 ' });
    expect(keys.get('gemini')).toBe('old-key-1111');
    await keys.set('gemini', 'new-key-2222');
    const again = new KeyStore(file, false);
    await again.load({ gemini: 'old-key-1111' });
    expect(again.get('gemini')).toBe('new-key-2222');
  });

  it('uses an environment key when none is saved', async () => {
    process.env.OPENAI_API_KEY = 'env-key-3333';
    try {
      const keys = new KeyStore(tempFile(), false);
      await keys.load();
      expect(keys.get('openai')).toBe('env-key-3333');
      expect(keys.status().openai).toEqual({ set: true, hint: '3333', from: 'env' });
    } finally {
      process.env.OPENAI_API_KEY = '';
    }
  });
});
