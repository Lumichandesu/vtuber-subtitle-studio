import { EngineError, modelInstruction, readTranslations, request, retryAfter, type Provider } from './types';

/**
 * OpenAI Chat Completions with a JSON schema. Docs: https://developers.openai.com/api/docs/models/gpt-6-luna
 * Reasoning is turned off: a caption needs to be quick, and there is nothing to work out.
 */
export const OPENAI_MODEL = 'gpt-6-luna';
const HOST = 'https://api.openai.com';

async function openaiError(res: Response): Promise<EngineError> {
  let code = '';
  try {
    const body: any = await res.json();
    code = `${body?.error?.code ?? ''} ${body?.error?.type ?? ''}`;
  } catch {}
  if (res.status === 401) return new EngineError('bad_key', 401);
  if (res.status === 403) return new EngineError('not_enabled', 403);
  if (res.status === 404 || /model_not_found/.test(code)) return new EngineError('model_missing', res.status);
  if (res.status === 429) return new EngineError(/insufficient_quota/.test(code) ? 'quota' : 'rate_limited', 429, retryAfter(res));
  return new EngineError(res.status >= 500 ? 'server' : 'bad_reply', res.status);
}

export const openai: Provider = {
  id: 'openai',
  host: HOST,
  defaultModel: OPENAI_MODEL,
  async translate(job, key, model = OPENAI_MODEL) {
    const res = await request(
      `${HOST}/v1/chat/completions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          // Older models have no reasoning to turn off and reject the setting.
          ...(/^gpt-(5|6)/.test(model) ? { reasoning_effort: 'none' } : {}),
          messages: [
            { role: 'system', content: modelInstruction(job) },
            { role: 'user', content: job.text },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'captions',
              strict: true,
              schema: {
                type: 'object',
                properties: Object.fromEntries(job.targets.map((t) => [t, { type: 'string' }])),
                required: job.targets,
                additionalProperties: false,
              },
            },
          },
        }),
      },
      6000,
      job.signal,
    );
    if (!res.ok) throw await openaiError(res);
    const data: any = await res.json();
    return readTranslations(data?.choices?.[0]?.message?.content, job.targets);
  },
};
