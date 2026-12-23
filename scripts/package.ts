/**
 * Makes the Windows program and its installer.
 *
 *   bun run package --edition free            -> release/build/VTuber-Subtitle-Studio-Free-Setup.exe
 *   bun run package --edition pro --out dir   -> dir/VTuber-Subtitle-Studio-Setup.exe
 *
 * Works on Windows and on Linux. It needs, besides Bun:
 * - Rust (https://rustup.rs). On Linux also the Windows target and a linker for it:
 *   `rustup target add x86_64-pc-windows-gnu` and mingw-w64 (Debian and Ubuntu: gcc-mingw-w64-x86-64);
 * - NSIS for the installer (`nsis`; on Windows https://nsis.sourceforge.io). With --no-installer it
 *   stops at the program folder, which runs as it is.
 *
 * Do not put the Pro installer in this public repository, its releases or its CI artifacts.
 */
import { $ } from 'bun';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { parseArgs } from 'util';
import * as ResEdit from 'resedit';
import { version } from '../package.json';
import { thirdPartyNotices } from './notices';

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

console.log(`[1/3] Studio (${edition}) ${version}`);
await $`bun x vite build --outDir ${path.join(files, 'ui')} --emptyOutDir --logLevel warn`.env({ ...process.env, VITE_APP_EDITION: edition });
// With Windows line ends: the installer shows the licence on a page of its own.
const windowsText = (text: string) => text.replace(/\r?\n/g, '\r\n');
fs.writeFileSync(path.join(files, 'LICENSE.txt'), windowsText(fs.readFileSync(edition === 'pro' ? path.join(native, 'licenses', 'PRO.txt') : path.join(root, 'LICENSE'), 'utf-8')));
fs.writeFileSync(path.join(files, 'THIRD-PARTY-NOTICES.txt'), windowsText(thirdPartyNotices()));

console.log('[2/3] Program');
const crate = path.join(root, 'src-server');
const target = process.platform === 'win32' ? 'x86_64-pc-windows-msvc' : 'x86_64-pc-windows-gnu';
// The folders of whoever builds it are nobody's business.
const cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo');
const flags = [`--remap-path-prefix=${cargoHome}=cargo`, `--remap-path-prefix=${root}=.`, ...(process.platform === 'win32' ? ['-Ctarget-feature=+crt-static'] : [])];
await $`cargo build --release --locked --target ${target}`.cwd(crate).env({ ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') });
nameProgram(path.join(crate, 'target', target, 'release', 'vtuber-subtitle-studio.exe'), path.join(files, 'VTuber-Subtitle-Studio.exe'));

if (arg['no-installer']) {
  console.log(`Done: ${files}`);
  process.exit(0);
}

console.log('[3/3] Installer');
const makensis = process.platform === 'win32' ? ['C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe'].find((p) => fs.existsSync(p)) : Bun.which('makensis');
if (!makensis) throw new Error('NSIS is not installed. Install it, or use --no-installer.');
fs.mkdirSync(out, { recursive: true });
const setup = path.join(out, edition === 'pro' ? 'VTuber-Subtitle-Studio-Setup.exe' : 'VTuber-Subtitle-Studio-Free-Setup.exe');
await $`${makensis} -V2 -DVERSION=${version} -DEDITION=${edition === 'pro' ? 'Pro' : 'Free'} -DFILES=${files} -DOUT=${setup} installer.nsi`.cwd(native);
const bytes = fs.readFileSync(setup);
const hash = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
// For the download page, so people can check that they got the file as it was made.
fs.writeFileSync(`${setup}.sha256.txt`, `${hash}  ${path.basename(setup)}\n`);
console.log(`Done: ${setup}\n${(bytes.length / 1048576).toFixed(1)} MB, SHA-256 ${hash}`);

/** Copies the program with its icon, the details Windows shows, and what it says to Windows about itself. */
function nameProgram(from: string, to: string) {
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(from), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);
  const lang = 1033;
  const icon = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(native, 'app.ico')));
  // Number 1: Explorer shows the first one, and the tray asks for it (src-server/src/windows.rs).
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, lang, icon.icons.map((i) => i.data));
  const details = ResEdit.Resource.VersionInfo.createEmpty();
  const [major, minor, patch] = version.split('.').map(Number);
  details.lang = lang;
  details.setFileVersion(major, minor, patch, 0, lang);
  details.setProductVersion(major, minor, patch, 0, lang);
  details.setStringValues({ lang, codepage: 1200 }, {
    ProductName: 'VTuber Subtitle Studio',
    FileDescription: 'VTuber Subtitle Studio',
    CompanyName: 'Yomumi',
    LegalCopyright: 'Copyright (c) 2026 Yomumi',
    InternalName: 'VTuber-Subtitle-Studio',
    OriginalFilename: 'VTuber-Subtitle-Studio.exe',
  });
  details.outputToResourceEntries(res.entries);
  // Today's look for message boxes, sharp text on every screen, no question for an administrator.
  const manifest = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity type="win32" name="Yomumi.VTuberSubtitleStudio" version="${version}.0"/>
  <dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
    <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
    <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    <activeCodePage xmlns="http://schemas.microsoft.com/SMI/2019/WindowsSettings">UTF-8</activeCodePage>
    <longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
  </windowsSettings></application>
</assembly>`;
  res.entries = res.entries.filter((e) => e.type !== 24);
  res.entries.push({ type: 24, id: 1, lang, codepage: 65001, bin: new TextEncoder().encode(manifest).buffer as ArrayBuffer });
  res.outputResource(exe);
  fs.writeFileSync(to, Buffer.from(exe.generate()));
}
