/**
 * The licences of everything by others that is inside the Windows program, as one text. scripts/package.ts
 * puts it next to the program as THIRD-PARTY-NOTICES.txt, and the studio shows it under "About".
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(import.meta.dir, '..');
const texts = path.join(root, 'src-native', 'licenses', 'third-party');
const LINE = '='.repeat(79);

interface Part { name: string; version: string; license: string; text: string }

/** Every package that `dependencies` brings into the program, and what those need in turn. */
export function bundledPackages(): Part[] {
  const found = new Map<string, Part>();
  const add = (name: string, from: string, withNeeds = true) => {
    let dir = path.join(from, 'node_modules', name);
    if (!fs.existsSync(dir)) dir = path.join(root, 'node_modules', name);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8'));
    const id = `${name}@${pkg.version}`;
    if (found.has(id)) return;
    const file = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
    if (!file) throw new Error(`${id} has no licence file. Look its licence up before shipping it.`);
    found.set(id, { name, version: pkg.version, license: pkg.license, text: fs.readFileSync(path.join(dir, file), 'utf-8').trim() });
    if (withNeeds) for (const next of Object.keys(pkg.dependencies ?? {})) add(next, dir);
  };
  const own = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
  for (const name of Object.keys(own.dependencies)) add(name, root);
  // Its base styles are part of the built stylesheet; the tool itself is not in the program.
  add('tailwindcss', root, false);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function thirdPartyNotices(): string {
  const read = (file: string) => fs.readFileSync(file, 'utf-8').trim();
  const packages = bundledPackages();
  const parts: [string, string][] = [
    ...packages.map((p): [string, string] => [`${p.name} ${p.version} (${p.license})`, p.text]),
    ['Kanit font (SIL Open Font License 1.1)', read(path.join(root, 'public', 'licenses', 'Kanit-OFL.txt'))],
    [`Bun ${Bun.version}, the runtime inside vtuber-subtitle-server.exe (MIT, with the parts named below)`, read(path.join(texts, 'BUN.md'))],
    ['GNU Library General Public License 2, for JavaScriptCore and WebKit in Bun', read(path.join(texts, 'LGPL-2.txt'))],
    ['GNU Lesser General Public License 2.1, for TinyCC in Bun', read(path.join(texts, 'LGPL-2.1.txt'))],
    ['Apache License 2.0, for the parts of Bun under it', read(path.join(texts, 'APACHE-2.0.txt'))],
  ];
  return [
    'VTuber Subtitle Studio contains the software and the font below. They belong to their authors and',
    'keep their own licences.',
    '',
    'To put a changed Bun or JavaScriptCore into the program, build it from its source at',
    'https://github.com/Lumichandesu/vtuber-subtitle-studio with your own Bun.',
    '',
    ...parts.map(([title]) => `- ${title}`),
    '',
    ...parts.flatMap(([title, text]) => [LINE, title, LINE, '', text, '']),
  ].join('\n').replace(/\r\n/g, '\n');
}

if (import.meta.main) console.log(thirdPartyNotices());
