import { useSyncExternalStore } from 'react';
import { localTranslator, type LocalStatus } from '../lib/localTranslator';

/** Whether the translator built into the browser is ready for the chosen languages. */
export const useLocalTranslator = (): LocalStatus =>
  useSyncExternalStore(localTranslator.subscribe, localTranslator.getStatus, localTranslator.getStatus);
