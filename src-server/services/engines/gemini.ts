import { EngineError, modelInstruction, readTranslations, request, retryAfter, type Provider } from './types';

/**
 * Gemini API, generateContent. Docs: https://ai.google.dev/gemini-api/docs/generate-content/text-generation
 * Flash-Lite thinks as little as possible by default, and Gemini 3.6 and later reject a temperature,
 * so neither is sent. The 2.5 models think unless the budget is 0.
 */
export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const HOST = 'https://generativelanguage.googleapis.com';

async function geminiError(res: Response): Promise<EngineError> {
  let reason = '';
  try {
    const body: any = await res.json();
    reason = JSON.stringify(body?.error?.details ?? '') + String(body?.error?.message ?? '');
  } catch {}
  if (res.status === 400) return new EngineError(/API_KEY_INVALID|API key/i.test(reason) ? 'bad_key' : 'bad_reply', 400);
  if (res.status === 401 || res.status === 403) return new EngineError('bad_key', res.status);
  if (res.status === 402) return new EngineError('quota', 402);
  if (res.status === 404) return new EngineError('model_missing', 404);
  if (res.status === 429) return new EngineError(/PerDay|per day/i.test(reason) ? 'quota' : 'rate_limited', 429, retryAfter(res));
  return new EngineError('server', res.status);
}

export const gemini: Provider = {
  id: 'gemini',
  host: HOST,
  defaultModel: GEMINI_MODEL,
  async translate(job, key, model = GEMINI_MODEL) {
    const res = await request(
      `${HOST}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        // In a header, not the address, so the key never lands in a proxy or error log.
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: modelInstruction(job) }] },
          contents: [{ role: 'user', parts: [{ text: job.text }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: Object.fromEntries(job.targets.map((t) => [t, { type: 'STRING' }])),
              required: job.targets,
            },
            ...(model.startsWith('gemini-2.5-flash') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
          },
        }),
      },
      6000,
      job.signal,
    );
    if (!res.ok) throw await geminiError(res);
    const data: any = await res.json();
    const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
    return readTranslations(parts.map((p) => p?.text ?? '').join(''), job.targets);
  },
};
