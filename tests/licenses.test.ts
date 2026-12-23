import { describe, it, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { bundledCrates, bundledPackages, thirdPartyNotices } from '../scripts/notices';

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
    expect(packages.map((p) => p.name)).toEqual(expect.arrayContaining(['react', 'lucide-react', 'tailwindcss']));
    for (const p of packages) {
      expect([p.name, p.license]).toEqual([p.name, expect.stringMatching(/^(MIT|ISC)$/)]);
      expect(p.text).toMatch(/copyright/i);
    }
  });

  // Cargo is asked for the list; the first time on a machine it has to fetch it.
  it('only ships crates whose licence allows it, each with its text', () => {
    const crates = bundledCrates();
    expect(crates.map((p) => p.name)).toEqual(expect.arrayContaining(['ureq', 'rusqlite', 'serde_json', 'windows-sys']));
    // What is only needed on other systems or to build is not in the program.
    for (const name of ['openssl', 'cc', 'syn']) expect(crates.map((p) => p.name)).not.toContain(name);
    for (const p of crates) {
      expect([p.name, p.license]).toEqual([p.name, expect.stringMatching(/\bMIT\b|^Zlib$|^BSD-3-Clause$/)]);
      expect(p.text).toMatch(/copyright|permission is hereby granted/i);
    }
  }, 120_000);

  it('puts them all in the notices, with the font', () => {
    const text = thirdPartyNotices();
    for (const part of ['react 19', 'Kanit font', 'ureq 3', 'SQLite', 'The Rust Project Contributors', 'mingw-w64']) expect(text).toContain(part);
  }, 120_000);
});
