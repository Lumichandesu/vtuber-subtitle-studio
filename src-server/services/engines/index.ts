import { gemini } from './gemini';
import { googleCloud } from './google-cloud';
import { openai } from './openai';
import type { Provider, ProviderId } from './types';

export const PROVIDERS: Record<ProviderId, Provider> = { gemini, 'google-cloud': googleCloud, openai };
export * from './types';
