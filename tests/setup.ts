/**
 * Runs before every test file.
 *
 * - Settings go to a temporary file, so `bun test` never rewrites the vtuber_config.json
 *   of whoever runs it.
 * - API keys go to a file in the same temporary folder, never to the key store of this PC.
 * - Translation services are answered by a fake, so the tests pass offline and give the
 *   same result every time. Requests to this machine still reach the real server.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vss-test-'));
process.env.VSS_CONFIG_PATH = path.join(dir, 'vtuber_config.json');
process.env.VSS_KEY_FILE = path.join(dir, 'vtuber_keys.json');
process.env.GEMINI_API_KEY = '';
process.env.OPENAI_API_KEY = '';
process.env.GOOGLE_TRANSLATE_API_KEY = '';

export const FAKE_TRANSLATIONS: Record<string, string> = {
  th: 'คำแปลภาษาไทย',
  en: 'English translation, with a comma',
  ja: '日本語の翻訳',
};

export interface LoggedCall { url: string; host: string; headers: Record<string, string>; body: any }
export const fetchLog: LoggedCall[] = [];

/** What the next call to a host answers, in place of the usual fake reply. */
export const nextReply = new Map<string, () => Response | Promise<Response>>();

const answers: Record<string, (body: any) => unknown> = {
  'generativelanguage.googleapis.com': (body) => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(pick(body.generationConfig.responseSchema.required)) }] } }],
  }),
  'api.openai.com': (body) => ({
    choices: [{ message: { content: JSON.stringify(pick(body.response_format.json_schema.schema.required)) } }],
  }),
  'translation.googleapis.com': (body) => ({ data: { translations: [{ translatedText: FAKE_TRANSLATIONS[body.target] }] } }),
};
const pick = (targets: string[]) => Object.fromEntries(targets.map((t) => [t, FAKE_TRANSLATIONS[t]]));

const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(
  (async (input: any, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const host = new URL(url).hostname;
    if (host === '127.0.0.1' || host === 'localhost') return realFetch(input, init);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    fetchLog.push({ url, host, headers: Object.fromEntries(new Headers(init?.headers)), body });
    const special = nextReply.get(host);
    if (special) {
      nextReply.delete(host);
      return special();
    }
    const answer = answers[host];
    return answer ? Response.json(answer(body)) : new Response('offline in tests', { status: 503 });
  }) as typeof fetch,
  { preconnect: () => {} },
) as typeof fetch;
