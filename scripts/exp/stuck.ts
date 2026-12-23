// Runs the picture script again and again with a part of the page switched off, counts crashes of the page, and reads the first crash report.
import fs from 'fs';
import path from 'path';
const PATCH: Record<string, string> = {
  base: '',
  notranslator: `delete window.Translator;`,
  norec: `const R = window.webkitSpeechRecognition.prototype; R.start = function () {};`,
  notrack: `const R = window.webkitSpeechRecognition.prototype; const s = R.start; R.start = function () { return s.call(this); };`,
  nosink: `const A = window.AudioContext; window.AudioContext = class extends A { constructor(o = {}) { const { sinkId, ...rest } = o; super(rest); } };`,
  nomonitor: `const c = Translator.create; Translator.create = function (o) { const { monitor, signal, ...rest } = o; return c.call(Translator, rest); };`,
  nodestroy: `Translator.prototype.destroy = function () {};`,
  log: `{ const id = Math.random().toString(36).slice(2, 5); let n = 0; for (const f of ['create', 'availability']) { const c = Translator[f]; Translator[f] = function (o) { const k = ++n; const say = (w) => console.log('TR ' + id + ' ' + f + k + ' ' + o.sourceLanguage + '>' + o.targetLanguage + ' ' + w); say('asked'); const p = c.call(Translator, o); p.then((r) => say('-> ' + (typeof r === 'string' ? r : 'made')), (e) => say('failed ' + e.name)); return p; }; } const d = Translator.prototype.destroy; Translator.prototype.destroy = function () { console.log('TR ' + id + ' destroy'); return d.call(this); }; addEventListener('pagehide', () => console.log('TR ' + id + ' pagehide')); }`,
  abort: `{ const c = Translator.create; Translator.create = function (o) { const a = new AbortController(); addEventListener('pagehide', () => a.abort()); return c.call(Translator, { ...o, signal: a.signal }); }; }`,
  abortearly: `{ const c = Translator.create; Translator.create = function (o) { const a = new AbortController(); addEventListener('beforeunload', () => a.abort()); return c.call(Translator, { ...o, signal: a.signal }); }; }`,
  noask: `{ const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return k === 'vtuber_translator_asked' ? null : g.call(this, k); }; }`,
  settle: ``,
  gc: `const c = Translator.create; Translator.create = function (o) { const p = c.call(Translator, o); const g = () => { for (let i = 0; i < 40; i++) setTimeout(() => window.gc?.(), i * 5); }; g(); return p; };`,
  gcnosignal: `const c = Translator.create; Translator.create = function (o) { const { signal, ...r } = o; const p = c.call(Translator, r); const g = () => { for (let i = 0; i < 40; i++) setTimeout(() => window.gc?.(), i * 5); }; g(); return p; };`,
  gcnomonitor: `const c = Translator.create; Translator.create = function (o) { const { monitor, ...r } = o; const p = c.call(Translator, r); const g = () => { for (let i = 0; i < 40; i++) setTimeout(() => window.gc?.(), i * 5); }; g(); return p; };`,
  gcbare: `const c = Translator.create; Translator.create = function (o) { const { signal, monitor, ...r } = o; const p = c.call(Translator, r); const g = () => { for (let i = 0; i < 40; i++) setTimeout(() => window.gc?.(), i * 5); }; g(); return p; };`,
  delay: `const c = Translator.create; Translator.create = async function (o) { const w = 2000 - performance.now(); if (w > 0) await new Promise((r) => setTimeout(r, w)); return c.call(Translator, o); };`,
  seq: `const c = Translator.create; let last = Promise.resolve(); Translator.create = function (o) { const p = last.catch(() => {}).then(() => c.call(Translator, o)); last = p; return p; };`,
  keep: `window.keep = []; const c = Translator.create; Translator.create = async function (o) { const t = await c.call(Translator, o); window.keep.push(t); return t; };`,
  wrap: `const c = Translator.create; Translator.create = async function (o) { return await c.call(Translator, o); };`,
  noavail: `const a = Translator.availability; const seen = {}; Translator.availability = function (o) { return seen[o.sourceLanguage + o.targetLanguage] ??= a.call(Translator, o); };`,
};
const mode = process.argv[2] ?? 'base', dumps = process.argv[3] === 'dump';
const CDB = 'C:\\Program Files (x86)\\Windows Kits\\10\\Debuggers\\x64\\cdb.exe';
const end = Date.now() + (process.argv[3] === 'dump' ? 60_000 : 200_000);
let good = 0, crashed = 0, other = 0, read = !dumps;
const temp = process.env.TEMP!;
for (let run = 1; Date.now() < end; run++) {
  const before = new Set(fs.readdirSync(temp));
  const p = Bun.spawn(['bun', 'scripts/e2e/manual.ts', 'studio', '--edition', 'free'], { stdout: 'pipe', stderr: 'pipe', env: { ...process.env, E2E_PATCH: PATCH[mode], E2E_SETTLE: mode === 'settle' ? '2500' : '', E2E_FLAGS: mode.startsWith('gc') ? '--js-flags=--expose-gc' : '--lang=en-US', E2E_WAIT: mode === 'base' ? '' : '' } });
  const out = Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const late = setTimeout(() => p.kill(), 90_000);
  const [a, b] = await out; clearTimeout(late);
  const text = a + b;
  if (/page crashed/.test(text)) crashed++; else if (/en.obs-ways/.test(text)) good++; else { other++; console.log(text.slice(-600)); }
  const where = a.trim().split('\n').at(-1);
  if (mode === 'log') console.log(text.split('\n').filter((l) => /CRASH|   /.test(l)).join('\n'));
  console.log(`run ${run}: ${/page crashed/.test(text) ? 'CRASHED' : 'ok'} after ${where?.trim().slice(0, 80)}`);
  if (!read && /page crashed/.test(text)) {
    read = true;
    const mine = fs.readdirSync(temp).filter((f) => !before.has(f) && f.startsWith('vss-e2e-'));
    const found = mine.flatMap((d) => (fs.readdirSync(path.join(temp, d), { recursive: true }) as string[]).filter((f) => f.endsWith('.dmp')).map((f) => path.join(temp, d, f)));
    console.log('reports', found);
    if (found[0]) {
      const c = Bun.spawn([CDB, '-z', found[0], '-y', 'srv*C:\\sym*https://chromium-browser-symsrv.commondatastorage.googleapis.com', '-c', '.ecxr; kc 70; .echo ALL; !analyze -v; q'], { stdout: 'pipe', stderr: 'pipe' });
      const t = await Promise.race([new Response(c.stdout).text(), Bun.sleep(330_000).then(() => 'too slow')]);
      console.log(t.split('\n').filter((l) => !/NatVis|SYMSRV|DBGHELP|^\s*$/.test(l)).slice(-260).join('\n'));
      c.kill();
    }
  }
}
console.log(`RESULT ${mode}: ${crashed} crashed, ${good} good, ${other} other`);
process.exit(0);
