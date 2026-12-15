/**
 * Runs before every test file.
 *
 * - Settings go to a temporary file, so `bun test` never rewrites the vtuber_config.json
 *   of whoever runs it.
 * - Translation services are answered by a fake, so the tests pass offline and give the
 *   same result every time. Requests to this machine still reach the real server.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-test-'));
process.env.VSS_CONFIG_PATH = path.join(dir, 'vtuber_config.json');
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';

export const FAKE_TRANSLATIONS: Record<string, string> = {
  th: 'คำแปลภาษาไทย',
  en: 'English translation, with a comma',
  ja: '日本語の翻訳',
};

export const fetchLog: { url: string; init?: RequestInit }[] = [];

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const host = new URL(url).hostname;
  if (host === '127.0.0.1' || host === 'localhost') return realFetch(input, init);
  fetchLog.push({ url, init });
  if (host === 'translate.googleapis.com') {
    const tl = new URL(url).searchParams.get('tl') ?? 'en';
    return Response.json([[[FAKE_TRANSLATIONS[tl] ?? 'x', 'src']]]);
  }
  if (host === 'generativelanguage.googleapis.com') {
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ th: FAKE_TRANSLATIONS.th, en: FAKE_TRANSLATIONS.en }) }] } }] });
  }
  return new Response('offline in tests', { status: 503 });
}) as typeof fetch;
