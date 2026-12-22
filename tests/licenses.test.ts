import { describe, it, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { bundledPackages, thirdPartyNotices } from '../scripts/notices';

const read = (file: string) => fs.readFileSync(path.resolve(import.meta.dir, '..', file), 'utf-8');

describe('licences', () => {
  it('names the owner in both editions and keeps the condition with the MIT text', () => {
    expect(read('LICENSE')).toContain('"Commons Clause" License Condition v1.0');
    expect(read('LICENSE')).toContain('Licensor: Yomumi');
    expect(read('LICENSE')).toContain('Copyright (c) 2026 Yomumi');
    expect(read('src-native/licenses/PRO.txt')).toContain('Copyright (c) 2026 Yomumi');
  });

  it('only ships packages whose licence allows it, each with its text', () => {
    const packages = bundledPackages();
    expect(packages.map((p) => p.name)).toEqual(expect.arrayContaining(['react', 'elysia', 'lucide-react', 'tailwindcss']));
    for (const p of packages) {
      expect([p.name, p.license]).toEqual([p.name, expect.stringMatching(/^(MIT|ISC)$/)]);
      expect(p.text).toMatch(/copyright/i);
    }
  });

  it('puts the packages, the font and Bun in the notices', () => {
    const text = thirdPartyNotices();
    for (const part of ['react 19', 'Kanit font', `Bun ${Bun.version}`, 'JavaScriptCore', 'GNU LIBRARY GENERAL PUBLIC LICENSE', 'Apache License']) expect(text).toContain(part);
  });
});
