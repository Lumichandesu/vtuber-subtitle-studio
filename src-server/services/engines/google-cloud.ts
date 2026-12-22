import { EngineError, request, retryAfter, type Provider } from './types';

/**
 * Google Cloud Translation, Basic (v2): the official service behind Google Translate.
 * Docs: https://docs.cloud.google.com/translate/docs/reference/rest/v2/translate
 * One request per language, at the same time, so each language shows as soon as it is back.
 */
const HOST = 'https://translation.googleapis.com';

async function cloudError(res: Response): Promise<EngineError> {
  let reason = '';
  try {
    const body: any = await res.json();
    reason = JSON.stringify([body?.error?.details, body?.error?.errors, body?.error?.status]) + String(body?.error?.message ?? '');
  } catch {}
  if (/API_KEY_INVALID|API key not valid|keyInvalid/i.test(reason) || res.status === 401) return new EngineError('bad_key', res.status);
  if (res.status === 403) {
    if (/SERVICE_DISABLED|accessNotConfigured|BILLING|API_KEY_SERVICE_BLOCKED/i.test(reason)) return new EngineError('not_enabled', 403);
    if (/dailyLimit|quota/i.test(reason)) return new EngineError('quota', 403);
    if (/rateLimit/i.test(reason)) return new EngineError('rate_limited', 403, retryAfter(res));
    return new EngineError('not_enabled', 403);
  }
  if (res.status === 429) return new EngineError('rate_limited', 429, retryAfter(res));
  return new EngineError(res.status >= 500 ? 'server' : 'bad_reply', res.status);
}

export const googleCloud: Provider = {
  id: 'google-cloud',
  host: HOST,
  async translate(job, key) {
    const out: Record<string, string> = {};
    await Promise.all(
      job.targets.map(async (target) => {
        const res = await request(
          `${HOST}/language/translate/v2`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-goog-api-key': key },
            // format "text": the default is HTML, which would turn an apostrophe into &#39;.
            body: JSON.stringify({ q: [job.textFor[target] ?? job.text], source: job.source, target, format: 'text' }),
          },
          5000,
          job.signal,
        );
        if (!res.ok) throw await cloudError(res);
        const data: any = await res.json();
        const text = data?.data?.translations?.[0]?.translatedText;
        if (typeof text !== 'string' || !text.trim()) throw new EngineError('bad_reply');
        out[target] = text.trim();
        job.onPart?.(target, out[target]);
      }),
    );
    return out;
  },
};
