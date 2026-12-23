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

const byName = (a: Part, b: Part) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version);

/** Every package that `dependencies` brings into the studio page, and what those need in turn. */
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
  return [...found.values()].sort(byName);
}

/** Every Rust crate that is compiled into the Windows program. Tools that only help to build it are left out. */
export function bundledCrates(): Part[] {
  const run = Bun.spawnSync(['cargo', 'metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-gnu', '--manifest-path', path.join(root, 'src-server', 'Cargo.toml')], { stderr: 'inherit' });
  if (!run.success) throw new Error('cargo metadata failed');
  const meta = JSON.parse(run.stdout.toString());
  const packages = new Map<string, any>(meta.packages.map((p: any) => [p.id, p]));
  const nodes = new Map<string, any>(meta.resolve.nodes.map((n: any) => [n.id, n]));
  const found = new Map<string, Part>();
  const visit = (id: string) => {
    if (found.has(id)) return;
    const p = packages.get(id);
    if (id !== meta.resolve.root) {
      const dir = path.dirname(p.manifest_path);
      const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying)/i.test(f));
      // Where there is a choice, MIT.
      const file = files.find((f) => /mit/i.test(f)) ?? files[0];
      if (!file) throw new Error(`${p.name} ${p.version} has no licence file. Look its licence up before shipping it.`);
      found.set(id, { name: p.name, version: p.version, license: p.license, text: fs.readFileSync(path.join(dir, file), 'utf-8').trim() });
    }
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k: any) => k.kind === null)) visit(d.pkg);
  };
  visit(meta.resolve.root);
  return [...found.values()].sort(byName);
}

export function thirdPartyNotices(): string {
  const read = (file: string) => fs.readFileSync(file, 'utf-8').trim();
  const title = (p: Part) => `${p.name} ${p.version} (${p.license})`;
  const parts: [string, string][] = [
    ...bundledPackages().map((p): [string, string] => [title(p), p.text]),
    ['Kanit font (SIL Open Font License 1.1)', read(path.join(root, 'public', 'licenses', 'Kanit-OFL.txt'))],
    ...bundledCrates().map((p): [string, string] => [title(p), p.text]),
    ['SQLite (public domain)', 'The author disclaims copyright to this source code. https://www.sqlite.org/copyright.html'],
    ['Rust standard library (MIT)', read(path.join(texts, 'RUST.txt'))],
    ['mingw-w64 runtime (public domain and ZPL 2.1)', read(path.join(texts, 'MINGW-W64.txt'))],
  ];
  return [
    'VTuber Subtitle Studio contains the software and the font below. They belong to their authors and',
    'keep their own licences.',
    '',
    ...parts.map(([name]) => `- ${name}`),
    '',
    ...parts.flatMap(([name, text]) => [LINE, name, LINE, '', text, '']),
  ].join('\n').replace(/\r\n/g, '\n');
}

if (import.meta.main) console.log(thirdPartyNotices());
