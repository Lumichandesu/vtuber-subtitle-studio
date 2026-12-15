/**
 * Times the translation disk cache and the memory the in-memory cache can grow to.
 * Run with `bun scripts/bench-translation-cache.ts`.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TranslationDiskCache } from '../src-server/services/translation-cache';

const N = 100_000;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-cache-bench-'));
const file = path.join(dir, 'cache.sqlite');
const phrase = (i: number) => `今日はみんなと一緒にゲームをするのが楽しみです ${i}`;
const value = (i: number) => ({
  translations: { th: `วันนี้ตั้งตารอที่จะเล่นเกมกับทุกคน ${i}`, en: `I'm looking forward to playing games with everyone today ${i}` },
  romaji: `kyou wa minna to issho ni geemu wo suru no ga tanoshimi desu ${i}`,
});

function p50(rounds: number, perRound: number, f: () => void): number {
  for (let i = 0; i < perRound; i++) f();
  const times: number[] = [];
  for (let r = 0; r < rounds; r++) {
    const t = performance.now();
    for (let i = 0; i < perRound; i++) f();
    times.push((performance.now() - t) / perRound);
  }
  return times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
}

let cache = new TranslationDiskCache(file, 1 << 30);
for (let i = 0; i < N; i++) {
  cache.set(`ja:en,th:${phrase(i)}:built-in`, value(i));
  if (i % 5000 === 4999) cache.flush();
}
cache.close();
console.log(`file: ${(fs.statSync(file).size / 1048576).toFixed(1)} MB for ${N} phrases`);

let t = performance.now();
cache = new TranslationDiskCache(file, 1 << 30);
console.log(`open with ${N} phrases: ${(performance.now() - t).toFixed(1)} ms`);
let k = 0;
console.log(`disk hit p50: ${(p50(15, 2000, () => { k = (k * 7919 + 13) % N; cache.get(`ja:en,th:${phrase(k)}:built-in`); }) * 1000).toFixed(1)} us`);
console.log(`disk miss p50: ${(p50(15, 2000, () => cache.get('missing')) * 1000).toFixed(1)} us`);
let j = N;
console.log(`queue one save p50: ${(p50(15, 2000, () => cache.set(`k${j++}`, value(j))) * 1000).toFixed(1)} us`);
t = performance.now();
cache.flush();
console.log(`write a batch of ${17 * 2000} saves: ${(performance.now() - t).toFixed(1)} ms`);
cache.close();

function heapWith(entries: number): number {
  Bun.gc(true);
  const before = process.memoryUsage().heapUsed;
  const map = new Map<string, unknown>();
  for (let i = 0; i < entries; i++) map.set(`ja:en,th:${phrase(i)}:built-in`, { ...value(i), timestamp: Date.now() });
  Bun.gc(true);
  const used = process.memoryUsage().heapUsed - before;
  map.clear();
  return used / 1048576;
}
console.log(`memory cache full at 200,000 phrases (old cap): ${heapWith(200_000).toFixed(1)} MB`);
console.log(`memory cache full at 20,000 phrases (new cap): ${heapWith(20_000).toFixed(1)} MB`);
fs.rmSync(dir, { recursive: true, force: true });
