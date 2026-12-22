import { beforeEach, describe, expect, it } from 'bun:test';
import { PROVIDERS, readTranslations, type EngineErrorCode, type ProviderId, type TranslateJob } from '../src-server/services/engines';
import { FAKE_TRANSLATIONS, fetchLog, nextReply } from './setup';

const KEY = 'secret-key-value-9876';
const job = (over: Partial<TranslateJob> = {}): TranslateJob => ({
  text: '草、ナイスプレー', source: 'ja', targets: ['th', 'en'], textFor: { th: '55555+、ナイスプレー', en: 'lol、ナイスプレー' }, terms: [], ...over,
});
const HOSTS: Record<ProviderId, string> = {
  gemini: 'generativelanguage.googleapis.com', 'google-cloud': 'translation.googleapis.com', openai: 'api.openai.com',
};
const ids = Object.keys(HOSTS) as ProviderId[];

beforeEach(() => { fetchLog.length = 0; nextReply.clear(); });

describe('translation services with the user\'s own key', () => {
  it.each(ids)('%s translates into both languages', async (id) => {
    expect(await PROVIDERS[id].translate(job(), KEY)).toEqual({ th: FAKE_TRANSLATIONS.th, en: FAKE_TRANSLATIONS.en });
  });

  it.each(ids)('%s gets the key in a header, never in the address or the text', async (id) => {
    await PROVIDERS[id].translate(job(), KEY);
    expect(fetchLog.length).toBeGreaterThan(0);
    for (const call of fetchLog) {
      expect(call.host).toBe(HOSTS[id]);
      expect(call.url).not.toContain(KEY);
      expect(JSON.stringify(call.body)).not.toContain(KEY);
      expect(Object.values(call.headers).join(' ')).toContain(KEY);
    }
  });

  it('sends the glossary to the language models and ready-made words to Google Translate', async () => {
    const terms = [{ source: '草', target: 'th', replacement: '55555+' }];
    await PROVIDERS.gemini.translate(job({ terms }), KEY);
    expect(fetchLog[0].body.system_instruction.parts[0].text).toContain('- "草" in Thai: "55555+"');
    await PROVIDERS['google-cloud'].translate(job({ terms }), KEY);
    expect(fetchLog.slice(1).map((c) => c.body.q[0]).sort()).toEqual(['55555+、ナイスプレー', 'lol、ナイスプレー'].sort());
    expect(fetchLog[1].body.format).toBe('text');
  });

  it('shows each Google Translate language as soon as it is back', async () => {
    const seen: string[] = [];
    await PROVIDERS['google-cloud'].translate(job({ onPart: (t) => seen.push(t) }), KEY);
    expect(seen.sort()).toEqual(['en', 'th']);
  });

  it('never calls the undocumented Google address', async () => {
    for (const id of ids) await PROVIDERS[id].translate(job(), KEY);
    expect(fetchLog.some((c) => c.host === 'translate.googleapis.com')).toBe(false);
  });
});

describe('errors the studio can explain', () => {
  const cases: [ProviderId, number, unknown, EngineErrorCode][] = [
    ['gemini', 400, { error: { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] } }, 'bad_key'],
    ['gemini', 429, { error: { message: 'Quota exceeded for GenerateRequestsPerMinute' } }, 'rate_limited'],
    ['gemini', 429, { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }, 'quota'],
    ['gemini', 404, {}, 'model_missing'],
    ['gemini', 503, {}, 'server'],
    ['google-cloud', 403, { error: { details: [{ reason: 'SERVICE_DISABLED' }] } }, 'not_enabled'],
    ['google-cloud', 400, { error: { message: 'API key not valid. Please pass a valid API key.' } }, 'bad_key'],
    ['openai', 401, { error: { code: 'invalid_api_key', message: `Incorrect API key provided: ${KEY}` } }, 'bad_key'],
    ['openai', 429, { error: { code: 'insufficient_quota' } }, 'quota'],
    ['openai', 429, { error: { code: 'rate_limit_exceeded' } }, 'rate_limited'],
  ];
  it.each(cases)('%s %d -> %p', async (id, status, body, code) => {
    nextReply.set(HOSTS[id], () => Response.json(body, { status }));
    const err: any = await PROVIDERS[id].translate(job({ targets: ['th'] }), KEY).catch((e) => e);
    expect(err.code).toBe(code);
    // A provider may repeat the key in its message; ours never does.
    expect(`${err.message} ${err.stack}`).not.toContain(KEY);
  });

  it('a lost connection is "offline"', async () => {
    nextReply.set(HOSTS.openai, () => { throw new TypeError('fetch failed'); });
    const err: any = await PROVIDERS.openai.translate(job(), KEY).catch((e) => e);
    expect(err.code).toBe('offline');
  });
});

describe('reading a model\'s reply', () => {
  it('takes the JSON out of a code fence or a sentence', () => {
    expect(readTranslations('```json\n{"th":" สวัสดี ","en":"Hi"}\n```', ['th', 'en'])).toEqual({ th: 'สวัสดี', en: 'Hi' });
    expect(readTranslations('Sure! {"th":"สวัสดี","xx":"no"} Done.', ['th', 'en'])).toEqual({ th: 'สวัสดี' });
  });
  it('refuses anything else', () => {
    for (const bad of [undefined, '', 'สวัสดี', '{"th": ', '{"en":""}']) expect(() => readTranslations(bad, ['th', 'en'])).toThrow('bad_reply');
  });
});
