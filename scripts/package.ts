/**
 * Makes the Windows program and its installer.
 *
 *   bun run package --edition free            -> release/build/VTuber-Subtitle-Studio-Free-Setup.exe
 *   bun run package --edition pro --out dir   -> dir/VTuber-Subtitle-Studio-Setup.exe
 *
 * Works on Windows and on Linux. It needs, besides Bun:
 * - a C# compiler: csc.exe, part of every Windows, or `mcs` with Microsoft's reference
 *   assemblies (Debian and Ubuntu: mono-devel);
 * - NSIS for the installer (`nsis`; on Windows https://nsis.sourceforge.io). With --no-installer it
 *   stops at the program folder, which runs as it is.
 *
 * Do not put the Pro installer in this public repository, its releases or its CI artifacts.
 */
import { $ } from 'bun';
import fs from 'fs';
import path from 'path';
import { parseArgs } from 'util';
import { version } from '../package.json';

const { values: arg } = parseArgs({
  options: { edition: { type: 'string', default: 'free' }, out: { type: 'string', default: 'release/build' }, 'no-installer': { type: 'boolean', default: false } },
});
const edition = arg.edition;
if (edition !== 'free' && edition !== 'pro') throw new Error('--edition is free or pro');

const root = path.resolve(import.meta.dir, '..');
const native = path.join(root, 'src-native');
const files = path.join(root, 'dist', `windows-${edition}`);
const out = path.resolve(arg.out!);
process.chdir(root);
fs.rmSync(files, { recursive: true, force: true });
fs.mkdirSync(files, { recursive: true });

console.log(`[1/4] Studio (${edition}) ${version}`);
await $`bun x vite build --outDir ${path.join(files, 'ui')} --emptyOutDir --logLevel warn`.env({ ...process.env, VITE_APP_EDITION: edition });

console.log('[2/4] Server');
await $`bun build src-server/server.ts --compile --minify --target=bun-windows-x64-baseline --outfile=${path.join(files, 'vtuber-subtitle-server.exe')}`.quiet();
fs.mkdirSync(path.join(files, 'public'));
fs.copyFileSync(path.join(root, 'src-server', 'public', 'overlay.html'), path.join(files, 'public', 'overlay.html'));
fs.copyFileSync(edition === 'pro' ? path.join(native, 'licenses', 'PRO.txt') : path.join(root, 'LICENSE'), path.join(files, 'LICENSE.txt'));

console.log('[3/4] Launcher');
const launcher = path.join(files, 'VTuber-Subtitle-Studio.exe');
const csc = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const flag = process.platform === 'win32' ? '/' : '-';
// The version shown in the file's properties comes from here.
const info = path.join(root, 'dist', 'Version.cs');
fs.writeFileSync(info, `[assembly: System.Reflection.AssemblyVersion("${version}.0")]\n[assembly: System.Reflection.AssemblyFileVersion("${version}.0")]\n`);
// On Linux: checked against .NET Framework 4.6, the oldest a Windows 10 can have. Mono's own library has
// methods that Windows lacks, and a program built with those stops on the first of them.
const compiler = process.platform === 'win32' ? [csc] : ['mcs', '-sdk:4.6-api'];
await $`${compiler} ${flag}nologo ${flag}langversion:5 ${flag}target:winexe ${flag}optimize+ ${flag}platform:anycpu ${flag}win32icon:${path.join(native, 'app.ico')} ${flag}r:System.dll ${flag}r:System.Core.dll ${flag}r:System.Drawing.dll ${flag}r:System.Windows.Forms.dll ${flag}out:${launcher} ${path.join(native, 'Launcher.cs')} ${info}`;

if (arg['no-installer']) {
  console.log(`Done: ${files}`);
  process.exit(0);
}

console.log('[4/4] Installer');
const makensis = process.platform === 'win32' ? ['C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe'].find((p) => fs.existsSync(p)) : Bun.which('makensis');
if (!makensis) throw new Error('NSIS is not installed. Install it, or use --no-installer.');
fs.mkdirSync(out, { recursive: true });
const setup = path.join(out, edition === 'pro' ? 'VTuber-Subtitle-Studio-Setup.exe' : 'VTuber-Subtitle-Studio-Free-Setup.exe');
await $`${makensis} -V2 -DVERSION=${version} -DEDITION=${edition === 'pro' ? 'Pro' : 'Free'} -DFILES=${files} -DOUT=${setup} installer.nsi`.cwd(native);
const bytes = fs.readFileSync(setup);
console.log(`Done: ${setup}\n${(bytes.length / 1048576).toFixed(1)} MB, SHA-256 ${new Bun.CryptoHasher('sha256').update(bytes).digest('hex')}`);
